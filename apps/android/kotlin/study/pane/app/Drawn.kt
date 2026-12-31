package study.pane.app

import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.RenderNode
import android.util.SparseArray
import android.view.View
import androidx.core.graphics.withMatrix
import androidx.core.util.forEach
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.PageAnnotationsData
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.StampAnnotation
import java.lang.ref.ReferenceQueue
import java.lang.ref.WeakReference
import java.lang.reflect.Proxy
import java.util.Collections
import java.util.IdentityHashMap

/**
 * Draws the strokes on the pages, and keeps what it has drawn.
 *
 * Google's library painted all of them again for each picture on the screen, and made every shape
 * anew for it (found 2026.12.31). So writing got slower with each stroke: with 200 pencil lines on
 * a page, one was seen 0.1 s after the pen on a tablet that draws fast, and a second after it on a
 * slow one. What the pen did then waited, and after five seconds Android offers to close the app.
 *
 * So each shape is made once. The strokes that have been there for a while are painted once too
 * (Settled), and only the last few again. That holds for as long as the page stays where it is:
 * while it moves, all are painted, as the library does.
 *
 * They look the same: it's drawn with the same color, edges, and order. All that isn't a stroke,
 * such as a mark along words, is still drawn by the library, in its turn.
 */
internal class Drawn(private val view: AnnotationsView) {
  private val paint =
    Paint().apply {
      style = Paint.Style.FILL
      isAntiAlias = true
    }
  private val shapes = HashMap<Any, Shape>()
  private val gone = ReferenceQueue<StampAnnotation>()

  /** What the view had when it drew last. It gets a new one for every change, and every move. */
  private var pages: SparseArray<PageAnnotationsData>? = null
  private val settled = mutableMapOf<Int, Settled>()

  private fun draw(stroke: StampAnnotation, canvas: Canvas, place: Matrix) {
    val its = if (canvas.isHardwareAccelerated) settled(stroke) else null // others keep none
    if (its == null) {
      paint(stroke, canvas, place)
    } else if (its.strokes.first() === stroke) {
      canvas.drawRenderNode(its.picture)
    }
  }

  private fun paint(stroke: StampAnnotation, canvas: Canvas, place: Matrix) {
    val its = shape(stroke)
    canvas.withMatrix(place) {
      for ((part, way) in stroke.pdfObjects.zip(its.parts)) {
        paint.color = (part as PathPdfObject).brushColor
        drawPath(way, paint)
      }
    }
  }

  /** Gives the picture that this one is in, if any. */
  private fun settled(stroke: StampAnnotation): Settled? {
    @Suppress("UNCHECKED_CAST") // that's what it's a list of
    val now = PAGES.get(view) as SparseArray<PageAnnotationsData>
    if (now !== pages) {
      settled.keys.retainAll { now.indexOfKey(it) >= 0 }
      now.forEach(::settle)
      pages = now
    }
    return settled.values.firstOrNull { stroke in it }
  }

  /** Looks what's still as it was on a page, and what has been there long enough by now. */
  private fun settle(page: Int, its: PageAnnotationsData) {
    val all = free(its)
    val old = settled[page]
    if (old != null && old.fits(view, its.transform) && old.begins(all, FEW)) return
    settled.remove(page)
    val isStill = pages?.get(page)?.transform == its.transform
    if (isStill && all.size > FEW) {
      settled[page] = Settled(view = view, strokes = all, place = its.transform, paint = ::paint)
    }
  }

  /**
   * Gives a page's strokes that can be painted before all the others and look the same.
   *
   * Those are the ones that don't lie on anything that isn't one of them, such as a mark along
   * words, which changes the color of what's below it.
   */
  private fun free(page: PageAnnotationsData): List<StampAnnotation> {
    val below = mutableListOf<RectF>()
    val all = mutableListOf<StampAnnotation>()
    for (one in page.keyedAnnotations) {
      val its = one.annotation
      if (its is StampAnnotation && isStroke(its)) {
        val room = shape(its).room
        if (below.none { RectF.intersects(it, room) }) all += its else below += room
      } else {
        below += (its as? HighlightAnnotation)?.bounds ?: listOf(EVERYWHERE)
      }
    }
    return all
  }

  /** Strokes that are painted once, into a picture as large as the view that the screen keeps. */
  private class Settled(
    view: View,
    val strokes: List<StampAnnotation>,
    place: Matrix,
    paint: (StampAnnotation, Canvas, Matrix) -> Unit,
  ) {
    val picture = RenderNode("strokes")
    private val place = Matrix(place)
    private val all = Collections.newSetFromMap(IdentityHashMap<StampAnnotation, Boolean>())

    init {
      all += strokes
      picture.setPosition(0, 0, view.width, view.height)
      picture.setUseCompositingLayer(true, null)
      val canvas = picture.beginRecording()
      for (stroke in strokes) paint(stroke, canvas, place)
      picture.endRecording()
    }

    operator fun contains(stroke: StampAnnotation) = stroke in all

    /** Whether the page is where it was, and as large. */
    fun fits(view: View, now: Matrix) =
      now == place && view.width == picture.width && view.height == picture.height

    /** Whether these are the very same ones, or those and a few after them. */
    fun begins(now: List<StampAnnotation>, few: Int) =
      now.size - strokes.size in 0..few && strokes.indices.all { strokes[it] === now[it] }
  }

  /** What a stroke is painted from, and the room it takes, with its soft edge. */
  private data class Shape(val parts: List<Path>, val room: RectF)

  private fun shape(stroke: StampAnnotation): Shape {
    while (true) shapes.remove(gone.poll() ?: break)
    return shapes.getOrPut(Same(stroke, gone)) {
      val parts = stroke.pdfObjects.map { shape(it as PathPdfObject) }
      Shape(parts = parts, room = room(parts))
    }
  }

  private fun room(parts: List<Path>): RectF {
    val all = RectF()
    val its = RectF()
    for (part in parts) {
      part.computeBounds(its, true)
      all.union(its)
    }
    all.inset(-EDGE, -EDGE)
    return all
  }

  private fun shape(part: PathPdfObject) =
    Path().apply {
      for (point in part.inputs) {
        if (point.command == PathPdfObject.PathInput.MOVE_TO) {
          moveTo(point.x, point.y)
        } else {
          lineTo(point.x, point.y)
        }
      }
    }

  /** That very stroke. To compare two by what's in them would take as long as drawing them. */
  private class Same(stroke: StampAnnotation, gone: ReferenceQueue<StampAnnotation>) :
    WeakReference<StampAnnotation>(stroke, gone) {
    private val number = System.identityHashCode(stroke)

    override fun hashCode() = number

    override fun equals(other: Any?) =
      this === other ||
        other is Same && number == other.number && get().let { it != null && it === other.get() }
  }

  companion object {
    private const val FIELD = "annotationDrawerFactory"

    /** So many strokes are painted again and again, before they're put with the others. */
    private const val FEW = 8

    /** How far a stroke's soft edge goes, in the page's own units, also when it's shown small. */
    private const val EDGE = 4f
    private val EVERYWHERE = RectF(-1e6f, -1e6f, 1e6f, 1e6f)
    private val PAGES =
      AnnotationsView::class.java.getDeclaredField("annotations").apply { isAccessible = true }

    private fun isStroke(what: Any?) =
      what is StampAnnotation && what.pdfObjects.all { it is PathPdfObject }

    /** Has the view draw its strokes this way. */
    fun by(view: AnnotationsView) {
      val type = AnnotationsView::class.java
      val theirs = History.get(type = type, field = FIELD, of = view)
      val gives = type.getDeclaredField(FIELD).type.methods.single()
      val drawn = Drawn(view)
      val its =
        stand(gives.returnType) { (stroke, canvas, place) ->
          drawn.draw(
            stroke = checkNotNull(stroke) as StampAnnotation,
            canvas = checkNotNull(canvas) as Canvas,
            place = checkNotNull(place) as Matrix,
          )
        }
      val all =
        stand(gives.declaringClass) { (what) ->
          if (isStroke(what)) its else gives.invoke(theirs, what)
        }
      History.set(type = type, field = FIELD, of = view, to = all)
    }

    /** Stands in for what the library keeps to itself, which has one thing to do. */
    private fun stand(type: Class<*>, does: (Array<Any?>) -> Any?): Any =
      Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, _, args -> does(args) }
  }
}

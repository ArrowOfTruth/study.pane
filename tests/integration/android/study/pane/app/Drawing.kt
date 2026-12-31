package study.pane.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.HardwareRenderer
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.RenderNode
import android.hardware.HardwareBuffer
import android.media.ImageReader
import android.util.SparseArray
import androidx.core.graphics.createBitmap
import androidx.ink.brush.InputToolType
import androidx.ink.strokes.MutableStrokeInputBatch
import androidx.ink.strokes.Stroke
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.PageAnnotationsData
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import java.lang.ref.WeakReference
import kotlin.math.abs

/**
 * How the strokes on a page are drawn (Drawn): as Google's library does it, dot by dot, but each
 * one's shape is made once. The library made all of them anew each time, so writing got slower with
 * every stroke on the page.
 *
 * Whatever is done to a page, it's drawn by both, and the two pictures have to be the same. So a
 * shape that's kept too long shows too.
 */
internal class Drawing(private val on: Inside) {
  private val theirs = on.main { AnnotationsView(on.targetContext).also(::size) }
  private val ours = on.main { AnnotationsView(on.targetContext).also(::size).also(Drawn::by) }

  /** Does all of it. */
  fun run() {
    val page = List(LINES) { line(it) }
    val all = page + light(20f) + lead() + StampAnnotation(0, RectF(), emptyList())
    same("a page", all)
    for (zoom in listOf(0.4f, 1.7f, 6f)) {
      for (way in 0..3) { // as while it moves under a finger
        val place = Matrix().apply { setScale(zoom, zoom) }
        place.postTranslate(3.3f * way, -7.8f * way)
        same("a page at $zoom, moved $way times", all, place)
      }
    }
    same("a page with one erased", all.drop(1))
    same("a page with one moved", listOf(line(LINES)) + all.drop(1))
    same("a page with one in another color", listOf(line(0, color = Color.RED)) + all.drop(1))
    same(
      "a page with another stroke in the box of the first",
      listOf(line(0, end = 4)) + all.drop(1),
    )
    same("a page after Undo", all)
    same("another page", listOf(line(5, color = Color.RED), light(60f)))
    same("an empty page", emptyList())
    once(page)
    goes(page)
    few()
  }

  /**
   * However many strokes a page has, only the last few are painted when one more comes. A mark
   * along words in between doesn't change that, and what was painted before goes when it's gone.
   */
  private fun few() {
    val page = mutableListOf<PdfAnnotation>()
    for (n in 0 until MANY) {
      if (n == MANY / 3) page += light(290f)
      page += line(2 * n)
      show(ours, page)
      val count = painted()
      check(count <= FEW) { "$count shapes were painted to show one more after $n" }
      if (n % 20 == 0) near("$n strokes", page)
    }
    val others = List(LINES) { line(it, color = Color.RED) }
    near("a page with a mark on its strokes, and more on that", page + light(30f) + others)
    near("a page with one of many erased", page.filterIndexed { i, _ -> i != OLD })
    near("a page with one of many moved", page.drop(1) + line(1))
    val red = page.toMutableList().also { it[OLD] = line(2 * OLD, color = Color.RED) }
    near("a page with one of many in another color", red)
    val place = Matrix().apply { setTranslate(0f, -40f) }
    near("a page with many, moved", page, place)
    near("a page with many, moved and still", page, place)
    near("another page after many", listOf(line(3), light(5f)))
  }

  /** Gives how many shapes it paints itself, on what the screen draws on. */
  private fun painted(): Int {
    var count = 0
    val canvas =
      object : Canvas(createBitmap(SIDE, SIDE)) {
        override fun isHardwareAccelerated() = true

        override fun drawPath(path: Path, paint: Paint) {
          count++
        }

        override fun drawRenderNode(renderNode: RenderNode) = Unit
      }
    on.main { ours.draw(canvas) }
    return count
  }

  /** As same, but both are drawn as on the screen, where a color can be off by one. */
  private fun near(what: String, page: List<PdfAnnotation>, place: Matrix = Matrix()) {
    repeat(2) { // it settles once it's still
      for (view in listOf(theirs, ours)) show(view, page, place)
      painted()
    }
    val (its, own) = listOf(screen(theirs), screen(ours))
    val off =
      its.indices.maxOf { i ->
        COLORS.maxOf { abs((its[i] shr it and 255) - (own[i] shr it and 255)) }
      }
    check(off <= 2) { "$what doesn't look on the screen as the library draws it: off by $off" }
    check(own.any { it != Color.YELLOW }) { "$what is empty on the screen" }
  }

  /** Gives each dot, as the graphics card draws it. */
  private fun screen(view: AnnotationsView): IntArray {
    val dots = IntArray(SIDE * SIDE)
    ImageReader.newInstance(SIDE, SIDE, PixelFormat.RGBA_8888, 1, USAGE).use { reader ->
      val drawer = HardwareRenderer()
      val all = RenderNode("all").apply { setPosition(0, 0, SIDE, SIDE) }
      on.main {
        val canvas = all.beginRecording()
        canvas.drawColor(Color.YELLOW)
        view.draw(canvas)
        all.endRecording()
      }
      drawer.setSurface(reader.surface)
      drawer.setContentRoot(all)
      drawer.createRenderRequest().setWaitForPresent(true).syncAndDraw()
      on
        .until("the picture") { reader.acquireLatestImage() }
        .use { image ->
          checkNotNull(image.hardwareBuffer).use { its ->
            checkNotNull(Bitmap.wrapHardwareBuffer(its, null))
              .copy(Bitmap.Config.ARGB_8888, false)
              .getPixels(dots, 0, SIDE, 0, 0, SIDE, SIDE)
          }
        }
      drawer.destroy()
    }
    return dots
  }

  /** The library's own drawing is what it has to look like. */
  private fun same(what: String, page: List<PdfAnnotation>, place: Matrix = Matrix()) {
    for (view in listOf(theirs, ours)) show(view, page, place)
    val own = picture(ours)
    check(own.sameAs(picture(theirs))) { "$what doesn't look as the library draws it" }
    if (page.isNotEmpty()) check(!own.sameAs(picture(null))) { "$what is empty" }
  }

  /** The shapes stay the same ones, also when there's a stroke more, or one is gone. */
  private fun once(page: List<PdfAnnotation>) {
    show(ours, page)
    val first = shapes()
    check(first.size == SHAPES) { "${first.size} of $SHAPES shapes are drawn" }
    show(ours, page.drop(1) + line(LINES))
    val then = shapes()
    check(then.size == SHAPES) { "${then.size} of $SHAPES shapes are drawn then" }
    val anew = first.drop(1).zip(then).count { (was, now) -> was !== now }
    check(anew == 0) { "$anew of ${SHAPES - 1} shapes were made anew to draw one more" }
  }

  /** A shape goes once its stroke is gone, or a long evening's would all stay. */
  private fun goes(page: List<PdfAnnotation>) {
    show(ours, page + line(LINES))
    val last = WeakReference(shapes().last())
    show(ours, page)
    on.wait("a shape goes with its stroke") {
      Runtime.getRuntime().gc()
      ours.draw(Canvas(createBitmap(SIDE, SIDE)))
      last.get() == null
    }
  }

  private fun size(view: AnnotationsView) = view.layout(0, 0, SIDE, SIDE)

  private fun show(view: AnnotationsView, page: List<PdfAnnotation>, place: Matrix = Matrix()) {
    val its = SparseArray<PageAnnotationsData>()
    its.put(
      0,
      PageAnnotationsData(page.mapIndexed { i, one -> KeyedPdfAnnotation("$i", one) }, place),
    )
    Its(view).set("annotations", its)
  }

  private fun picture(view: AnnotationsView?): Bitmap =
    createBitmap(SIDE, SIDE).also { its ->
      its.eraseColor(Color.YELLOW) // which a highlight changes, and doesn't cover
      on.main { view?.draw(Canvas(its)) }
    }

  /** Gives the shapes it's drawn from. */
  private fun shapes(): List<Path> {
    val all = mutableListOf<Path>()
    val canvas =
      object : Canvas(createBitmap(SIDE, SIDE)) {
        override fun drawPath(path: Path, paint: Paint) {
          all += path
        }
      }
    on.main { ours.draw(canvas) }
    return all
  }

  /** A line across, some with a second part of another color, as a pencil's layers are. */
  private fun line(n: Int, color: Int = Color.BLUE, end: Int = 8): StampAnnotation {
    val top = 10f + n % ROWS * 7
    val left = 5f + n / ROWS * 45
    val part = { from: Float, its: Int ->
      val corners =
        listOf(from to top, from + 90 to top + 5, from + 88 to top + end, from to top + 3)
      val ways = List(corners.size) { if (it == 0) PathInput.MOVE_TO else PathInput.LINE_TO }
      PathPdfObject(its, 1f, corners.zip(ways) { (x, y), way -> PathInput(x, y, way) })
    }
    val parts = listOf(part(left, color)) + List(n % 2) { part(left + 35, SOFT) }
    return StampAnnotation(0, RectF(left, top, left + 125, top + 8), parts)
  }

  /** What a real pencil leaves, with its grain. */
  private fun lead(): StampAnnotation {
    val way = MutableStrokeInputBatch()
    for (i in 0..40) {
      way.add(
        type = InputToolType.STYLUS,
        x = 20f + 4 * i,
        y = 150f + i % 7,
        elapsedTimeMillis = 10L * i,
        pressure = 0.7f,
        tiltRadians = 0.9f,
      )
    }
    val its = Shading.of(Stroke(Pencil.brush(Ink.first(Ink.LEAD)), way.toImmutable()), 0)
    return its.first() as StampAnnotation
  }

  private fun light(top: Float) =
    HighlightAnnotation(0, listOf(RectF(0f, top, 90f, top + 30)), Color.GREEN)

  private companion object {
    const val LINES = 12
    const val MANY = 100
    const val ROWS = 40

    /** One that has been there for long, and has no other on it. */
    const val OLD = 30

    /** Up to so many are painted again. */
    const val FEW = 8
    const val USAGE =
      HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT
    val COLORS = listOf(0, 8, 16)

    /** Every other line has two. */
    const val SHAPES = 18
    const val SIDE = 300
    const val SOFT = 0x60FF0000
  }
}

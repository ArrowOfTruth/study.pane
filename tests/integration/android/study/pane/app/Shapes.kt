package study.pane.app

import android.content.Context
import android.graphics.RectF
import android.os.SystemClock
import android.util.SparseArray
import android.view.InputDevice
import android.view.MotionEvent
import androidx.core.graphics.createBitmap
import androidx.ink.brush.Brush
import androidx.ink.brush.InputToolType
import androidx.ink.strokes.MutableStrokeInputBatch
import androidx.ink.strokes.Stroke
import androidx.ink.strokes.StrokeInput
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.ImagePdfObject
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.PdfObject
import androidx.pdf.annotation.content.StampAnnotation

/**
 * What's written, as shapes on a page: which stroke is which after a save, and what's one stroke.
 *
 * Also what the eraser hits, how dark a pencil draws, and where a stroke may go. Nothing's open
 * here: each is handed what a wksht seldom has, such as a picture among the ink.
 */
internal class Shapes(private val on: Inside) {
  private val context = on.targetContext

  /** Does all of it. */
  fun run() {
    names()
    pieces()
    hits()
    outlines()
    shades()
    edges()
  }

  private fun picture(): ImagePdfObject =
    ImagePdfObject(createBitmap(width = 2, height = 2), RectF(0f, 0f, 2f, 2f))

  private fun shape(
    vararg places: Pair<Float, Float>,
    color: Int = BLACK,
    first: Int = PathInput.MOVE_TO,
  ): PathPdfObject =
    PathPdfObject(
      color,
      1f,
      places.mapIndexed { i, (x, y) ->
        PathInput(x = x, y = y, command = if (i == 0) first else PathInput.LINE_TO)
      },
    )

  private fun stamp(x: Float, y: Float, vararg shapes: PdfObject) =
    StampAnnotation(0, RectF(x, y, x + SIDE, y + SIDE), shapes.toList())

  private fun light(x: Float) = HighlightAnnotation(0, listOf(RectF(x, 0f, x + SIDE, SIDE)), BLACK)

  private fun keyed(name: String, all: List<PdfAnnotation>) = all.mapIndexed { i, its ->
    KeyedPdfAnnotation("$name$i", its)
  }

  /** After a save each stroke has another name. If any isn't surely the same one, none is taken. */
  private fun names() {
    val was = listOf(stamp(x = 10f, y = 10f), light(50f), Other())
    val after = { now: List<PdfAnnotation> ->
      History.names(was = mapOf(0 to keyed("a", was)), now = mapOf(0 to keyed("b", now)))
    }
    val same = after(listOf(stamp(x = 11f, y = 9f), light(51f), Other(), stamp(x = 90f, y = 90f)))
    check(same == mapOf("a0" to "b0", "a1" to "b1", "a2" to "b2")) { "${same.orEmpty()}" }
    val others =
      mapOf(
        "one is gone" to listOf(stamp(x = 10f, y = 10f), light(50f)),
        "one is further right" to listOf(stamp(x = 20f, y = 10f), light(50f), Other()),
        "one is further down" to listOf(stamp(x = 10f, y = 20f), light(50f), Other()),
        "a highlight is somewhere else" to listOf(stamp(x = 10f, y = 10f), light(80f), Other()),
        "one is of another kind" to listOf(light(10f), light(50f), Other()),
      )
    for ((why, now) in others) check(after(now) == null) { "$why, and they're taken for the same" }
    val none = emptyList<KeyedPdfAnnotation>()
    check(History.names(was = mapOf(3 to keyed("a", was)), now = emptyMap()) == null)
    check(History.names(was = mapOf(3 to none), now = emptyMap())?.isEmpty() == true)
  }

  /** A large pencil stroke is saved in pieces, and picked and erased as one. */
  private fun pieces() {
    val cover = Grain.LAYERS.first().cover
    val piece = { alpha: Int, color: Int ->
      stamp(0f, 0f, shape(0f to 0f, 9f to 0f, 9f to 9f, color = alpha shl 24 or color))
    }
    val begins = piece(cover or 1, RED)
    val more = piece(cover, RED)
    val all =
      listOf(
        begins,
        more,
        more,
        piece(cover, BLUE), // another color's
        light(0f),
        more, // after something else
        begins,
        begins,
        stamp(0f, 0f, picture()),
        more,
        stamp(x = 0f, y = 0f),
        stamp(0f, 0f, shape(0f to 0f, 9f to 9f)), // a pen's
      )
    val sizes = Pencil.whole(keyed("a", all)).map { it.size }
    check(sizes == listOf(3, 1, 1, 1, 1, 1, 1, 1, 1, 1)) { "the strokes have $sizes pieces" }
  }

  /** The eraser takes what it touches: ink and highlights, and never what only has room there. */
  private fun hits() {
    val across = { y: Float -> Rub.Way(page = 0, x = 2f, y = y, toX = 4f, toY = y) }
    val takes = { its: PdfAnnotation, y: Float -> Rub.hit(its, across(y), near = 1f) }
    check(takes(light(0f), 5f) && !takes(light(0f), 30f)) { "a highlight" }
    val corner = shape(0f to 0f, 10f to 0f, 10f to 10f)
    check(takes(stamp(0f, 0f, corner), 1f)) { "it doesn't take what's by its tip" }
    val isIn = Rub.hit(stamp(0f, 0f, corner), across(1f), near = 0.5f)
    check(isIn) { "it doesn't take a thick stroke when its tip is in the middle of it" }
    check(!takes(stamp(0f, 0f, corner), 9f)) { "it takes a stroke for the room around it" }
    check(takes(stamp(0f, 0f, picture(), corner), 1f)) { "a picture keeps the ink beside it" }
    check(!takes(stamp(0f, 0f, picture()), 1f) && !takes(Other(), 1f)) { "it takes no ink" }
  }

  /** The box around ink, and outlines that begin oddly. */
  private fun outlines() {
    val ink = shape(3f to 4f, 1f to 9f, 7f to 2f)
    check(listOf(picture(), ink).bounds() == RectF(1f, 2f, 7f, 9f))
    check(listOf<PdfObject>(picture()).bounds() == null && emptyList<PdfObject>().bounds() == null)
    val sides = { its: PathPdfObject ->
      var count = 0
      its.anySide { _, _, _, _ ->
        count++
        false
      }
      count
    }
    check(sides(ink) == 3) { "an outline of three corners has ${sides(ink)} sides" }
    val open = shape(0f to 0f, 9f to 0f, first = PathInput.LINE_TO).inputs
    val late = open + PathInput(x = 5f, y = 5f, command = PathInput.MOVE_TO)
    check(sides(PathPdfObject(BLACK, 1f, open)) == 1 && sides(PathPdfObject(BLACK, 1f, late)) == 2)
    check(sides(PathPdfObject(BLACK, 1f, emptyList())) == 0)
  }

  /**
   * Gives how much a line of this pencil covers, drawn with this much pressure, or none to tell.
   */
  private fun ink(lead: Brush, force: Float, tilt: Float = StrokeInput.NO_TILT): Int {
    val way = MutableStrokeInputBatch()
    for (i in 0..20) {
      way.add(
        type = InputToolType.STYLUS,
        x = 20f + 4 * i,
        y = 20f,
        elapsedTimeMillis = 10L * i,
        pressure = force,
        tiltRadians = tilt,
      )
    }
    val its = Shading.of(Stroke(lead, way.toImmutable()), 0)
    check(its.all { it.pageNum == 0 })
    return its.sumOf { (it as StampAnnotation).pdfObjects.sumOf { one -> size(one) } }
  }

  private fun size(shape: PdfObject) = (shape as PathPdfObject).inputs.size

  /** A pencil feels how hard it's pressed, unless you set it not to. A finger's is in between. */
  private fun shades() {
    val kept = context.getSharedPreferences("shapes", Context.MODE_PRIVATE)
    val was = Press.level()
    Press.set(kept, 5)
    val lead = Pencil.brush(Ink.first(Ink.LEAD))
    check(ink(lead, force = 0.05f) < ink(lead, force = 0.9f)) { "pressing harder draws no more" }
    check(ink(lead, force = StrokeInput.NO_PRESSURE) > 0) { "without pressure it draws nothing" }
    check(ink(lead, force = 0.5f, tilt = 1.2f) != ink(lead, force = 0.5f, tilt = 0f)) {
      "leaning does nothing"
    }
    for (level in 0..Press.MOST) {
      Press.set(kept, level)
      val first = Ink.first(Ink.LEAD)
      for (step in 0 until first.steps()) Pencil.brush(first.step(step))
    }
    Press.set(kept, 0)
    val even = Pencil.brush(Ink.first(Ink.LEAD))
    check(ink(even, force = 0.05f) == ink(even, force = 0.9f)) {
      "it feels the pressure though it's off"
    }
    check(ink(even, force = 0.5f, tilt = 1.2f) != ink(even, force = 0.5f, tilt = 0f)) {
      "leaning does nothing once pressure is off"
    }
    check("PRESSURE" !in "${even.family}" && "TILT" in "${even.family}") {
      "it's drawn by ${even.family}"
    }
    Press.set(kept, was)
    val none = Stroke(lead, MutableStrokeInputBatch().toImmutable())
    check(Shading.of(none, 0).isEmpty())
  }

  /** Makes a pen's touch that goes over these places, with this many at once. */
  private fun touch(action: Int, vararg places: Pair<Float, Float>, pens: Int = 1): MotionEvent {
    val who = Array(pens) { n -> MotionEvent.PointerProperties().apply { id = n } }
    val at = { (across, down): Pair<Float, Float> ->
      Array(pens) {
        MotionEvent.PointerCoords().apply {
          x = across
          y = down
        }
      }
    }
    val now = SystemClock.uptimeMillis()
    val from = InputDevice.SOURCE_STYLUS
    val first = at(places.first())
    val its = MotionEvent.obtain(now, now, action, pens, who, first, 0, 0, 1f, 1f, 0, 0, from, 0)
    for (place in places.drop(1)) its.addBatch(now, at(place), 0)
    return its
  }

  /** A stroke runs along the edge of its page while the pen is past it. */
  private fun edges() {
    val home =
      object : Lasso.Home {
        override val undo: History? = null
        override val ink: AnnotationsView? = null

        override fun isWriting() = false

        override fun isSaving() = false

        override fun rubs() = emptyList<Sweep>()
      }
    val lasso = on.main { Lasso(context, home) }
    val pages = SparseArray<RectF>()
    pages.put(0, RectF(100f, 100f, 500f, 500f))
    pages.put(1, RectF(600f, 100f, 603f, 500f))
    on.main { lasso.place(pages = pages, first = 0, count = 2, zoom = 1f) }
    val edge = Edge(lasso)
    val moves = { its: MotionEvent -> edge.keep(its, 2f) }
    val begins = { x: Float ->
      val its = touch(MotionEvent.ACTION_DOWN, x to 300f)
      check(moves(its) === its) { "it's moved though it's on the page" }
    }
    begins(300f)
    val inside = touch(MotionEvent.ACTION_MOVE, 310f to 300f, 320f to 300f)
    check(moves(inside) === inside)
    for ((x, y) in listOf(700f to 300f, 20f to 300f, 300f to 20f, 300f to 700f)) {
      val its = moves(touch(MotionEvent.ACTION_MOVE, x to y, 300f to 300f))
      val room = RectF(101f, 101f, 499f, 499f)
      check(room.contains(its.getHistoricalX(0), its.getHistoricalY(0))) { "it left at $x, $y" }
      check(its.historySize == 1 && its.x == 300f && its.y == 300f) { "it lost where the pen is" }
    }
    val two = touch(MotionEvent.ACTION_MOVE, 700f to 300f, pens = 2)
    check(moves(two) === two)
    for (x in listOf(601f, 50f)) { // no room for a line at all, and no page
      begins(x)
      val far = touch(MotionEvent.ACTION_MOVE, 900f to 900f)
      check(moves(far) === far)
    }
  }

  /** What another app can have put in a PDF. */
  private class Other : PdfAnnotation(0)

  private companion object {
    const val BLACK = 0xFF000000.toInt()
    const val RED = 0xFF0000
    const val BLUE = 0x0000FF
    const val SIDE = 10f
  }
}

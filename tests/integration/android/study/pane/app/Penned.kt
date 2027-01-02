package study.pane.app

import android.content.Intent
import android.graphics.RectF
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation

/** A wksht that's open, for the tests that write on it. */
internal class Penned(private val on: Inside, val screen: WkshtActivity) {
  /** What's on its screen, the PDF itself, and what can be undone. */
  val desk: Desk = on.until("the wksht") { screen.desk?.takeIf { it.sheet.isReady } }
  val sheet: Sheet = desk.sheet
  val undo: History = on.until("its history") { sheet.undo }

  /** Where the first page is on the screen. While the wksht opens, that can change. */
  val page: RectF
    get() = checkNotNull(desk.lasso.page(0))

  init {
    // Until the library knows how large it is, it has a place with no size
    on.wait("its first page") { desk.lasso.page(0)?.isEmpty == false && sheet.isSized() }
    on.wait("the wksht in front", screen::hasWindowFocus) // or what the pen does is lost
  }

  /** When the pen was put down. */
  private var began = 0L

  /** When the last of what the pen did was sent, such as that it's lifted. */
  var sent = 0L
    private set

  /** Opens it first. */
  constructor(
    on: Inside,
    more: Intent.() -> Unit = {},
  ) : this(
    on,
    on.open(WkshtActivity::class) {
      putExtra("path", Inside.WKSHT)
      more()
    },
  )

  /** Makes a stroke across this place, in points. */
  fun stroke(x: Float, y: Float): PdfAnnotation {
    val ways = listOf(PathInput.MOVE_TO, PathInput.LINE_TO, PathInput.LINE_TO, PathInput.LINE_TO)
    val places = listOf(x to y, x + LONG to y, x + LONG to y + 4, x to y + 4)
    val inputs =
      places.zip(ways) { (across, down), way -> PathInput(x = across, y = down, command = way) }
    val shape = PathPdfObject(BLACK, 1f, inputs)
    return StampAnnotation(0, RectF(x, y, x + LONG, y + 4), listOf(shape))
  }

  /** Gives everything that's written on the first page. */
  fun all(): List<KeyedPdfAnnotation> {
    var its: List<KeyedPdfAnnotation>? = null
    on.main { undo.strokes(listOf(0)) { its = it?.get(0) } }
    return on.until("the strokes") { its }
  }

  /** Gives where each of them is. */
  fun places(): List<RectF> = all().map { (it.annotation as StampAnnotation).bounds }

  /** Gives where the first page ends, in points. */
  fun bottom(): Float = on.main { page.height() * WIDE / page.width() }

  /** Waits until all that was asked of it is done. */
  fun rests() {
    on.wait("the history at rest") { !undo.isBusy && !sheet.isSaving() && !desk.isOnItsWay() }
  }

  /**
   * Says whether all you wrote is in the file, also what's still on its way to its page.
   *
   * That counts neither as unsaved nor as a change until it's there, and it can take a while: once
   * nothing draws any more, the ink library hands it over late, or never (Giving).
   */
  fun isSaved(): Boolean =
    desk.saves.run { isDone() && !isUnderWay() } && !desk.isOnItsWay() && !sheet.isChanged()

  /** You press Home. */
  fun home() {
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    on.targetContext.startActivity(home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    on.wait("Home") { !screen.isFront }
  }

  /** Writes these, as one step. The page was just touched then, so no save starts by itself. */
  fun write(vararg pieces: PdfAnnotation) {
    on.main {
      desk.rest.touch()
      undo.add(pieces.toList())
    }
    rests()
  }

  /** Makes a touch at a place on the page, in points, with a button of the pen held or not. */
  fun touch(
    action: Int,
    x: Float,
    y: Float,
    tool: Int = PEN,
    button: Int = 0,
    on: RectF = page,
  ): MotionEvent {
    val by = on.width() / WIDE
    val at = MotionEvent.PointerCoords()
    at.x = on.left + x * by
    at.y = on.top + y * by
    at.pressure = 0.5f
    val its = MotionEvent.PointerProperties()
    its.id = 0
    its.toolType = tool
    val now = SystemClock.uptimeMillis()
    if (action == MotionEvent.ACTION_DOWN) began = now
    return MotionEvent.obtain(
      began,
      now,
      action,
      1,
      arrayOf(its),
      arrayOf(at),
      0,
      button,
      1f,
      1f,
      0,
      0,
      FROM,
      0,
    )
  }

  /** Hands a touch on the page to the whole screen, as Android does. */
  fun send(event: MotionEvent) {
    val (left, top) = IntArray(2).also(desk.lasso::getLocationInWindow)
    event.offsetLocation(left.toFloat(), top.toFloat())
    screen.dispatchTouchEvent(event)
  }

  /** Hands touches at these places to a tool, and lifts the pen in this way, or doesn't. */
  fun drag(vararg places: Pair<Float, Float>, end: Int?, to: (MotionEvent) -> Unit) {
    val send = { action: Int, (x, y): Pair<Float, Float> ->
      on.main {
        desk.rest.touch() // so no save comes meanwhile
        val event = touch(action, x, y)
        to(event)
      }
      SystemClock.sleep(10) // as a pen does
    }
    send(MotionEvent.ACTION_DOWN, places.first())
    for (place in places.drop(1)) send(MotionEvent.ACTION_MOVE, place)
    if (end != null) send(end, places.last())
  }

  /**
   * Takes up the lasso as a tap on it does, or the pen before it.
   *
   * With a pen still in use, the app puts the lasso away as soon as the library says anything.
   */
  fun loop(isOn: Boolean) {
    on.main { if (desk.lasso.on() != isOn) Its(desk).call("pick") }
  }

  /**
   * Draws a line with the pen's button pressed in the middle, on a screen that was busy since.
   *
   * Android hands over all the places after the press at once then: `before` came one by one.
   */
  fun late(before: List<Pair<Float, Float>>, since: List<Pair<Float, Float>>) {
    val held = MotionEvent.BUTTON_STYLUS_PRIMARY
    val hand = { event: MotionEvent ->
      on.main { send(event) }
      SystemClock.sleep(10) // as a pen does
    }
    before.forEachIndexed { i, (x, y) ->
      val action = if (i == 0) MotionEvent.ACTION_DOWN else MotionEvent.ACTION_MOVE
      hand(touch(action, x = x, y = y))
    }
    val all = since.map { (x, y) ->
      touch(action = MotionEvent.ACTION_MOVE, x = x, y = y, button = held)
    }
    val at = MotionEvent.PointerCoords()
    for (next in all.drop(1)) {
      next.getPointerCoords(0, at)
      all.first().addBatch(next.eventTime, arrayOf(at), 0)
    }
    hand(all.first())
    val (x, y) = since.last()
    hand(touch(action = MotionEvent.ACTION_UP, x = x, y = y, button = held))
  }

  /**
   * Draws with the pen on the screen itself, as Android hands it over.
   *
   * Its button is held from one of the places on, if at all. It's at the next one `after` so many
   * ms.
   */
  fun pen(
    vararg places: Pair<Float, Float>,
    end: Int?,
    from: Int = places.size + 1,
    after: Long = 10,
  ) {
    val (left, top) = on.main { IntArray(2).also(desk.lasso::getLocationOnScreen) }
    var count = 0
    val send = { action: Int, (x, y): Pair<Float, Float> ->
      val button = if (count >= from) MotionEvent.BUTTON_STYLUS_PRIMARY else 0
      val event = touch(action = action, x = x, y = y, button = button)
      count++
      event.offsetLocation(left.toFloat(), top.toFloat())
      sent = SystemClock.uptimeMillis()
      on.sendPointerSync(event)
      SystemClock.sleep(after) // as a pen does
    }
    send(MotionEvent.ACTION_DOWN, places.first())
    for (place in places.drop(1)) send(MotionEvent.ACTION_MOVE, place)
    if (end != null) send(end, places.last())
  }

  /** Waits until this many strokes are on the page. */
  fun has(count: Int) {
    on.wait("the ink on its page") { !sheet.isDrawing() }
    rests()
    repeat(20) {
      if (all().size == count) return
      SystemClock.sleep(100)
    }
    check(all().size == count) { "there are ${places()}, and not $count" }
  }

  companion object {
    private const val BLACK = 0xFF000000.toInt()
    private const val LONG = 100f

    /** How wide the page is, in points. */
    private const val WIDE = 1224f
    private const val FROM = InputDevice.SOURCE_STYLUS
    private const val PEN = MotionEvent.TOOL_TYPE_STYLUS
  }
}

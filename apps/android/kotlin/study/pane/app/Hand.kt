package study.pane.app

import android.annotation.SuppressLint
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import androidx.annotation.RequiresExtension
import androidx.pdf.R as PdfR
import androidx.pdf.ink.EditablePdfViewerFragment
import androidx.pdf.ink.PopupDismissalTouchListener
import androidx.pdf.ink.WetStrokesViewTouchHandler
import androidx.pdf.ink.state.AnnotationDrawingMode
import androidx.pdf.viewer.fragment.R as ViewerR

/**
 * Has the pen write, and erase while its button is held.
 *
 * Fingers and a resting hand only move the page: the library would let them write.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Hand(private val sheet: Sheet, private val desk: Desk) : View.OnTouchListener {
  /** What has the stroke under way. */
  private enum class Does {
    MOVE,
    WRITE,
    ERASE,
    PICK,
  }

  /** Whether the pen's button is held, by Samsung's own numbers. */
  var isSamsung: Boolean = false

  /** Whether it is by a key it sent, and while it was over the screen. */
  private var isKeyed = false
  private var isHovered = false

  private val popup = PopupDismissalTouchListener(sheet.annotationToolbar)
  private val ink = its("pdfContentLayoutTouchListener") as View.OnTouchListener
  private val brush = its("wetStrokesViewTouchHandler") as WetStrokesViewTouchHandler
  private val edge by lazy {
    Edge(desk.lasso).apply { mind(brush, sheet.part(PdfR.id.pdf_wet_strokes_view)) }
  }
  private var does = Does.MOVE

  /** How wide the line being drawn is, in points. */
  private var width = 1f

  /** What a stroke does, with which pen, and where the pages were when it began. */
  private data class Way(val does: Does, val pen: Ink?, val isShown: Boolean, val spot: Spot)

  /**
   * A touch that waits, and whether the pen's button was held then. A stroke's first one has its
   * way.
   */
  private data class Kept(val event: MotionEvent, val isHeld: Boolean, val way: Way? = null)

  /**
   * What the pen starts while a save goes on beside the screen, or an Undo waits its turn.
   *
   * It's done right after, as it was drawn: also when you've taken up another pen since, or gone to
   * another page.
   */
  private val kept = ArrayDeque<Kept>()
  private var isHolding = false

  /** The last that came of what the pen is doing. */
  private var last: MotionEvent? = null

  /** Whether that touch has ended here, though the pen may still be on the screen. */
  private var isOver = false

  /** The way of the stroke under way, when it was kept. */
  private var way: Way? = null

  /** How a highlight ends that the library doesn't know enough about yet (look). */
  private var end: Kept? = null
  private val main = Handler(Looper.getMainLooper())
  private val looks = Runnable(::look)
  private var looked = 0

  private fun its(name: String) = History.get(EditablePdfViewerFragment::class.java, name, sheet)

  /**
   * Says whether the pen should erase: with its eraser end, or its button.
   *
   * Pens tell about that in different ways: with each touch, only while they hover, as a key, or
   * with Samsung's own numbers.
   */
  private fun isHeld(event: MotionEvent) =
    isSamsung ||
      isKeyed ||
      isHovered ||
      event.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER ||
      event.buttonState and BUTTONS != 0

  /** Hears the pen over the screen. */
  fun hover(event: MotionEvent) {
    isHovered = event.buttonState and BUTTONS != 0
  }

  /** Hears a key, and says whether it was the pen's button. */
  @SuppressLint("InlinedApi") // only numbers to compare with: an older Android sends neither
  fun key(event: KeyEvent): Boolean {
    val isPens =
      event.keyCode in KeyEvent.KEYCODE_STYLUS_BUTTON_PRIMARY..KeyEvent.KEYCODE_STYLUS_BUTTON_TAIL
    if (isPens) isKeyed = event.action == KeyEvent.ACTION_DOWN
    return isPens
  }

  /** Keeps what the pen does from now on, or does all that was kept. */
  fun hold(on: Boolean) {
    isHolding = on
    goOn()
  }

  private fun goOn() {
    // A save can end once its screen is gone, and then there's nothing to draw on anymore
    val isThere = sheet.view != null
    while (isThere && !isHolding && !isEnding() && kept.isNotEmpty()) redo(kept.removeFirst())
  }

  /** Does what was kept, with the pen and at the place it had. */
  private fun redo(its: Kept) {
    val new = its.way
    if (its.event.actionMasked == MotionEvent.ACTION_DOWN) forget()
    if (new != null) {
      way = new
      if (new.does == Does.WRITE && new.pen != null) sheet.lend(new.pen)
    }
    placed { touch(sheet.part(ViewerR.id.pdfContentLayout), its.event, its.isHeld) }
    its.event.recycle()
  }

  /**
   * Forgets the way of a stroke that was kept, and gives the pen back that was lent for it.
   *
   * That's when it ends. If Android never says so, it's when the next one begins.
   */
  private fun forget() {
    if (way == null) return
    way = null
    sheet.lend(null)
  }

  /** Does this with the pages where they were, and all in one go: so you never see them move. */
  private fun placed(does: () -> Unit) {
    val there = way?.spot
    val here = sheet.spot()
    if (there == null || here == null || there == here) {
      does()
      return
    }
    sheet.see(there)
    does()
    sheet.see(here)
  }

  @SuppressLint("ClickableViewAccessibility") // it's for the pen: there's nothing to click
  override fun onTouch(view: View, event: MotionEvent): Boolean {
    val isHeld = isHeld(event)
    val isFirst = event.actionMasked == MotionEvent.ACTION_DOWN
    if (isFirst) isOver = false
    if (isOver) return true
    keep(event)
    val isPens = Stylus.isPen(event) && (isHolding && isFirst || kept.isNotEmpty())
    // A finger that came down while a highlight waited for its end goes on waiting with it
    val isRest = kept.any { it.event.downTime == event.downTime }
    if (isPens || isRest || isEnding()) {
      val isDown = isFirst && Stylus.isPen(event)
      // Or Android hands over the pen's places only once for each picture, and may add one it has
      // guessed: the stroke got too long. The library asks for this by itself, but hears of it late
      if (isDown) view.requestUnbufferedDispatch(event)
      kept.add(Kept(MotionEvent.obtain(event), isHeld, if (isDown) way(event, isHeld) else null))
      return true
    }
    if (isFirst) forget()
    return touch(view, event, isHeld)
  }

  /** Keeps where the pen is now, until it's lifted. */
  private fun keep(event: MotionEvent) {
    last?.recycle()
    val isEnd =
      event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL
    last = if (isEnd || !Stylus.isPen(event)) null else MotionEvent.obtain(event)
  }

  /**
   * Ends what the pen is doing where it is now, as if it was lifted there.
   *
   * It's for when the wksht is put away under it: Android would only break that off, and the ink
   * library then throws the whole stroke away.
   */
  fun lift() {
    val its = last ?: return
    val newest = its.historySize..its.historySize
    val up = Stylus.part(its, places = newest, action = MotionEvent.ACTION_UP)
    onTouch(sheet.part(ViewerR.id.pdfContentLayout), up)
    up.recycle()
    isOver = true
  }

  private fun touch(view: View, event: MotionEvent, isHeld: Boolean): Boolean {
    val action = event.actionMasked
    val isTurn = action == MotionEvent.ACTION_MOVE && isHeld
    val isEnd = does == Does.WRITE && (isTurn || action == MotionEvent.ACTION_UP)
    if (isEnd && sheet.isAsking()) {
      end = Kept(MotionEvent.obtain(event), isHeld)
      looked = 0
      look()
      return true
    }
    return act(view, event, isHeld)
  }

  /** Does it, and gives the pen back that was lent for it, once it's lifted. */
  private fun act(view: View, event: MotionEvent, isHeld: Boolean): Boolean {
    val action = event.actionMasked
    val isTaken = does(view, event, isHeld)
    if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) forget()
    return isTaken
  }

  private fun does(view: View, event: MotionEvent, isHeld: Boolean): Boolean {
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_DOWN) begin(event, isHeld)
    if (popup.onTouch(view, event)) return true
    if (action == MotionEvent.ACTION_MOVE && does == Does.WRITE && isHeld) {
      turn(view, event)
      return true
    }
    when (does) {
      Does.MOVE -> move(event)
      Does.PICK -> if (isShown()) desk.lasso.touch(event)
      Does.ERASE -> erase(event)
      Does.WRITE ->
        return write(view, event).also { if (action == MotionEvent.ACTION_DOWN) wrote() }
    }
    return true
  }

  // ---- how a highlight ends. The library first reads the page, to know whether it began on words.
  // If it's told of the end before then, it also marks words the pen never came near

  /** Says whether the end of a highlight waits until the library knows. */
  fun isEnding(): Boolean = end != null

  /** Ends it once the library knows, or after a while without: then it's only ink. */
  private fun look() {
    if (sheet.isAsking() && looked++ < LOOKS) main.postDelayed(looks, SOON) else finish()
  }

  /**
   * Ends it now, and does what the pen did since.
   *
   * It's for whatever can't wait: another tool, another page, Undo, or leaving. What was drawn is
   * on its page then, as ink if the library doesn't know yet.
   */
  fun settle() {
    while (isEnding()) finish()
  }

  /**
   * Does all that was kept, though a save may still go on: the screen is about to be made again.
   *
   * There would be nothing to draw on after that. What was drawn is noted, and put on its page once
   * that save is over (Saves). Until then the library lets the pen only move the page.
   */
  fun goes() {
    History.set(type = ink.javaClass, field = "isAnnotationInteractionEnabled", of = ink, to = true)
    isHolding = false
    settle()
    goOn()
    settle()
  }

  private fun finish() {
    main.removeCallbacks(looks)
    val its = end ?: return
    end = null
    if (sheet.isAsking()) sheet.unmark(its.event)
    placed { act(sheet.part(ViewerR.id.pdfContentLayout), its.event, its.isHeld) }
    its.event.recycle()
    goOn()
  }

  /** Says whether what you wrote shows, or did when this began. */
  private fun isShown() = way?.isShown ?: desk.pens.isVisible()

  /** Gives what a stroke that begins now is to do. */
  private fun way(event: MotionEvent, isHeld: Boolean): Way? {
    val spot = sheet.spot() ?: return null
    val pens = desk.pens
    return Way(
      does = does(event, isHeld),
      pen = pens.now(),
      isShown = pens.isVisible(),
      spot = spot,
    )
  }

  private fun does(event: MotionEvent, isHeld: Boolean): Does {
    val isErasing = sheet.model.drawingMode.value is AnnotationDrawingMode.EraserMode
    return when {
      // Over the answers, the pen moves the page too
      !Stylus.isPen(event) || desk.isCovered() -> Does.MOVE
      isHeld -> Does.ERASE
      desk.lasso.on() -> Does.PICK
      isErasing -> Does.ERASE
      else -> Does.WRITE
    }
  }

  private fun begin(event: MotionEvent, isHeld: Boolean) {
    val way = way
    does = way?.does ?: does(event, isHeld)
    if (does != Does.MOVE && way == null) sheet.stay() // or a page you've asked for since is let go
    if (does == Does.ERASE || does == Does.WRITE) desk.lasso.clear()
    if (does == Does.WRITE) take(if (way == null) desk.pens.now() else way.pen)
  }

  /**
   * Gives the library the pen in use.
   *
   * Its own hardly feels pressure, and it has no pencil.
   */
  private fun take(pen: Ink?) {
    width = pen?.width ?: 1f
    edge // it's there before the first stroke
    if (pen == null || pen.isLight) return
    brush.brushForInking = if (pen.kind == Ink.LEAD) Pencil.brush(pen) else Press.pen(pen)
  }

  /**
   * Hears that the button is pressed while writing: that stroke ends here, and stays.
   *
   * The tip is still on it, so the eraser is told to leave it until the pen is lifted. When the
   * screen was busy, this touch has all the places since the press: they're the eraser's.
   */
  private fun turn(view: View, event: MotionEvent) {
    val staying = sheet.stays()
    val last = Stylus.part(event, places = 0..0, action = MotionEvent.ACTION_UP)
    write(view, last)
    last.recycle()
    does = Does.ERASE
    val all = Stylus.part(event, places = 0..event.historySize, action = MotionEvent.ACTION_DOWN)
    erase(all, staying)
    all.recycle()
  }

  /** Tells the eraser and the lasso of a stroke that has begun, when they still have work to do. */
  private fun wrote() {
    if (!desk.rub.isBusy() && !desk.lasso.isBusy()) return
    val stroke = sheet.stays()
    desk.rub.wrote(stroke)
    desk.lasso.wrote(stroke)
  }

  /**
   * Has the library move the page. A finger that only rests on it doesn't keep it from its place.
   */
  private fun move(event: MotionEvent) {
    val pdf = sheet.pdf ?: return
    val was = pdf.scrollY
    pdf.dispatchTouchEvent(event)
    if (pdf.scrollY != was) sheet.stay()
  }

  private fun erase(event: MotionEvent, staying: Staying? = null) {
    if (isShown()) desk.rub.touch(event, staying)
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) isHovered = false
  }

  private fun write(view: View, event: MotionEvent): Boolean {
    val within = edge.keep(event, width)
    try {
      val isMark = sheet.isMark()
      return ink.onTouch(view, within).also { sheet.hear(within, isMark) }
    } finally {
      if (within !== event) within.recycle()
    }
  }

  companion object {
    /** How long until it looks again, in ms, and how often: 2 seconds. */
    private const val SOON = 20L
    private const val LOOKS = 100

    private const val BUTTONS =
      MotionEvent.BUTTON_STYLUS_PRIMARY or
        MotionEvent.BUTTON_STYLUS_SECONDARY or
        MotionEvent.BUTTON_SECONDARY or
        MotionEvent.BUTTON_TERTIARY
  }
}

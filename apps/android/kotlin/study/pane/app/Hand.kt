package study.pane.app

import android.annotation.SuppressLint
import android.os.Build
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

  /** A touch that waits, and whether the pen's button was held then. */
  private data class Kept(val event: MotionEvent, val isHeld: Boolean)

  /**
   * What the pen starts while a save goes on beside the screen, or an Undo waits its turn.
   *
   * It's done right after.
   */
  private val kept = ArrayDeque<Kept>()
  private var isHolding = false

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
    while (!isHolding && kept.isNotEmpty()) {
      val its = kept.removeFirst()
      touch(sheet.part(ViewerR.id.pdfContentLayout), its.event, its.isHeld)
      its.event.recycle()
    }
  }

  @SuppressLint("ClickableViewAccessibility") // it's for the pen: there's nothing to click
  override fun onTouch(view: View, event: MotionEvent): Boolean {
    val isHeld = isHeld(event)
    val isFirst = event.actionMasked == MotionEvent.ACTION_DOWN
    if (isHolding && Stylus.isPen(event) && (isFirst || kept.isNotEmpty())) {
      kept.add(Kept(MotionEvent.obtain(event), isHeld))
      return true
    }
    return touch(view, event, isHeld)
  }

  private fun touch(view: View, event: MotionEvent, isHeld: Boolean): Boolean {
    val isFirst = event.actionMasked == MotionEvent.ACTION_DOWN
    if (isFirst) begin(event, isHeld)
    if (popup.onTouch(view, event)) return true
    if (event.actionMasked == MotionEvent.ACTION_MOVE && does == Does.WRITE && isHeld) {
      turn(view, event)
      return true
    }
    when (does) {
      Does.MOVE -> move(event)
      Does.PICK -> if (desk.pens.isVisible()) desk.lasso.touch(event)
      Does.ERASE -> erase(event)
      Does.WRITE -> return write(view, event).also { if (isFirst) wrote() }
    }
    return true
  }

  private fun begin(event: MotionEvent, isHeld: Boolean) {
    val isErasing = sheet.model.drawingMode.value is AnnotationDrawingMode.EraserMode
    does =
      when {
        // Over the answers, the pen moves the page too
        !Stylus.isPen(event) || desk.isCovered() -> Does.MOVE
        isHeld -> Does.ERASE
        desk.lasso.on() -> Does.PICK
        isErasing -> Does.ERASE
        else -> Does.WRITE
      }
    if (does != Does.MOVE) sheet.stay()
    if (does == Does.ERASE || does == Does.WRITE) desk.lasso.clear()
    if (does == Does.WRITE) take(desk.pens.now())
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
    if (desk.pens.isVisible()) desk.rub.touch(event, staying)
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) isHovered = false
  }

  private fun write(view: View, event: MotionEvent): Boolean {
    val within = edge.keep(event, width)
    try {
      return ink.onTouch(view, within)
    } finally {
      if (within !== event) within.recycle()
    }
  }

  companion object {
    private const val BUTTONS =
      MotionEvent.BUTTON_STYLUS_PRIMARY or
        MotionEvent.BUTTON_STYLUS_SECONDARY or
        MotionEvent.BUTTON_SECONDARY or
        MotionEvent.BUTTON_TERTIARY
  }
}

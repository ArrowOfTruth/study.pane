package study.pane.app

import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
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

  /**
   * What the pen starts while a save goes on beside the screen, or an Undo waits its turn.
   *
   * It's done right after.
   */
  private val kept = ArrayDeque<MotionEvent>()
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
      val event = kept.removeFirst()
      onTouch(sheet.part(ViewerR.id.pdfContentLayout), event)
      event.recycle()
    }
  }

  override fun onTouch(view: View, event: MotionEvent): Boolean {
    val isFirst = event.actionMasked == MotionEvent.ACTION_DOWN
    if (isHolding && isPen(event) && (isFirst || kept.isNotEmpty())) {
      kept.add(MotionEvent.obtain(event))
      return true
    }
    if (isFirst) begin(event)
    if (popup.onTouch(view, event)) return true
    if (event.actionMasked == MotionEvent.ACTION_MOVE && does == Does.WRITE && isHeld(event)) {
      turn(view, event)
      return true
    }
    when (does) {
      Does.MOVE -> sheet.pdf?.dispatchTouchEvent(event)
      Does.PICK -> if (desk.pens.isVisible()) desk.lasso.touch(event)
      Does.ERASE -> erase(event)
      Does.WRITE -> return write(view, event)
    }
    return true
  }

  private fun begin(event: MotionEvent) {
    val isErasing = sheet.model.drawingMode.value is AnnotationDrawingMode.EraserMode
    does =
      when {
        // Over the answers, the pen moves the page too
        !isPen(event) || desk.isCovered() -> Does.MOVE
        isHeld(event) -> Does.ERASE
        desk.lasso.on() -> Does.PICK
        isErasing -> Does.ERASE
        else -> Does.WRITE
      }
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

  /** Hears that the button is pressed while writing: that stroke ends here, and stays. */
  private fun turn(view: View, event: MotionEvent) {
    val last = MotionEvent.obtain(event)
    last.action = MotionEvent.ACTION_UP
    write(view, last)
    last.recycle()
    does = Does.ERASE
    val first = MotionEvent.obtainNoHistory(event)
    first.action = MotionEvent.ACTION_DOWN
    erase(first)
    first.recycle()
  }

  private fun erase(event: MotionEvent) {
    if (desk.pens.isVisible()) desk.rub.touch(event)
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

    /** Some Samsung versions' own numbers for a stroke, while the pen's button is held. */
    private val SAMSUNG =
      mapOf(
        211 to MotionEvent.ACTION_DOWN,
        212 to MotionEvent.ACTION_UP,
        213 to MotionEvent.ACTION_MOVE,
        214 to MotionEvent.ACTION_CANCEL,
      )

    /** Says whether a touch is the pen's. */
    fun isPen(event: MotionEvent): Boolean =
      event.getToolType(0) == MotionEvent.TOOL_TYPE_STYLUS ||
        event.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER

    /**
     * Gives a touch with Samsung's own number as a plain one, which every screen understands.
     *
     * It gives nothing for any other. The plain one is to be recycled.
     */
    fun plain(event: MotionEvent): MotionEvent? {
      val action = SAMSUNG[event.actionMasked]
      if (action == null || !isPen(event)) return null
      return MotionEvent.obtain(event).also { it.action = action }
    }
  }
}

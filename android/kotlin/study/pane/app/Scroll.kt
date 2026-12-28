package study.pane.app

import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import kotlin.math.roundToInt

/**
 * The favorites' own scrolling: it goes where it's dragged, and stops when let go.
 *
 * Nothing glides on by itself.
 */
internal class Scroll(context: Context) : HorizontalScrollView(context) {
  private val density = resources.displayMetrics.density

  init {
    isHorizontalScrollBarEnabled = false
    overScrollMode = OVER_SCROLL_NEVER
    isHorizontalFadingEdgeEnabled = true // a pen fading out at the edge says there are more
    setFadingEdgeLength((22 * density).roundToInt())
  }

  /** Brings this one of them into sight. */
  fun see(pen: View) {
    val edge = horizontalFadingEdgeLength
    if (pen.left - edge < scrollX) {
      scrollTo(pen.left - edge, 0)
    } else if (pen.right + edge > scrollX + width) {
      scrollTo(pen.right + edge - width, 0)
    }
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val row = getChildAt(0) as LinearLayout
    val (pens, others) = (0 until row.childCount).map(row::getChildAt).partition { it.tag == PEN }
    val room = MeasureSpec.getSize(widthMeasureSpec) - others.sumOf { it.layoutParams.width }
    val most = (MOST * density).roundToInt()
    val isFree = MeasureSpec.getMode(widthMeasureSpec) == MeasureSpec.UNSPECIFIED
    val each =
      if (isFree || pens.isEmpty()) {
        most
      } else {
        (room / pens.size).coerceIn((LEAST * density).roundToInt(), most)
      }
    for (pen in pens) pen.layoutParams.width = each
    row.forceLayout()
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
  }

  override fun fling(velocityX: Int) = Unit

  // A mouse's wheel, without Shift
  override fun onGenericMotionEvent(event: MotionEvent): Boolean {
    if (event.actionMasked != MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(event)
    val across = event.getAxisValue(MotionEvent.AXIS_HSCROLL)
    val down = event.getAxisValue(MotionEvent.AXIS_VSCROLL)
    scrollBy(((across - down) * width / 4f).roundToInt(), 0)
    return true
  }

  companion object {
    /** What a pen in it is marked with. */
    const val PEN: String = "pen"

    /** How far it is from one pen to the next at least, in dp. */
    const val LEAST: Float = 20f

    /**
     * How far it is otherwise.
     *
     * They're 10 wide, so that's 19.5 between them (the user's choice, 2026.12.26). Where that's
     * too much for all of them to show, it's less.
     */
    const val MOST: Float = 29.5f
  }
}

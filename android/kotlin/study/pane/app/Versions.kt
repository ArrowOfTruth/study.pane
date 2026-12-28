package study.pane.app

import android.content.Context
import android.view.ViewGroup

/**
 * Two views beside each other, one above the other, or in the same place, where only one shows.
 *
 * The one that doesn't is still laid out, so it can follow.
 */
internal class Versions(context: Context) : ViewGroup(context) {
  /** How two views are laid out. */
  enum class How {
    BESIDE,
    STACKED,
    ONE,
  }

  /** How they are now. */
  var how: How = How.BESIDE
    set(value) {
      field = value
      requestLayout()
    }

  private fun gap() = if (how == How.ONE) 0 else Look.px(context, 2f)

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    val height = MeasureSpec.getSize(heightMeasureSpec)
    val wide = if (how == How.BESIDE) (width - gap()) / 2 else width
    val high = if (how == How.STACKED) (height - gap()) / 2 else height
    for (i in 0 until childCount) {
      getChildAt(i)
        .measure(
          MeasureSpec.makeMeasureSpec(wide, MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(high, MeasureSpec.EXACTLY),
        )
    }
    setMeasuredDimension(width, height)
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    for (i in 0 until childCount) {
      val view = getChildAt(i)
      val left = if (how == How.BESIDE) i * (view.measuredWidth + gap()) else 0
      val top = if (how == How.STACKED) i * (view.measuredHeight + gap()) else 0
      view.layout(left, top, left + view.measuredWidth, top + view.measuredHeight)
    }
  }
}

package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.view.ViewGroup
import android.widget.LinearLayout
import androidx.core.view.isGone
import kotlin.math.max

/**
 * Buttons side by side, and the ones there's no room for under them: with larger text, or a long
 * word.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Flow(context: Context, private val gap: Int) : ViewGroup(context) {
  /** Puts each in its place, or only says how high that is, and gives the height. */
  private fun lines(width: Int, place: Boolean): Int {
    var x = 0
    var y = 0
    var high = 0
    for (i in 0 until childCount) {
      val its = getChildAt(i)
      if (its.isGone) continue
      if (x > 0 && x + its.measuredWidth > width) {
        x = 0
        y += high
        high = 0
      }
      if (place) its.layout(x, y, x + its.measuredWidth, y + its.measuredHeight)
      x += its.measuredWidth + gap
      high = max(high, its.measuredHeight)
    }
    return y + high
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val width = MeasureSpec.getSize(widthMeasureSpec)
    measureChildren(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST), 0)
    setMeasuredDimension(width, lines(width, place = false))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    lines(r - l, place = true)
  }

  override fun generateDefaultLayoutParams(): LayoutParams =
    LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT)
}

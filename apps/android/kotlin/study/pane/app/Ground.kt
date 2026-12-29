package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout

/** What everything on the wksht screen lies on: the PDF, and what the screen says at the bottom. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Ground(context: Context) : FrameLayout(context) {
  /** Where the PDF goes. */
  val pages: FrameLayout = FrameLayout(context).apply { id = generateViewId() }

  /**
   * Has the focus, unless you type.
   *
   * Otherwise Android gives it to a button or a box.
   */
  private val quiet =
    View(context).apply {
      isFocusableInTouchMode = true
      defaultFocusHighlightEnabled = false
    }

  private val says =
    Look.text(context = context, words = "", size = 13f, color = R.color.text).apply {
      background = Look.pill(context = context, fill = Look.color(context, R.color.card), edge = 0)
      visibility = GONE
    }

  init {
    val gap = Look.px(context, 6f)
    says.setPadding(2 * gap, gap / 2, 2 * gap, gap / 2)
    addView(pages, LayoutParams(MATCH, MATCH))
    addView(quiet, LayoutParams(1, 1))
    val low = LayoutParams(WRAP, WRAP, Gravity.BOTTOM or Gravity.START)
    low.setMargins(gap, gap, gap, gap)
    addView(says, low)
  }

  /** Takes the focus from whatever has it. */
  fun rest() {
    quiet.requestFocus()
  }

  /**
   * Says something at the bottom, until there's something else to say. A screen reader breaks in
   * with what failed, and says nothing of the rest.
   */
  fun say(words: String, isFailure: Boolean = false) {
    says.accessibilityLiveRegion =
      if (isFailure) ACCESSIBILITY_LIVE_REGION_ASSERTIVE else ACCESSIBILITY_LIVE_REGION_NONE
    says.visibility = VISIBLE
    says.text = words
  }

  private companion object {
    const val MATCH = LayoutParams.MATCH_PARENT
    const val WRAP = LayoutParams.WRAP_CONTENT
  }
}

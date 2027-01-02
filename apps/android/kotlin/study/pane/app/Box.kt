package study.pane.app

import android.app.Activity
import android.app.AlertDialog
import android.graphics.Typeface
import android.view.Gravity
import android.view.View
import android.view.WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import kotlin.math.min
import kotlin.math.roundToInt

/** What the boxes for changing a pen have in common. They're part of the bar, in its colors. */
internal open class Box protected constructor(protected val activity: Activity) {
  private val density = activity.resources.displayMetrics.density

  /** Everything in it, from top to bottom. */
  protected val all: LinearLayout =
    LinearLayout(activity).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(px(22), px(18), px(22), px(12))
    }

  /** What shows the pen or the color as it is now. */
  private val looks = mutableListOf<() -> Unit>()
  private var dialog: AlertDialog? = null

  protected fun px(dp: Int): Int = (dp * density).roundToInt()

  /** Has this done each time the pen or the color changes. */
  protected fun look(how: () -> Unit) {
    looks.add(how)
  }

  /** Hears that it changed. */
  protected fun changed() {
    for (look in looks) look()
  }

  protected fun row(): LinearLayout =
    LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }

  /** Adds a part, so far under the one before it, in dp. */
  protected fun add(part: View, gap: Int, high: Int = WRAP) {
    val place = LinearLayout.LayoutParams(MATCH, high)
    place.topMargin = px(gap)
    all.addView(part, place)
  }

  /** Adds a part to a row: they share its width. */
  protected fun share(row: LinearLayout, part: View, high: Int, gap: Int = 0) {
    val place = LinearLayout.LayoutParams(0, px(high), 1f)
    place.leftMargin = px(gap)
    row.addView(part, place)
  }

  protected fun text(words: String, size: Float, color: Int): TextView =
    Look.text(context = activity, words = words, size = size, color = color)

  /** Makes a button that is only its word. */
  protected fun flat(words: String, size: Float, then: () -> Unit): TextView =
    text(words = words, size = size, color = R.color.text).apply {
      setTypeface(null, Typeface.BOLD)
      gravity = Gravity.CENTER
      accessibilityDelegate = Look.Button
      setOnClickListener { then() }
    }

  /** Adds the last line: leaving it as it was, and taking what it is now. */
  protected fun ends(yes: String, then: () -> Unit) {
    val row = row()
    share(row = row, part = flat("Cancel", 16f, ::close), high = 46)
    val line = View(activity)
    line.setBackgroundColor(Look.color(activity, R.color.line))
    row.addView(line, LinearLayout.LayoutParams(px(1), px(18)))
    val done =
      flat(yes, 16f) {
        close()
        then()
      }
    share(row = row, part = done, high = 46)
    add(row, gap = 12)
  }

  protected fun close() {
    dialog?.dismiss()
  }

  /** Shows it. */
  protected fun open() {
    changed()
    val scroll = ScrollView(activity)
    scroll.overScrollMode = View.OVER_SCROLL_NEVER
    scroll.addView(all, LinearLayout.LayoutParams(MATCH, WRAP))
    val its = AlertDialog.Builder(activity).setView(scroll).create()
    dialog = its
    Opener.still(its)
    // Android doesn't ask a box without a place to type about the keyboard. So the one you typed in
    // over it could close, and the keyboard stay (2027.01.02)
    its.window?.clearFlags(FLAG_ALT_FOCUSABLE_IM)
    val room = activity.resources.displayMetrics.widthPixels - px(16)
    its.window?.setLayout(min(px(400), room), WRAP)
  }

  protected companion object {
    const val MATCH: Int = LinearLayout.LayoutParams.MATCH_PARENT
    const val WRAP: Int = LinearLayout.LayoutParams.WRAP_CONTENT
  }
}

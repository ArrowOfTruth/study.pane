package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.widget.FrameLayout
import android.widget.LinearLayout

/**
 * What you type in a class, beside what you write.
 *
 * It's the pane's own page for it (apps/shared/page/editor.js), with only its tools. `of` is the
 * course and the class: "kite.101|lec/2027-01-19".
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Typed(activity: Activity, of: String, home: Room) :
  Beside(activity, home, "typed notes", 1, Dock.RIGHT, 0.4f) {
  private val page = OwnPage(activity, Yours(activity), "typed.html#${Uri.encode(of)}")
  private var isClosed = false

  init {
    val title = Look.title(activity, "Typed")
    val head = row()
    head.addView(title, LinearLayout.LayoutParams(0, MATCH, 1f))
    places(head, title)
    page.setBackgroundColor(Look.color(activity, R.color.card))
    val all = Look.column(activity)
    all.addView(head, LinearLayout.LayoutParams(MATCH, px(ROW)))
    all.addView(page, LinearLayout.LayoutParams(MATCH, 0, 1f))
    addView(all, FrameLayout.LayoutParams(MATCH, MATCH))
    grips()
  }

  override fun shape(): Float = 0.8f

  override fun turns(): Boolean = false

  override fun pause() {
    page.run(LEAVING)
  }

  override fun close() {
    if (isClosed) return
    isClosed = true
    page.run(LEAVING, page::close)
  }

  private companion object {
    const val LEAVING = "window.leaving && leaving()"
    const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT
  }
}

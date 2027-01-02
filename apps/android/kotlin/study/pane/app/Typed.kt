package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.webkit.JavascriptInterface
import android.widget.FrameLayout
import android.widget.LinearLayout
import java.util.concurrent.ConcurrentHashMap

/**
 * What you type in a class, beside what you write.
 *
 * It's the pane's own page for it (apps/shared/page/editor.ts), with only its tools. `of` is the
 * course and the class: "kite.101|lec/2027-01-19".
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Typed(activity: Activity, of: String, home: Room) :
  Beside(activity, home, "typed notes", 1, Dock.RIGHT, 0.4f) {
  private val page = OwnPage(activity, Page(activity), "typed.html#${Uri.encode(of)}")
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
    open.add(this)
  }

  override fun shape(): Float = 0.8f

  override fun turns(): Boolean = false

  override fun pause() {
    page.run(LEAVING)
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!isClosed) page.run(front(hasWindowFocus))
  }

  override fun close() {
    if (isClosed) return
    isClosed = true
    open.remove(this)
    page.run(LEAVING, page::close)
  }

  /** What the page can ask for. The same note can be open in another place: it shows it too. */
  private inner class Page(activity: Activity) : Yours(activity) {
    @JavascriptInterface
    override fun keep(course: String, text: String): Boolean {
      val isKept = super.keep(course, text)
      if (isKept) {
        MainActivity.typedOn()
        typedOn(but = this@Typed)
      }
      return isKept
    }
  }

  companion object {
    private const val LEAVING = "window.leaving && leaving()"
    private const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT

    /** What a page does when a note was typed on in another place. */
    const val TYPED_ON: String = "window.typed && typed()"

    /** Every one there is: two can be beside each other, on Android's split screen. */
    private val open = ConcurrentHashMap.newKeySet<Typed>()

    /**
     * Tells a page whether what you type goes to its window. Beside another one on Android's split
     * screen, it still says that it has the focus (apps/shared/page/editor.ts).
     */
    fun front(isIt: Boolean): String = "dispatchEvent(new CustomEvent('front', {detail: $isIt}))"

    /** Has each show a note that was typed on in another place. */
    fun typedOn(but: Typed? = null) {
      for (its in open) if (its != but) its.post { its.page.run(TYPED_ON) }
    }
  }
}

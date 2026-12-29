package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.webkit.JavascriptInterface
import android.widget.FrameLayout
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * The calendar's colors in Settings.
 *
 * It's the pane's own page for them (apps/shared/page/colors.ts), as tall as what's in it, so
 * Settings scrolls as one.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Colors(private val activity: Activity) : FrameLayout(activity) {
  private val page = OwnPage(activity, Page(activity), "colors.html")
  private val room: SharedPreferences =
    activity.getSharedPreferences("colors", Context.MODE_PRIVATE)
  private var isClosed = false

  /**
   * The name of how tall it was the last time, for each width of the screen.
   *
   * It has that room from the start, so what's under it in Settings doesn't jump away once it's
   * drawn.
   */
  private val wide: String
    get() = "tall.${activity.resources.configuration.screenWidthDp}"

  init {
    minimumHeight = room.getInt(wide, 0)
    addView(page, LayoutParams(LayoutParams.MATCH_PARENT, 1))
  }

  /** Shows what's newest, when that changed. */
  fun again() {
    page.run("window.again && again()")
  }

  /** Puts it away. */
  fun close() {
    isClosed = true
    page.close()
  }

  /** Makes room for the page: `high` is in its own pixels. */
  private fun fit(high: Int) {
    if (isClosed) return
    val pixels = max(1, (high * resources.displayMetrics.density).roundToInt())
    if (high > FRAME) {
      minimumHeight = 0
      if (room.getInt(wide, 0) != pixels) {
        room.edit {
          putInt(wide, pixels)
        }
      }
    }
    if (page.layoutParams.height != pixels) {
      page.layoutParams.height = pixels
      page.requestLayout()
    }
  }

  private inner class Page(activity: Activity) : Yours(activity) {
    private fun list(): File? = Store.file(activity, Store.SNAPSHOT)

    /** Gives the list from the computer, which has the courses. */
    @JavascriptInterface
    fun snapshot(): String =
      try {
        list()?.let(Store::text).orEmpty()
      } catch (_: IOException) {
        ""
      }

    /** Gives something that changes when that does. */
    @JavascriptInterface
    fun stamp(): String = list()?.let { "${it.lastModified()},${it.length()}" } ?: "none"

    /** Hears how tall the page is. */
    @JavascriptInterface
    fun tall(high: Int) {
      activity.runOnUiThread { fit(high) }
    }
  }

  private companion object {
    /** Less than this is only the page's frame, before what's in it. */
    const val FRAME = 100
  }
}

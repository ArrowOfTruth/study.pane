package study.pane.app

import android.app.Activity
import android.webkit.JavascriptInterface
import java.io.IOException

/**
 * What a small page of the pane's own, inside one of the app's screens, can ask for.
 *
 * It's what's yours, from every device, and to keep it (android/page/kept.js).
 */
internal open class Yours(@JvmField protected val activity: Activity) {
  /** Gives one kind of what's yours in a course, from every device. */
  @JavascriptInterface
  fun files(course: String, ext: String): String = Store.files(activity, course, ext)

  /** Gives something that changes when any of those does. */
  @JavascriptInterface fun stampOf(ext: String): String = Store.stampOf(activity, ext)

  /** Gives this device's name. */
  @JavascriptInterface fun name(): String = Store.device()

  /** Gives this device's own progress in a course, or nothing when it can't be read. */
  @JavascriptInterface
  fun mine(course: String): String? =
    try {
      Store.mine(activity, course)
    } catch (_: IOException) {
      null
    }

  /** Keeps this device's own progress, and says whether that worked. */
  @JavascriptInterface
  open fun keep(course: String, text: String): Boolean =
    try {
      Store.keep(activity, course, text)
      true
    } catch (_: IOException) {
      false
    }

  /** Sends it to OneDrive. */
  @JavascriptInterface
  fun send(course: String) {
    Sync.changed(activity, "${Store.MINE}${Store.device()}/$course.json")
  }

  /** Says something at the bottom of the screen. */
  @JavascriptInterface
  fun say(text: String) {
    Opener.say(activity, text)
  }
}

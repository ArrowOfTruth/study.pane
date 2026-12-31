package study.pane.app

import android.app.Activity
import android.content.Context
import android.webkit.JavascriptInterface
import androidx.core.content.edit
import java.io.IOException

/**
 * What a small page of the pane's own, inside one of the app's screens, can ask for.
 *
 * It's what's yours, from every device, and to keep it (apps/android/page/kept.ts).
 */
internal open class Yours(protected val activity: Activity) {
  /** What couldn't be written, for every page of the app's. */
  private val waiting
    get() = activity.getSharedPreferences("held", Context.MODE_PRIVATE)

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

  /** Says whether that's because it's damaged: then OneDrive's comes in its place (Pass). */
  @JavascriptInterface fun isDamaged(course: String): Boolean = Store.isDamaged(activity, course)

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

  /** Gives what of a kind couldn't be written yet, or nothing. */
  @JavascriptInterface fun held(kind: String): String = waiting.text(kind)

  /**
   * Has it wait until it can be: in the app and not in a page, so closing one drops nothing, and
   * it's still there when the app starts again.
   *
   * It can be a while: what's marked while your own progress is damaged waits until OneDrive's is
   * here (Pass).
   */
  @JavascriptInterface
  fun hold(kind: String, changes: String) {
    waiting.edit(commit = true) {
      if (changes.isEmpty()) remove(kind) else putString(kind, changes)
    }
  }
}

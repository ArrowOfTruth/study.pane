package study.pane.app

import android.app.Activity
import android.content.Context
import android.webkit.JavascriptInterface
import java.io.File
import java.io.IOException

/**
 * What a small page of the pane's own, inside one of the app's screens, can ask for.
 *
 * It's what's yours, from every device, and to keep it (apps/android/page/kept.ts).
 */
internal open class Yours(protected val activity: Activity) {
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

  /** Gives what of a kind couldn't be written yet, or nothing. */
  @JavascriptInterface fun held(kind: String): String = waits(activity).held(kind)

  /**
   * Has it wait until it can be: in the app and not in a page, and on the disk (Waits). So neither
   * closing a page nor the end of the app drops anything.
   */
  @JavascriptInterface
  fun hold(kind: String, changes: String) {
    waits(activity).hold(kind, changes)
  }

  private companion object {
    private var its: Waits? = null

    /** What couldn't be written, for every page of the app's. */
    @Synchronized
    fun waits(context: Context): Waits =
      its ?: Waits(File(context.filesDir, "waits"), OnDisk).also { its = it }
  }

  private object OnDisk : Waits.Disk {
    override fun settle(file: File) = Store.settle(file)

    override fun settleNames(folder: File) = Store.settleNames(folder)
  }
}

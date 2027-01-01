package study.pane.app

import android.R.id.message
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.TextView
import java.io.File

/**
 * More than one wksht changed in two places: the app asks about them one after the other.
 *
 * The next question opens only once the one before is closed, in whatever way. It's never over
 * another one, and none is left out. The one about a newer version of the app is in the same line.
 */
internal class Asking(private val on: Inside) {
  private val context = on.targetContext
  private var screen = on.open(MainActivity::class)

  /** How often there were new questions: then each is about other versions than before. */
  private var times = 0

  /** The app's file for a newer version of itself. */
  private val update = File(context.filesDir, Update.OURS)

  /** Does all of it. */
  fun run() {
    try {
      closed()
      again()
      answered()
      gone()
      settled()
      compared()
      away()
      turned()
      anew()
      updated()
      installed()
    } finally {
      update.delete()
      Asks.take(context, emptyMap())
      turn(isOn = false)
    }
    on.close(screen)
  }

  /** Has these wait for your choice. there: OneDrive's version, or nothing when it's gone. */
  private fun wait(vararg paths: String, there: String = "b") {
    times++
    Asks.take(context, paths.associateWith { Asks.question(here = "a$times", there = there) })
  }

  /** Asks this of the app, as its page does. */
  private fun ask(what: String, vararg with: Any?) {
    Class.forName("study.pane.app.MainActivity\$Bridge")
      .declaredConstructors
      .first()
      .apply { isAccessible = true }
      .newInstance(screen)
      .let { Its(it).call(what, *with) }
    on.waitForIdleSync()
  }

  private fun choose(isAgain: Boolean) {
    ask("choose", isAgain)
  }

  /** The page hears from the sync, more than once. */
  private fun hears() {
    repeat(MANY) {
      ask("offer")
      choose(isAgain = false)
    }
  }

  /** Gives what each open question is about, the one on top first. */
  private fun open(): List<String> = on.main(::shown)

  /** Gives the same, on the main thread. */
  private fun shown(): List<String> =
    on
      .windows()
      .mapNotNull { it.findViewById<TextView>(message)?.takeIf(View::isShown) }
      .map { it.text.lineSequence().first() }

  /** Checks that only this one is open, or none, and that hearing from the sync changes nothing. */
  private fun only(path: String?) {
    val name = listOfNotNull(path?.substringAfterLast('/'))
    runCatching { on.wait("only $name is open") { shown() == name } }
      .onFailure {
        throw IllegalStateException("never only $name, but these are open: ${open()}", it)
      }
    for (after in listOf("closing the one before", "the sync")) {
      val its = open()
      check(its == name) { "after $after these are open, and not only $name: $its" }
      hears()
    }
  }

  private fun picked(path: String) = Asks.all(context).optJSONObject(path)?.optString("pick")

  /** Later, Back, and a tap beside it. */
  private fun closed() {
    wait(FIRST, SECOND, THIRD)
    hears()
    only(FIRST)
    on.press(LATER)
    only(SECOND)
    back()
    only(THIRD)
    on.main {
      val window = on.windows().first { on.find(it, LATER) != null }
      for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
        window.dispatchTouchEvent(Inside.touch(action, x = BESIDE, y = BESIDE))
      }
    }
    only(null)
  }

  /**
   * Presses Back, once the question has the keys.
   *
   * It can be seen a moment before that. When one closes and the next opens, the screen under them
   * has the keys in between, and a Back from then is called off: nothing closes.
   */
  private fun back() {
    on.wait("the question has the keys") {
      on.windows().any { it.hasWindowFocus() && on.find(it, LATER) != null }
    }
    on.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
  }

  /** The button asks about all of them once more. */
  private fun again() {
    choose(isAgain = true)
    for (path in listOf(FIRST, SECOND, THIRD)) {
      only(path)
      on.press(LATER)
    }
    only(null)
  }

  /** Each answer is for the wksht it was asked about. */
  private fun answered() {
    wait(FIRST, SECOND)
    hears()
    only(FIRST)
    on.press(BOTH)
    only(SECOND)
    check(picked(FIRST) == "both" && picked(SECOND) == "") { OTHER }
    on.press(BOTH)
    only(null)
    check(picked(SECOND) == "both") { "it doesn't count" }
  }

  /** One that's gone from OneDrive, and a second tap that was meant for the one before. */
  private fun gone() {
    wait(FIRST, SECOND, there = "")
    hears()
    only(FIRST)
    val before = SystemClock.uptimeMillis()
    on.press(DELETE)
    only(SECOND)
    check(picked(FIRST) == "theirs")
    tap(DELETE, at = before)
    only(SECOND)
    check(picked(SECOND) == "") { "the second tap counts for one you haven't read about" }
    tap(DELETE, at = SystemClock.uptimeMillis() + LONG)
    only(null)
    check(picked(SECOND) == "theirs")
  }

  /** Puts a finger on a button at this time, and lifts it. */
  private fun tap(name: String, at: Long) {
    on.main {
      val button = checkNotNull(on.windows().firstNotNullOfOrNull { on.find(it, name) })
      for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
        val touch = MotionEvent.obtain(at, at, action, 5f, 5f, 0)
        button.dispatchTouchEvent(touch)
        touch.recycle()
      }
    }
    on.waitForIdleSync()
  }

  /** Two were settled on another device while the first question is open. */
  private fun settled() {
    wait(FIRST, SECOND, THIRD)
    hears()
    only(FIRST)
    Asks.settled(context, FIRST)
    Asks.settled(context, SECOND)
    only(FIRST) // it never goes away under your finger
    on.press(BOTH)
    only(THIRD)
    check(picked(FIRST) == null && picked(THIRD) == "") { OTHER }
    on.press(LATER)
    only(null)
  }

  /** The next one comes when you're back from comparing. */
  private fun compared() {
    wait(FIRST, SECOND)
    hears()
    only(FIRST)
    on.close(on.opens(CompareActivity::class) { on.press("Compare") })
    only(SECOND)
    on.press(LATER)
    only(null)
  }

  /** With another screen in front it asks nothing, and then it does. */
  private fun away() {
    val settings = settings()
    on.wait("in the background") { !screen.on() }
    wait(FIRST, SECOND)
    only(null)
    on.close(settings)
    only(FIRST)
    on.close(settings())
    on.wait("in front again") { screen.on() }
    only(FIRST)
    on.press(LATER)
    only(SECOND)
    on.press(LATER)
    only(null)
  }

  /** Opens Settings over the main screen. */
  private fun settings() = on.opens(DriveActivity::class) { choose("settings") }

  private fun choose(what: String) {
    on.main { Its(screen).call(what) }
  }

  private fun turn(isOn: Boolean) {
    on.asks("shell wm user-rotation lock ${if (isOn) 1 else 0}")
  }

  /** Turning the tablet changes nothing of it. */
  private fun turned() {
    val isHigh = { screen.resources.configuration.run { screenHeightDp > screenWidthDp } }
    val isHighFirst = on.main(isHigh)
    wait(FIRST, SECOND)
    hears()
    only(FIRST)
    turn(isOn = true)
    on.wait("it's turned") { isHigh() != isHighFirst }
    only(FIRST)
    on.press(LATER)
    only(SECOND)
    turn(isOn = false)
    on.wait("it's turned back") { isHigh() == isHighFirst }
    only(SECOND)
    on.press(LATER)
    only(null)
  }

  /** Android closes the screen and opens it again: it asks about each that's still open. */
  private fun anew() {
    wait(FIRST, SECOND)
    hears()
    only(FIRST)
    screen = on.opens(MainActivity::class) { on.main(screen::recreate) }
    only(FIRST)
    on.press(LATER)
    only(SECOND)
    on.press(LATER)
    only(null)
  }

  /** A newer version of the app is here. It gives how the question about it begins. */
  private fun newer(): String {
    times++
    update.parentFile?.mkdirs()
    update.writeText("version $times")
    val its =
      context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_META_DATA)
    its.longVersionCode += times
    its.versionName = "next.$times"
    // as if it had been read from that file
    Its(Update).set("its", to = its)
    Its(Update).set("of", to = "${update.lastModified()},${update.length()}")
    return "A newer version is here: next.$times"
  }

  /** The one about a newer version is never over one about a wksht, nor under it. */
  private fun updated() {
    wait(FIRST, SECOND)
    var version = newer()
    hears()
    only(version)
    val before = SystemClock.uptimeMillis()
    on.press(LATER)
    only(FIRST)
    version = newer() // it comes while you're asked about a wksht
    hears()
    only(FIRST)
    on.press(BOTH)
    only(SECOND)
    check(picked(FIRST) == "both" && picked(SECOND) == "") { OTHER }
    on.press(LATER)
    only(version)
    tap(LATER, at = before)
    only(version)
    tap(LATER, at = SystemClock.uptimeMillis() + LONG)
    only(null)
  }

  /** Until you're back from Android's own installer it asks nothing, and then it does. */
  private fun installed() {
    val version = newer()
    hears()
    only(version)
    wait(FIRST, SECOND)
    hears()
    only(version)
    // the installer itself doesn't open: Android's screens come and go in their own time
    val its = IntentFilter(Intent.ACTION_VIEW, Store.type(Update.OURS))
    val installer = on.addMonitor(its, null, true)
    on.press("Install")
    only(null)
    on.removeMonitor(installer)
    check(installer.hits == 1) { "the installer was asked for ${installer.hits} times" }
    on.close(settings())
    only(FIRST)
    on.press(LATER)
    only(SECOND)
    on.press(LATER)
    only(null)
    gone(newer())
  }

  /** Its file went away while it asks, so no installer opens: the Choose button still asks. */
  private fun gone(version: String) {
    hears()
    only(version)
    check(update.delete())
    on.press("Install")
    only(null)
    choose(isAgain = true)
    only(FIRST)
    on.press(LATER)
    only(SECOND)
    on.press(LATER)
    only(null)
  }

  private companion object {
    const val LATER = "Later"
    const val BOTH = "Keep both"
    const val DELETE = "Delete it here"
    const val OTHER = "it counts for the other one"
    const val FIRST = Inside.WKSHT
    val SECOND = Inside.WKSHT.replace(oldValue = "part.01", newValue = "part.02")
    val THIRD = Inside.WKSHT.replace(oldValue = "part.01", newValue = "part.03")

    /** How often the page hears from the sync: at least once for each question. */
    const val MANY = 3

    /** Where a tap is beside the question, in pixels from its corner. */
    const val BESIDE = -200f

    /** Longer after a question opened than any second tap comes, in ms. */
    const val LONG = 5000L
  }
}

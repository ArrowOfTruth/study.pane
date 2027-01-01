package study.pane.app

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Rect
import android.util.Log
import android.view.MotionEvent
import android.webkit.WebView
import java.io.File

/**
 * Screens beside the main one that close or open too soon for Android.
 *
 * Android puts such a screen outside the whole one first, and gives both their half a moment later.
 * Closed in between, it left that half empty, with Android's home screen in it. And one that opened
 * before the main one had the whole screen again was nowhere to be seen.
 */
internal class Halves(private val on: Inside) {
  private val host = on.open(MainActivity::class)
  private val whole = host.windowManager.maximumWindowMetrics.bounds

  /** Closes and opens them too soon. */
  fun run() {
    on.wait("the main one in front", host::on)
    Inside.pdf(File(Store.here(on.targetContext), BOOK), Color.RED, Color.BLUE)
    gone(early({ show(CALENDAR) }) { PartActivity.shut(CALENDAR) })
    gone(early({ show(CALENDAR) }) { (it as PartActivity).left("null") }) // as its own page does
    next()
    books()
    on.close(host)
  }

  /** The same when Android doesn't say that it's done. */
  fun untold() {
    on.wait("the main one in front", host::on)
    older()
    never()
    on.close(host)
  }

  private fun bounds(of: Activity) = of.windowManager.currentWindowMetrics.bounds

  /** Says whether Android still has it outside the screen. */
  private fun isOut(its: Activity) = !Rect.intersects(whole, bounds(its))

  private fun show(id: String): PartActivity =
    on.opens(PartActivity::class) {
      on.main { PartActivity.show(activity = host, id = id, at = "null") }
    }

  private fun book(): ReadActivity {
    val more = Intent().putExtra("apart", true)
    return on.opens(ReadActivity::class) { on.main { Opener.open(host, BOOK, more) } }
  }

  /** Waits until both have their half. */
  private fun beside(its: Activity) {
    on.wait("both have their half") { isBeside(its) }
  }

  private fun isBeside(its: Activity) = !isOut(its) && bounds(host).width() < whole.width()

  /** Waits until it's gone, and says whether it had its half by then. */
  private fun gone(its: Activity) {
    on.wait("it's gone", its::isDestroyed)
    check(!on.main { isOut(its) }) { "it closed before it had its half" }
    on.wait("the main one has the whole screen") {
      !host.isInMultiWindowMode && bounds(host) == whole && host.on()
    }
  }

  /**
   * Opens one, and closes it while Android has it outside the screen.
   *
   * That lasts only a moment. When the main thread is busy for longer, it can be over before the
   * app itself hears of it: then there was nothing to close too soon, and it's opened once more.
   */
  private fun <T : Activity> early(opens: () -> T, closes: (Activity) -> Unit): T {
    repeat(OPENED) {
      var isClosed = false
      on.placed = { its ->
        if (!isClosed && its !== host && isOut(its)) {
          isClosed = true
          closes(its)
        }
      }
      val its = opens()
      on.wait("it's outside the screen, or both have their half") { isClosed || isBeside(its) }
      on.placed = {}
      if (isClosed) return its
      Log.i("pane", "the app never heard that it was outside the screen")
      on.main { closes(its) }
      gone(its)
    }
    error("$OPENED times, the app never heard that it was outside the screen")
  }

  /** Opens the next part right after the one before has closed. */
  private fun next() {
    val first = show(CALENDAR)
    beside(first)
    on.main { PartActivity.shut(CALENDAR) }
    on.wait("it closes", first::isFinishing)
    val second = show(CARDS)
    check(first.isDestroyed) { "the next one opened before the one before was gone" }
    beside(second)
    on.main { PartActivity.shut(CARDS) }
    gone(second)
  }

  /** The same with a book beside it: closed early, and another one right after. */
  private fun books() {
    val first = early(::book, Activity::finish)
    on.wait("the book closes", first::isFinishing)
    val second = book()
    check(first.isDestroyed) { "the next book opened before the one before was gone" }
    check(!on.main { isOut(first) }) { "the book closed before it had its half" }
    beside(second)
    on.main(second::finish)
    gone(second)
  }

  /** Has Android say in another way when it's done with a size, and then in its own again. */
  private fun telling(how: (Activity, () -> Unit) -> Unit, does: () -> Unit) {
    val own = Half.tells
    on.main { Half.tells = how }
    does()
    on.main { Half.tells = own }
  }

  /** Before Android 13, only the sizes say something: it closes once it has its half. */
  private fun older() {
    telling({ _, then -> then() }) {
      val its = early({ show(CALENDAR) }) { PartActivity.shut(CALENDAR) }
      on.wait("it's gone from an older one", its::isDestroyed)
      check(!on.main { isOut(its) }) { "it closed before it had its half" }
    }
    again()
  }

  /** Waits until the page of a screen has heard a finger. */
  private fun hears(its: MainActivity) {
    val page = Its(its).get<WebView>("web")
    var said = ""
    val ask = { what: String -> page.evaluateJavascript(what) { said = it } }
    on.main { ask("heard = 0; addEventListener('pointerdown', () => heard++, true); 'ready'") }
    on.wait("its page listens") { said == "\"ready\"" }
    on.main {
      for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_CANCEL)) {
        page.dispatchTouchEvent(Inside.touch(action, x = page.width / 2f, y = page.height / 2f))
      }
    }
    on.wait("its page hears the finger") {
      ask("heard")
      said == "1"
    }
  }

  /**
   * When Android never says it, it closes in the end all the same, and the next one opens.
   *
   * Until then both can be used, and closing it again does nothing more.
   */
  private fun never() {
    telling({ _, _ -> }) {
      val first = show(CALENDAR)
      beside(first)
      on.wait("its page is there") { Its(first).find("hasBegun") == true }
      repeat(3) { on.main { PartActivity.shut(CALENDAR) } }
      for (its in listOf(first, host)) hears(its)
      check(!first.isFinishing) { "it doesn't wait for Android" }
      on.wait("it closes in the end", first::isFinishing)
      check(!host.isFinishing) { "the main one closes too" }
      val second = show(CARDS)
      check(first.isDestroyed) { "the next one didn't wait" }
      on.main { PartActivity.shut(CARDS) }
      on.asks("shell input keyevent KEYCODE_HOME")
      on.wait("that one closes once you leave the app", second::isDestroyed)
    }
  }

  /** Leaves the app and comes back: Android then has it on the whole screen, whatever it was. */
  private fun again() {
    on.asks("shell input keyevent KEYCODE_HOME")
    on.wait("out of the app") { !host.on() }
    on.asks("shell am start -W -n study.pane.app/.MainActivity")
    on.wait("the whole screen again") { host.on() && bounds(host) == whole }
  }

  private companion object {
    const val BOOK = "test.999/source/reading/test/chapters/halves.book.pdf"
    const val CALENDAR = "calendar"
    const val CARDS = "cards"

    /** How often one is opened at most until the app hears that it's outside the screen. */
    const val OPENED = 10
  }
}

package study.pane.app

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.view.MotionEvent
import java.io.File

/**
 * Choosing between two versions of a wksht, and putting an old one back.
 *
 * In a wide window, a narrow one, and a phone's, and also when it's too late to choose.
 */
internal class Choosing(private val on: Inside) {
  private val context = on.targetContext
  private val here = File(Store.here(context), Inside.WKSHT)

  /** Does all of it. */
  fun run() {
    val none = on.open(CompareActivity::class)
    on.wait("nothing to choose, no screen", none::isDestroyed)
    same()
    differs()
    late()
    val map = File(Store.here(context), MAP)
    map.writeText("<header>Map</header>")
    val host = on.open(MapActivity::class) { putExtra("path", MAP) }
    asks(host)
    Kept.put(context = context, path = Inside.WKSHT, from = here, theirs = false)
    puts(host)
    opens(host)
    on.close(host)
  }

  /** What's asked: what's in OneDrive, the button you press, and the answer that's kept. */
  private data class Question(val there: String, val press: String, val which: String)

  private fun compare(): CompareActivity {
    val old = Kept.all(context).first().file.name
    return on.open(CompareActivity::class) {
      putExtra("path", Inside.WKSHT).putExtra("kept", old)
    }
  }

  private fun turn(screen: CompareActivity, wide: Int, high: Int) {
    val window = Configuration(screen.resources.configuration)
    window.screenWidthDp = wide
    window.screenHeightDp = high
    on.main { screen.onConfigurationChanged(window) }
    on.waitForIdleSync()
  }

  /** Two that look the same, in each kind of window. */
  private fun same() {
    Kept.put(context = context, path = Inside.WKSHT, from = here, theirs = false)
    val screen = compare()
    on.wait("both compared") { on.find(screen.window.decorView, "No page looks different") != null }
    on.main { Its(screen).call("step", 1) }
    turn(screen, wide = 700, high = 900)
    for ((x, y) in listOf(50f to 50f, 400f to 900f, 400f to 1500f)) {
      on.main {
        screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_DOWN, x = x, y = y))
      }
      on.main { screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_CANCEL)) }
    }
    turn(screen, wide = 400, high = 800)
    on.press("Replaced")
    on.press("This device's")
    on.main { screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_CANCEL)) }
    turn(screen, wide = 1200, high = 800)
    on.close(screen)
    on.main { Its(screen).call("open", here, here) }
  }

  /** Pages of another color, of another size, and one more. */
  private fun differs() {
    Inside.pdf(here, Color.RED, Color.WHITE, Color.WHITE)
    Kept.dir(context).deleteRecursively()
    Kept.put(context = context, path = Inside.WKSHT, from = here, theirs = true)
    val was = here.readBytes()
    Inside.pdf(here, Color.BLUE, Color.WHITE, Color.WHITE, Color.WHITE)
    val screen = compare()
    val says = { words: String ->
      on.wait(words) { on.find(screen.window.decorView, words) != null }
    }
    says("Page 1 differs (1 of 2)")
    on.press("Next")
    says("Page 4 differs (2 of 2)")
    on.press("Next")
    on.press("Previous")
    says("Page 1 differs (1 of 2)")
    on.main { Its(screen).call("pick", BOTH) } // there's nothing asked
    on.press("Put it back")
    on.wait("it's closed", screen::isDestroyed)
    check(here.readBytes().contentEquals(was)) { "it wasn't put back" }
  }

  private fun ask(there: String = "b", since: Long = 0) {
    val its = Asks.question(here = "a", there = there).put(MINE, since).put(THEIRS, since)
    Asks.take(context, emptyMap())
    Asks.take(context, mapOf(Inside.WKSHT to its))
  }

  private fun picked(): String =
    Asks.all(context).optJSONObject(Inside.WKSHT)?.optString("pick").orEmpty()

  /** OneDrive's can't be had, or it changed again before you chose. */
  private fun late() {
    for (which in listOf(BOTH, MINE, "")) {
      ask(since = 1)
      val screen = on.open(CompareActivity::class) { putExtra("path", Inside.WKSHT) }
      if (which.isEmpty()) {
        ask(there = "c")
        on.main { Its(screen).call("pick", THEIRS) }
      } else {
        on.main { Its(screen).call("pick", which) }
      }
      on.wait("it's closed", screen::isDestroyed)
      check(picked() == which) { "it kept ${picked()}, and not $which" }
    }
  }

  /** The question itself, and one that's answered already. */
  private fun asks(host: Activity) {
    val choose = { on.main { Opener.choose(host, Inside.WKSHT) } }
    for ((there, press, which) in
      listOf(
        Question(there = "", press = KEEP, which = MINE),
        Question(there = "", press = "Delete it here", which = THEIRS),
        Question(there = "b", press = "Keep both", which = BOTH),
        Question(there = "b", press = LATER, which = ""),
      )) {
      ask(there, since = if (which == BOTH) 1 else 0)
      choose()
      on.press(press)
      on.wait("its answer") { picked() == which }
    }
    ask()
    Asks.answer(context = context, path = Inside.WKSHT, pick = MINE, here = "a", there = "b")
    choose()
    Asks.take(context, emptyMap())
    choose()
    check(!on.has(LATER) && !on.has(KEEP))
  }

  /** One that was replaced goes back, or can't. */
  private fun puts(host: Activity) {
    val one = Kept.all(context).first()
    on.main { Opener.kept(host, one) }
    on.press("Cancel")
    here.delete()
    on.main { Opener.kept(host, one.copy(isTheirs = !one.isTheirs)) }
    on.close(on.opens(ReadActivity::class) { on.press("Look at it") })
    on.main { Opener.kept(host, one) }
    on.press("Put it back")
    on.wait("it's there again", here::isFile)
    on.main { Opener.back(host, one.copy(file = File(context.cacheDir, "gone"))) }
    val wksht = on.open(WkshtActivity::class) { putExtra("path", Inside.WKSHT) }
    on.main { Opener.back(wksht, one) }
    on.wait("the wksht opened") { wksht.desk?.run { sheet.isReady } == true }
    on.close(wksht)
  }

  /** What can't be opened: it says so, and nothing happens. */
  private fun opens(host: Activity) {
    val gone = Inside.WKSHT.replace(oldValue = "part.01", newValue = "part.09")
    val odd = File(Store.here(context), "test.999/odd.zzz").apply { writeText("odd") }
    val more = Follow.Vid(key = "x|vid:y", path = gone, page = 0, isDone = false)
    on.main {
      Opener.open(host, gone)
      Opener.open(host, "test.999/${odd.name}")
      Opener.web(host, "javascript:1")
      Opener.beside(host, "x|vid:y", page = 1)
      Opener.wksht(
        activity = host,
        path = gone,
        key = null,
        done = false,
        vid = false,
        more = host.intent,
      )
      check(!Opener.follow(host, null) && !Opener.follow(host, more))
      Follow.acted = more.key
      check(!Opener.follow(host, more))
      Follow.acted = null
      Follow.want(host, on = false)
      check(!Opener.follow(host, more.copy(path = Inside.WKSHT)))
      Follow.want(host, on = true)
      check(!Opener.follow(host, more.copy(path = "test.999/${odd.name}")))
      Opener.old(host)
    }
    on.press("OK")
    trial(host)
    on.close(on.opens(WkshtActivity::class) { on.main { Opener.open(host, Inside.WKSHT) } })
  }

  /** Trying the pen, with no wksht to copy, or no room for the copy. */
  private fun trial(host: Activity) {
    val courses = Store.here(context)
    val aside = File(context.filesDir, "aside")
    check(courses.renameTo(aside))
    on.main { Opener.penTest(host) }
    check(aside.renameTo(courses.apply { deleteRecursively() }))
    val folder = File(context.filesDir, "pen.test").apply { deleteRecursively() }
    folder.writeText("in the way")
    on.main { Opener.penTest(host) }
    check(folder.delete())
  }

  private companion object {
    const val BOTH = "both"
    const val KEEP = "Keep it"
    const val LATER = "Later"
    const val MAP = "test.999/test.999.course.map.html"
    const val MINE = "mine"
    const val THEIRS = "theirs"
  }
}

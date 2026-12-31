package study.pane.app

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Rect
import android.graphics.RectF
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import java.io.File
import kotlin.math.abs

/**
 * What the pen writes while one half of the screen closes: every stroke is in the file, whole.
 *
 * The wksht can be on the half that stays, or class notes on the one that closes, over the part
 * they were opened from. The pen's touches go through Android, as real ones do.
 */
internal class Parted(private val on: Inside) {
  private val host = on.open(MainActivity::class)
  private val whole = host.windowManager.maximumWindowMetrics.bounds

  /** When the pen comes down: before Close is pressed, or after it. Or it's lifted just then. */
  private enum class Pen {
    DOWN_BEFORE,
    DOWN_AFTER,
    LIFTED,
  }

  /** With a wksht on the half that stays, and a part or a book on the one that closes. */
  fun stays() {
    inFront()
    Inside.pdf(File(Store.here(on.targetContext), BOOK), Color.RED, Color.BLUE)
    for (isBook in listOf(false, true)) for (pen in Pen.entries) stays(isBook, pen)
    on.close(host)
  }

  /** With a wksht that's put away under the pen: the stroke ends there, and stays. */
  fun put() {
    inFront()
    putAway("by Home") { on.asks("shell input keyevent KEYCODE_HOME") }
    on.asks("shell am start -W -n study.pane.app/.MainActivity")
    on.wait("the main one again", host::on)
    val part = part(CALENDAR)
    putAway("by the main screen") { part.run("pane.tell('', 'day', ['2027-01-19'])") }
    on.main { PartActivity.shut(CALENDAR) }
    on.wait("the part closed", part::isDestroyed)
    on.close(host)
  }

  private fun putAway(what: String, does: () -> Unit) {
    val its = Penned(on)
    val line = Line(its, y = 100f).begins()
    does()
    on.wait("$what: it's put away") { !its.screen.isFront }
    val to = line.to
    line.misses()
    on.wait("$what: it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    if (!its.screen.isDestroyed) on.close(its.screen)
    val again = Penned(on)
    check(again.places().size == 1) { "$what: there's ${again.places()}" }
    val end = again.places().single().right
    check(abs(end - to) < NEAR) { "$what: it ends at $end, and the pen was at $to" }
    again.drag(110f to 20f, 110f to 140f, end = MotionEvent.ACTION_UP, to = again.desk.rub::touch)
    again.has(0)
    on.main(again.screen::leave)
    on.wait("the wksht closed", again.screen::isDestroyed)
  }

  /** With class notes on the half that closes. */
  fun closes() {
    inFront()
    for (pen in Pen.entries) closes(pen)
    on.close(host)
  }

  /** As above, when they're in the middle of a save, or were only just opened. */
  fun hurries() {
    inFront()
    late()
    early()
    on.close(host)
  }

  /** As above, when the pen stays down for long, or for good, or it can't be saved. */
  fun keeps() {
    inFront()
    long()
    ends("nothing comes from it anymore") {}
    ends("Android cancels it") { it.breaksOff() }
    fails()
    on.close(host)
  }

  private fun inFront() = on.wait("the main one in front", host::on)

  private fun bounds(of: Activity) = of.windowManager.currentWindowMetrics.bounds

  private fun part(id: String): PartActivity {
    val its =
      on.opens(PartActivity::class) {
        on.main { PartActivity.show(activity = host, id = id, at = "null") }
      }
    beside(its)
    on.wait("its page") { Its(its).find("hasBegun") == true }
    return its
  }

  private fun book(): ReadActivity {
    val more = Intent().putExtra("apart", true)
    val its = on.opens(ReadActivity::class) { on.main { Opener.open(host, BOOK, more) } }
    beside(its)
    return its
  }

  /** Waits until both have their half. */
  private fun beside(its: Activity) {
    on.wait("both have their half") {
      Rect.intersects(whole, bounds(its)) && bounds(host).width() < whole.width()
    }
  }

  /** A stroke along the page, by a pen that goes straight on, whatever the page does meanwhile. */
  private inner class Line(
    private val its: Penned,
    val y: Float,
    /** Handed to the wksht itself, so it's there at that very moment. */
    private var isDirect: Boolean = false,
  ) {
    private val page = on.main { its.page }
    private val at = on.main { IntArray(2).also(its.desk.lasso::getLocationOnScreen) }

    /** Where it ends so far, in the test's own points. */
    var to = FROM
      private set

    /** How many of those there are to a point of the page: the notes' are half as wide. */
    val by = if (its.desk.isNote) 2f else 1f

    /** Puts the pen down, on the main thread. */
    fun lands() = its.send(its.touch(action = MotionEvent.ACTION_DOWN, x = to, y = y, on = page))

    private fun send(action: Int) {
      val event = its.touch(action = action, x = to, y = y, on = page)
      if (isDirect) {
        on.main { its.send(event) }
      } else {
        event.offsetLocation(at[0].toFloat(), at[1].toFloat())
        on.sendPointerSync(event)
      }
      SystemClock.sleep(10) // as a pen does
    }

    fun begins(): Line {
      send(MotionEvent.ACTION_DOWN)
      goes()
      return this
    }

    fun goes(steps: Int = 10) =
      repeat(steps) {
        to += 2f
        send(MotionEvent.ACTION_MOVE)
      }

    fun ends() = send(MotionEvent.ACTION_UP)

    /** Android takes the pen away from the page. */
    fun breaksOff() = send(MotionEvent.ACTION_CANCEL)

    /** The page is gone: Android gives the rest to something else, or the page still gets it. */
    fun misses() {
      isDirect = true
      goes()
      ends()
      isDirect = false
      try {
        ends()
      } catch (e: SecurityException) {
        Log.i("pane", "the pen is lifted over something else", e)
      }
    }
  }

  /** Checks that these are on the page, each from where it began to where the pen was lifted. */
  private fun has(what: String, its: Penned, vararg lines: Line) {
    on.wait("$what: the ink on its page") { !its.desk.isOnItsWay() }
    val there = its.places().sortedBy(RectF::top)
    check(there.size == lines.size) { "$what: there are $there, and not ${lines.size}" }
    for ((line, place) in lines.sortedBy(Line::y).zip(there)) {
      val isWhole =
        abs(place.left * line.by - FROM) < NEAR && abs(place.right * line.by - line.to) < NEAR
      check(isWhole) { "$what: one from ${FROM} to ${line.to} is at $place" }
    }
  }

  /** Takes all of it off the page, and closes that. */
  private fun wipes(its: Penned) {
    its.drag(110f to 20f, 110f to 140f, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    its.has(0)
    on.main(its.screen::leave)
    on.wait("the wksht closed", its.screen::isDestroyed)
    on.wait("the main one on the whole screen") { host.on() && bounds(host) == whole }
  }

  /** Has Android say that it's done only when the test does, and then in its own way again. */
  private fun held(does: (says: () -> Unit) -> Unit) {
    val own = Half.tells
    var then: (() -> Unit)? = null
    on.main { Half.tells = { _, its -> then = its } }
    try {
      does { on.main { checkNotNull(then) { "nothing waits for Android" }.invoke() } }
    } finally {
      on.main { Half.tells = own }
    }
  }

  private fun stays(isBook: Boolean, pen: Pen) {
    val what = "beside a ${if (isBook) "book" else "part"}, $pen"
    val other: Activity = if (isBook) book() else part(CALENDAR)
    val lines = mutableListOf<Line>()
    var its = Penned(on)
    check(its.screen.taskId == host.taskId) { "$what: it isn't on the main one's half" }
    held { says ->
      val line = Line(its, y = 100f)
      if (pen == Pen.DOWN_BEFORE) line.begins()
      on.main { if (isBook) other.finish() else PartActivity.shut(CALENDAR) }
      if (pen != Pen.DOWN_BEFORE) {
        lines += Line(its, y = 60f).begins().apply { ends() }
        line.begins()
      }
      check(!other.isFinishing) { "$what: it doesn't wait for Android" }
      if (pen == Pen.LIFTED) line.ends()
      says()
      if (pen != Pen.LIFTED) {
        val end = SystemClock.uptimeMillis() + LONGEST
        while (!on.main { other.isDestroyed && bounds(its.screen) == whole }) {
          check(SystemClock.uptimeMillis() < end) { "$what: the wksht has no whole screen" }
          line.goes(steps = 1)
        }
        line.goes()
        line.ends()
      }
      lines += line
    }
    on.wait("$what: it's gone", other::isDestroyed)
    on.main(its.screen::leave)
    on.wait("$what: the wksht closed", its.screen::isDestroyed)
    its = Penned(on)
    has(what, its, *lines.toTypedArray())
    wipes(its)
  }

  /** Opens the class notes from a screen, over it. */
  private fun notes(from: Activity): Penned {
    val its =
      on.opens(WkshtActivity::class) {
        on.main { Note.open(activity = from, path = NOTE, head = HEAD) }
      }
    check(its.taskId == from.taskId) { "they aren't over what they were opened from" }
    return Penned(on, its)
  }

  /** Waits until the part and its notes are gone, and looks what's in the file. */
  private fun saved(what: String, its: Penned, part: PartActivity, vararg lines: Line) {
    on.wait("$what: the notes closed", its.screen::isDestroyed)
    on.wait("$what: the part closed", part::isDestroyed)
    on.wait("$what: the main one has the whole screen") { host.on() && bounds(host) == whole }
    val again = notes(host)
    has(what, again, *lines)
    wipes(again)
  }

  private fun closes(pen: Pen) {
    val part = part(NOTES)
    val its = notes(part)
    val first = Line(its, y = 60f).begins().apply { ends() }
    val line = Line(its, y = 100f, isDirect = pen == Pen.DOWN_AFTER)
    if (pen != Pen.DOWN_AFTER) line.begins()
    if (pen == Pen.LIFTED) line.ends()
    on.main {
      PartActivity.shut(NOTES)
      if (pen == Pen.DOWN_AFTER) line.lands()
    }
    if (pen != Pen.LIFTED) stays(its, part, line)
    next(part)
    saved("$pen, over a part", its, part, first, line)
  }

  /** Has the pen go on for longer than it took to close, and lifts it. */
  private fun stays(its: Penned, part: PartActivity, line: Line) {
    val end = SystemClock.uptimeMillis() + AFTER
    while (SystemClock.uptimeMillis() < end) {
      line.goes(steps = 1)
      SystemClock.sleep(20)
    }
    check(!its.screen.isFinishing && !part.isFinishing) { "it closed under the pen" }
    line.ends()
  }

  /** Opens the next part as soon as this one closes: it's there too. */
  private fun next(after: PartActivity) {
    on.wait("the part closes", after::isFinishing)
    val next = part(CALENDAR)
    check(after.isDestroyed) { "the next one opened before the one before was gone" }
    on.main { PartActivity.shut(CALENDAR) }
    on.wait("the next one closed", next::isDestroyed)
  }

  /** The pen comes down while the notes are already saving, to leave. */
  private fun late() {
    val part = part(NOTES)
    val its = notes(part)
    val first = Line(its, y = 60f).begins().apply { ends() }
    val line = Line(its, y = 100f, isDirect = true)
    synchronized(Store.lock) { // a save can't end meanwhile
      on.main { PartActivity.shut(NOTES) }
      on.wait("it saves") { its.desk.saves.isWriting && !its.sheet.isApplyEditsInProgress }
      on.main(line::lands)
    }
    stays(its, part, line)
    saved("down during the save", its, part, first, line)
  }

  /** One stroke that takes longer than a save waits for one (Saves). */
  private fun long() {
    val part = part(NOTES)
    val its = notes(part)
    val line = Line(its, y = 100f).begins()
    on.main { PartActivity.shut(NOTES) }
    repeat(LONG) {
      SystemClock.sleep(100)
      line.goes(steps = 1)
    }
    check(!its.screen.isFinishing) { "it closed under the pen" }
    line.ends()
    saved("a long stroke", its, part, line)
  }

  /** The pen is down as it closes, and is never lifted: the stroke ends where it was last. */
  private fun ends(how: String, does: (Line) -> Unit) {
    val part = part(NOTES)
    val its = notes(part)
    val line = Line(its, y = 100f, isDirect = true).begins()
    on.main { PartActivity.shut(NOTES) }
    line.goes()
    check(!its.screen.isFinishing) { "$how: it closed under the pen" }
    does(line)
    saved(how, its, part, line)
  }

  /** It can't be saved: the notes stay and say so, and so does the part. Then it can. */
  private fun fails() {
    val part = part(NOTES)
    val its = notes(part)
    val line = Line(its, y = 100f).begins().apply { ends() }
    unsaved {
      on.main { PartActivity.shut(NOTES) }
      on.press("Stay")
    }
    check(!its.screen.isFinishing && !part.isFinishing) { "it closed without saving" }
    on.main(its.screen::leave)
    on.wait("the notes closed", its.screen::isDestroyed)
    check(!part.isFinishing) { "you stayed, and left only the notes: the part went too" }

    val again = notes(part)
    val other = Line(again, y = 60f).begins().apply { ends() }
    unsaved {
      on.main { PartActivity.shut(NOTES) }
      asks()
    }
    check(!again.screen.isFinishing && !part.isFinishing) { "it closed without saving" }
    on.press("Try again")
    saved("once it could be saved", again, part, line, other)
  }

  /** Does this while nothing can be saved. */
  private fun unsaved(does: () -> Unit) {
    val its = File(on.targetContext.filesDir, "unsaved")
    its.mkdirs()
    check(its.setWritable(false))
    try {
      does()
    } finally {
      check(its.setWritable(true))
    }
  }

  /** Waits until it asks what to do about what isn't saved. */
  private fun asks() {
    val end = SystemClock.uptimeMillis() + LONGEST
    while (!on.has("Try again")) {
      check(SystemClock.uptimeMillis() < end) { "it doesn't say that it isn't saved" }
      SystemClock.sleep(50)
    }
  }

  /** The notes are opened while the part under them still waits to close: they go with it. */
  private fun early() {
    val part = part(NOTES)
    held {
      on.main { PartActivity.shut(NOTES) }
      check(!part.isFinishing) { "it doesn't wait for Android" }
      val its =
        on.opens(WkshtActivity::class) {
          on.main { Note.open(activity = part, path = NOTE, head = HEAD) }
        }
      on.wait("the notes closed", its::isDestroyed)
      on.wait("the part closed", part::isDestroyed)
    }
    on.wait("the main one has the whole screen") { host.on() && bounds(host) == whole }
  }

  private companion object {
    const val BOOK = "test.999/source/reading/test/chapters/parted.book.pdf"
    const val HEAD = "KITE 101"
    const val CALENDAR = "calendar"
    const val NOTES = "class.notes"
    const val NOTE = "test.999/product/notes/lec/2027.01.19/test.999.lec.2027.01.19.notes.pdf"

    /** Where a stroke begins, and how far off its ends can be: the tip has a width. */
    const val FROM = 100f
    const val NEAR = 6f

    /** How long the pen stays on after Close, in ms: longer than it took to close. */
    const val AFTER = 2500L

    /** How long it takes at most until something is there, in ms. */
    const val LONGEST = 20_000L

    /** So many tenths of a second: a save waits 10 seconds for a stroke. */
    const val LONG = 110
  }
}

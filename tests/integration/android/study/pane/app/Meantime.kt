package study.pane.app

import android.content.Intent
import android.content.res.Configuration.ORIENTATION_LANDSCAPE
import android.content.res.Configuration.ORIENTATION_PORTRAIT
import android.os.SystemClock
import android.view.MotionEvent
import java.io.File
import java.io.IOException
import java.util.concurrent.Executor
import kotlin.math.abs

/**
 * What you write while a save goes on, and what you do right after it: another pen, another page.
 *
 * The pen has to wait then, since the library forgets what's written meanwhile. It's done after the
 * save, but as it was drawn: with that pen, and at that place on that page.
 */
internal class Meantime(private val on: Inside, private val times: List<Long> = TIMES) {
  private var its = Penned(on)
  private var held = Held(on, its)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  /** How many there are, and where each one so far has to be. */
  private var count = 0
  private val drawn = mutableListOf<Line>()

  /** What went wrong, and the strokes that came of it: each of these is only told once. */
  private val wrong = mutableListOf<String>()
  private val odd = mutableListOf<Held.Drawn>()

  /** One that was drawn: where on the first page, and with which pen. */
  private data class Line(val x: Float, val y: Float, val pen: String)

  /** With another tool taken up. */
  fun tools() {
    on.main { pen(BLACK) }
    for (time in times) {
      meanwhile("nothing else, for $time ms", time) {}
      meanwhile("another pen, for $time ms", time) { pen(RED) }
      others(time)
    }
    ends()
  }

  /** With the other tools, and one that's taken up while the pen is on the page. */
  fun kinds() {
    on.main { pen(BLACK) }
    meanwhile("the highlighter", LONG) { pen(LIGHT) }
    meanwhile("the eraser", LONG) { Its(its.desk.pens).call("erase") }
    meanwhile("the lasso", LONG) { Its(its.desk).call("pick") }
    erases()
    ends()
  }

  /** With a pen that's lent for a stroke that waited, and what can go wrong with that. */
  fun lends() {
    on.main { pen(BLACK) }
    endless()
    without()
    ends()
  }

  /** With another place in the wksht gone to, or left. */
  fun places() {
    on.main { pen(BLACK) }
    for (time in times) {
      meanwhile("a turn to another page, for $time ms", time) { its.sheet.go(1) }
      meanwhile("a page as high as the screen, for $time ms", time) { its.sheet.fit(high = true) }
      meanwhile("a page that moved, for $time ms", time) {
        checkNotNull(its.sheet.pdf).scrollBy(x = 0, y = MOVED)
      }
    }
    turned()
    leaves()
    ends()
  }

  /**
   * With its screen made again meanwhile, as when the language is changed.
   *
   * It's a save beside the screen: that one is still going on when the screen is gone.
   */
  fun gone() {
    on.main { pen(BLACK) }
    for (time in times) {
      begins(time)
      draws()
      draws()
      anew("two were drawn, and the screen made again, for $time ms")
      begins(time)
      rubs()
      anew("one was rubbed out, and the screen made again, for $time ms")
      on.main { pen(BLACK) }
      begins(time)
      anew("nothing else, and the screen made again, for $time ms")
    }
    ends()
  }

  /**
   * You go Home while a save goes on, and the wksht is closed then, as a tap on the app's icon
   * does.
   *
   * What comes once that save is over finds no screen anymore. What was saved before stays.
   */
  fun closed() {
    for (part in Held.Step.entries) {
      during("one was drawn while $part was held up", part) {}
      during("Undo was pressed while $part was held up", part) {
        on.main { its.sheet.step(forward = false) }
      }
    }
    fails()
    ends()
  }

  /** You leave, Android makes the screen again meanwhile, and that save fails: it's tried again. */
  private fun fails() {
    val what = "you left, the screen was made again, and the save failed"
    val (x, y) = next(BLACK)
    its.write(its.stroke(x = x, y = y))
    SystemClock.sleep(STILL)
    val screen = its.screen
    held.hold(Held.Step.APPLY) {
      on.wait("$what: made again", screen::isDestroyed)
      throw IOException("no room")
    }
    on.main(screen::leave)
    held.comes(Held.Step.APPLY)
    anew(what)
  }

  private fun during(what: String, part: Held.Step, does: () -> Unit) {
    on.main { pen(BLACK) }
    draws()
    ends("one before, and then $what")
    val before = drawn.toList()
    val screen = its.screen
    begins(READS, part) { on.wait("$what: it closed during the save", screen::isDestroyed) }
    draws()
    does()
    its.home()
    on.close(screen)
    on.wait("$what: that save is over") { !its.desk.saves.isWriting }
    its = Penned(on)
    held = Held(on, its)
    // What wasn't saved yet may be there or not. If it is, it stays
    val there = Held.written(file)
    drawn.retainAll { line -> line in before || there.any { line.isIt(it) } }
    has(what)
  }

  /** With another part of a save held up: what's read of the page around it, or the file. */
  fun parts(part: Held.Step) {
    on.main { pen(BLACK) }
    for (time in times) {
      val said = "$part took $time ms more"
      begins(time, part)
      draws()
      ends("one was drawn, and $said")
      begins(time, part)
      rubs()
      ends("one was rubbed out, and $said")
      on.main { pen(BLACK) }
      begins(time, part)
      draws()
      on.main { its.sheet.step(forward = false) }
      drawn.removeAt(drawn.lastIndex)
      ends("one was undone, and $said")
      begins(time, part)
      draws()
      goesHome("one was drawn right before Home, and $said")
    }
    ends()
  }

  /**
   * With the app's icon tapped after Home: Android then closes the wksht by itself, and asks
   * nothing.
   *
   * What was drawn is still on its way then, or its save is.
   */
  fun recalled() {
    for (time in listOf(0L, SOON)) {
      on.main { pen(BLACK) }
      draws()
      recalls("one that's on its page at once", time)
      shades(LATE)
      recalls("a pencil's stroke that took $LATE ms more", time)
      on.main { pen(BLACK) }
      begins(LATE)
      draws()
      recalls("one that was drawn while a save took $LATE ms more", time)
      begins(LATE, Held.Step.WRITE)
      recalls("a file that took $LATE ms more", time)
      begins(LATE)
      held.hold(Held.Step.WRITE) {
        SystemClock.sleep(LATE)
        throw IOException("the first try fails")
      }
      recalls("a save that failed $LATE ms later", time)
    }
    ends()
  }

  /** You go Home, tap the app's icon this long after, and open the wksht again. */
  private fun recalls(what: String, time: Long) {
    val said = "$what, Home, and the icon after $time ms"
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    on.targetContext.startActivity(home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    on.wait("$said: Home") { !its.screen.isFront }
    SystemClock.sleep(time)
    on.asks("shell am start -W -a $MAIN -c $ICON -n study.pane.app/.MainActivity")
    on.wait("$said: Android closed it", its.screen::isDestroyed)
    its = Penned(on)
    held = Held(on, its)
    has(said)
  }

  /** With no save at first: a pencil's stroke that takes long to be cut into shapes. */
  fun shades() {
    for (time in times) {
      shaded("another pen", time) {
        on.main { pen(RED) }
        draws(RED)
      }
      shaded("the highlighter", time) {
        on.main { pen(LIGHT) }
        draws(LIGHT)
      }
      shaded("one more, and the eraser over it", time) {
        draws(LEAD)
        rubs()
      }
      shaded("the eraser over it", time, ::rubs)
      shaded("Undo", time, ::undoes)
      shaded("a turn to another page", time) { on.main { its.sheet.go(1) } }
      shaded("a save", time) { on.main { its.desk.saves.save() } }
      shaded("another page, and a save", time) {
        on.main {
          its.sheet.go(1)
          its.desk.saves.save()
        }
      }
      shades(time)
      closes("a pencil's stroke that took $time ms more, and left")
      shades(time)
      anew("a pencil's stroke that took $time ms more, and the screen made again")
    }
    ends()
  }

  /** With no save at first: what's read of the page takes long, for the eraser and the lasso. */
  fun reads() {
    on.main { pen(BLACK) }
    for (time in times) {
      read("the eraser, and then the pen", time) {
        rubs()
        on.main { pen(BLACK) }
        draws()
      }
      read("the pen's button, and then the pen", time) {
        val (x, y) = drawn.removeAt(drawn.lastIndex)
        its.pen(x + 40 to y - 6, x + 40 to y + 6, end = MotionEvent.ACTION_UP, from = 0)
        draws()
      }
      read("the eraser, and then Undo", time) {
        val last = drawn.last()
        rubs()
        on.main { its.sheet.step(forward = false) }
        drawn += last
      }
      read("the eraser, and then another page", time) {
        rubs()
        on.main { its.sheet.go(1) }
      }
      read("Undo, and then the pen", time) {
        undoes()
        draws()
      }
      read("the lasso, and then the pen", time) {
        picks(drawn.last())
        on.main { Its(its.desk).call("pick") }
        draws()
      }
      reads(time)
      rubs()
      closes("the eraser, left, and what's read took $time ms more")
      reads(time)
      rubs()
      anew("the eraser, the screen made again, and what's read took $time ms more")
    }
    ends()
  }

  /** Draws one with the pencil, and does this while it isn't on its page yet. */
  private fun shaded(what: String, time: Long, does: () -> Unit) {
    shades(time)
    does()
    ends("$what, and a pencil's stroke before it that took $time ms more")
    again()
  }

  private fun shades(time: Long) {
    on.main { pen(LEAD) }
    val pencil = Its(its.sheet).get<Pencil>("pencil")
    Its(pencil).get<Executor>("work").execute { SystemClock.sleep(time) }
    draws(LEAD)
  }

  /** Draws one, and does this while what's read of the page takes this long each time. */
  private fun read(what: String, time: Long, does: () -> Unit) {
    reads(time)
    does()
    ends("$what, and what's read took $time ms more")
    again()
  }

  private fun reads(time: Long) {
    on.main { pen(BLACK) }
    draws()
    on.wait("it's on its page") { !its.desk.isOnItsWay() }
    held.hold(Held.Step.READ, time)
  }

  private fun undoes() {
    on.main { its.sheet.step(forward = false) }
    drawn.removeAt(drawn.lastIndex)
  }

  /** Draws a loop around one, without waiting until it's picked. */
  private fun picks(line: Line) {
    on.main { Its(its.desk).call("pick") }
    val (x, y) = line
    val around = arrayOf(x - 8 to y - 7, x + 95 to y - 7, x + 95 to y + 7, x - 8 to y + 7)
    its.drag(*around, end = MotionEvent.ACTION_UP, to = its.desk.lasso::touch)
  }

  /** You leave right away. */
  private fun closes(what: String) {
    on.main(its.screen::leave)
    on.wait("$what: it closed", its.screen::isDestroyed)
    has(what)
    its = Penned(on)
    held = Held(on, its)
  }

  /** Android makes the screen again right away, as when the language is changed. */
  private fun anew(what: String) {
    val old = its
    its = Penned(on, on.opens(WkshtActivity::class) { on.main(old.screen::recreate) })
    held = Held(on, its)
    has(what)
    check(its.all().size == drawn.size + odd.size) { "$what: ${its.all().size} on the screen" }
  }

  /** You go Home, and Android closes the wksht once it's saved. Then it's opened again. */
  private fun goesHome(what: String) {
    its.home()
    on.wait("$what: it's saved in the back", its::isSaved)
    on.close(its.screen)
    has(what)
    its = Penned(on)
    held = Held(on, its)
  }

  private fun ends() {
    on.close(its.screen)
    check(wrong.isEmpty()) { wrong.joinToString("\n") }
  }

  private fun pen(which: String) {
    Its(its.desk.pens).call("use", Ink.of(which))
  }

  /** Has everything as it was. */
  private fun again() {
    on.main {
      if (its.desk.lasso.on()) Its(its.desk).call("pick")
      pen(BLACK)
      its.sheet.go(0)
    }
    on.wait("the first page") { its.sheet.page() == 0 && its.sheet.isSized() }
    on.main { its.sheet.fit(high = false, to = 0) }
    its.rests()
  }

  /** Gives the place of the next one: below the one before, or in the next column. */
  private fun next(with: String): Line {
    val line = Line(x = LEFT + count / DOWN * WIDTH, y = TOP + count % DOWN * APART, pen = with)
    count++
    drawn += line
    return line
  }

  /** Draws across the page here, with the pen that's picked. */
  private fun draws(with: String = BLACK) {
    val (x, y) = next(with)
    its.pen(x to y, x + 40 to y, x + 80 to y, end = MotionEvent.ACTION_UP)
  }

  /** Draws with one pen after another during one save. */
  private fun others(time: Long) {
    begins(time)
    draws()
    on.main { pen(LIGHT) }
    draws(LIGHT)
    on.main { pen(RED) }
    draws(RED)
    on.main { pen(LEAD) }
    draws(LEAD)
    ends("a stroke with each pen, for $time ms")
    again()
  }

  /** Rubs over one during a save, and takes up the pen again right after. */
  private fun erases() {
    begins(LONG)
    rubs()
    on.main { pen(BLACK) }
    ends("one that was rubbed out")
    again()
  }

  /**
   * Begins one that isn't lifted. The next has its own pen all the same.
   *
   * Android sends the first one an end when the next begins. Hand doesn't count on that, but this
   * can't show it.
   */
  private fun endless() {
    begins(TIMES.last()) // the pen has to come down before it's over, also on a busy tablet
    val hand = Its(its.desk.hand)
    val (x, y) = next(BLACK)
    its.pen(x to y, x + 40 to y, end = MotionEvent.ACTION_MOVE)
    on.main { pen(RED) } // now: a pen that's picked later is taken up either way
    on.wait("that save") { !its.desk.saves.isWriting && hand.find("way") != null }
    drawn.removeAt(drawn.lastIndex)
    draws(RED)
    check(hand.find("way") == null) { "the pen it was begun with is still lent" }
    ends("the one after one without an end")
    again()
  }

  /** The library doesn't have what lends a pen: then what waited is written all the same. */
  private fun without() {
    val sheet = Its(its.sheet)
    val lends = checkNotNull(sheet.find(LENDS)) { "Google's library changed: Sheet.lends" }
    sheet.set(LENDS, to = null)
    meanwhile("nothing that lends a pen", TIMES.last()) { pen(RED) }
    sheet.set(LENDS, to = lends)
  }

  /** Rubs over the last one. */
  private fun rubs() {
    on.main { Its(its.desk.pens).call("erase") }
    val (x, y) = drawn.removeAt(drawn.lastIndex)
    its.pen(x + 40 to y - 6, x + 40 to y + 10, end = MotionEvent.ACTION_UP)
  }

  /** Has a save held up, draws, and does this. Then all of it is in the file, as it was drawn. */
  private fun meanwhile(what: String, time: Long, does: () -> Unit) {
    begins(time)
    draws()
    on.main(does)
    ends(what)
    again()
  }

  /** Has a save begin beside the screen, with a part of it held up this long, or until then. */
  private fun begins(
    time: Long,
    part: Held.Step = Held.Step.APPLY,
    until: (() -> Unit)? = null,
  ) {
    val (x, y) = next(BLACK)
    its.write(its.stroke(x = x, y = y))
    SystemClock.sleep(STILL) // or it's done at once, and the pen doesn't have to wait
    // What's read is asked for on the main thread, which can't wait for anything
    val isLong = until != null && part != Held.Step.READ
    held.hold(part, if (isLong) 0 else time, until.takeIf { isLong })
    on.main { its.desk.saves.save() }
    held.comes(part)
  }

  private fun ends(what: String) {
    on.wait("$what: that save") { !its.desk.saves.isWriting }
    held.hold(null)
    on.wait("$what: all of it on its page") { !its.desk.isOnItsWay() }
    on.main { its.desk.saves.save() }
    // Also not one that's still asked for: it would take the first stroke of what comes next
    on.wait("$what: it's saved") {
      its.desk.saves.run { isDone() && !isUnderWay() } && !its.sheet.isChanged()
    }
    its.rests()
    has(what)
  }

  private fun has(what: String) {
    val there = Held.written(file).filterNot { one -> odd.any { one.isNear(it) } }
    val left = drawn.toMutableList()
    val more = there.filterNot { one -> left.remove(left.firstOrNull { it.isIt(one) }) }
    if (left.isNotEmpty() || more.isNotEmpty()) wrong += "$what: $left isn't there, and $more is"
    drawn -= left
    odd += more
  }

  private fun Held.Drawn.isNear(other: Held.Drawn) =
    page == other.page &&
      color == other.color &&
      abs(place.left - other.place.left) < 1 &&
      abs(place.centerY() - other.place.centerY()) < 1

  private fun Line.isIt(one: Held.Drawn): Boolean {
    val ink = checkNotNull(Ink.of(pen))
    val middle = if (one.place.height() > THIN) one.place.centerY() else one.place.top
    return one.page == 0 &&
      abs(middle - y) < NEAR &&
      abs(one.place.left - x) < ink.width + NEAR &&
      one.place.height() < ink.width * 2 + NEAR &&
      one.color == ink.color
  }

  /** The tablet is turned on its side meanwhile: the page is smaller then, and lies elsewhere. */
  private fun turned() {
    begins(TURNING)
    draws()
    turn(1)
    check(its.desk.saves.isWriting) { "the save was over before it was turned" }
    ends("a tablet that was turned")
    turn(0)
    again()
  }

  private fun turn(to: Int) {
    on.asks("shell wm user-rotation lock $to")
    val way = if (to == 0) ORIENTATION_LANDSCAPE else ORIENTATION_PORTRAIT
    on.wait("the tablet turned") { its.screen.resources.configuration.orientation == way }
    on.wait("the page in its place") { its.sheet.isSized() }
  }

  /** You leave right after you've written during a save, or go Home. */
  private fun leaves() {
    for (time in times) {
      begins(time)
      draws()
      on.main(its.screen::leave)
      on.wait("the wksht closed, for $time ms", its.screen::isDestroyed)
      has("left, for $time ms")
      its = Penned(on)
      held = Held(on, its)
    }
  }

  companion object {
    private val TIMES = listOf(20L, 300L, 2000L)

    /** The same in two parts, for what takes long. */
    val SHORT: List<Long> = TIMES.dropLast(1)
    val LAST: List<Long> = TIMES.takeLast(1)
    private const val LONG = 300L

    /** How much longer it takes than Android needs to close the wksht, in ms. */
    private const val LATE = 2000L
    private const val SOON = 500L
    private const val MAIN = Intent.ACTION_MAIN
    private const val ICON = Intent.CATEGORY_LAUNCHER
    private const val LENDS = "lends"

    /** How long each thing that's read takes, when a wksht is closed meanwhile, in ms. */
    private const val READS = 1500L

    /** Long enough for the tablet to be turned, in ms. */
    private const val TURNING = 6000L
    private const val BLACK = "PEN 2 #000000"
    private const val RED = "PEN 6 #FF0000"
    private const val LEAD = "PENCIL 2 #0000FF"
    private const val LIGHT = "HIGHLIGHTER 8 #FFFF00"

    /** Where they are on the page, in points, and how many there are in a column. */
    private const val LEFT = 150f
    private const val WIDTH = 220f
    private const val TOP = 60f
    private const val APART = 16f
    private const val DOWN = 30

    private const val NEAR = 5f
    private const val THIN = 5f

    /** How far the page is moved, in pixels. */
    private const val MOVED = 90

    /** How long the pen has to be away for a save beside the screen, in ms (Sheet). */
    private const val STILL = 2100L
  }
}

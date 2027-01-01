package study.pane.app

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Handler
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.webkit.WebView
import android.widget.TextView
import androidx.pdf.view.PdfView
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject

/**
 * What stands beside a wksht: its book, its vid, and what you type.
 *
 * In every place it can have, and still there after a newer copy of the wksht took the old one's
 * place.
 */
internal class Docked(private val on: Inside) {
  private val context = on.targetContext

  /** Its book. */
  fun run() {
    lists(context)
    places()
    turns()
    keeps()
  }

  /** Its vid, and what you type: a test of its own, or one takes too long on a slow computer. */
  fun others() {
    lists(context)
    vid()
    follows()
    typed()
    noNote()
  }

  private fun wksht(more: Intent.() -> Unit): WkshtActivity {
    val screen =
      on.open(WkshtActivity::class) {
        putExtra("path", Inside.WKSHT)
        more()
      }
    on.wait("the wksht") { screen.desk?.run { sheet.isReady && sheet.isSized() } == true }
    return screen
  }

  private fun book(screen: WkshtActivity): Book =
    on.until("the book") { (screen.desk?.run { side.film } as? Book)?.takeIf(Book::isReady) }

  private fun page(screen: WkshtActivity): Int = checkNotNull(screen.desk).sheet.page()

  /** Drags it by a view of its own, from there to there on the screen. */
  private fun drag(view: View, vararg ways: Pair<Float, Float>) {
    val (x, y) = ways.first()
    val put = { action: Int, across: Float, down: Float ->
      on.main {
        val touch = Inside.touch(action, x = across, y = down)
        view.dispatchTouchEvent(touch)
        touch.recycle()
      }
    }
    put(MotionEvent.ACTION_DOWN, x, y)
    for ((across, down) in ways.drop(1)) put(MotionEvent.ACTION_MOVE, across, down)
    put(MotionEvent.ACTION_CANCEL, x, y)
    on.waitForIdleSync()
  }

  /** It goes left, right, on top, and loose, and has another size in each. */
  private fun places() {
    val screen = wksht { putExtra(ID, BOOK).putExtra(BESIDE, true).putExtra("book", 4) }
    val book = book(screen)
    on.wait("the wksht's page that goes with the book's") { page(screen) == 3 }
    val names = listOf("on top" to "TOP", "right" to "RIGHT", "left" to LEFT)
    for ((name, dock) in names) {
      on.press("Dock the book $name")
      on.waitForIdleSync()
      check(dockOf(book) == dock) { "it isn't docked $name" }
      steps(book)
      drag(grip(book), 500f to 500f, 560f to 540f, 480f to 470f)
    }
    val title = checkNotNull(on.main { on.find(book, "The book") } as? TextView)
    drag(title, 500f to 100f, 503f to 103f) // too little to come loose
    check(dockOf(book) == LEFT)
    drag(title, 500f to 100f, 600f to 300f, 5_000f to 5_000f, -5_000f to -5_000f, 700f to 200f)
    check(dockOf(book) == "FLOAT") { "it didn't come loose" }
    drag(grip(book), 500f to 500f, 600f to 640f, -900f to -900f)
    on.press("Float the book")
    steps(book)
    on.press("Dock the book left")
    on.main { checkNotNull(screen.desk).side.fitsNow() }
    on.press("Close the book")
    check(on.main { screen.desk?.run { side.film } } == null)
    on.close(screen)
  }

  /** A tap on what it's resized by, or a screen reader's press, gives it the next size. */
  private fun steps(book: Book) {
    val grip = grip(book)
    val isAcross = dockOf(book) != "TOP"
    val size = { if (isAcross) book.width else book.height }
    val taps = {
      on.main {
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
          val touch = Inside.touch(action, x = 5f, y = 5f)
          grip.dispatchTouchEvent(touch)
          touch.recycle()
        }
      }
    }
    val sizes =
      List(6) { n ->
        if (n % 2 == 0) taps() else on.main { check(grip.performClick()) }
        on.waitForIdleSync()
        on.main(size)
      }
    // a loose one can have too little room for the largest
    val many = if (dockOf(book) == "FLOAT") 2..3 else 3..3
    check(sizes.distinct().size in many) { "how many sizes it has: $sizes" }
    check(sizes.zipWithNext().all { (a, b) -> if (a == sizes.max()) b == sizes.min() else b > a }) {
      "each is larger, and after the largest comes the smallest: $sizes"
    }
    val its = on.main { grip.createAccessibilityNodeInfo() }
    check("${its.className}" == Fingers.BUTTON && its.isClickable) { "it's no button" }
  }

  private fun dockOf(book: Book): String = Its(book).get<Enum<*>>("mode").name

  /** What it's resized by: its corner when it's loose, or else its edge. */
  private fun grip(book: Book): View = checkNotNull(on.main { on.find(book, "Resize the book") })

  private fun Side.fitsNow() {
    Its(this).call("fit")
  }

  /** The other one goes to the same part, whichever you turn, unless you want neither to. */
  private fun turns() {
    val screen = wksht { putExtra(ID, BOOK).putExtra(BESIDE, true) }
    val book = book(screen)
    val desk = checkNotNull(screen.desk)
    val meets = { what: String, does: () -> Unit, isSo: () -> Boolean ->
      on.wait(AT_REST) { Its(desk.together).find("sent") == null }
      on.main { desk.rest.forget() }
      on.main(does)
      on.wait(what, isSo)
    }
    meets("the book after the wksht", { desk.sheet.go(1) }) { book.now() == 2 }
    on.main { desk.sheet.fit(high = true) }
    meets("the wksht after the book", { book.go(4) }) { desk.sheet.page() == 3 }
    high("turned by the book", screen, at = 3)
    check(book.wksht(0) == 0 && book.start(9) == 0 && book.turns())
    on.main { desk.together.follow() }
    meets("the book alone", { book.go(1) }) { book.now() == 1 }
    meets("the wksht alone", { desk.sheet.go(4) }) { desk.sheet.page() == 4 }
    check(book.now() == 1)
    on.main { desk.together.follow() }
    on.press("Mark this section completed")
    on.press("This section is completed")
    on.close(screen)
    on.main {
      Its(book).call("got", File(Store.here(context), FILE)) // it comes after you left
      book.close()
    }
  }

  /** Whichever you turn as the book opens, or gets another place, the other one goes with it. */
  fun turned() {
    lists(context)
    val screen = wksht { putExtra(ID, BOOK).putExtra("followed", true) }
    val desk = checkNotNull(screen.desk)
    val wrong = mutableListOf<String>()
    val meets = { what: String, does: () -> Unit ->
      on.main(does)
      val isSo = { (desk.side.film as? Book)?.now() == 2 && desk.sheet.page() == 1 }
      val end = SystemClock.uptimeMillis() + SOON
      while (!on.main(isSo) && SystemClock.uptimeMillis() < end) SystemClock.sleep(50)
      rested(desk)
      on.main {
        if (!isSo()) {
          val book = (desk.side.film as? Book)?.now() ?: "no page"
          wrong += "$what: the book is at $book, and the wksht at ${desk.sheet.page() + 1}"
        }
      }
    }
    for (from in listOf(1, 4)) {
      val opens = { what: String, does: (Book) -> Unit ->
        on.main { desk.sheet.go(from - 1) }
        on.wait("page $from") { desk.sheet.page() == from - 1 }
        on.main {
          desk.rest.forget()
          desk.side.toggle()
        }
        meets("$what, from page $from") { does(book(desk)) }
      }
      opens("the wksht turned before the book is there") { desk.sheet.go(1) }
      on.main { desk.side.toggle() }
      opens("the book turned before it's there") { it.go(2) }
      on.main { desk.side.toggle() }
    }
    on.main { desk.sheet.go(3) }
    on.main { desk.side.toggle() }
    val book = book(screen)
    meets("the wksht turned as soon as the book is there") { desk.sheet.go(1) }
    on.main { book.go(4) }
    on.wait("the wksht after the book") { desk.sheet.page() == 3 }
    rested(desk)
    on.press("Dock the book right")
    meets("the wksht turned as the book gets another place") { desk.sheet.go(1) }
    on.press("Dock the book left")
    rested(desk)
    on.close(screen)
    check(wrong.isEmpty()) { wrong.joinToString("\n", prefix = "\n") }
  }

  private fun book(desk: Desk): Book = checkNotNull(desk.side.film) as Book

  /**
   * Waits until neither is on its way anymore, and nothing that comes of that is still to be done.
   *
   * What a page's move sets off is only heard of once it's drawn, so it's asked again after that.
   */
  private fun rested(desk: Desk) {
    on.wait(AT_REST) { isAtRest(desk) }
    val drawn = CountDownLatch(1)
    on.main {
      val pdf = checkNotNull(desk.sheet.pdf)
      pdf.postOnAnimation { pdf.postOnAnimation { drawn.countDown() } }
    }
    check(drawn.await(LONGEST, TimeUnit.MILLISECONDS)) { "nothing was drawn anymore" }
    on.wait("both at rest again") { isAtRest(desk) }
  }

  /** No page is sent anywhere, no look at the two waits its turn, no fit does, and no scroll. */
  private fun isAtRest(desk: Desk): Boolean {
    val together = Its(desk.together)
    val isLookWaiting = together.get<Handler>("main").hasCallbacks(together.get<Runnable>("look"))
    return together.find("sent") == null &&
      !isLookWaiting &&
      Its(desk.side).get<Int>("next") < 0 &&
      !Its(desk.sheet).get<Boolean>("isRising") &&
      desk.sheet.isSized() &&
      History.find(PdfView::class.java, LATER, checkNotNull(desk.sheet.pdf)) == null
  }

  /** A newer copy takes its place, and everything is as it was: the book too. */
  private fun keeps() {
    val first = wksht { putExtra(ID, BOOK).putExtra(BESIDE, true).putExtra("page", 2) }
    val beside = book(first)
    val desk = checkNotNull(first.desk)
    check(!WkshtActivity.take("another") { error("it's not that one") })
    desk.rest.touch()
    check(!WkshtActivity.take(Inside.WKSHT) { error("it was only just touched") })
    rests(first)
    check(!WkshtActivity.take(Inside.WKSHT) { false }) { "it opened again for nothing" }
    on.wait(AT_REST) { Its(desk.together).find("sent") == null }
    on.main { desk.sheet.go(LEFT_AT) }
    on.wait("the book at the same part") { beside.now() == LEFT_AT + 1 }
    on.main {
      desk.sheet.fit(high = true)
      desk.pens.hide()
      desk.cover()
    }
    high("beside its book", first)
    val next = again(first)
    book(next)
    on.wait("the answers, and nothing you wrote") {
      next.desk?.run { isCovered() && !pens.isVisible() && side.isHigh == true } == true
    }
    high("opened again", next)
    for (what in listOf("the book closed", "the book open")) {
      on.main { checkNotNull(next.desk).side.toggle() }
      high(what, next)
    }
    on.close(next)
    val alone = wksht { putExtra(ID, BOOK).putExtra("followed", true) }
    on.main { checkNotNull(alone.desk).side.isHigh = null }
    val same = again(alone)
    check(same.desk?.run { side.film } == null) { "a book came out of nowhere" }
    on.close(same)
    on.close(wksht { putExtra(ID, BARE).putExtra(BESIDE, true).putExtra("book", 2) })
    on.close(wksht { putExtra(ID, "test.999|none").putExtra(BESIDE, true) })
  }

  /** Checks that the page you were at comes to be as high as its room, and stays so. */
  private fun high(what: String, screen: WkshtActivity, at: Int = LEFT_AT) {
    val desk = checkNotNull(screen.desk)
    val isSo = {
      val tall = desk.lasso.page(desk.sheet.page())?.height() ?: 0f
      desk.sheet.page() == at && abs(tall - checkNotNull(desk.sheet.pdf).height) < 2
    }
    val end = SystemClock.uptimeMillis() + LONGEST
    while (!on.main(isSo) && SystemClock.uptimeMillis() < end) SystemClock.sleep(50)
    rested(desk) // or it's so only for a moment, and something still moves the page
    on.main {
      check(isSo()) {
        val page = desk.sheet.page()
        val place = checkNotNull(desk.lasso.page(page)) { "$what: page $page is nowhere" }
        val room = checkNotNull(desk.sheet.pdf)
        "$what: page $page is at $place, in ${room.width} by ${room.height}"
      }
    }
  }

  /** Lets it be as if nothing was touched for a while. */
  private fun rests(screen: WkshtActivity) {
    on.wait("nothing to save") { screen.desk?.isResting() == true }
    val rest = Its(screen).get<Rest>("rest")
    for (name in listOf("touched", "hovered")) Its(rest).set(name, 0L)
  }

  /** Has a newer copy come, and gives the screen that opens for it. */
  private fun again(screen: WkshtActivity): WkshtActivity {
    rests(screen)
    val next =
      on.opens(WkshtActivity::class) {
        // The app is asked again too: something can have touched the page only just now
        val end = SystemClock.uptimeMillis() + LONGEST
        while (!WkshtActivity.take(Inside.WKSHT) { true }) {
          check(SystemClock.uptimeMillis() < end) { "it didn't take the newer copy" }
          rests(screen)
        }
        on.main { screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_DOWN)) }
      }
    on.wait("the wksht again") { next.desk?.run { sheet.isReady } == true }
    return next
  }

  /** A vid that you stopped is still stopped. */
  private fun vid() {
    val first = wksht {
      putExtra(ID, Inside.KEY)
      putExtra("vid", true)
      putExtra(BESIDE, true)
    }
    val vid = on.until("the vid") { first.desk?.run { side.film } as? Vid }
    on.wait("the vid playing", vid::isPlaying)
    on.main { vid.pause() }
    val next = again(first)
    val its = on.until("the vid again") { next.desk?.run { side.film } as? Vid }
    on.waitForIdleSync()
    check(!on.main(its::isPlaying)) { "it plays though you stopped it" }
    on.main { checkNotNull(next.desk).side.toggle() }
    on.main { checkNotNull(next.desk).side.begin(0) } // it isn't beside anymore
    on.close(next)
  }

  /** What the computer has open: this one's page, another wksht, and one that isn't here. */
  private fun follows() {
    val screen = wksht { putExtra(ID, Inside.KEY).putExtra("vid", true) }
    val desk = checkNotNull(screen.desk)
    val there = Follow.Vid(key = Inside.KEY, path = Inside.WKSHT, page = 3, isDone = false)
    val turn = { its: Follow.Vid? ->
      on.main {
        Its(Follow).set("now", its)
        desk.rest.forget()
        desk.together.turn()
      }
    }
    turn(null)
    on.main { desk.sheet.fit(high = true) }
    turn(there)
    on.wait("the vid's page") { desk.sheet.page() == 2 }
    high("turned by the vid", screen, at = 2)
    // Again before the page is there, as when you jump in the vid
    for (page in listOf(1, 2)) turn(there.copy(page = page))
    high("turned twice at once", screen, at = 1)
    on.main { checkNotNull(desk.sheet.pdf).run { zoom *= CLOSER } }
    turn(there)
    on.wait("the vid's page, closer") { desk.sheet.page() == 2 }
    rested(desk)
    on.main {
      val place = checkNotNull(desk.lasso.page(2))
      val room = checkNotNull(desk.sheet.pdf).width
      check(abs(place.width() - room) < 2) { "zoomed by hand, then turned: $place in $room" }
    }
    turn(there)
    turn(there.copy(page = 0))
    turn(there.copy(key = "$OTHER.none", path = "none"))
    check(!screen.isFinishing)
    on.main { Its(desk.together).call("hear") }
    val path = Inside.WKSHT.replace(oldValue = "part.01", newValue = "part.02")
    val next = on.opens(WkshtActivity::class) { turn(there.copy(key = OTHER, path = path)) }
    on.wait("the first one closed", screen::isDestroyed)
    on.wait("the other one") { next.desk?.run { sheet.isReady } == true }
    on.main {
      Its(Follow).set("now", null)
      Follow.acted = null
    }
    on.close(next)
  }

  /** What you type beside your notes: no newer copy comes meanwhile. */
  private fun typed() {
    val host = on.open(MainActivity::class)
    val screen =
      on.opens(WkshtActivity::class) { on.main { Note.open(host, path = NOTE, head = HEAD) } }
    on.wait("the notes") { screen.desk?.run { sheet.isReady } == true }
    val desk = checkNotNull(screen.desk)
    on.main { desk.side.toggle() }
    val typed = on.until("what's typed") { desk.side.film as? Typed }
    on.wait("its page") { Its(Its(typed).get<OwnPage>("page")).get<WebView>("web").progress == 100 }
    on.main {
      typed.getChildAt(0).requestFocus()
      screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_DOWN))
      screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_UP))
      check(!desk.isResting() && !typed.turns())
      desk.together.turn()
      desk.keep(Intent())
      desk.side.toggle()
      typed.close()
      desk.side.toggle()
      check(!typed.headset(Inside.key(0)))
    }
    on.close(screen)
    val again =
      on.opens(WkshtActivity::class) { on.main { Note.open(host, path = NOTE, head = HEAD) } }
    on.wait("what's typed, left open") { again.desk?.run { side.film } is Typed }
    on.close(again)
    on.close(host) // or it only comes back when the next one opens it
  }

  /** Notes that can't be made. */
  private fun noNote() {
    val host = on.open(MainActivity::class)
    val folder = File(context.cacheDir, "notes")
    folder.deleteRecursively()
    folder.writeText("in the way")
    on.main {
      Note.open(host, path = "test.999/none.pdf", head = HEAD)
      Note.open(host, path = NOTE, head = HEAD)
    }
    check(folder.delete())
    check(Note.word(NOTE) == "notes page" && Note.word(null) == "wksht")
  }

  companion object {
    private const val CLOSER = 1.3f
    private const val BARE = "test.999|bare"
    const val BESIDE = "beside"
    const val BOOK = "test.999|wksht:ch.01:test"

    /** How long something may take that has to happen, in ms. */
    private const val LONGEST = 20_000L

    const val FILE = "test.999/source/reading/test/chapters/a.book.pdf"
    private const val HEAD = "Notes"
    const val ID = "key"
    private const val LEFT = "LEFT"

    /** Where the PDF library keeps a page it has yet to go to (Guard). */
    private const val LATER = "deferredScrollTarget"

    /** The page the wksht is left at, from 0. */
    private const val LEFT_AT = 3
    private const val NOTE = "test.999/product/notes/lec/2026.12.22/test.999.2026.12.22.notes.pdf"

    /** How long the other one may take to be at the same part, in ms. */
    private const val SOON = 6000L
    private const val AT_REST = "both at rest"
    const val OTHER = "test.999|vid:bbbbbbbbbbb"
    private const val WITH = "wksht"

    /**
     * The list of vids and books, as the main screen's page keeps it, with a book that has turns.
     */
    fun lists(context: Context) {
      val white = IntArray(5) { Color.WHITE }
      Inside.pdf(File(Store.here(context), FILE), *white)
      val turns = JSONArray(listOf(1, 2, 4).map { JSONArray(listOf(it, it)) })
      val section = { n: Int, turn: Int ->
        JSONObject().put(ID, "test.999|s$n").put("title", "Section $n").put("turn", turn)
      }
      val sections = JSONArray(listOf(section(1, 1), section(2, 2), section(3, 0)))
      val book =
        JSONObject()
          .put("file", FILE)
          .put("title", "The book")
          .put("turns", turns)
          .put("sections", sections)
          .put(WITH, Inside.WKSHT)
      val kept = context.getSharedPreferences("vids", Context.MODE_PRIVATE)
      val all = JSONObject(kept.getString("all", null) ?: "{}").put(BOOK, book)
      all.put(BARE, JSONObject().put("file", FILE).put(WITH, Inside.WKSHT))
      Store.vids(context, "$all")
    }
  }
}

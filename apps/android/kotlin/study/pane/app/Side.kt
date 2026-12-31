package study.pane.app

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.annotation.RequiresExtension
import androidx.core.content.edit
import kotlin.math.abs
import kotlin.math.max

/**
 * The window beside the page, while it's open, and the room it leaves for the page.
 *
 * The window is the wksht's vid or book, or what you type in a class.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Side(private val desk: Desk, private val ground: Ground, private val bar: Bar) :
  Beside.Room {
  /** What a docked one takes from the page. */
  private data class Taken(val left: Int = 0, val top: Int = 0, val right: Int = 0)

  /** The window, or nothing. */
  var film: Beside? = null
    private set

  /** Whether the last fit was by height, or nothing if there was none. */
  var isHigh: Boolean? = null

  /** The zoom the last fit by height made: as long as it's that, the page is still so fitted. */
  private var highAt = 0f

  private val screen = desk.screen
  private val sheet = desk.sheet
  private val main = Handler(Looper.getMainLooper())
  private val fits = Runnable(::fit)
  private var room = Taken()

  /** The room it took when the page was last fitted to it. */
  private var had = Taken()

  /** The page you're on while the room for it changes: it's still that one after it. */
  private var held = -1

  /** The page to show once it fits its new room, unless another is asked for meanwhile. */
  private var next = -1

  /** Whether the page was still fitted by height when its room began to change. */
  private var isHeldHigh = false

  private fun saved(): SharedPreferences {
    val name = if (desk.isNote) "typed notes.window" else "book.window"
    return screen.getSharedPreferences(name, Context.MODE_PRIVATE)
  }

  /** Hears that a page was asked for. */
  fun asked(page: Int) {
    if (held >= 0) held = page
    if (next >= 0) next = page
  }

  /** Hears how the page was fitted, and the zoom that made. */
  fun fitted(high: Boolean, zoom: Float) {
    isHigh = high
    highAt = if (high) zoom else 0f
    if (next >= 0) isHeldHigh = high // chosen while the page still waits for its new room
  }

  /** Says whether the page is still as the last fit by height made it, and nobody zoomed since. */
  fun isStillHigh(): Boolean =
    if (next >= 0) isHeldHigh else highAt > 0 && abs(sheet.zoom() / highAt - 1) < NEAR

  /** Says whether a touch is on the window. */
  fun has(event: MotionEvent): Boolean {
    val its = film ?: return false
    val (left, top) = IntArray(2).also(its::getLocationInWindow)
    return event.x >= left &&
      event.x < left + its.width &&
      event.y >= top &&
      event.y < top + its.height
  }

  /** Puts everything where there's room for it. The page starts under the bar. */
  fun place() {
    make()
    film?.lay(width = ground.width, height = ground.height, bar = bar.high())
  }

  private fun make() {
    val its = ground.pages.layoutParams as FrameLayout.LayoutParams
    its.setMargins(room.left, bar.high() + room.top, room.right, 0)
    ground.pages.requestLayout()
  }

  override fun room(left: Int, top: Int, right: Int, settled: Boolean) {
    if (held < 0) {
      isHeldHigh = isStillHigh()
      held = if (next >= 0) next else sheet.page()
    }
    room = Taken(left, top, right)
    make()
    if (!settled) return
    if (had == room) {
      held = -1
    } else {
      had = room
      refit()
    }
  }

  override fun close() {
    toggle()
  }

  // ---- opening and closing it

  /**
   * Opens the window or closes it: the vid plays, and the book is at the wksht's page.
   *
   * What's typed, and the book, are there again the next time if you leave them open.
   */
  fun toggle() {
    if (desk.isNote || !desk.isVid) {
      saved().edit {
        putBoolean(OPEN, film == null)
      }
    }
    if (film == null) open(0) else shut()
  }

  /**
   * Hears that the wksht has just opened, at this page, from 0.
   *
   * Its vid or book opens too if you came from there. So does the book if it was open last time,
   * and it isn't on the computer now.
   */
  fun begin(at: Int) {
    if (film != null) return
    val isAgain = saved().getBoolean(OPEN, false)
    if (desk.isNote) {
      if (isAgain) open(at = 0, page = at)
      return
    }
    val intent = screen.intent
    val isLeft = isAgain && !desk.isVid && !intent.getBooleanExtra(FOLLOWED, false)
    val isWanted = intent.getBooleanExtra(BESIDE, false) || isLeft && !desk.together.isPlaying()
    if (!desk.hasFilm || !isWanted) return
    val from = intent.getIntExtra(BOOK, 0)
    open(at = from, page = at)
    val its = film
    if (its is Vid && intent.getBooleanExtra(STILL, false)) its.pause()
    if (from == 0 || its !is Book) return
    saved().edit {
      putBoolean(OPEN, true)
    }
    val asked = intent.getIntExtra("page", 0)
    val isThere = its.isTogether(book = from, wksht = at + 1)
    val to = if (asked > 0 || isThere) asked else its.wksht(from)
    if (to > 0) sheet.go(to - 1)
    desk.together.opens(book = from, wksht = if (to > 0) to else at + 1)
  }

  /** Opens it at this page of the book. The wksht's page may not be there yet. */
  private fun open(at: Int, page: Int) {
    held = page
    isHeldHigh = highAt > 0
    open(at)
  }

  private fun open(at: Int) {
    had = Taken()
    val its =
      when {
        desk.isNote -> typed()
        desk.isVid -> Vid(screen, desk.key.orEmpty(), this)
        else -> book(at)
      }
    film = its
    ground.addView(its, ground.indexOfChild(bar))
    place()
    desk.together.begin()
    desk.look()
  }

  private fun book(at: Int): Book {
    val key = desk.key.orEmpty()
    val book = Book(screen = screen, key = key, at = at, home = this) { desk.together.soon() }
    val page = sheet.page() + 1
    val from = if (at > 0) at else max(1, book.start(page))
    if (at == 0) book.go(from)
    desk.together.opens(book = from, wksht = page)
    return book
  }

  private fun typed(): Typed {
    // Only what's typed makes room for the keyboard: for the code of a pen's color, the page would
    // turn
    @Suppress("DEPRECATION") // what's newer wants the whole screen laid out another way
    screen.window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    return Typed(screen, Note.of(desk.paper.path.orEmpty()), this)
  }

  private fun shut() {
    val its = film ?: return
    isHeldHigh = isStillHigh()
    held = sheet.page()
    its.close()
    ground.removeView(its)
    film = null
    screen.window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_UNSPECIFIED)
    val was = room
    room = Taken()
    place()
    if (was == room) held = -1 else refit()
    desk.together.begin()
    desk.look()
  }

  /**
   * Fits the page to its new room: by height if it still was, or else by width.
   *
   * A zoom made by hand isn't kept.
   */
  private fun refit() {
    if (film is Book) desk.together.sized()
    next = held
    held = -1
    main.removeCallbacks(fits)
    main.postDelayed(fits, FITS)
  }

  /**
   * Does so, but not before the page has the size that goes with the new room.
   *
   * While a phone turns, it can have no height for a moment.
   */
  private fun fit() {
    if (screen.isDestroyed) return
    if (sheet.isReady && (!sheet.isSized() || ground.isLayoutRequested)) {
      main.postDelayed(fits, SOON)
      return
    }
    val to = next
    next = -1
    if (sheet.isReady) sheet.fit(high = isHigh == true, to = to, stays = isHeldHigh)
  }

  /** Has the screen open again as it is. */
  fun keep(intent: Intent) {
    val its = film
    intent
      .putExtra(BESIDE, its != null && !desk.isNote)
      .putExtra(BOOK, if (its is Book) its.now() else 0)
      .putExtra(FOLLOWED, its == null)
      .putExtra(STILL, its is Vid && !its.isPlaying())
      .putExtra(Sheet.STAYS, isStillHigh())
    isHigh?.let { intent.putExtra(Sheet.HIGH, it) }
  }

  private companion object {
    /** What the screen's intent has. */
    const val BESIDE = "beside"
    const val BOOK = "book"
    const val FOLLOWED = "followed"
    const val STILL = "still"

    /** Whether the window was left open. */
    const val OPEN = "open"

    /** How long until the page is fitted, and until it looks again, in ms. */
    const val FITS = 100L
    const val SOON = 40L

    /** How far a zoom may be off and still be the same one: nobody sees that. */
    const val NEAR = 0.005f
  }
}

package study.pane.app

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.RequiresExtension

/**
 * Keeps the wksht and what it goes with at the same part.
 *
 * That's the vid or the book beside it, or the one that's open on the computer. The wksht never
 * moves while the pen is at work, and a page you pick stays until the vid gets to another one.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Together(private val desk: Desk) {
  /** What was just sent somewhere, and takes a moment to be there. */
  private enum class Sent {
    /** The book opens, and each of them goes to a page of its own: one turned meanwhile counts. */
    OPENS,

    /** Both get another size, and stay where they are. */
    BOTH,
    BOOK,
    WKSHT,
  }

  /** Told that the vid on the computer got to another page, or that another one was opened. */
  val heard: Runnable = Runnable(::hear)

  private val screen = desk.screen
  private val sheet = desk.sheet
  private val main = Handler(Looper.getMainLooper())
  private val look = Runnable(::turn)

  /** The page the vid last turned to. */
  private var turned = 0

  /** The book's page and the wksht's when they last went together. */
  private var bookAt = 0
  private var pageAt = 0
  private var sent: Sent? = null
  private var sentAt = 0L

  /** Says whether the vid or book of this wksht is open on the computer. */
  fun isPlaying(): Boolean = desk.key != null && Follow.vid()?.key == desk.key

  /**
   * Follows it, or stops.
   *
   * Then the pages stay where you put them, and no wksht opens by itself.
   */
  fun follow() {
    Follow.want(screen, !Follow.wanted(screen))
    turned = 0
    desk.rest.forget()
    desk.look()
    turn()
  }

  private fun hear() {
    if (isPlaying()) Follow.acted = desk.key
    desk.look()
    turn()
  }

  /** Hears that there's another vid or book beside it, or none. */
  fun begin() {
    turned = 0
  }

  /** Turns to the vid's page, or goes to the new vid's wksht. */
  fun turn() {
    if (desk.isNote) return // a vid opened on the computer never takes you out of your notes
    val beside = desk.side.film
    if (beside is Book) {
      match(beside)
      return
    }
    if (!Follow.wanted(screen) || !sheet.isReady || !isFree()) return
    val there = Follow.vid()
    when {
      beside is Vid -> if (beside.isPlaying()) go(beside.page()) // the one here goes first
      there == null -> return
      isPlaying() -> go(there.page)
      else -> open(there)
    }
  }

  private fun isFree() = !desk.saves.isBusy() && desk.rest.isFree()

  private fun go(page: Int) {
    if (page <= 0 || page == turned) return
    turned = page
    if (sheet.page() != page - 1) sheet.turn(page - 1)
  }

  private fun open(there: Follow.Vid) {
    val isNew = !desk.isCopy && there.key != Follow.acted
    if (!isNew || Store.file(screen, there.path) == null) return
    desk.saves.save { if (Opener.follow(screen, there)) screen.finish() }
  }

  // ---- the book here

  /**
   * Hears that the book's page or the wksht's changed, or may have.
   *
   * It sees to the other one once that stops.
   */
  fun soon() {
    if (desk.side.film is Book) again(STOPS)
  }

  private fun again(after: Long) {
    main.removeCallbacks(look)
    main.postDelayed(look, after)
  }

  /** Hears that the book opens, at this page of its own, beside this one of the wksht, from 1. */
  fun opens(book: Int, wksht: Int) {
    bookAt = book
    pageAt = wksht
    sent(Sent.OPENS)
  }

  /** Hears that both get another size. That's often a part of the book's opening. */
  fun sized() {
    sent(if (sent == Sent.OPENS) Sent.OPENS else Sent.BOTH)
  }

  private fun sent(what: Sent) {
    sent = what
    sentAt = SystemClock.uptimeMillis()
  }

  /** Has the other one go to the same part, whichever you turned, if it isn't there. */
  private fun match(book: Book) {
    if (!book.isReady() || !sheet.isReady || desk.rest.isDown) return
    val at = book.now()
    val page = sheet.page() + 1
    val sent = sent
    if (sent != null) { // on its way
      if (SystemClock.uptimeMillis() - sentAt < SETTLE) {
        again(SETTLE)
        return
      }
      // The one that was sent is where it is. The other one, and both as the book opens, may have
      // been turned meanwhile, which is seen to now
      if (sent == Sent.BOOK || sent == Sent.BOTH) bookAt = at
      if (sent == Sent.WKSHT) pageAt = page
      this.sent = null
    }
    val isThere = book.isTogether(book = at, wksht = page)
    if (!Follow.wanted(screen)) {
      bookAt = at
      pageAt = page
    } else if (page != pageAt) {
      bookAt = at
      pageAt = page
      val to = if (isThere) 0 else book.start(page)
      if (to > 0) {
        book.go(to)
        sent(Sent.BOOK)
      }
    } else if (at != bookAt && isFree()) { // or the next look sees to it
      bookAt = at
      val to = if (isThere) 0 else book.wksht(at)
      if (to > 0) {
        sheet.turn(to - 1)
        sent(Sent.WKSHT)
      }
    }
  }

  private companion object {
    /** How long a page takes to be there after it was asked for, in ms. */
    const val SETTLE = 700L

    /** How long it's still before turning counts as done, in ms. */
    const val STOPS = 250L
  }
}

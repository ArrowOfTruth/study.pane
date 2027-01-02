package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import androidx.annotation.RequiresExtension
import androidx.core.content.edit
import androidx.pdf.PdfDocument

/**
 * Everything on the wksht screen but the PDF itself: the bar along the top, and what its tools do.
 *
 * It's made once the library's own screen is there.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Desk(
  val screen: WkshtActivity,
  val paper: Paper,
  val sheet: Sheet,
  val rest: Rest,
  private val ground: Ground,
) {
  /** What Done marks: the vid's key for a vid's wksht. */
  val key: String? = screen.intent.getStringExtra("key")

  /** Whether it goes with a vid, and not with a book. */
  val isVid: Boolean = screen.intent.getBooleanExtra("vid", false)

  /** Whether it's what you write in a class (Note), and not a wksht. */
  val isNote: Boolean = Note.isNote(paper.path)

  /** Whether it's only a copy, which goes nowhere. */
  val isCopy: Boolean = screen.intent.hasExtra("copy")

  /** Whether there's something to have beside it. */
  val hasFilm: Boolean = isNote || key != null && (isVid || hasBook(key))

  private val main = Handler(Looper.getMainLooper())
  private val ables = Runnable(::able)
  private var isMade = false
  private var sections: Sections? = null

  val lasso: Lasso = Lasso(screen, sheet)
  val rub: Rub = Rub(screen, sheet, lasso)
  val lifted: Lifted = Lifted(lasso, journal = { paper.journal }, brush = sheet::brush)
  val hand: Hand = Hand(sheet, this)
  val pens: Pens =
    Pens(
      screen = screen,
      toolbar = sheet.annotationToolbar,
      changes = hand::settle,
      changed = ::changed,
    )
  val saves: Saves = Saves(this, ground)
  val together: Together = Together(this)

  /** The answers, if it has any. */
  val over: Over? =
    paper.path?.let { Store.file(screen, Store.answersOf(it)) }?.let { Over(screen, it) }

  private val placed = Look.place(screen) { contents() }
  private val bar =
    Bar(
      activity = screen,
      favorites = pens.scroll,
      home = Look.back(screen, "Done") { screen.leave() },
      place = placed,
    )
  val side: Side = Side(this, ground, bar)
  private val completed = Completed(screen, key, isVid)

  // In the order they're in the bar, and then in the menu
  private val undo =
    bar.tool("Undo", picture(androidx.pdf.R.drawable.undo_drawable)) { sheet.step(forward = false) }
  private val redo =
    bar.tool("Redo", picture(androidx.pdf.R.drawable.redo_drawable)) { sheet.step(forward = true) }

  init {
    fits("Fit page height", isHigh = true)
    fits("Fit page width", isHigh = false)
  }

  private val loop = bar.tool("Lasso", Icons.loop()) { pick() }
  private val answers = over?.let { over ->
    bar.eye(
      name = "Answers",
      icon = Icons.answers(),
      goes = 3,
      color = R.color.accent,
      on = over::on,
      does = ::cover,
    )
  }

  init {
    if (isNote) film("Typed", R.color.accent)
  }

  private val follow =
    bar.menu(
      says = { "Follow the ${if (isVid) "vid" else "book"}" },
      color = R.color.accent,
      on = { Follow.wanted(screen) },
      does = together::follow,
    )

  init {
    if (hasFilm && !isNote) film(if (isVid) "Vid" else "Book", R.color.vid)
  }

  private val marks = key?.let {
    bar.menu(
      says = { "Completed" },
      color = R.color.done,
      on = completed::isDone,
      does = ::mark,
    )
  }
  private val bring = bar.bring { bring(!bar.hasPens()) }
  private val eye =
    bar.eye(HIDE, picture(androidx.pdf.R.drawable.hide_annotation_drawable), 0) { pens.hide() }
  private val more = bar.more { bar.drop(screen) }

  init {
    val pages = sheet.part<FrameLayout>(androidx.pdf.viewer.fragment.R.id.pdfContentLayout)
    for (view in listOfNotNull(rub, lasso, over)) {
      pages.addView(view, FrameLayout.LayoutParams(MATCH, MATCH))
    }
    written(pages)
    bar.resized = Runnable(side::place)
    // Out of sight, neither may go on having the pen: it would erase with nothing to show it
    bar.hidden = Runnable { if (lasso.on() || pens.isErasing()) pens.back() }
    ground.addOnLayoutChangeListener { _, left, top, right, bottom, wasLeft, wasTop, wasRight, was
      ->
      val isSame = right - left == wasRight - wasLeft && bottom - top == was - wasTop
      if (!isSame) main.post(side::place)
    }
    val high = FrameLayout.LayoutParams.WRAP_CONTENT
    ground.addView(bar, FrameLayout.LayoutParams(MATCH, high, Gravity.TOP))
    isMade = true
    side.place()
    look()
  }

  @SuppressLint("ClickableViewAccessibility") // it's for the pen: there's nothing to click
  private fun written(pages: View) {
    pages.setOnTouchListener(hand)
  }

  private fun hasBook(key: String): Boolean {
    val file = Store.vid(screen, key)?.optString("file")
    return !file.isNullOrEmpty() && ReadActivity.can()
  }

  private fun picture(id: Int): Drawable = checkNotNull(screen.getDrawable(id))

  private fun fits(name: String, isHigh: Boolean) {
    bar.says(bar.fit(name, Icons.fit(isHigh), 4) { sheet.fit(isHigh) }) { name }
  }

  private fun film(name: String, color: Int) {
    bar.menu(says = { name }, color = color, on = { side.film != null }) { side.toggle() }
  }

  /** Brings out the tools and the pens in a small window, or puts them away. */
  private fun bring(on: Boolean) {
    if (!bar.isSmall()) return
    bar.bring(on)
    look()
  }

  // ---- how it looks

  /** Hears that another tool is picked, or that there's something else to undo or redo. */
  private fun changed() {
    if (!isMade) return
    if (lasso.on() && pens.isAny()) lasso.on(false)
    look()
  }

  /**
   * Has Undo and Redo look on when there's something to undo or redo.
   *
   * Every tap counts either way, and each is done in its turn (Sheet.step). Neither looks off while
   * that isn't settled: a save makes the library forget, until it's put back (History), and a step
   * that waits its turn will leave something for the other button.
   */
  fun able() {
    main.removeCallbacks(ables)
    if (screen.isDestroyed) return
    val its = sheet.undo
    val isWaiting = sheet.isWaiting()
    val isSoon = isWaiting || saves.isWriting || its?.isBusy == true
    for (tool in listOf(undo, redo)) {
      val isPossible = its?.can(forward = tool === redo) == true
      tool.isOff = !isPossible && !isWaiting && (!isSoon || tool.isOff)
    }
    if (isSoon) main.postDelayed(ables, SOON)
  }

  /** Shows what's on, and what there is now. */
  fun look() {
    Look.press(loop, lasso.on(), R.color.accent)
    loop.invalidate()
    able()
    seen()
    follow.isThere = together.isPlaying() || side.film?.turns() == true
    answers?.view?.let { Look.press(it, isCovered(), R.color.accent) }
    Look.press(eye, !pens.isVisible(), R.color.accent)
    eye.contentDescription = if (pens.isVisible()) HIDE else "Show what I wrote"
    pens.look()
    bar.arrange()
    val isOut = completed.isDone && marks?.isOut() == true // completed, seen without opening it
    more.ink = if (isOut) R.color.done else R.color.text
    more.invalidate()
    more.stateDescription = if (isOut) "Completed" else null
    Look.press(bring, bar.hasPens(), R.color.accent)
  }

  /** Goes by the section the page is in, and says whether that's another one. */
  private fun seen(): Boolean {
    val isOther = completed.at(if (sheet.isReady) sheet.page() + 1 else 1)
    marks?.isThere = completed.isThere()
    return isOther
  }

  /** Hears that another page shows, or may. */
  fun paged() {
    if (!sheet.isReady) return
    val all = if (isNote) "" else "/${paper.pages}" // of notes there are always more
    val words = "P.${sheet.page() + 1}$all"
    if (words.contentEquals(placed.text)) return
    placed.text = words
    placed.stateDescription = words // its name only says what it opens
    if (seen()) look() else bar.arrange()
  }

  // ---- what it does

  /** Takes up the lasso, or the pen before it. */
  private fun pick() {
    if (lasso.on()) {
      lasso.on(false)
      pens.back()
    } else {
      lasso.on(true)
      pens.none()
    }
    look()
  }

  /** Lays the answers over the page, or takes them away. */
  fun cover() {
    over?.show(!isCovered())
    look()
  }

  /** Says whether the answers lie over the page. */
  fun isCovered(): Boolean = over?.on() == true

  private fun contents() {
    sheet.undo?.let { sections?.show(sheet.page(), it, sheet::go) }
  }

  private fun mark() {
    seen()
    completed.mark()
    look()
  }

  // ---- as it opens and closes

  /** Hears that the PDF is open. */
  fun opened(document: PdfDocument) {
    sections = Sections(screen, document)
    paged()
    ground.rest()
  }

  private fun places(): SharedPreferences =
    screen.getSharedPreferences("wksht.pages", Context.MODE_PRIVATE)

  /** Gives the page you were on the last time, from 0. */
  fun place(): Int = places().getInt(paper.file.name, 0)

  /** Says whether something you did isn't on its page yet: ink, a rub, or what the lasso moved. */
  fun isOnItsWay(): Boolean = sheet.isDrawing() || rub.isBusy() || lasso.isBusy()

  /** Says whether a newer copy may take its place. */
  fun isResting(): Boolean {
    val its = sheet.undo
    val isTyping = side.film?.let { it is Typed && it.hasFocus() } == true
    return sheet.isReady &&
      its != null &&
      !its.isBusy &&
      !paper.isFresh &&
      saves.isDone() &&
      !sheet.isChanged() &&
      !isOnItsWay() &&
      !sheet.isWaiting() &&
      !isTyping
  }

  /** Has the screen open again as it is. */
  fun keep(intent: Intent) {
    intent
      .putExtra(Completed.DONE, completed.isDone)
      .putExtra("page", 0)
      .putExtra(Sheet.ANSWERS, isCovered())
      .putExtra(Sheet.HIDDEN, !pens.isVisible())
    side.keep(intent)
    sheet.spot(intent)
  }

  /** Hears that it's being put aside: what you wrote is saved, and goes to OneDrive. */
  fun pause() {
    if (screen.isChangingConfigurations) hand.goes() else hand.settle()
    side.film?.pause()
    places().edit {
      putInt(paper.file.name, sheet.page())
    }
    rub.finish()
    saves.save()
    saves.send()
  }

  /** Lets go of everything. */
  fun close() {
    hand.goes() // what the pen drew while a save went on has no page to wait for anymore
    if (screen.isFinishing) saves.calm() // or a save that failed is still to be tried again
    sheet.close()
    over?.close()
    side.film?.close()
  }

  private companion object {
    const val HIDE = "Hide what I wrote"
    const val MATCH = FrameLayout.LayoutParams.MATCH_PARENT

    /** How long until it looks again, in ms. */
    const val SOON = 100L
  }
}

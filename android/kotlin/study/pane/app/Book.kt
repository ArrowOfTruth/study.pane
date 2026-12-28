package study.pane.app

import android.annotation.SuppressLint
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread
import kotlin.math.max
import org.json.JSONObject

/**
 * The wksht's book beside it, or over it: the chapter's own PDF, to read and not to write on.
 *
 * Its title says which section you're in, which you can mark completed there. Which of its pages
 * goes with which of the wksht's comes from the list: from this place in the book, this wksht page.
 * It opens at this page of the book, from 1, and `moved` hears that another page shows.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Book(
  private val screen: AppCompatActivity,
  key: String,
  at: Int,
  home: Room,
  moved: Runnable,
) : Beside(screen, home, "book", 1, Dock.LEFT, 0.5f) {
  /** From this place in the book, this page of the wksht. */
  private data class Turn(val from: Double, val to: Int)

  private val its = Store.vid(screen, key) ?: JSONObject()
  private val turns =
    its
      .optJSONArray("turns")
      ?.let { all ->
        List(all.length()) { i ->
          val turn = all.optJSONArray(i)
          Turn(from = turn.optDouble(0), to = turn.optInt(1))
        }
      }
      .orEmpty()
  private val place = Place(its.optJSONArray("sections"))
  private val page = Page()
  private val box = FrameLayout(screen).apply { id = generateViewId() }
  private val title = Look.title(screen, its.optString("title", "Book"))
  private val mark: TextView
  private val says =
    Look.text(context = screen, words = "", size = 14f, color = R.color.soft).apply {
      gravity = Gravity.CENTER
      visibility = GONE
    }
  private var isClosed = false

  init {
    mark = Look.word(screen, "") { mark() }
    val head = row()
    head.addView(title, LinearLayout.LayoutParams(0, MATCH, 1f))
    head.addView(mark)
    places(head, title)
    says.setPadding(px(16), 0, px(16), 0)
    val stage = FrameLayout(screen)
    stage.addView(box, LayoutParams(MATCH, MATCH))
    stage.addView(says, LayoutParams(MATCH, MATCH))
    val all = Look.column(screen)
    all.addView(head, LinearLayout.LayoutParams(MATCH, px(ROW)))
    all.addView(stage, LinearLayout.LayoutParams(MATCH, 0, 1f))
    addView(all, LayoutParams(MATCH, MATCH))
    grips()
    page.go(at - 1)
    page.turned = {
      inside()
      if (page.isSettled()) place.keep(context = screen, page = now(), first = page.first)
      moved.run()
    }
    // Only once this is on the screen, where the viewer looks for its place
    main.post(::begin)
    inside()
  }

  private fun isGone() = isClosed || screen.isDestroyed

  private fun begin() {
    if (isGone()) return
    screen.supportFragmentManager
      .beginTransaction()
      .replace(box.id, page)
      .commitNowAllowingStateLoss()
    placed()
  }

  /** Opens it once its window has its size. */
  private fun placed() {
    if (isGone()) return
    if (box.width > 0 && box.height > 0) open() else main.postDelayed(::placed, 16)
  }

  private fun open() {
    val path = its.optString("file")
    val here = Store.file(screen, path)
    if (here != null) {
      page.documentUri = Uri.fromFile(here)
      return
    }
    say("Getting it from OneDrive.")
    thread {
      try {
        val lent = Lent.lend(screen, path)
        main.post { got(lent) }
      } catch (e: IOException) {
        main.post { if (!isGone()) say(Sync.plain(e)) }
      }
    }
  }

  private fun got(file: File) {
    if (isGone()) return
    say("")
    page.documentUri = Uri.fromFile(file)
  }

  private fun say(words: String) {
    says.text = words
    says.visibility = if (words.isEmpty()) GONE else VISIBLE
  }

  override fun shape(): Float = 0.77f // about a book's page

  override fun turns(): Boolean = turns.isNotEmpty()

  // ---- its pages and the wksht's

  /** Says whether it's open. */
  fun isReady(): Boolean = !isClosed && page.pages > 0

  /** Gives the page that shows, from 1. */
  fun now(): Int = page.now + 1

  /** Goes to a page, from 1. */
  fun go(to: Int) {
    page.go(to - 1)
  }

  /** Gives the wksht's page for a page of the book, or 0 if it has none. */
  fun wksht(book: Int): Int = turns.takeWhile { it.from <= book }.lastOrNull()?.to ?: 0

  /** Gives where the wksht's page starts in the book, or 0 if it's nowhere, as the first is. */
  fun start(wksht: Int): Int =
    turns.firstOrNull { it.to == wksht }?.let { max(1, it.from.toInt()) } ?: 0

  /**
   * Says whether they're about the same part.
   *
   * Several of the wksht's pages often go with one of the book's, and the other way around.
   */
  fun isTogether(book: Int, wksht: Int): Boolean =
    turns.withIndex().any { (i, turn) ->
      val end = turns.getOrNull(i + 1)?.from ?: Double.MAX_VALUE
      turn.to == wksht && turn.from < book + 1 && end > book
    }

  // ---- its sections

  private fun inside() {
    place.go(if (page.pages > 0) now() else page.first)
    val section = place.section
    mark.visibility = if (section == null) View.GONE else View.VISIBLE
    if (section == null) return
    say(title, section.optString("title"))
    say(mark, if (place.isDone) "\u2713 Completed" else "Completed")
    mark.contentDescription =
      if (place.isDone) "This section is completed" else "Mark this section completed"
    Look.press(mark, place.isDone, R.color.done)
  }

  /** Marks the section you're in completed, or not. */
  private fun mark() {
    val isDone = !place.isDone
    place.mark(screen, isDone)
    val how = if (isDone) "marked completed." else "not marked completed now."
    Opener.say(screen, "This section is $how")
    inside()
  }

  override fun close() {
    if (isClosed) return
    isClosed = true
    if (!page.isAdded || screen.isFinishing || screen.isDestroyed) return
    if (screen.isChangingConfigurations) return
    screen.supportFragmentManager.beginTransaction().remove(page).commitNowAllowingStateLoss()
  }

  private companion object {
    const val MATCH = LayoutParams.MATCH_PARENT

    /** Writes it, unless it's there already: then nothing is laid out again. */
    fun say(view: TextView, words: String) {
      if (!view.text.contentEquals(words)) view.text = words
    }
  }
}

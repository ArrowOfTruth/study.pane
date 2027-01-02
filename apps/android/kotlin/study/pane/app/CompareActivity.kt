package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.net.Uri
import android.os.Bundle
import android.text.TextUtils
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.graphics.createBitmap
import androidx.core.view.updateLayoutParams
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import org.json.JSONObject

/**
 * Two versions of a wksht beside each other, at the first page where they differ.
 *
 * They're this device's and OneDrive's, to choose between (Sync), or the one here and one that was
 * replaced, to put back (Kept). Both turn together. In a window as narrow as a phone's, one shows
 * at a time, and the other takes its place at the same spot.
 */
internal class CompareActivity : AppCompatActivity() {
  /** The room for one of the two, and what shows it when there's only room for one. */
  private data class Side(val box: View, val tab: TextView)

  private var path = ""
  private val sides = mutableListOf<Side>()

  /** The pages of each, once both are here. */
  private var both = emptyList<Page>()

  /** The pages that differ. */
  private val differ = mutableListOf<Int>()
  private val pair by lazy { Versions(this) }
  private val tabs by lazy { Look.bar(this) }

  /** The line that has one of the two on each half: with much larger text it's one of its own. */
  private val choice by lazy {
    if (Look.needsTwo(resources.configuration)) LinearLayout(this) else tabs
  }
  private val where by lazy { Look.word(this, "", null) }
  private val name by lazy { Look.title(this, path.substringAfterLast('/')) }
  private val before by lazy { Look.word(this, "Previous") { step(-1) } }
  private val next by lazy { Look.word(this, "Next") { step(1) } }
  private val keep by lazy { Look.word(this, "Keep both") { pick("both") } }

  /** The side that shows, while there's only room for one. */
  private var shown = 0

  /** The side that was moved last, which the other one follows. */
  private var touched = 0

  /** Which of the differing pages was gone to. */
  private var at = -1
  private var hasLooked = false
  private var ask: JSONObject? = null
  private var kept: Kept.One? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    WkshtActivity.still()
    super.onCreate(null)
    path = intent.getStringExtra("path").orEmpty()
    val old = intent.getStringExtra("kept")
    if (old == null) {
      ask = Asks.all(this).optJSONObject(path)?.takeIf { !it.has("pick") }
    } else {
      kept = Kept.find(this, old)
    }
    val here = Store.file(this, path)
    if (here == null || ask == null && kept == null) {
      if (old == null && ask == null) Opener.late(this, path)
      finish()
      return
    }
    val all = Look.column(this)
    val back = Look.back(this, if (ask == null) "Done" else "Later") { finish() }
    val bar = bar()
    all.addView(Look.strip(this, back, bar), LinearLayout.LayoutParams(MATCH, WRAP))
    Look.grows(bar, where)
    val high = Look.px(this, Look.HIGH.toFloat())
    all.addView(tabs, LinearLayout.LayoutParams(MATCH, high))
    if (choice !== tabs) {
      tabs.orientation = LinearLayout.VERTICAL
      tabs.updateLayoutParams { height = WRAP }
      tabs.addView(choice, LinearLayout.LayoutParams(MATCH, high))
    }
    ask?.let(::toChoose)
    kept?.let(::toPutBack)
    all.addView(pair, LinearLayout.LayoutParams(MATCH, 0, 1f))
    setContentView(all)
    turned(resources.configuration)
    tell()
    begin(here)
  }

  private fun bar(): LinearLayout {
    val bar = Look.bar(this)
    bar.addView(name, LinearLayout.LayoutParams(0, MATCH, 1f))
    bar.addView(before)
    where.setTextColor(Look.color(this, R.color.soft))
    where.isClickable = false
    where.isSingleLine = true
    where.ellipsize = TextUtils.TruncateAt.END
    bar.addView(where)
    bar.addView(next)
    if (ask != null) bar.addView(keep)
    // a phone with much larger text has no room for the name, and its words need what there is
    if (Look.small(resources.configuration) && Look.needsTwo(resources.configuration)) {
      name.visibility = View.GONE
      where.setPadding(0, 0, 0, 0)
      where.layoutParams = LinearLayout.LayoutParams(0, MATCH, 1f)
    }
    return bar
  }

  private fun toChoose(its: JSONObject) {
    side(short = "This device's", what = "This device's, ${Kept.time(its.optLong("mine"))}") {
      add(words = "Keep this one", whose = ": this device's") { pick("mine") }
    }
    side(short = "OneDrive's", what = "OneDrive's, ${Kept.time(its.optLong("theirs"))}") {
      add(words = "Keep this one", whose = ": OneDrive's") { pick("theirs") }
    }
    val both = Look.word(this, "Keep both") { pick("both") }
    if (choice !== tabs) both.minHeight = Look.px(this, Look.HIGH.toFloat())
    tabs.addView(both)
  }

  private fun toPutBack(its: Kept.One) {
    side(short = "This device's", what = "On this device now") {}
    side(short = "Replaced", what = "Replaced ${its.time}") {
      add(words = "Put it back", whose = "") {
        Opener.back(this@CompareActivity, its)
        finish()
      }
    }
  }

  /** Adds a button to a bar. */
  private fun LinearLayout.add(words: String, whose: String, then: View.OnClickListener) {
    val button = Look.word(context, words, then)
    button.contentDescription = words + whose
    addView(button)
    Look.press(button, true, R.color.accent)
  }

  /** Makes one of the two: what it is, its button, and the room for its pages. */
  private fun side(short: String, what: String, more: LinearLayout.() -> Unit) {
    val me = sides.size
    val bar = Look.bar(this)
    val title = Look.title(this, what)
    bar.addView(title, LinearLayout.LayoutParams(0, MATCH, 1f))
    bar.more()
    val box = FrameLayout(this)
    box.id = View.generateViewId()
    val one = Look.column(this)
    one.addView(bar, LinearLayout.LayoutParams(MATCH, Look.px(this, Look.HIGH.toFloat())))
    Look.grows(bar, title)
    one.addView(box, LinearLayout.LayoutParams(MATCH, 0, 1f))
    pair.addView(one)
    val tab = Look.word(this, short) { flip(me) }
    choice.addView(tab, LinearLayout.LayoutParams(0, MATCH, 1f))
    sides.add(Side(box, tab))
  }

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun begin(here: File) {
    val old = kept?.file
    if (old != null) {
      open(first = here, second = old)
      return
    }
    where.text = "Getting OneDrive's"
    val hash = ask?.optString("there").orEmpty()
    thread {
      try {
        val theirs = Lent.theirs(this, path, hash)
        runOnUiThread { open(first = here, second = theirs) }
      } catch (e: IOException) {
        Opener.say(this, Sync.plain(e))
        runOnUiThread(::finish)
      }
    }
  }

  /** Lays them out for the window: on a phone's there's room for one at a time. */
  private fun turned(window: Configuration) {
    pair.how =
      when {
        window.screenWidthDp >= window.screenHeightDp -> Versions.How.BESIDE
        window.screenWidthDp >= Look.SMALL -> Versions.How.STACKED
        else -> Versions.How.ONE
      }
    val isOne = pair.how == Versions.How.ONE
    tabs.visibility = if (isOne) View.VISIBLE else View.GONE
    name.visibility = if (isOne) View.GONE else View.VISIBLE
    keep.visibility = name.visibility
    val place = where.layoutParams as LinearLayout.LayoutParams
    place.width = if (isOne) 0 else WRAP
    place.weight = if (isOne) 1f else 0f
    where.layoutParams = place
    flip(shown)
  }

  /** Shows this one of the two, at the spot the other one was at. */
  private fun flip(to: Int) {
    val isOne = pair.how == Versions.How.ONE
    if (isOne && to != shown && both.isNotEmpty()) both[to].at(both[shown])
    shown = to
    for ((i, side) in sides.withIndex()) {
      pair.getChildAt(i).visibility = if (!isOne || i == to) View.VISIBLE else View.INVISIBLE
      Look.press(side.tab, i == to, R.color.accent)
    }
    if (isOne) touched = to
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (sides.isNotEmpty()) turned(newConfig)
  }

  override fun onResume() {
    super.onResume()
    Look.whole(this)
  }

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun open(first: File, second: File) {
    if (isDestroyed || isFinishing) return
    both = List(2) { Page() }
    for ((me, page) in both.withIndex()) {
      page.turned = { if (touched == me) both[1 - me].go(page.now) }
      supportFragmentManager
        .beginTransaction()
        .replace(sides[me].box.id, page)
        .commitNowAllowingStateLoss()
      page.documentUri = Uri.fromFile(if (me == 0) first else second)
    }
    where.text = "Looking for what differs"
    thread { look(first, second) }
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN && pair.how != Versions.How.ONE) {
      val place = Rect()
      val on = sides.indexOfFirst {
        it.box.getGlobalVisibleRect(place) && place.contains(event.x.toInt(), event.y.toInt())
      }
      if (on >= 0) touched = on
    }
    return super.dispatchTouchEvent(event)
  }

  // ---- which pages differ

  /** Goes through both, page by page, and says which look different. Not on the main thread. */
  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun look(first: File, second: File) {
    val isRead =
      WkshtActivity.can() &&
        Sheets.tried("compare") {
          Sheets.of(first).use { one -> Sheets.of(second).use { two -> look(one, two) } }
        } != null
    runOnUiThread {
      hasLooked = true
      if (isRead) tell() else where.text = "What differs can't be found"
    }
  }

  private fun look(one: Sheets, two: Sheets) {
    val inBoth = min(one.pages(), two.pages())
    for (page in 0 until max(one.pages(), two.pages())) {
      if (isDestroyed) return
      if (page >= inBoth || !isSame(one, two, page)) runOnUiThread { found(page) }
    }
  }

  private fun found(page: Int) {
    differ.add(page)
    if (at < 0) step(1) else tell()
  }

  /** Goes to the page before or after that differs. */
  private fun step(by: Int) {
    if (differ.isEmpty()) return
    at = (at + by).coerceIn(0, differ.size - 1)
    for (page in both) page.go(differ[at])
    tell()
  }

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun tell() {
    val now = max(0, at)
    where.text =
      when {
        differ.isNotEmpty() -> {
          val sofar = if (hasLooked) "" else " so far"
          "Page ${differ[now] + 1} differs (${now + 1} of ${differ.size}$sofar)"
        }
        hasLooked -> "No page looks different"
        else -> ""
      }
    before.alpha = if (at > 0) 1f else DIM
    next.alpha = if (at < differ.size - 1) 1f else DIM
  }

  // ---- choosing

  private fun pick(which: String) {
    val its = ask ?: return
    val isTaken =
      Sync.answer(
        context = this,
        path = path,
        pick = which,
        here = its.optString("here"),
        there = its.optString("there"),
      )
    if (isTaken) {
      val other = "The other one stays in Settings for ${Kept.DAYS} days, if there's writing on it."
      Opener.say(this, if (which == "both") "Both are kept." else other)
    } else {
      Opener.late(this, path)
    }
    finish()
  }

  override fun finish() {
    super.finish()
    Opener.still(this)
  }

  companion object {
    private const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT
    private const val WRAP = LinearLayout.LayoutParams.WRAP_CONTENT
    private const val DIM = 0.4f

    /** How wide each page is drawn to compare. */
    private const val WIDE = 816

    /** How much a color may be off, and how many dots of a page may be more than that. */
    private const val SAME = 24
    private const val FEW = 4

    /** Has you choose between the two versions of a wksht that changed in both places. */
    fun ask(context: Context, path: String) {
      context.startActivity(
        Intent(context, CompareActivity::class.java)
          .putExtra("path", path)
          .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION),
      )
    }

    /** Shows one that was replaced, beside the one there now. */
    fun look(context: Context, one: Kept.One) {
      context.startActivity(
        Intent(context, CompareActivity::class.java)
          .putExtra("path", one.path)
          .putExtra("kept", one.file.name)
          .addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION),
      )
    }

    /** Says whether a page looks the same in both. */
    private fun isSame(one: Sheets, two: Sheets, page: Int): Boolean {
      val size = one.size(page)
      if (size != two.size(page)) return false
      val high = max(1, (WIDE.toFloat() * size.height / size.width).roundToInt())
      val (first, second) =
        listOf(one, two).map { its ->
          val bitmap = createBitmap(width = WIDE, height = high)
          bitmap.eraseColor(Color.WHITE)
          its.draw(page, bitmap)
          bitmap
        }
      val isSame = first.sameAs(second) || isClose(one = dots(first), two = dots(second))
      first.recycle()
      second.recycle()
      return isSame
    }

    private fun dots(bitmap: Bitmap): IntArray {
      val dots = IntArray(bitmap.width * bitmap.height)
      bitmap.getPixels(dots, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
      return dots
    }

    private fun isClose(one: IntArray, two: IntArray): Boolean {
      var far = 0
      for (i in one.indices) {
        if (one[i] != two[i] && isFar(one = one[i], two = two[i]) && ++far > FEW) return false
      }
      return true
    }

    private fun isFar(one: Int, two: Int): Boolean =
      abs(Color.red(one) - Color.red(two)) > SAME ||
        abs(Color.green(one) - Color.green(two)) > SAME ||
        abs(Color.blue(one) - Color.blue(two)) > SAME
  }
}

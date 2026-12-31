package study.pane.app

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.annotation.ChecksSdkIntAtLeast
import androidx.appcompat.app.AppCompatActivity
import java.io.File

/**
 * A PDF to read: a book at its section, or a wksht's answers or slides. It can't be changed here.
 *
 * Its bar is the same as on a wksht: the way back, then Search, Wksht, which opens a book's wksht
 * with the book beside it, Highlight, which hides and shows the spot you came for, Mark completed
 * for a book's section, and which page it is. A book's title is the section you're in, and it opens
 * again at the page you stopped at.
 */
internal class ReadActivity : AppCompatActivity() {
  private val page = Page()
  private val at by lazy { Look.place(this, null) }
  private val name by lazy { Look.title(this, "") }
  private var mark: TextView? = null
  private var light: TextView? = null
  private var key: String? = null
  private var isDone = false
  private var isSmall = false

  private var place = Place(null)
  private val half = Half(this)

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    page.grip?.touch(event)
    return super.dispatchTouchEvent(event)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    WkshtActivity.still()
    super.onCreate(null)
    if (intent.getBooleanExtra("apart", false)) half.begins()
    val file = Store.file(this, intent.getStringExtra("path"))
    if (file == null) {
      finish()
      return
    }
    onBackPressedDispatcher.addCallback(this, Back())
    key = intent.getStringExtra("key")
    isDone = intent.getBooleanExtra("done", false)
    isSmall = Look.small(resources.configuration)
    name.text = intent.getStringExtra("title") ?: file.name
    val box = FrameLayout(this)
    box.id = View.generateViewId()
    val all = Look.column(this)
    all.addView(strip(bar()), LinearLayout.LayoutParams(MATCH, WRAP))
    all.addView(box, LinearLayout.LayoutParams(MATCH, 0, 1f))
    setContentView(all)
    marked()
    show(file, box)
  }

  /** Makes the bar's part that moves. */
  private fun bar(): LinearLayout {
    val bar = Look.bar(this)
    bar.addView(name, LinearLayout.LayoutParams(0, MATCH, 1f))
    bar.addView(
      Look.word(this, "Search") { page.isTextSearchActive = !page.isTextSearchActive },
    )
    if (page.marks(intent.getStringExtra("marks"), intent.getIntExtra("page", 0))) {
      val word = Look.word(this, "Highlight") { light() }
      light = word
      bar.addView(word)
      Look.press(word, true, R.color.accent)
    }
    key?.let { inBook(bar, it) }
    return bar
  }

  /** Finds the book's sections, if it's a book, and adds what's for one to the bar. */
  private fun inBook(bar: LinearLayout, its: String) {
    val of = Store.vid(this, its)?.optString("of")
    val book = of?.let { Store.vid(this, it) }
    if (of != null && book != null) {
      place = Place(book.optJSONArray("sections"))
      place.begin(its)
      // On a phone there's no room for both this and Highlight
      if (Opener.wkshtOf(this, of) != null && (light == null || !isSmall)) {
        bar.addView(Look.word(this, "Wksht") { wksht(of) })
      }
    }
    val word = Look.word(this, "") { mark() }
    mark = word
    bar.addView(word)
  }

  /** Puts the way back before the bar, and which page it is after it. */
  private fun strip(bar: LinearLayout): LinearLayout {
    val strip = Look.strip(this, Look.back(this, "Done") { finish() }, bar)
    val place = LinearLayout.LayoutParams(WRAP, Look.px(this, Look.HIGH.toFloat()))
    place.leftMargin = Look.gap(this)
    if (isSmall) {
      val pad = Look.px(this, 10f)
      at.setPadding(pad, 0, pad, 0)
    }
    at.isClickable = false
    strip.addView(at, place)
    return strip
  }

  @SuppressLint("SetTextI18n") // the app speaks one language
  private fun show(file: File, box: View) {
    page.first = intent.getIntExtra("page", 0)
    page.name = file.name
    page.turned = {
      at.text = "P.${page.now + 1}/${page.pages}"
      inside()
      keepPlace()
    }
    supportFragmentManager.beginTransaction().replace(box.id, page).commitNow()
    page.documentUri = Uri.fromFile(file)
  }

  override fun onResume() {
    super.onResume()
    Look.whole(this)
  }

  private fun keepPlace() {
    if (page.isSettled()) place.keep(context = this, page = page.now + 1, first = page.first)
  }

  /** Makes the title and Mark completed those of the section you're in. */
  private fun inside() {
    if (!place.go(page.now + 1)) return
    val section = place.section ?: return
    key = section.optString("key")
    isDone = place.isDone
    name.text = section.optString("title")
    marked()
  }

  /**
   * Opens its wksht, with the book beside it, at the same place.
   *
   * That's where the section starts, if you're still there.
   */
  private fun wksht(of: String) {
    val now = page.now + 1
    val turn = place.section?.takeIf { now == it.optInt("first") }?.optInt("turn") ?: 0
    Opener.beside(activity = this, key = of, page = turn, book = now)
  }

  private fun light() {
    page.light(!page.isLit)
    light?.let { Look.press(it, page.isLit, R.color.accent) }
  }

  /** Marks the book's section read, or not. The main screen writes it down. */
  private fun mark() {
    isDone = !isDone
    if (place.section == null) {
      key?.let { Store.mark(this, it, isDone) }
      MainActivity.poke()
    } else {
      place.mark(this, isDone)
    }
    val how = if (isDone) "marked completed." else "not marked completed now."
    Opener.say(this, "This section is $how")
    marked()
  }

  private fun marked() {
    val word = mark ?: return
    word.text =
      when {
        isSmall -> "\u2713"
        isDone -> "\u2713 Completed"
        else -> "Completed"
      }
    word.contentDescription = if (isDone) "Completed" else "Mark completed"
    Look.press(word, isDone, R.color.done)
  }

  private inner class Back : OnBackPressedCallback(true) {
    override fun handleOnBackPressed() {
      if (page.isTextSearchActive) page.isTextSearchActive = false else finish()
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    half.placed()
  }

  /** Closes it, once it has its half when it's beside another one. */
  override fun finish() {
    half.close {
      half.goes()
      super.finish()
      Opener.still(this)
    }
  }

  override fun onStart() {
    super.onStart()
    half.shown()
  }

  override fun onStop() {
    super.onStop()
    half.hidden()
  }

  override fun onDestroy() {
    super.onDestroy()
    half.gone()
  }

  override fun onPause() {
    page.keep()
    keepPlace()
    super.onPause()
  }

  companion object {
    private const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT
    private const val WRAP = LinearLayout.LayoutParams.WRAP_CONTENT

    /** The version of Android's PDF part that Google's viewer needs. */
    const val NEEDS: Int = 13

    /** Says whether this device's Android can show a PDF here. */
    @ChecksSdkIntAtLeast(api = NEEDS, extension = Build.VERSION_CODES.S)
    fun can(): Boolean = WkshtActivity.has() >= NEEDS
  }
}

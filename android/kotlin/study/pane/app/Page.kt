package study.pane.app

import android.content.Context
import android.content.SharedPreferences
import android.graphics.RectF
import android.os.Bundle
import android.util.SparseArray
import android.view.View
import android.widget.ProgressBar
import androidx.core.content.edit
import androidx.core.util.size
import androidx.pdf.Highlight
import androidx.pdf.PdfDocument
import androidx.pdf.PdfRect
import androidx.pdf.view.PdfView
import androidx.pdf.viewer.fragment.PdfViewerFragment
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONException

/** A PDF's pages to read, in Google's viewer: which one shows, and what stands out on one. */
internal class Page : PdfViewerFragment() {
  private var pdf: PdfView? = null

  /** What makes the bar at the side easy to take hold of, once the pages are there. */
  var grip: Grip? = null
    private set

  /** The page it opens at, from 1, or 0 for where you stopped. */
  var first: Int = 0

  /** How many there are, or 0 as long as it isn't open. */
  var pages: Int = 0
    private set

  /** The page that shows, from 0. */
  var now: Int = 0
    private set

  /** What to remember the page by, if it should be. */
  var name: String? = null

  /** What hears that another page shows. */
  var turned: (() -> Unit)? = null

  /** Whether the spot you came for stands out. */
  var isLit: Boolean = true
    private set

  /** The page that was gone to last. */
  private var aim = 0
  private var hasBegun = false

  /** What you came for, as parts of its page: it's only drawn over it. */
  private val spots = mutableListOf<RectF>()

  /** The page they're on. */
  private var spotOn = -1

  /** Whether the library has them. */
  private var isThere = false
  private var isSearching = false

  /**
   * The page being gone to, until its top is where it should be.
   *
   * The library puts a page's middle in the middle, which hides the top of one that's taller than
   * the screen.
   */
  private var topOf = -1

  /** The page whose top is at the top, until you move it. It's there in another size too. */
  private var topped = -1

  /** How large the view was then. */
  private var wide = 0
  private var tall = 0

  /** Where the pages were, and how far down the book, when that last changed. */
  private var shown = SparseArray<RectF>()
  private var shownY = 0

  /** Says whether it's where it was sent. */
  fun isSettled(): Boolean = pages > 0 && topOf < 0 && (first < 1 || hasBegun)

  /** Goes to the very spot another one shows, as close up. */
  fun at(other: Page) {
    val here = pdf
    val there = other.pdf
    if (here == null || there == null || pages == 0 || other.pages == 0) return
    here.zoom = there.zoom
    here.scrollTo(x = there.scrollX, y = there.scrollY)
  }

  /** Goes to a page, from 0: at once, or when it opens. */
  fun go(to: Int) {
    aim = to
    if (pages > 0 && to != now) jump(to.coerceIn(0, pages - 1)) else first = to + 1
  }

  /**
   * Takes what stands out: [[left, top, right, bottom], ...], and the page it's on, from 1.
   *
   * It says whether there's anything.
   */
  fun marks(its: String?, on: Int): Boolean {
    try {
      val all = JSONArray(its ?: "[]")
      for (i in 0 until all.length()) {
        val (left, top, right, bottom) = List(4) { all.getJSONArray(i).getDouble(it).toFloat() }
        spots.add(RectF(left, top, right, bottom))
      }
    } catch (_: JSONException) {
      spots.clear()
    }
    spotOn = if (spots.isEmpty()) -1 else on - 1
    return spots.isNotEmpty()
  }

  /** Hides them, or shows them again: then it goes back to them too. */
  fun light(on: Boolean) {
    isLit = on
    isThere = false
    light()
    if (on && !isSeen()) {
      aim = spotOn
      jump(spotOn)
    }
  }

  /** Says whether the first of them is on the screen. */
  private fun isSeen(): Boolean {
    val view = pdf ?: return false
    val place = shown.get(spotOn) ?: return false
    val spot = spots.first()
    return place.top + spot.top * place.height() >= 0 &&
      place.top + spot.bottom * place.height() <= view.height
  }

  /**
   * Gives them to the library, in the page's own measure.
   *
   * That's once the page shows: only then its size is known.
   */
  private fun light() {
    val view = pdf ?: return
    if (spotOn < 0 || isThere || isSearching) return
    val place = shown.get(spotOn) ?: return
    isThere = true
    val wide = place.width() / view.zoom
    val high = place.height() / view.zoom
    val lit = if (isLit) spots else emptyList()
    view.setHighlights(
      lit.flatMap { spot ->
        box(
          RectF(
            spot.left * wide - AROUND,
            spot.top * high - 1,
            spot.right * wide + AROUND,
            spot.bottom * high + 1,
          ),
        )
      },
    )
  }

  /** Gives what's drawn for one: what fills it, and its four edges. */
  private fun box(spot: RectF): List<Highlight> {
    val fill = Look.color(requireContext(), R.color.mark)
    val edge = Look.color(requireContext(), R.color.soft)
    val edges =
      listOf(
        RectF(spot.left, spot.top, spot.right, spot.top + EDGE),
        RectF(spot.left, spot.bottom - EDGE, spot.right, spot.bottom),
        RectF(spot.left, spot.top, spot.left + EDGE, spot.bottom),
        RectF(spot.right - EDGE, spot.top, spot.right, spot.bottom),
      )
    return listOf(Highlight(PdfRect(spotOn, spot), fill)) +
      edges.map { Highlight(PdfRect(spotOn, it), edge) }
  }

  private fun jump(to: Int) {
    val view = pdf ?: return
    topOf = to
    Guard.sized(view) {
      if (topOf == to) { // or it was sent to another one since
        view.scrollToPage(to)
        view.postDelayed(::top, 100) // if it was there already, nothing says so
      }
    }
  }

  private fun top() {
    val view = pdf
    if (topOf < 0 || view == null) return
    val place = shown.get(topOf) ?: return // not there yet
    val isSpot = topOf == spotOn && isLit
    topOf = -1
    // It's there now: a page that fits doesn't move again, so nothing else would say so
    view.post { turned?.invoke() }
    if (place.height() <= view.height) return
    topped = if (isSpot) -1 else aim
    // The spot, with what's before it above
    val down = if (isSpot) max(0f, spots.first().top * place.height() - view.height / 4f) else 0f
    view.scrollTo(x = view.scrollX, y = (shownY + place.top + down).roundToInt())
  }

  private fun sized(width: Int, height: Int) {
    if (width == wide && height == tall) return
    wide = width
    tall = height
    val to = if (topOf >= 0) topOf else topped // one it's on its way to counts too
    if (to < 0 || pages == 0) return
    pdf?.post {
      aim = to
      jump(to)
    }
  }

  /** Forgets the page whose top was at the top, once you moved it. */
  private fun moved(view: PdfView) {
    if (topped < 0 || topOf >= 0 || view.width != wide || view.height != tall) return
    val place = shown.get(topped)
    if (place != null && abs(place.top) > 8) topped = -1
  }

  override fun onPdfViewCreated(pdfView: PdfView) {
    super.onPdfViewCreated(pdfView)
    pdf = pdfView
    grip = Grip(pdfView)
    Guard.watch(pdfView)
    pdfView.addOnLayoutChangeListener { _, left, top, right, bottom, _, _, _, _ ->
      sized(width = right - left, height = bottom - top)
    }
    pdfView.addOnViewportChangedListener(Viewport(pdfView))
  }

  private inner class Viewport(private val view: PdfView) : PdfView.OnViewportChangedListener {
    override fun onViewportChanged(
      firstVisiblePage: Int,
      visiblePagesCount: Int,
      pageLocations: SparseArray<RectF>,
      zoomLevel: Float,
    ) {
      now = most(places = pageLocations, first = firstVisiblePage, high = view.height, aim = aim)
      shown = pageLocations.clone()
      shownY = view.scrollY
      light()
      if (topOf >= 0) view.post(::top) else moved(view)
      if (pages > 0) turned?.invoke()
    }
  }

  override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
    super.onViewCreated(view, savedInstanceState)
    val waits =
      view.findViewById<ProgressBar>(androidx.pdf.viewer.fragment.R.id.pdfLoadingProgressBar)
    waits?.indeterminateDrawable = null // a spinner
    Look.plain(view)
    if (spotOn >= 0) view.viewTreeObserver.addOnGlobalLayoutListener(::searched)
  }

  /** The search marks what it finds the same way, and takes all of it away when it closes. */
  private fun searched() {
    if (isTextSearchActive == isSearching) return
    isSearching = !isSearching
    isThere = false
    if (!isSearching) pdf?.postDelayed(::light, 300)
  }

  private fun places(): SharedPreferences =
    requireContext().getSharedPreferences("read.pages", Context.MODE_PRIVATE)

  /** Remembers the page. */
  fun keep() {
    val its = name
    if (pages > 0 && its != null) {
      places().edit {
        putInt(its, now)
      }
    }
  }

  override fun onLoadDocumentSuccess(document: PdfDocument) {
    super.onLoadDocumentSuccess(document)
    pages = document.pageCount
    isToolboxVisible = false // its button would open another app
    val at =
      when {
        first > 0 -> first - 1
        name == null -> 0
        else -> places().getInt(name, 0)
      }
    if ((at > 0 || at == spotOn) && at < pages) {
      aim = at
      pdf?.post { jump(at) }
    }
    pdf?.postDelayed({ hasBegun = true }, 700)
  }

  override fun onLoadDocumentError(error: Throwable) {
    super.onLoadDocumentError(error)
    Opener.say(requireActivity(), "That file can't be opened: ${error.message.orEmpty()}")
  }

  companion object {
    /** How far what stands out reaches past its spot, and how thick its edge is, in points. */
    private const val AROUND = 1.5f
    private const val EDGE = 0.8f

    /**
     * Gives the page that shows the most.
     *
     * When some show as much, as when a phone's screen has room for several, it's the one that was
     * gone to last, or else the first of them.
     */
    fun most(places: SparseArray<RectF>, first: Int, high: Int, aim: Int): Int {
      var most = places.get(aim)?.let { max(0f, shows(it, high)) } ?: 0f
      var best = if (most > 0) aim else first
      for (i in 0 until places.size) {
        val shows = shows(places.valueAt(i), high)
        if (shows > most + 1) {
          most = shows
          best = places.keyAt(i)
        }
      }
      return best
    }

    private fun shows(place: RectF, high: Int) =
      min(place.bottom, high.toFloat()) - max(place.top, 0f)
  }
}

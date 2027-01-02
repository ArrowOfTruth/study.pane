package study.pane.app

import android.content.Intent
import android.graphics.RectF
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Log
import android.util.SparseArray
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.ProgressBar
import androidx.annotation.RequiresExtension
import androidx.core.graphics.ColorUtils
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.authoring.InProgressStrokesFinishedListener
import androidx.ink.authoring.InProgressStrokesView
import androidx.ink.brush.Brush
import androidx.ink.strokes.Stroke
import androidx.pdf.PdfDocument
import androidx.pdf.PdfWriteHandle
import androidx.pdf.R as PdfR
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.highlights.models.HighlightState
import androidx.pdf.ink.EditableDocumentViewModel
import androidx.pdf.ink.EditablePdfViewerFragment
import androidx.pdf.ink.WetStrokesViewTouchHandler
import androidx.pdf.ink.state.AnnotationDrawingMode
import androidx.pdf.ink.util.toInkBrush
import androidx.pdf.view.PdfView
import androidx.pdf.viewer.fragment.R as ViewerR
import androidx.test.espresso.idling.CountingIdlingResource
import java.lang.reflect.Method
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.launch

/** The PDF itself: the library's own screen, with the app's undo, pencil, and page keys. */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Sheet : EditablePdfViewerFragment(), Lasso.Home {
  /** The library's view of the pages, once it's there. */
  var pdf: PdfView? = null
    private set

  /** Hears each touch, for the handle at the side. */
  var grip: Grip? = null
    private set

  override var undo: History? = null
    private set

  /** Whether the PDF is open. */
  var isReady: Boolean = false
    private set

  /** What the library knows about it. */
  val model: EditableDocumentViewModel
    get() = documentViewModel

  override val ink: AnnotationsView?
    get() = History.find(Reflected.MARKS_VIEW, of = this) as? AnnotationsView

  /** The screen it's on. A save can still go on once that's gone, and needs it until then. */
  private var home: WkshtActivity? = null
  private val desk: Desk?
    get() = home?.desk

  /**
   * Tells the library which pen to write with. It keeps this to itself.
   *
   * If a newer one doesn't have it any more, a stroke that waited is written with the pen in use.
   */
  private val lends: Method? = Reflected.PEN_SETTER.takeIf { it.isThere() }?.method()

  /** The PDF, as the library is to read and change it. */
  private var steady: Steady? = null

  /** Counts the strokes that were started and aren't handed over yet. */
  private val strokes = CountingIdlingResource("strokes")
  private var pencil: Pencil? = null

  /** The same strokes, noted here: for when the library doesn't hand them over. */
  private val wet by lazy { Wet(its(Reflected.PEN_HANDLER) as WetStrokesViewTouchHandler) }

  private val lates = Runnable(::late)

  /** Whether some were put on their pages from there. The library's count is wrong since then. */
  private var isGiven = false
  private val marking = Marking()

  /** The library's view that has the marks along words until they're on their page. */
  private val lights: Any?
    get() = ink?.let { History.find(Reflected.LIGHTS, of = it) }

  /** The strokes the eraser leaves, for as long as they may not be on their page yet. */
  private val staying = mutableListOf<Staying>()
  private var pages = 0

  /** The page asked for last: it takes a moment to be there. */
  private var aim = 0

  /** The last page with a real size: while a phone turns, nothing shows for a moment. */
  private var here = 0

  private val main = Handler(Looper.getMainLooper())

  /** The steps that wait: whether each is a Redo. */
  private val steps = ArrayDeque<Boolean>()

  /** Whether the page it was turned to still has to be made as high as the screen. */
  private var isRising = false

  /** Whether a save goes on, beside the screen's own work (apply). */
  private var isBeside = false

  private fun its(name: Reflected) = History.get(name, of = this)

  /** Gives a part of the library's screen. */
  fun <T : View> part(id: Int): T = requireView().findViewById(id)

  /** Says whether anything was written or changed since the last save. */
  fun isChanged(): Boolean = undo?.isChanged() ?: hasUnsavedChanges

  /**
   * Says whether strokes are still in the live layer, or marks along words.
   *
   * The library hands them to the PDF a moment after the pen lifts, and a save before then would
   * lose them. (Its flush() does it at once, but can crash the pen's drawing.)
   */
  fun isDrawing(): Boolean = isInking() || isShading() || isMarking()

  /** Says whether a pencil's stroke is still being cut into shapes. */
  fun isShading(): Boolean = pencil?.isBusy() == true

  private fun isInking(): Boolean = if (isGiven) wet.isAny() else !strokes.isIdleNow

  /**
   * Hears what the pen has just drawn, and whether it was a mark along words before that.
   *
   * The library finds that out in between two touches, and lets go of the ink then.
   */
  fun hear(event: MotionEvent, wasMark: Boolean) {
    if (!isInking()) wet.clear()
    val isFirst = event.actionMasked == MotionEvent.ACTION_DOWN
    wet.hear(event, isMark = wasMark && !isFirst || isMark())
    if (event.actionMasked == MotionEvent.ACTION_UP) lates(LATE)
  }

  /** Says whether the library began a stroke when the pen came down then. */
  fun hasBegun(down: Long): Boolean = wet.began == down

  private fun lates(after: Long) {
    main.removeCallbacks(lates)
    main.postDelayed(lates, after)
  }

  /**
   * Puts what the library still keeps on its page, once the pen has rested for a moment.
   *
   * Until it's there, no save has it, and nobody would know: it's seen all the same. The library
   * hands all over by itself half a second after the last, so this waits a little longer. Never
   * while you write: everything on the page is drawn again then, which takes long on a full one.
   * The journal has each since the pen was lifted.
   */
  @Suppress("TooGenericExceptionCaught") // Google's library can, in any way. The next save says so
  private fun late() {
    if (!isInking() || !wet.isLeft()) return
    val isResting = desk?.run { rest.isStill(LATE) } != false
    if (!isResting || isApplyEditsInProgress) { // it would forget it
      lates(SOON)
      return
    }
    try {
      give(isAll = false)
    } catch (e: Exception) {
      Log.e(TAG, "a stroke can't be put on its page", e)
    }
  }

  /**
   * Puts what the library hasn't handed over on its page, as it was drawn.
   *
   * A stroke the pen is still on counts only when it's now or never: when you leave.
   */
  fun give(isAll: Boolean) {
    val pencil = pencil
    if (pencil == null || !isInking()) return
    val its = wet.strokes(isAll && !isMark())
    if (its.isEmpty()) return
    Log.w(TAG, "strokes the ink library kept: ${its.size}")
    isGiven = true
    pencil.give(its)
    wet.given(its.keys)
  }

  /**
   * Says whether a mark along words isn't on its page yet.
   *
   * It is while the pen is on it, and then for as long as the library reads the words. One whose
   * words couldn't be read stays in the library's list for good, so that alone says nothing.
   */
  private fun isMarking(): Boolean {
    val lights = lights ?: return false
    val isOn = desk?.run { rest.isDown || hand.isEnding() } == true
    if (isOn && mark(lights) in marks(lights)) return true
    return marking.isBusy(jobs().toSet())
  }

  /** Gives what the library is still finding out for its marks, in the order it began. */
  private fun jobs(): List<Job> {
    val lights = lights ?: return emptyList()
    val scope = History.find(Reflected.LIGHTS_JOBS, of = lights) as? CoroutineScope
    val all = scope?.run { coroutineContext[Job] }?.children.orEmpty()
    return all.drop(1).toList() // the first is there for as long as the view is
  }

  /**
   * Does this once the library is done with the mark along words that was just ended.
   *
   * It does all of it in one job, the newest. If that's cancelled, as when the screen goes, the
   * mark may still have been to come, so then this isn't done.
   */
  fun afterMark(does: () -> Unit) {
    val job = jobs().lastOrNull() ?: return does()
    job.invokeOnCompletion { cause -> if (cause == null) main.post(does) }
  }

  /** Gives the mark the pen is on. */
  private fun mark(lights: Any): Any? {
    val marker = History.find(Reflected.LIGHTS_HANDLER, of = lights) ?: return null
    return History.find(Reflected.LIGHT, of = marker)
  }

  /** Says whether the library is still to find out if the mark the pen is on began on words. */
  fun isAsking(): Boolean {
    val lights = lights ?: return false
    val its = marks(lights)[mark(lights)] as? HighlightState
    return its?.isClaimed == false
  }

  /** Says whether what the pen is on is a mark along words: there's no ink of it then. */
  fun isMark(): Boolean {
    val lights = lights ?: return false
    return (marks(lights)[mark(lights)] as? HighlightState)?.isClaimed == true
  }

  /**
   * Lets go of the mark along words the pen is on, at this touch: only its ink stays.
   *
   * The library stops asking too. An answer that came after that would count for the next stroke,
   * whichever pen it's of: it could be only a mark then, or only ink, or nothing at all.
   */
  fun unmark(at: MotionEvent) {
    jobs().lastOrNull()?.cancel() // the mark's own is the newest: no other can begin meanwhile
    val off = MotionEvent.obtain(at)
    off.action = MotionEvent.ACTION_CANCEL
    (lights as? View)?.onTouchEvent(off)
    off.recycle()
  }

  /** Gives the library's list of the marks that aren't on their page. */
  private fun marks(lights: Any) = History.get(Reflected.LIGHTS_ALL, of = lights) as Map<*, *>

  /** Follows the stroke that's being written: the eraser has to leave it (Hand). */
  fun stays(): Staying {
    val brush = its(Reflected.PEN_HANDLER)
    val lights = checkNotNull(lights)
    val now =
      Staying(
        ink = History.find(Reflected.STROKE, of = brush),
        mark = mark(lights),
        marks = marks(lights),
      )
    staying.removeAll { !it.isComing() }
    staying.add(now)
    return now
  }

  private inner class Marks : AnnotationsView.OnAnnotationEditListener {
    override fun onAnnotationCreated(annotation: PdfAnnotation) {
      val last = undo?.latest().orEmpty()
      for (its in staying) its.marked(last)
    }

    /** Then there is none (isMarking). */
    override fun onAnnotationError(throwable: Throwable) {
      desk?.run { lifted.unmarked() }
    }
  }

  /**
   * Hears what the library hands over, and says whether it can be put on its page now.
   *
   * While a save goes on it would be forgotten. The pen waits then, but when the screen goes, the
   * library hands over all it has at once. What was noted here is put there afterward (give).
   */
  private fun takes(ids: Set<InProgressStrokeId>): Boolean {
    if (isApplyEditsInProgress) isGiven = true else wet.given(ids)
    return !isApplyEditsInProgress
  }

  /** Puts one there. The journal has had it since the pen was lifted (Lifted). */
  private fun made(id: InProgressStrokeId, stroke: Stroke, puts: () -> Unit) {
    val adds = { early: Journal.Early? -> undo?.made(stroke, early, puts) ?: puts() }
    desk?.run { lifted.put(wet.down(id), adds) } ?: adds(null)
  }

  private fun cuts(id: InProgressStrokeId, stroke: Stroke, page: Int): () -> List<PdfAnnotation> =
    desk?.run { lifted.cut(wet.down(id), stroke, page) } ?: { Shading.of(stroke, page) }

  private fun placed(ids: List<InProgressStrokeId>, isAny: Boolean) {
    desk?.run { lifted.drop(ids.mapNotNull(wet::down)) } // there was nothing to put there
    wet.placed(ids)
    for (its in staying) {
      its.inked(ids) { back -> if (isAny) undo?.latest(back).orEmpty() else emptyList() }
    }
  }

  override fun isWriting(): Boolean = desk?.run { saves.isWriting } != false

  override fun isSaving(): Boolean = isWriting() || isDrawing()

  override fun rubs(): List<Sweep> = desk?.run { rub.waiting() }.orEmpty()

  // ---- its pages

  /** Goes to a page, from 0. */
  fun go(to: Int) {
    val pdf = pdf
    if (!isReady || pdf == null) return
    desk?.run { hand.settle() }
    isRising = false
    aim = to.coerceIn(0, pages - 1)
    desk?.run { side.asked(aim) }
    Guard.go(pdf) { aim }
  }

  /**
   * Stays at the page that shows, though the wksht may still have been on its way to another one.
   *
   * It's for the pen, and for a finger that moves the page: neither may have it jump away.
   */
  fun stay() {
    val pdf = pdf
    if (pdf == null || !Guard.stay(pdf)) return
    aim = page()
    desk?.run { side.asked(aim) }
  }

  /**
   * Turns to a page, from 0, as the vid or the book beside it does.
   *
   * One that was as high as the screen stays so. That may still be on its way from the turn before.
   */
  fun turn(to: Int) {
    val isHigh = isRising || desk?.run { side.isStillHigh() } == true
    go(to)
    if (!isHigh) return
    isRising = true
    high(aim)
  }

  /** Gives the page that shows the most, and the first of them when some show as much. */
  fun page(): Int {
    val pdf = pdf
    val places = desk?.run { lasso.at }
    if (pdf != null && places != null && pdf.height > 0) {
      here = Page.most(places = places, first = pdf.firstVisiblePage, high = pdf.height, aim = aim)
    }
    return here
  }

  /**
   * Makes the page as high as the screen, or as wide.
   *
   * What's in the middle stays there, as far as the page's edges allow. Then it goes to a page, if
   * there's one to go to, unless it's higher than the screen: then the part you were at counts.
   *
   * The library makes any page it goes to as wide as the screen. One that stays by height is made
   * that high again, before anything is drawn.
   */
  fun fit(high: Boolean, to: Int = -1, stays: Boolean = false) {
    val pdf = pdf
    val desk = desk
    if (!isReady || pdf == null || desk == null) return
    if (isDrawing() || !isSized()) { // the last stroke gets to its page first
      val asked = aim
      pdf.postDelayed({ fit(high, if (to < 0 || aim == asked) to else aim, stays) }, SOON)
      return
    }
    val place = desk.lasso.page(page()) ?: return
    val wide = pdf.width.toFloat()
    val tall = pdf.height.toFloat()
    val by = if (high) tall / place.height() else wide / place.width()
    val zoom = (pdf.zoom * by).coerceIn(pdf.minZoom, pdf.maxZoom)
    val more = zoom / pdf.zoom
    val x =
      along(
        page = (place.left + pdf.scrollX) * more,
        size = place.width() * more,
        room = wide,
        spot = (wide / 2 - place.left) / place.width(),
      )
    val y =
      along(
        page = (place.top + pdf.scrollY) * more,
        size = place.height() * more,
        room = tall,
        spot = (tall / 2 - place.top) / place.height(),
      )
    val isWhole = place.height() * more <= tall + 1
    desk.side.fitted(high, zoom)
    isRising = false
    desk.lasso.clear()
    pdf.zoom = zoom
    pdf.scrollTo(x = x.roundToInt(), y = y.roundToInt())
    if (to < 0 || !isWhole) return
    go(to)
    if (stays) high(aim)
  }

  /**
   * Makes the page it was sent to as high as the screen, once it's there.
   *
   * That's at once, unless the library has yet to read the sizes of the pages before it, as when a
   * wksht opens. It ends if you take hold of the page, or go to another one, or if it takes long.
   */
  private fun high(to: Int, tries: Int = TRIES) {
    val pdf = pdf ?: return
    if (page() == to && isSized()) {
      fit(high = true)
    } else if (tries > 0 && aim == to && desk?.run { rest.isDown } == false) {
      pdf.postDelayed({ high(to, tries - 1) }, SOON)
    } else if (aim == to) {
      isRising = false
    }
  }

  /** Gives how large the pages are now. */
  fun zoom(): Float = pdf?.zoom ?: 0f

  /**
   * Says whether it has its size, and no other is on its way, and the page you're on has one too.
   *
   * As a wksht opens, the library doesn't know that yet. If the room changes then, it makes the
   * page that much smaller than its own size, and leaves it so.
   */
  fun isSized(): Boolean {
    val isLaid = pdf?.let { it.width > 0 && it.height > 0 && !it.isLayoutRequested } == true
    return isLaid && desk?.run { lasso.page(page()) }?.isEmpty == false
  }

  /** Gives where you are in it. */
  fun spot(): Spot? = pdf?.let { Spot(zoom = it.zoom, x = it.scrollX, y = it.scrollY) }

  /** Goes there at once. */
  fun see(spot: Spot) {
    val pdf = pdf ?: return
    if (pdf.zoom != spot.zoom) pdf.zoom = spot.zoom
    pdf.scrollTo(x = spot.x, y = spot.y)
  }

  /** Keeps where you are in it, for opening it again there. */
  fun spot(intent: Intent) {
    val here = spot() ?: return
    intent.putExtra(ZOOM, here.zoom).putExtra(X, here.x).putExtra(Y, here.y)
  }

  /** Has the library write with this pen, or with the one that's picked again. */
  fun lend(pen: Ink?) {
    val sets = lends ?: return
    val mode =
      when {
        pen == null -> model.drawingMode.value
        pen.isLight -> light(pen)
        else -> AnnotationDrawingMode.PenMode(pen.width, pen.color)
      }
    sets.invoke(this, mode)
  }

  /** Gives what a pen draws with. The library's own hardly feels pressure, and has no pencil. */
  fun brush(pen: Ink): Brush =
    when {
      pen.isLight -> light(pen).toInkBrush()
      pen.kind == Ink.LEAD -> Pencil.brush(pen)
      else -> Press.pen(pen)
    }

  /** A highlighter, as see-through as the library makes its own. */
  private fun light(pen: Ink): AnnotationDrawingMode.HighlighterMode {
    val color = ColorUtils.setAlphaComponent(pen.color, SEEN)
    return AnnotationDrawingMode.HighlighterMode(
      pen.width,
      color,
      checkNotNull(model.editablePdfDocument),
    )
  }

  // ---- Undo and Redo

  /**
   * Undoes, or redoes.
   *
   * Each waits its turn, so they're done in the order they were pressed. What the pen starts after
   * one waits for it too, or that would be what's undone.
   */
  fun step(forward: Boolean) {
    if (undo == null) return
    desk?.run { hand.settle() }
    steps.add(forward)
    if (steps.size == 1) next()
    pause()
    desk?.able()
  }

  private fun next() {
    val desk = desk
    val undo = undo
    if (desk == null || undo == null) {
      steps.clear()
      return
    }
    // A save, or the last step, goes first
    if (undo.isBusy || desk.saves.isWriting || desk.isOnItsWay()) {
      main.postDelayed(::next, SOON) // also once its view is gone
      return
    }
    val isRedo = steps.removeFirst()
    if (undo.can(isRedo)) {
      desk.lasso.clear()
      undo.step(isRedo)
    }
    if (steps.isEmpty()) pause() else next()
  }

  private fun pause() {
    desk?.run { hand.hold(isBeside || steps.isNotEmpty()) }
  }

  /** Says whether a step waits its turn. */
  fun isWaiting(): Boolean = steps.isNotEmpty()

  /**
   * Says whether one is about to be done.
   *
   * A save before then would be of the page without it.
   */
  fun isStepping(): Boolean = steps.isNotEmpty() && desk?.run { isOnItsWay() } != true

  // ---- what the library tells

  override fun onPdfViewCreated(pdfView: PdfView) {
    super.onPdfViewCreated(pdfView)
    pdf = pdfView
    grip = Grip(pdfView)
    Guard.watch(pdfView)
    pdfView.addOnViewportChangedListener(Viewport())
  }

  private inner class Viewport : PdfView.OnViewportChangedListener {
    override fun onViewportChanged(
      firstVisiblePage: Int,
      visiblePagesCount: Int,
      pageLocations: SparseArray<RectF>,
      zoomLevel: Float,
    ) {
      val desk = desk ?: return
      desk.lasso.place(
        pages = pageLocations,
        first = firstVisiblePage,
        count = visiblePagesCount,
        zoom = zoomLevel,
      )
      desk.over?.place(
        pages = pageLocations,
        first = firstVisiblePage,
        count = visiblePagesCount,
      )
      desk.together.soon()
      desk.paged()
    }
  }

  override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
    super.onViewCreated(view, savedInstanceState)
    val live = part<InProgressStrokesView>(PdfR.id.pdf_wet_strokes_view)
    live.inProgressStrokeCounter = strokes
    Guard.still(live)
    annotationToolbar.areAnimationsEnabled = false
    @Suppress("UNCHECKED_CAST") // that's what it's a map of
    val pages = its(Reflected.STROKE_PAGES) as Map<InProgressStrokeId, Int>
    val theirs = its(Reflected.STROKES_LISTENER) as InProgressStrokesFinishedListener
    pencil =
      Pencil(
        view = live,
        theirs = theirs,
        pages = pages,
        then = { undo?.add(it) },
        placed = ::placed,
        takes = ::takes,
        made = ::made,
        cuts = ::cuts,
        isLeft = { desk?.run { screen.isDestroyed && !screen.isChangingConfigurations } == true },
      )
    ink?.addOnAnnotationEditListener(Marks())
    for (id in SPINNERS) view.findViewById<ProgressBar>(id)?.indeterminateDrawable = null
    val screen = requireActivity() as WkshtActivity
    home = screen
    screen.begin(this)
  }

  override fun onLoadDocumentSuccess(document: PdfDocument) {
    super.onLoadDocumentSuccess(document)
    @Suppress("MissingUseCall") // the library closes the PDF, and close() the rest
    steady = Steady.of(document)?.also(model::maybeInitialiseForDocument)
    val undo = History(model)
    desk?.run {
      undo.begin(
        document = steady ?: document,
        journal = paper.journal,
        by = paper,
        mark = lifted::mark,
      )
    }
    isEditModeEnabled = true
    val desk = desk ?: return
    val pdf = pdf ?: return
    undo.also = desk.lasso::page
    undo.waits = desk.lasso::waits
    undo.renamed = { names, all ->
      desk.lasso.renamed(all)
      desk.rub.renamed(names)
    }
    this.undo = undo
    desk.screen.putBack(undo, desk.saves)
    desk.pens.begin()
    pages = document.pageCount
    isReady = true
    desk.opened(document)
    val intent = desk.screen.intent
    val asked = if (intent.getBooleanExtra("beside", false)) 0 else intent.getIntExtra("page", 0)
    // A section's part of it, or where you were
    val at = if (asked > 0) asked - 1 else desk.place()
    val to = if (at in 1 until pages) at else 0
    if (to > 0) {
      aim = to
      pdf.post { Guard.go(pdf) { aim } } // or another one was asked for since
    }
    if (intent.hasExtra(ZOOM)) again(desk, pdf, intent)
    pdf.post(::hideTools)
    pdf.post { if (isAdded) desk.side.begin(to) }
  }

  /** Hears that it opened again by itself, for a newer copy: everything is as it was. */
  private fun again(desk: Desk, pdf: PdfView, intent: Intent) {
    val zoom = intent.getFloatExtra(ZOOM, 1f)
    val x = intent.getIntExtra(X, 0)
    val y = intent.getIntExtra(Y, 0)
    if (intent.getBooleanExtra(STAYS, false)) desk.side.fitted(high = true, zoom = zoom)
    if (intent.hasExtra(HIGH)) desk.side.isHigh = intent.getBooleanExtra(HIGH, false)
    if (desk.side.film == null) {
      pdf.post {
        Guard.sized(pdf) {
          pdf.zoom = zoom
          pdf.scrollTo(x = x, y = y)
        }
      }
    }
    if (intent.getBooleanExtra(HIDDEN, false)) desk.pens.hide()
    if (intent.getBooleanExtra(ANSWERS, false)) desk.cover()
    for (name in listOf(ZOOM, X, Y, HIGH, STAYS, HIDDEN, ANSWERS)) intent.removeExtra(name)
  }

  /**
   * Puts the library's own tool row out of sight, off the screen: the bar works it.
   *
   * And no view turns gray when a key is pressed.
   */
  private fun hideTools() {
    val its = view ?: return
    annotationToolbar.translationY = -20_000f
    annotationToolbar.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    annotationToolbar.importantForAccessibility =
      View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    Look.plain(its)
  }

  override fun onLoadDocumentError(error: Throwable) {
    super.onLoadDocumentError(error)
    activity?.let { Opener.say(it, "That wksht can't be opened: ${error.words}") }
  }

  // ---- saving

  /** Says whether what reads the PDF has ended: a save has to wait until it's there again. */
  fun isGone(): Boolean = steady?.isGone() == true

  /** Reads and shows the pages again, when one lacks something since that had ended. */
  fun show() {
    if (steady?.lacked() == true) undo?.reads()
  }

  /** Has it start again, with all that was written. */
  suspend fun wake() {
    steady?.wake()
  }

  /** Hears that all that was written is in this file. */
  suspend fun saved(file: ParcelFileDescriptor) {
    steady?.saved(file) ?: file.close()
    if (view == null) steady?.release()
  }

  /**
   * Puts what was written into the PDF, beside the screen's own work.
   *
   * It isn't when the pen has only just been here, or when the wksht is put aside. Then the library
   * does it at once and everything waits, so nothing that is still on its way can be lost.
   */
  fun apply() {
    val isStill = desk?.run { rest.isStill(NEAR) } == true
    if (!isStill || isDrawing() || !isResumed) {
      applyDraftEdits()
      if (view == null) hears()
      return
    }
    beside(on = true)
    var hasBegun = false
    try {
      Saver.run(model, ::applyDraftEdits)
      hasBegun = true
    } finally {
      if (!hasBegun) beside(on = false)
    }
  }

  private fun beside(on: Boolean) {
    isBeside = on
    pause()
  }

  override fun onApplyEditsSuccess(handle: PdfWriteHandle) {
    undo?.after()
    beside(on = false)
    desk?.run { saves.write(handle) }
  }

  override fun onApplyEditsFailed(error: Throwable) {
    undo?.refused()
    beside(on = false)
    desk?.run { saves.failed(error) }
  }

  override fun onDestroyView() {
    // From now on only what was noted here counts: the library may never hand over the rest
    if (!strokes.isIdleNow && wet.isAny()) isGiven = true
    super.onDestroyView()
    // Also when it's over by now, and the library hasn't come to telling it
    if (states().value?.run { javaClass.name } != Reflected.SAVE_NONE.type) hears()
  }

  /**
   * Hears how the save under way went, now that the screen is gone.
   *
   * The library only tells it while its view is there. Without this, a save that was still going on
   * when Android made the screen again never got into the file, and what you wrote was lost.
   */
  private fun hears() {
    MainScope().launch {
      when (val said = states().mapNotNull(::end).first()) {
        is PdfWriteHandle -> onApplyEditsSuccess(said)
        is Throwable -> onApplyEditsFailed(said)
      }
    }
  }

  /** How a save stands, as the library says it. */
  private fun states(): StateFlow<*> = History.get(Reflected.SAVE_STATE, of = model) as StateFlow<*>

  /** Gives what the library says with it when a save is over, or nothing until then. */
  private fun end(state: Any?): Any? {
    val said = ENDS.find { it.type == state?.run { javaClass.name } } ?: return null
    return state?.let { History.get(said, of = it) }
  }

  /** Lets go of what it had. */
  fun close() {
    steady?.release()
  }

  companion object {
    /** How the library says that a save is over, and what it says with it. */
    private val ENDS = listOf(Reflected.SAVE_DONE, Reflected.SAVE_FAILED)

    /** What the screen's intent has, when it opens again where you were. */
    const val HIGH: String = "high"
    const val STAYS: String = "stays"
    const val HIDDEN: String = "hidden"
    const val ANSWERS: String = "answers"
    private const val ZOOM = "zoom"
    private const val X = "x"
    private const val Y = "y"

    private const val TAG = "pane"

    /** How long until it looks again, in ms. */
    private const val SOON = 40L

    /** How often it looks for a page that isn't there yet, at most. */
    private const val TRIES = 100

    /** How long the library has to hand over a stroke once it's finished, in ms. */
    private const val LATE = 700L

    /** How long ago the pen has to be for a save beside the screen, in ms. */
    private const val NEAR = 2000L

    private val SPINNERS =
      listOf(
        ViewerR.id.pdfLoadingProgressBar,
        ViewerR.id.savingProgressBar,
      )

    /** How much of a highlighter's color there is, of 255: as much as in the library's own. */
    private const val SEEN = 102

    /**
     * Gives where to scroll to.
     *
     * A page that fits is in the middle. Of a longer one, the same spot stays in the middle.
     */
    private fun along(page: Float, size: Float, room: Float, spot: Float) =
      if (size <= room + 1) {
        page - (room - size) / 2
      } else {
        (page + spot * size - room / 2).coerceIn(page, page + size - room)
      }
  }
}

package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import kotlin.math.max
import kotlin.math.min

/**
 * The eraser: it takes away every stroke it passes over, whole, and one rub is one step for Undo.
 *
 * The library's own looks at a single place for each picture on the screen, so a quick flick jumps
 * over strokes, and it takes a large pencil stroke away square by square. `where` knows where the
 * pages are.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Rub(context: Context, private val home: Lasso.Home, private val where: Lasso) :
  View(context) {
  /** A bit of the eraser's way: from one place on a page to another, and what it leaves there. */
  class Way(
    val page: Int,
    val x: Float,
    val y: Float,
    val toX: Float,
    val toY: Float,
    var staying: List<Staying> = emptyList(),
  ) {
    /** Says whether it comes close to a box at all. */
    fun isBy(box: RectF, near: Float): Boolean =
      min(x, toX) <= box.right + near &&
        max(x, toX) >= box.left - near &&
        min(y, toY) <= box.bottom + near &&
        max(y, toY) >= box.top - near

    /** Gives how far it is from a line, squared. */
    fun apart(ax: Float, ay: Float, bx: Float, by: Float): Float {
      val isOver =
        side(ax = ax, ay = ay, bx = bx, by = by, x = x, y = y) *
          side(ax = ax, ay = ay, bx = bx, by = by, x = toX, y = toY) < 0 &&
          side(ax = x, ay = y, bx = toX, by = toY, x = ax, y = ay) *
            side(ax = x, ay = y, bx = toX, by = toY, x = bx, y = by) < 0
      if (isOver) return 0f
      return min(
        min(
          far(x = x, y = y, ax = ax, ay = ay, bx = bx, by = by),
          far(x = toX, y = toY, ax = ax, ay = ay, bx = bx, by = by),
        ),
        min(
          far(x = ax, y = ay, ax = x, ay = y, bx = toX, by = toY),
          far(x = bx, y = by, ax = x, ay = y, bx = toX, by = toY),
        ),
      )
    }

    /**
     * Gives how a line goes around its end: 1 or -1 when it passes to its right, and otherwise 0.
     *
     * All of an outline's sides together give 0 when the end is outside it.
     */
    fun turn(ax: Float, ay: Float, bx: Float, by: Float): Int {
      val isPast = ay <= toY != by <= toY && (bx - ax) * (toY - ay) / (by - ay) + ax > toX
      return if (!isPast) 0 else if (by > ay) 1 else -1
    }

    private companion object {
      /** Says which side of a line a place is on, by its sign. */
      fun side(ax: Float, ay: Float, bx: Float, by: Float, x: Float, y: Float) =
        (bx - ax) * (y - ay) - (by - ay) * (x - ax)

      /** Gives how far a place is from a line, squared. */
      fun far(x: Float, y: Float, ax: Float, ay: Float, bx: Float, by: Float): Float {
        val dx = bx - ax
        val dy = by - ay
        val length = dx * dx + dy * dy
        val share =
          if (length == 0f) 0f else (((x - ax) * dx + (y - ay) * dy) / length).coerceIn(0f, 1f)
        val across = x - ax - share * dx
        val down = y - ay - share * dy
        return across * across + down * down
      }
    }
  }

  private val reach = NEAR * resources.displayMetrics.density
  private val ring =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      color = Look.color(context, R.color.soft)
      strokeWidth = 1.5f * resources.displayMetrics.density
    }

  /** Where it went, not looked at yet. */
  private val path = ArrayDeque<Way>()

  /** What's on the pages it's on, and what of it this rub took away. */
  private var strokes: Strokes? = null
  private val gone = mutableSetOf<String>()
  private var isOn = false
  private var isLifted = false
  private var isReading = false

  /** What it leaves until it's lifted. */
  private var staying = emptyList<Staying>()

  /** Where it was last: the page, and the place on it. */
  private var page = 0
  private var at: PointF? = null

  /** Where the tip is on the screen. */
  private var tipX = 0f
  private var tipY = 0f

  init {
    visibility = GONE
  }

  // A ring around the tip, as far as it reaches, while it erases
  override fun onDraw(canvas: Canvas) {
    canvas.drawCircle(tipX, tipY, reach, ring)
  }

  /**
   * Says whether a rub isn't finished.
   *
   * It may have taken nothing away yet, but still will.
   */
  fun isBusy(): Boolean = isOn

  /** Hears that the wksht is being left. If the pen's lift never came, this is it. */
  fun finish() {
    if (!isOn) return
    isLifted = true
    visibility = GONE
    work()
  }

  /**
   * Takes a touch of the eraser.
   *
   * It can begin in the middle of a stroke, which has to stay. That was written after whatever the
   * eraser passed over before and hasn't looked at yet, so that leaves it too.
   */
  fun touch(event: MotionEvent, stays: Staying? = null) {
    val action = event.actionMasked
    if (action == MotionEvent.ACTION_DOWN) {
      if (!isOn) {
        gone.clear()
        path.clear()
        strokes = null
      }
      isOn = true
      isLifted = false
      at = null
      staying = listOfNotNull(stays)
      for (way in path) way.staying += staying
    }
    if (action != MotionEvent.ACTION_CANCEL) {
      for (i in 0 until event.historySize) go(
        x = event.getHistoricalX(i),
        y = event.getHistoricalY(i),
      )
      go(x = event.x, y = event.y)
    }
    if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) isLifted = true
    tipX = event.x
    tipY = event.y
    visibility = if (isLifted) GONE else VISIBLE
    invalidate()
    work()
  }

  private fun go(x: Float, y: Float) {
    val here = where.pageAt(x, y)
    val to = if (here < 0) null else where.on(here, x, y)
    if (to != null) {
      val from = at?.takeIf { here == page } ?: to
      page = here
      path.add(Way(page = here, x = from.x, y = from.y, toX = to.x, toY = to.y, staying = staying))
    }
    at = to
  }

  /**
   * Looks at what the eraser has passed over since the last time.
   *
   * A save under way, or a stroke still being handed over, goes first. So does the one it leaves:
   * it's the step before this one for Undo.
   */
  private fun work() {
    if (!isOn || isReading) return
    val undo = home.undo
    val known = strokes
    val isMarking = path.any { way -> way.staying.any(Staying::isMarking) }
    if (undo == null || known == null && (home.isSaving() || undo.isBusy || isMarking)) {
      postDelayed(::work, 40)
      return
    }
    val pages = path.map { it.page }.toSet() - known?.keys.orEmpty()
    if (pages.isNotEmpty()) {
      read(undo, pages)
      return
    }
    erase(undo)
    if (isLifted) end()
  }

  private fun read(undo: History, pages: Set<Int>) {
    isReading = true
    undo.rubbing(on = true) // nothing is saved or undone until this rub ends
    undo.strokes(pages) { more ->
      isReading = false
      if (more == null) {
        path.clear()
        end()
      } else {
        strokes = strokes.orEmpty() + more
        work()
      }
    }
  }

  private fun erase(undo: History) {
    val near = reach / where.zoom()
    val hit = mutableListOf<KeyedPdfAnnotation>()
    while (path.isNotEmpty()) {
      val way = path.removeFirst()
      for (stroke in Pencil.whole(strokes?.get(way.page).orEmpty())) {
        val isHit = stroke.first().key !in gone && takes(stroke, way, near)
        if (isHit) {
          stroke.mapTo(gone) { it.key }
          hit.addAll(stroke)
        }
      }
    }
    if (hit.isNotEmpty()) undo.erase(hit)
  }

  private fun end() {
    isOn = false
    strokes = null
    home.undo?.rubbing(on = false)
  }

  companion object {
    /** How far around the tip it reaches, in dp. */
    private const val NEAR = 8

    /**
     * Says whether it takes a stroke, which can be in pieces: it's in reach, and hasn't to stay.
     */
    fun takes(stroke: List<KeyedPdfAnnotation>, way: Way, near: Float): Boolean =
      way.staying.none { it.isIt(stroke) } && stroke.any { hit(it.annotation, way, near) }

    /** Says whether a stroke is in reach of its way: near its outline, or under the tip. */
    fun hit(stroke: PdfAnnotation, way: Way, near: Float): Boolean =
      when (stroke) {
        is HighlightAnnotation -> stroke.bounds.any { way.isBy(it, near) }
        is StampAnnotation ->
          way.isBy(stroke.bounds, near) &&
            stroke.pdfObjects.any { it is PathPdfObject && hit(it, way, near) }
        else -> false
      }

    private fun hit(shape: PathPdfObject, way: Way, near: Float): Boolean {
      var turns = 0
      val isNear = shape.anySide { x, y, toX, toY ->
        turns += way.turn(ax = x, ay = y, bx = toX, by = toY)
        way.apart(ax = x, ay = y, bx = toX, by = toY) <= near * near
      }
      return isNear || turns != 0
    }
  }
}

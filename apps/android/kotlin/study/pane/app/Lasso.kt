package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PointF
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.util.SparseArray
import android.view.MotionEvent
import android.view.View
import androidx.core.graphics.withMatrix
import androidx.core.util.size
import androidx.core.view.isVisible
import androidx.pdf.annotation.AnnotationsView
import androidx.pdf.annotation.PdfViewportState
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.StampAnnotation
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * The lasso: draw all the way around strokes to pick them, then drag them somewhere else.
 *
 * They stay on their page. It lies over the page, and gets the pen while it's the tool in use. Each
 * move is one step for Undo (History). It counts from when the pen is lifted, also when it has to
 * wait: letting go of what's picked, writing, or leaving doesn't undo it.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Lasso(context: Context, private val home: Home) : View(context) {
  /** The PDF it's over. */
  interface Home {
    /** What was written, once the PDF is open. */
    val undo: History?

    /** The library's view of it. */
    val ink: AnnotationsView?

    /** Says whether a save is under way. */
    fun isWriting(): Boolean

    /** Says whether a save is under way, or a stroke is still being handed over. */
    fun isSaving(): Boolean

    /** Gives the rubs of the eraser that aren't finished. */
    fun rubs(): List<Sweep>
  }

  /** Each page's place in this view. */
  val at: SparseArray<RectF> = SparseArray()

  private val dp = resources.displayMetrics.density
  private val line =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      color = Look.color(context, R.color.accent)
      strokeWidth = 1.8f * dp
      pathEffect = DashPathEffect(floatArrayOf(6 * dp, 4 * dp), 0f)
    }
  private val fill =
    Paint().apply {
      color = Look.color(context, R.color.accent)
      alpha = 0x14
    }
  private val stroke = Paint(Paint.ANTI_ALIAS_FLAG)

  /** Where what's picked is drawn. Kept, so that nothing is made while it draws. */
  private val matrix = Matrix()
  private val around = RectF()

  /** The pages that show. */
  private var first = 0
  private var count = 0
  private var zoom = 1f
  private var isOn = false

  /** The loop being drawn, in this view, and its corners on the page. */
  private var loop: Path? = null
  private val corners = mutableListOf<PointF>()
  private var page = -1

  /** What's picked, and the box around it on the page. */
  private var picked = emptyList<KeyedPdfAnnotation>()
  private var box: RectF? = null

  /** Everything on the pages showing, for drawing it without what's being dragged. */
  private var all: Strokes = emptyMap()

  /** The drag, on the page: where it began, and how far it is. */
  private var isDragging = false
  private var fromX = 0f
  private var fromY = 0f
  private var across = 0f
  private var down = 0f

  /** What was moved, but isn't on its page yet, in order. */
  private val moves = ArrayDeque<Moving>()
  private val patience = Marking()
  private var isMoving = false
  private var isWaiting = false
  private val main = Handler(Looper.getMainLooper())

  init {
    visibility = GONE
  }

  /** Says whether it's the tool in use. */
  fun on(): Boolean = isOn

  /** Takes it up, or puts it away. */
  fun on(now: Boolean) {
    isOn = now
    if (!now) clear()
  }

  /** Hears where the pages are now. */
  fun place(pages: SparseArray<RectF>, first: Int, count: Int, zoom: Float) {
    at.clear()
    for (i in 0 until pages.size) at.put(pages.keyAt(i), RectF(pages.valueAt(i)))
    this.first = first
    this.count = count
    this.zoom = zoom
    if (isVisible) invalidate()
  }

  /** Gives where a page is on the screen, or nothing when none of it shows. */
  fun page(which: Int): RectF? = at.get(which)

  /** Lets go of what's picked. */
  fun clear() {
    if (isDragging) hide(hidden = false)
    picked = emptyList()
    box = null
    loop = null
    isDragging = false
    stay()
    visibility = GONE
  }

  private fun stay() {
    across = 0f
    down = 0f
  }

  /** Gives the page with something picked, or -1. */
  fun page(): Int = if (picked.isEmpty()) -1 else page

  /**
   * Says whether something was moved that isn't on its page yet.
   *
   * It waits for a save, however long that takes. For anything else it's waited for only so long.
   */
  fun isBusy(): Boolean = moves.isNotEmpty() && (home.isWriting() || patience.isBusy(moves.toSet()))

  /** Says whether something still has to be moved that was moved before a rub of the eraser. */
  fun isBefore(rub: Sweep): Boolean = isBusy() && moves.any { rub !in it.rubs }

  /** Hears that a stroke begins: what was moved came before it. */
  fun wrote(stroke: Staying) {
    for (its in moves) its.wrote(stroke)
  }

  /** Hears that these were erased. */
  fun lost(names: Set<String>) {
    moves.removeAll { !it.lost(names) }
    if (picked.none { it.key in names }) return
    picked = picked.filter { it.key !in names }
    box = picked.flatMap(::shapes).bounds()
    if (picked.isEmpty()) clear()
    invalidate()
  }

  /** Gives what's picked or still has to be moved, each as it is on its page now. */
  fun waits(): List<KeyedPdfAnnotation> =
    (moves.flatMap { it.from } + picked).distinctBy { it.key } // the first move begins there

  /**
   * Hears the new names a save gave these strokes, as far as they're known.
   *
   * What can't be moved anymore isn't moved from there by a later move either.
   */
  fun renamed(names: Map<String, String>) {
    val lost = mutableSetOf<String>()
    moves.removeAll { its ->
      val was = its.from.map { it.key }
      val isLost = was.any(lost::contains) || !its.renamed(names)
      if (isLost) lost += was
      isLost
    }
    if (picked.any { it.key in lost }) clear()
    if (picked.isEmpty()) return
    val now = picked.mapNotNull { stroke ->
      names[stroke.key]?.let { KeyedPdfAnnotation(it, stroke.annotation) }
    }
    if (now.size == picked.size) picked = now else clear()
  }

  /** Takes a touch of the pen. */
  fun touch(event: MotionEvent) {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> begin(x = event.x, y = event.y)
      MotionEvent.ACTION_MOVE -> {
        for (i in 0 until event.historySize) go(
          x = event.getHistoricalX(i),
          y = event.getHistoricalY(i),
        )
        go(x = event.x, y = event.y)
      }
      MotionEvent.ACTION_UP -> end()
      MotionEvent.ACTION_CANCEL ->
        if (isDragging) {
          isDragging = false
          drop()
        } else {
          clear()
        }
    }
    invalidate()
  }

  private fun drop() {
    stay()
    hide(hidden = false)
  }

  private fun begin(x: Float, y: Float) {
    val near = 14 * dp / zoom
    val place = at.get(page)?.let { on(page, x, y) }
    val around = box?.let(::RectF)
    around?.inset(-near, -near)
    val isOver = place != null && around.has(place)
    if (place != null && isOver) {
      isDragging = true
      fromX = place.x
      fromY = place.y
      stay()
      hide(hidden = true)
      return
    }
    clear()
    page = pageAt(x, y)
    if (page < 0) return
    corners.clear()
    corners.add(on(page, x, y))
    loop = Path().apply { moveTo(x, y) }
    visibility = VISIBLE
  }

  private fun RectF?.has(place: PointF) =
    this != null && place.x > left && place.x < right && place.y > top && place.y < bottom

  private fun go(x: Float, y: Float) {
    val room = at.get(page) ?: return
    val place = on(page, x, y)
    val its = box
    if (isDragging && its != null) { // what's picked stays on its page
      across = max(-its.left, min(room.width() / zoom - its.right, place.x - fromX))
      down = max(-its.top, min(room.height() / zoom - its.bottom, place.y - fromY))
    } else {
      loop?.let { line ->
        corners.add(place)
        line.lineTo(x, y)
      }
    }
  }

  private fun end() {
    if (isDragging) {
      isDragging = false
      if (abs(across) + abs(down) < 1) drop() else put()
      return
    }
    if (loop == null) return
    loop = null
    val undo = home.undo
    if (corners.size < 3 || undo == null) {
      clear()
      return
    }
    val saves = undo.saves
    val of = page
    val late = moves.flatMap { it.to }.associateBy { it.key }
    undo.strokes((first until first + count).toSet() + page) { strokes ->
      val isStill = page == of && loop == null && undo.saves == saves
      if (strokes != null && isStill) {
        pick(strokes.mapValues { (_, all) -> all.map { late[it.key] ?: it } })
      } else if (loop == null) {
        clear()
      }
    }
  }

  private fun pick(strokes: Strokes) {
    all = strokes
    picked = Pencil.whole(strokes[page].orEmpty()).filter { inside(corners, it) }.flatten()
    box = picked.flatMap(::shapes).bounds()
    if (picked.isEmpty()) clear()
    invalidate()
  }

  /** Moves them for good. They show there right away, also when that has to wait. */
  private fun put() {
    val to = picked.map { KeyedPdfAnnotation(it.key, moved(it.annotation as StampAnnotation)) }
    moves.add(Moving(rubs = home.rubs(), from = picked, to = to))
    picked = to
    box?.offset(across, down)
    drop()
    work()
  }

  /** Does what was moved first. A save under way goes before it, and so do the rubs before it. */
  private fun work() {
    val next = moves.firstOrNull()
    if (next == null || isMoving) return
    val undo = home.undo
    val isLater = home.rubs().any { it in next.rubs }
    if (undo == null || isLater || home.isSaving() || undo.isBusy) {
      again()
      return
    }
    isMoving = true
    undo.move(from = next.from, to = next.to, isLater = next::isBefore) { isMoved ->
      isMoving = false
      moves.remove(next)
      if (!isMoved) {
        moves.removeAll { it.has(next.from) }
        if (next.has(picked)) clear()
      }
      invalidate()
      work()
    }
  }

  /** Looks again in a moment. */
  private fun again() {
    if (isWaiting) return
    isWaiting = true
    main.postDelayed( // a view does nothing later once its screen is gone
      {
        isWaiting = false
        work()
      },
      SOON,
    )
  }

  private fun moved(stroke: StampAnnotation): StampAnnotation {
    val bounds = RectF(stroke.bounds)
    bounds.offset(across, down)
    val shapes =
      stroke.pdfObjects.filterIsInstance<PathPdfObject>().map { shape ->
        val corners =
          shape.inputs.map { PathInput(x = it.x + across, y = it.y + down, command = it.command) }
        PathPdfObject(shape.brushColor, shape.brushWidth, corners)
      }
    return StampAnnotation(stroke.pageNum, bounds, shapes)
  }

  /** Has the library's view leave them out while they're dragged, since this draws them then. */
  private fun hide(hidden: Boolean) {
    val ink = home.ink
    if (all.isEmpty() || ink == null) return
    val mine = picked.map { it.key }.toSet()
    val rest = SparseArray<List<KeyedPdfAnnotation>>()
    for ((on, strokes) in all) {
      val others = if (on == page) strokes.filter { it.key !in mine } else strokes
      rest.put(on, if (on == page && !hidden) others + picked else others)
    }
    ink.updateDisplayState(
      PdfViewportState(
        firstVisiblePage = first,
        visiblePagesCount = count,
        pageBounds = at.clone(),
        zoom = zoom,
      ),
      rest,
    )
  }

  /** Gives how many pixels a point is. */
  fun zoom(): Float = zoom

  /** Gives the page at a place on the screen, or -1. */
  fun pageAt(x: Float, y: Float): Int {
    val which = (0 until at.size).find { at.valueAt(it).contains(x, y) }
    return if (which == null) -1 else at.keyAt(which)
  }

  /** Gives where the page at a place on the screen lies, if there is one. */
  fun pageAround(x: Float, y: Float): RectF? = at.get(pageAt(x, y))

  /** Gives where on a page that shows a place on the screen is, in points. */
  fun on(which: Int, x: Float, y: Float): PointF {
    val place = at.get(which)
    return PointF((x - place.left) / zoom, (y - place.top) / zoom)
  }

  override fun onDraw(canvas: Canvas) {
    loop?.let { canvas.drawPath(it, line) }
    val box = box
    val place = at.get(page)
    if (box == null || place == null) return
    matrix.setTranslate(across, down)
    matrix.postScale(zoom, zoom)
    matrix.postTranslate(place.left, place.top)
    if (isDragging || across != 0f || down != 0f) {
      canvas.withMatrix(matrix) {
        for (shape in picked.flatMap(::shapes)) {
          stroke.color = shape.brushColor
          drawPath(path(shape), stroke)
        }
      }
    }
    matrix.mapRect(around, box)
    around.inset(-6 * dp, -6 * dp)
    canvas.drawRoundRect(around, 5 * dp, 5 * dp, fill)
    canvas.drawRoundRect(around, 5 * dp, 5 * dp, line)
  }

  private fun path(shape: PathPdfObject): Path {
    val path = Path()
    for (corner in shape.inputs) {
      if (corner.command == PathInput.MOVE_TO) {
        path.moveTo(corner.x, corner.y)
      } else {
        path.lineTo(corner.x, corner.y)
      }
    }
    return path
  }

  companion object {
    /** How long until it looks again, in ms. */
    private const val SOON = 40L

    private fun shapes(stroke: KeyedPdfAnnotation): List<PathPdfObject> =
      (stroke.annotation as? StampAnnotation)
        ?.pdfObjects
        .orEmpty()
        .filterIsInstance<PathPdfObject>()

    /**
     * Says whether the loop goes all the way around a stroke, with none of its ink outside.
     *
     * Where the loop was left open, a straight line closes it. Only strokes: text highlights belong
     * to their words.
     */
    fun inside(corners: List<PointF>, whole: List<KeyedPdfAnnotation>): Boolean {
      val isInk = whole.all { piece ->
        val stamp = piece.annotation as? StampAnnotation
        stamp != null && stamp.pdfObjects.all { it is PathPdfObject }
      }
      val shapes = whole.flatMap(::shapes)
      val box = shapes.bounds()
      if (!isInk || box == null) return false
      // A loop that stays clear of it is around all of it or none of it
      if (!isBy(corners, box)) {
        return inside(corners = corners, x = box.centerX(), y = box.centerY())
      }
      return !shapes.any { shape ->
        shape.anySide { x, y, toX, toY ->
          // A point apart, so a loop that cuts between two corners is seen
          val parts = max(1, ceil(hypot(x = toX - x, y = toY - y)).toInt())
          (1..parts).any { part ->
            !inside(
              corners = corners,
              x = x + (toX - x) * part / parts,
              y = y + (toY - y) * part / parts,
            )
          }
        }
      }
    }

    /** Goes over the loop's sides: from each corner to the one before it. */
    private inline fun sides(corners: List<PointF>, each: (PointF, PointF) -> Unit) {
      for (i in corners.indices) each(corners[i], corners[if (i == 0) corners.lastIndex else i - 1])
    }

    private fun isBy(corners: List<PointF>, box: RectF): Boolean {
      sides(corners) { a, b ->
        val isBeside = max(a.x, b.x) < box.left || min(a.x, b.x) > box.right
        val isOver = max(a.y, b.y) < box.top || min(a.y, b.y) > box.bottom
        if (!isBeside && !isOver) return true
      }
      return false
    }

    /**
     * Says whether the loop goes around a place.
     *
     * One it goes around twice counts too, as where its end laps over its start.
     */
    private fun inside(corners: List<PointF>, x: Float, y: Float): Boolean {
      var turns = 0
      sides(corners) { a, b ->
        val isPast = a.y > y != b.y > y && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x
        if (isPast) turns += if (a.y > b.y) 1 else -1
      }
      return turns != 0
    }
  }
}

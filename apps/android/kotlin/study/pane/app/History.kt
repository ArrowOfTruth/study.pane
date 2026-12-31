package study.pane.app

import android.annotation.SuppressLint
import android.graphics.RectF
import android.util.Log
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.RemoveDraftEditOperation
import androidx.pdf.annotation.content.StampAnnotation
import androidx.pdf.annotation.history.AnnotationRecordsHistoryImpl
import androidx.pdf.annotation.history.AnnotationRecordsHistoryManager
import androidx.pdf.annotation.manager.PdfAnnotationsManager
import androidx.pdf.annotation.manager.PdfDocumentAnnotationsManager
import androidx.pdf.annotation.models.KeyedAnnotationRecord
import androidx.pdf.annotation.operations.AnnotationOperationsTracker
import androidx.pdf.annotation.registry.AnnotationHandleRegistry
import androidx.pdf.annotation.repository.AnnotationsRepository
import androidx.pdf.ink.EditableDocumentViewModel
import java.util.IdentityHashMap
import java.util.LinkedList
import kotlin.math.abs
import kotlin.math.max
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/** The strokes on some pages, by the page. */
internal typealias Strokes = Map<Int, List<KeyedPdfAnnotation>>

/**
 * Undo and Redo that outlast a save.
 *
 * Google's library forgets both at each one, because a saved stroke gets a new name. So what could
 * be undone is kept aside, and put back under the new names: a page's strokes are in the same order
 * before and after. If they ever don't match, nothing is put back, and Undo starts over, as the
 * library has it. What the lasso still has to move is then found again by what it looks like.
 *
 * Undo and Redo themselves are done here too: the library's lose a move, and put back an erased
 * stroke that was already saved a second time.
 */
internal class History(private val model: EditableDocumentViewModel) {
  /**
   * Strokes moved together: each one before and after.
   *
   * Or drawn together, the pieces of one large pencil stroke: then there's no before. Or erased in
   * one rub: no after.
   */
  private data class Move(val from: List<KeyedPdfAnnotation>, val to: List<KeyedPdfAnnotation>)

  /** What could be undone and redone just before a save, and the strokes on those pages. */
  private data class Noted(
    val undo: List<KeyedAnnotationRecord>,
    val redo: List<KeyedAnnotationRecord>,
    val was: Strokes,
  )

  /** A page whose strokes' new names someone else needs too, or -1. */
  var also: () -> Int = { -1 }

  /** Gives the strokes someone still has to do something with, as they are on their page. */
  var waits: () -> List<KeyedPdfAnnotation> = { emptyList() }

  /** Told the names after each save, or nothing when they aren't known, and all with `waits`. */
  var renamed: (Map<String, String>?, Map<String, String>) -> Unit = { _, _ -> }

  /** Whether a step, a save's last part, or a rub is under way. */
  var isBusy: Boolean = false
    private set

  /** How many saves there were. */
  var saves: Int = 0
    private set

  /** It goes on when the wksht is left: a save waits for it. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private var noted: Noted? = null

  /** What could be undone when the file was last right. */
  private var saved = emptyList<KeyedAnnotationRecord>()

  /** What each step did when it's more than one stroke. Two steps can look the same. */
  private val moves = IdentityHashMap<KeyedAnnotationRecord, Move>()

  /** What this rub has erased, and how many strokes are still on their way out. */
  private var rubbed: List<KeyedPdfAnnotation>? = null
  private var going = 0

  /** Does this now, up to where it has to wait for the library. */
  private fun begin(work: suspend CoroutineScope.() -> Unit) {
    scope.launch(start = CoroutineStart.UNDISPATCHED, block = work)
  }

  /** Says whether anything was written, erased, undone, or redone since the last save. */
  fun isChanged(): Boolean = !isSame(one = stack(forward = false), other = saved)

  /**
   * Says whether there's something to undo, or to redo, right now.
   *
   * The library tells its buttons a moment later, and a tap in that moment would be lost.
   */
  fun can(forward: Boolean): Boolean = stack(forward).isNotEmpty()

  /** Undoes, or redoes. */
  fun step(forward: Boolean) {
    val from = stack(forward)
    if (isBusy || from.isEmpty()) return
    val record = from.pop()
    stack(!forward).push(record)
    flags()
    isBusy = true
    begin {
      redo(record, forward)
      isBusy = false
      draw()
    }
  }

  private suspend fun redo(record: KeyedAnnotationRecord, forward: Boolean) {
    val move = moves[record]
    val stroke = record.keyedAnnotation
    when {
      move == null -> {
        val isAdded = record.recordType == KeyedAnnotationRecord.Add
        if (isAdded == forward) back(stroke) else remove(stroke)
      }
      move.from.isEmpty() -> all(move.to, back = forward)
      move.to.isEmpty() -> all(move.from, back = !forward)
      else -> change(if (forward) move.to else move.from)
    }
  }

  /**
   * Moves strokes, as one step for Undo.
   *
   * `from` is each as it is, `to` as it should be, under the same names. The step goes under those
   * that came later, `isLater` by the names of what they wrote.
   */
  fun move(
    from: List<KeyedPdfAnnotation>,
    to: List<KeyedPdfAnnotation>,
    isLater: (List<String>) -> Boolean = { false },
    then: (Boolean) -> Unit,
  ) {
    isBusy = true
    begin {
      val isMoved = change(to)
      isBusy = false
      if (isMoved) {
        records()?.recordUpdate(from.first())
        remember(from, to)
        under(isLater)
      }
      draw()
      then(isMoved)
    }
  }

  /** Adds a stroke that comes in one piece or several, as one step for Undo. */
  fun add(pieces: List<PdfAnnotation>) {
    val manager = manager() ?: return
    val strokes = pieces.map { KeyedPdfAnnotation(manager.addAnnotation(it), it) }
    records()?.recordAdd(strokes.first())
    if (strokes.size > 1) remember(from = emptyList(), to = strokes)
    draw()
  }

  /** Gives the names of what the last step wrote, or of one this many steps before it. */
  fun latest(back: Int = 0): List<String> =
    stack(forward = false).getOrNull(back)?.let(::written).orEmpty()

  /** Gives the names of what a step wrote. */
  private fun written(step: KeyedAnnotationRecord): List<String> =
    (moves[step]?.to ?: listOf(step.keyedAnnotation)).map { it.key }

  /** Notes what the step that was just recorded did. */
  private fun remember(from: List<KeyedPdfAnnotation>, to: List<KeyedPdfAnnotation>) {
    stack(forward = false).peek()?.let { moves[it] = Move(from = from.toList(), to = to.toList()) }
  }

  /** Puts the step that was just recorded under those that came later. */
  private fun under(isLater: (List<String>) -> Boolean) {
    val steps = stack(forward = false)
    val step = steps.removeFirstOrNull() ?: return
    steps.add(steps.takeWhile { isLater(written(it)) }.size, step)
  }

  // ---- the eraser. One rub, whatever it takes away, is one step for Undo, and nothing is saved or
  // undone until it ends

  /**
   * Hears that a rub begins, or ends.
   *
   * It can't end while something it took is still on its way out: then it's busy, and has to be
   * told again. The rub's step goes under those that came later, `isLater` by the names of what
   * they wrote.
   */
  fun rubbing(on: Boolean, isLater: (List<String>) -> Boolean = { false }) {
    if (on) {
      if (rubbed == null) rubbed = emptyList()
      isBusy = true
      return
    }
    val strokes = rubbed ?: return
    if (going > 0) return
    rubbed = null
    isBusy = false
    if (strokes.isEmpty()) return
    records()?.recordRemove(strokes.first())
    if (strokes.size > 1) remember(from = strokes, to = emptyList())
    under(isLater)
  }

  /** Erases these, as part of the rub. */
  fun erase(strokes: List<KeyedPdfAnnotation>) {
    going++
    rubbed = rubbed?.plus(strokes)
    begin {
      all(strokes, back = false)
      going--
      draw()
    }
  }

  /**
   * Gives what you erased that the next save has to take out of the PDF: by page, what each is
   * called there, those that were erased first at the start.
   */
  @SuppressLint("VisibleForTests") // the library has these of its drafts for its own tests
  fun erased(): Map<Int, List<String>> =
    asked("erased") {
        (part("operationsTracker") as AnnotationOperationsTracker)
          .getModificationsSnapshot()
          .operations
          .filterIsInstance<RemoveDraftEditOperation>()
          .groupBy({ it.pageNum }) { it.id }
      }
      .orEmpty()

  // ---- what it asks of the library

  /**
   * Asks the library for something, and gives nothing when that goes wrong.
   *
   * It can in any way at all, and nothing may keep a save from going on.
   */
  @Suppress("TooGenericExceptionCaught") // see above
  private inline fun <T> asked(what: String, ask: () -> T): T? =
    try {
      ask()
    } catch (e: Throwable) {
      Log.e(TAG, what, e)
      null
    }

  /** Puts all of these back, or takes them away. */
  private suspend fun all(strokes: List<KeyedPdfAnnotation>, back: Boolean) {
    for (stroke in strokes) if (back) back(stroke) else remove(stroke)
  }

  private suspend fun remove(stroke: KeyedPdfAnnotation) {
    asked("undo") { manager()?.removeAnnotation(stroke.key) }
  }

  /** Gives each stroke the shape it has in the list, and says whether that went well. */
  private suspend fun change(strokes: List<KeyedPdfAnnotation>): Boolean = strokes.all { stroke ->
    asked("move") {
      checkNotNull(manager()).updateAnnotation(stroke.key, stroke.annotation)
      true
    } == true
  }

  /** Puts a stroke back. One that's in the saved PDF is only no longer removed, never added. */
  private suspend fun back(stroke: KeyedPdfAnnotation) {
    val manager = manager() ?: return
    val names = part("handleRegistry") as AnnotationHandleRegistry
    if (names.getSourceId(stroke.key) == null) {
      manager.addAnnotation(stroke)
      return
    }
    (part("operationsTracker") as AnnotationOperationsTracker).removeEntry(stroke.key)
    change(listOf(stroke)) // it may have been moved before it was erased
  }

  /** Has the library read the pages again, and shows them. */
  fun reads() {
    begin {
      forgets()
      draw()
    }
  }

  /** Shows the pages as they are now. */
  private fun draw() {
    val pages = model.visiblePageRange
    model.fetchAnnotationsForPageRange(startPage = pages.first, endPage = pages.last)
  }

  /**
   * Reads everything written on these pages, saved or not. It gives nothing if it can't be read.
   */
  fun strokes(pages: Iterable<Int>, then: (Strokes?) -> Unit) {
    begin { then(strokes(pages)) }
  }

  private suspend fun strokes(pages: Iterable<Int>): Strokes? {
    val all = mutableMapOf<Int, List<KeyedPdfAnnotation>>()
    for (page in pages) {
      all[page] =
        asked("strokes") { manager()?.run { getAnnotations(page).toList() } } ?: return null
    }
    return all.takeIf { manager() != null }
  }

  // ---- around a save

  /** Notes what can be undone, then saves. */
  fun before(save: () -> Unit) {
    begin {
      noted = note()
      save()
    }
  }

  /** Notes it, and once more if something is written meanwhile. */
  private suspend fun note(): Noted? {
    repeat(TIMES) {
      val undo = stack(forward = false).toList()
      val redo = stack(forward = true).toList()
      val pages =
        (undo + redo).mapTo(sortedSetOf()) { step -> step.keyedAnnotation.annotation.pageNum }
      val more = also()
      if (more >= 0) pages.add(more)
      val now = strokes(pages) ?: return null
      val isSame =
        isSame(one = undo, other = stack(forward = false)) &&
          isSame(one = redo, other = stack(forward = true))
      if (isSame) return Noted(undo, redo, now)
    }
    return null
  }

  /** Hears that the library has saved, and forgotten: puts back what could be undone. */
  fun after() {
    saves++
    saved = emptyList()
    // Until it's put back, there's nothing to undo or redo, and one pressed now would be lost
    isBusy = true
    begin {
      fresh()
      back()
    }
  }

  /**
   * Has the library read the pages again.
   *
   * It keeps a page's strokes as they were before the save, until another page's are asked for. So
   * this asks for another's.
   */
  private suspend fun fresh() {
    val document = model.editablePdfDocument
    if (document == null || manager() == null) return
    val pages = model.visiblePageRange
    val other = if (pages.first > 0) pages.first - 1 else pages.last + 1
    asked("another page") { document.getAnnotationsForPage(other) }
    forgets()
  }

  /** Has the library forget what it read. */
  private fun forgets() {
    asked("undo") { (part("annotationsRepository") as AnnotationsRepository).clear() }
  }

  private suspend fun back() {
    val its = noted
    noted = null
    val now = its?.let { strokes(it.was.keys) }
    val names = if (its == null || now == null) null else names(its.was, now)
    val all = names.orEmpty().let { it + waiting(it) }
    isBusy = false
    val old = IdentityHashMap(moves)
    moves.clear()
    renamed(names, all)
    draw() // the screen still has the old names, and the eraser would look for them
    if (its == null) return
    if (names == null) {
      Log.w(TAG, "undo starts over")
      return
    }
    val undo = stack(forward = false)
    val redo = stack(forward = true)
    val isFresh = undo.isNotEmpty() || redo.isNotEmpty() // something was written since
    val room = max(0, AnnotationRecordsHistoryManager.MAX_STACK_SIZE - undo.size)
    val again = { record: KeyedAnnotationRecord -> named(record, names, old[record]) }
    saved = its.undo.take(room).map(again)
    undo.addAll(saved)
    if (!isFresh) redo.addAll(its.redo.map(again))
    flags()
  }

  /** Gives the names of what someone waits for that aren't among these, if they're certain. */
  private suspend fun waiting(names: Map<String, String>): Map<String, String> {
    val pages = waits().filter { it.key !in names }.groupBy { it.annotation.pageNum }
    val now = strokes(pages.keys).orEmpty()
    return pages.flatMap { (page, was) -> found(was, now[page].orEmpty()).toList() }.toMap()
  }

  private fun named(
    record: KeyedAnnotationRecord,
    names: Map<String, String>,
    move: Move?,
  ): KeyedAnnotationRecord {
    val now = KeyedAnnotationRecord(record.recordType, named(record.keyedAnnotation, names))
    if (move != null) {
      moves[now] =
        Move(from = move.from.map { named(it, names) }, to = move.to.map { named(it, names) })
    }
    return now
  }

  private fun named(stroke: KeyedPdfAnnotation, names: Map<String, String>) =
    KeyedPdfAnnotation(names[stroke.key] ?: stroke.key, stroke.annotation)

  // ---- the library's own lists, which it keeps to itself

  private fun manager(): PdfAnnotationsManager? =
    find(MODEL, "annotationsManager", model) as? PdfAnnotationsManager

  private fun part(name: String): Any =
    get(PdfDocumentAnnotationsManager::class.java, name, checkNotNull(manager()))

  private fun records(): AnnotationRecordsHistoryManager? =
    find(MODEL, "recordsHistoryManager", model) as? AnnotationRecordsHistoryManager

  private fun lists(): Any? =
    records()?.let {
      get(AnnotationRecordsHistoryManager::class.java, "annotationRecordsHistory", it)
    }

  /** Gives the library's list of what can be undone, or redone. */
  private fun stack(forward: Boolean): LinkedList<KeyedAnnotationRecord> {
    val lists = lists() ?: return LinkedList()
    val name = if (forward) "redoStack" else "undoStack"
    @Suppress("UNCHECKED_CAST") // that's what it's a list of
    return get(type = LISTS, field = name, of = lists) as LinkedList<KeyedAnnotationRecord>
  }

  /** Tells the library's buttons. */
  private fun flags() {
    show("_canUndo", can(forward = false))
    show("_canRedo", can(forward = true))
  }

  private fun show(name: String, on: Boolean) {
    val lists = lists() ?: return
    @Suppress("UNCHECKED_CAST") // both are
    (get(type = LISTS, field = name, of = lists) as MutableStateFlow<Boolean>).value = on
  }

  companion object {
    private const val TAG = "pane"

    /** How often it notes what can be undone, at most. */
    private const val TIMES = 5

    /** How far a stroke's middle may be from where it was, in points: saving rounds it. */
    private const val NEAR = 3
    private val MODEL = EditableDocumentViewModel::class.java
    private val LISTS = AnnotationRecordsHistoryImpl::class.java

    /**
     * Gives each stroke's name after a save by the one before it, or nothing if they don't match.
     */
    fun names(was: Strokes, now: Strokes): Map<String, String>? {
      val names = mutableMapOf<String, String>()
      for ((page, before) in was) {
        val after = now[page].orEmpty()
        val pairs = before.zip(after)
        val isMatch =
          after.size >= before.size && pairs.all { (old, new) -> isAlike(one = old, other = new) }
        if (!isMatch) return null
        pairs.associateTo(names) { (old, new) -> old.key to new.key }
      }
      return names
    }

    /**
     * Finds strokes of a page again after a save, by what they look like, and gives their names.
     *
     * One is only found when it's certain: nothing else there looks the same, or all that do are
     * among those looked for. Which of them is which then makes no difference.
     */
    fun found(was: List<KeyedPdfAnnotation>, now: List<KeyedPdfAnnotation>): Map<String, String> {
      val twins = was.associate { one ->
        one.key to now.filter { one.annotation isTwinOf it.annotation }.map { it.key }
      }
      val wanted = twins.values.flatten().groupingBy { it }.eachCount()
      val names = mutableMapOf<String, String>()
      for ((same, all) in twins.keys.groupBy(twins::getValue)) {
        val isCertain = same.size == all.size && same.all { wanted[it] == all.size }
        if (isCertain) names += all.zip(same)
      }
      return names
    }

    /** Says whether a save can have made one of the other: it only drops what's after the point. */
    private infix fun PdfAnnotation.isTwinOf(other: PdfAnnotation): Boolean {
      if (this !is StampAnnotation || other !is StampAnnotation) return false
      val here = bounds
      val there = other.bounds
      return here.left isBy there.left &&
        here.top isBy there.top &&
        here.right isBy there.right &&
        here.bottom isBy there.bottom &&
        pdfObjects.size == other.pdfObjects.size &&
        pdfObjects.zip(other.pdfObjects).all { (a, b) ->
          a is PathPdfObject && b is PathPdfObject && a isDrawnAs b
        }
    }

    /** Compares color, width, and ends: of the points between, a save can leave some out. */
    private infix fun PathPdfObject.isDrawnAs(other: PathPdfObject): Boolean {
      val ends = inputs.take(1) + inputs.takeLast(1)
      val others = other.inputs.take(1) + other.inputs.takeLast(1)
      return brushColor == other.brushColor &&
        brushWidth isBy other.brushWidth &&
        ends.size == others.size &&
        ends.zip(others).all { (a, b) -> a.x isBy b.x && a.y isBy b.y }
    }

    private infix fun Float.isBy(other: Float): Boolean = abs(this - other) <= 1

    private fun isAlike(one: KeyedPdfAnnotation, other: KeyedPdfAnnotation): Boolean {
      if (one.annotation.javaClass != other.annotation.javaClass) return false
      val here = bounds(one.annotation)
      val there = bounds(other.annotation)
      return here == null ||
        there == null ||
        abs(here.centerX() - there.centerX()) < NEAR && abs(here.centerY() - there.centerY()) < NEAR
    }

    private fun bounds(annotation: PdfAnnotation): RectF? =
      when (annotation) {
        is StampAnnotation -> annotation.bounds
        is HighlightAnnotation -> RectF().also { all -> annotation.bounds.forEach(all::union) }
        else -> null
      }

    /** Says whether both have the very same ones, in the same order. */
    private fun isSame(one: List<Any>, other: List<Any>): Boolean =
      one.size == other.size && one.zip(other).all { (a, b) -> a === b }

    /** Reads what one of Google's classes keeps to itself, which is always there. */
    fun get(type: Class<*>, field: String, of: Any): Any =
      checkNotNull(find(type = type, field = field, of = of)) {
        "Google's PDF library has no $field"
      }

    /** Reads that, or gives nothing while it has none. */
    fun find(type: Class<*>, field: String, of: Any): Any? =
      try {
        val its = type.getDeclaredField(field)
        its.isAccessible = true
        its.get(of)
      } catch (e: ReflectiveOperationException) {
        throw IllegalStateException("Google's PDF library changed", e)
      }

    /** Changes that. */
    fun set(type: Class<*>, field: String, of: Any, to: Any?) {
      try {
        val its = type.getDeclaredField(field)
        its.isAccessible = true
        its.set(of, to)
      } catch (e: ReflectiveOperationException) {
        throw IllegalStateException("Google's PDF library changed", e)
      }
    }
  }
}

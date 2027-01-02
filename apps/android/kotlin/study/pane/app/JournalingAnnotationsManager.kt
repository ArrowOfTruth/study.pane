package study.pane.app

import androidx.pdf.EditsDraft
import androidx.pdf.PdfDocument
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.draftstate.AnnotationEditsDraftState
import androidx.pdf.annotation.manager.PdfAnnotationsManager
import androidx.pdf.annotation.manager.PdfDocumentAnnotationsManager
import androidx.pdf.annotation.operations.AnnotationOperationsTracker
import androidx.pdf.annotation.registry.AnnotationHandleRegistry

/**
 * The library's annotations manager, which also tells the journal what comes onto the pages.
 *
 * Every stroke and highlight gets onto its page through this one interface, whoever puts it there:
 * the library after the pen lifts or after it found the words, and the app for a pencil stroke, for
 * one the ink library kept, and for Redo. A save takes the pages through it too
 * (getAnnotationModifications), right where the library begins to forget what comes after. So the
 * journal hears both in the order they really were, which no place in the app's own code can say.
 *
 * It makes the library's own manager of the same parts as the library does, and has those parts at
 * hand.
 *
 * What comes onto the pages after a save took them isn't in that save, and the library forgets it
 * all the same once it's over. `again` gets those strokes then, each step by itself.
 */
internal class JournalingAnnotationsManager
private constructor(
  private val journal: Journal?,
  private val by: Any,
  private val again: (List<List<KeyedPdfAnnotation>>) -> Unit,
  /** Gives what the journal has already of the mark along words that the library puts there. */
  private val mark: () -> Journal.Early?,
  /** Whether a stroke is in the PDF already, by its key. */
  val handles: AnnotationHandleRegistry,
  /** What was changed since the last save. */
  val operations: AnnotationOperationsTracker,
  /** What was read from the PDF. */
  val pages: PageStore,
  private val real: PdfAnnotationsManager,
) : PdfAnnotationsManager by real {
  /** What one step has put on the pages so far, or nothing when each is a step of its own. */
  private var step: List<KeyedPdfAnnotation>? = null

  /** Whether all of that step was there before, and only comes back. */
  private var isBack = true
  private var isQuiet = false

  /** How the pen made what comes next, where that's known. */
  private var pen: (() -> JournaledMark.Pen)? = null

  /** What the journal has of it already, since the pen was lifted. */
  private var early: Journal.Early? = null

  /** What came since a save took the pages, while that one goes on. */
  private var since: List<List<KeyedPdfAnnotation>>? = null

  override fun addAnnotation(annotation: PdfAnnotation): String {
    // The app puts everything else there in one of these ways, and tells what it is
    if (pen == null && step == null && !isQuiet) early = mark()
    return real.addAnnotation(annotation).also {
      added(KeyedPdfAnnotation(it, annotation), isBack = false)
    }
  }

  override fun addAnnotation(keyedAnnotation: KeyedPdfAnnotation): String =
    real.addAnnotation(keyedAnnotation).also { added(keyedAnnotation, isBack = true) }

  /** isBack: whether it had its key before, as what Redo puts back. */
  private fun added(stroke: KeyedPdfAnnotation, isBack: Boolean) {
    val its = step
    if (its == null) {
      put(listOf(stroke), isBack)
    } else {
      step = its + stroke
      this.isBack = this.isBack && isBack
    }
  }

  private fun put(all: List<KeyedPdfAnnotation>, isBack: Boolean) {
    since = since?.plusElement(all)
    if (isQuiet) return
    val how = pen
    val before = early
    pen = null
    early = null
    val marks: () -> List<JournaledMark>? = {
      // On the journal's thread: a large pencil stroke has many thousands of points. It has one pen
      // for all its pieces, which the first one has
      val marks = all.mapIndexed { n, its ->
        its.annotation.journaled(how?.takeIf { n == 0 }?.invoke())
      }
      marks.filterNotNull().takeIf { it.size == marks.size }
    }
    if (isBack) journal?.putAgain(marks) else journal?.put(before, marks)
  }

  override suspend fun removeAnnotation(annotationId: String): PdfAnnotation? =
    real.removeAnnotation(annotationId).also {
      since = since?.map { step -> step.filter { it.key != annotationId } }
    }

  override suspend fun updateAnnotation(
    annotationId: String,
    newAnnotation: PdfAnnotation,
  ): PdfAnnotation =
    real.updateAnnotation(annotationId, newAnnotation).also {
      val now = KeyedPdfAnnotation(annotationId, newAnnotation)
      since = since?.map { step -> step.map { if (it.key == annotationId) now else it } }
    }

  override suspend fun getAnnotationModifications(): EditsDraft =
    real.getAnnotationModifications().also {
      journal?.taken(by)
      since = emptyList()
    }

  override fun discardChanges() {
    val its = since.orEmpty().filter { it.isNotEmpty() }
    since = null
    real.discardChanges()
    if (its.isNotEmpty()) again(its)
  }

  /**
   * The save failed, and the library lets go of the first so many that the PDF has taken in.
   *
   * It counts them in what there is now. So what came since is taken out first, and put back then.
   */
  override suspend fun clearAppliedEdits(appliedCount: Int) {
    val its = since.orEmpty().filter { it.isNotEmpty() }
    since = null
    for (one in its.flatten()) real.removeAnnotation(one.key)
    real.clearAppliedEdits(appliedCount)
    if (its.isNotEmpty()) again(its)
  }

  /**
   * Puts something on the pages that the pen made in this way.
   *
   * early: what the journal has of it already.
   */
  fun <T> made(
    pen: () -> JournaledMark.Pen,
    early: Journal.Early? = null,
    work: () -> T,
  ): T {
    this.pen = pen
    this.early = early
    try {
      return work()
    } finally {
      this.pen = null
      this.early = null
    }
  }

  /** Puts several on the pages as one step: all of them are put back, or none. */
  fun <T> together(work: () -> T): T {
    if (step != null) return work()
    step = emptyList()
    isBack = true
    try {
      return work()
    } finally {
      val all = step.orEmpty()
      step = null
      if (all.isNotEmpty()) put(all, isBack)
    }
  }

  /** Puts something on the pages that the journal has already. */
  fun <T> quietly(work: () -> T): T {
    isQuiet = true
    try {
      return work()
    } finally {
      isQuiet = false
    }
  }

  companion object {
    /**
     * Makes it for this PDF, and the screen that it's on.
     *
     * journal: none for a copy, which goes nowhere. handles: the ones the library has made already.
     * It can still be reading a page for its own manager, and what comes of that has these keys.
     */
    fun of(
      document: PdfDocument,
      journal: Journal?,
      by: Any,
      handles: AnnotationHandleRegistry = AnnotationHandleRegistry.create(),
      again: (List<List<KeyedPdfAnnotation>>) -> Unit = {},
      mark: () -> Journal.Early? = { null },
      late: () -> Unit = {},
    ): JournalingAnnotationsManager {
      val operations = AnnotationOperationsTracker.create(handles)
      val pages = PageStore(document, late)
      val drafts = AnnotationEditsDraftState.create()
      return JournalingAnnotationsManager(
        journal = journal,
        by = by,
        again = again,
        mark = mark,
        handles = handles,
        operations = operations,
        pages = pages,
        real =
          PdfDocumentAnnotationsManager(
            draftState = drafts,
            annotationsRepository = pages,
            handleRegistry = handles,
            operationsTracker = operations,
          ),
      )
    }
  }
}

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
import androidx.pdf.annotation.repository.AnnotationsRepository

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
 */
internal class JournalingAnnotationsManager
private constructor(
  private val journal: Journal,
  private val pen: (PdfAnnotation) -> JournaledMark.Pen?,
  /** Whether a stroke is in the PDF already, by its key. */
  val handles: AnnotationHandleRegistry,
  /** What was changed since the last save. */
  val operations: AnnotationOperationsTracker,
  /** What was read from the PDF. */
  val pages: AnnotationsRepository,
  private val real: PdfAnnotationsManager,
) : PdfAnnotationsManager by real {
  /** What one step has put on the pages so far, or nothing when each is a step of its own. */
  private var step: List<PdfAnnotation>? = null
  private var isQuiet = false

  override fun addAnnotation(annotation: PdfAnnotation): String =
    real.addAnnotation(annotation).also { added(annotation) }

  override fun addAnnotation(keyedAnnotation: KeyedPdfAnnotation): String =
    real.addAnnotation(keyedAnnotation).also { added(keyedAnnotation.annotation) }

  private fun added(annotation: PdfAnnotation) {
    val its = step
    when {
      isQuiet -> Unit
      its != null -> step = its + annotation
      else -> put(listOf(annotation))
    }
  }

  private fun put(all: List<PdfAnnotation>) {
    val pens = all.map(pen)
    journal.put {
      // On the journal's thread: a large pencil stroke has many thousands of points
      val marks = all.zip(pens) { annotation, pen -> annotation.journaled(pen) }
      marks.filterNotNull().takeIf { it.size == marks.size }
    }
  }

  override suspend fun getAnnotationModifications(): EditsDraft =
    real.getAnnotationModifications().also { journal.taken() }

  /** Puts several on the pages as one step: all of them are put back, or none. */
  fun <T> together(work: () -> T): T {
    if (step != null) return work()
    step = emptyList()
    try {
      return work()
    } finally {
      val all = step.orEmpty()
      step = null
      if (all.isNotEmpty()) put(all)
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
    /** Makes it for this PDF. `pen` gives how the pen made something, where that's known. */
    fun of(
      document: PdfDocument,
      journal: Journal,
      pen: (PdfAnnotation) -> JournaledMark.Pen? = { null },
    ): JournalingAnnotationsManager {
      val handles = AnnotationHandleRegistry.create()
      val operations = AnnotationOperationsTracker.create(handles)
      val pages = AnnotationsRepository.create(document)
      val drafts = AnnotationEditsDraftState.create()
      return JournalingAnnotationsManager(
        journal = journal,
        pen = pen,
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

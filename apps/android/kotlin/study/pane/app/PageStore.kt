package study.pane.app

import androidx.pdf.PdfDocument
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.repository.AnnotationsRepository

/**
 * What's on the pages, as it was read from the PDF.
 *
 * The library keeps what it read, until a save says that it's to be read again. But a page that was
 * being read while the save went on came in only after that, as it was before the save, and stayed.
 * What was written since was in the file, and not on the screen. So each clear begins with a new
 * store: what comes in late is kept in the old one, which nobody asks anymore.
 *
 * `late` hears of each that did. Whoever asked may have had other pages before that, as they were
 * then, and the library draws all of them together once it has the last.
 */
internal class PageStore(private val document: PdfDocument, private val late: () -> Unit) :
  AnnotationsRepository {
  @Volatile private var real = AnnotationsRepository.create(document)

  override suspend fun getAnnotationsForPage(pageNum: Int): List<KeyedPdfAnnotation> {
    val first = real
    while (true) {
      val its = real
      val all = its.getAnnotationsForPage(pageNum)
      if (its === real) {
        if (its !== first) late()
        return all
      }
    }
  }

  override suspend fun getAnnotation(pageNum: Int, annotationId: String): KeyedPdfAnnotation? =
    getAnnotationsForPage(pageNum).find { it.key == annotationId }

  override fun clear() {
    real = AnnotationsRepository.create(document)
  }
}

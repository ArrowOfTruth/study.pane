package study.pane.app

import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.ink.EditableDocumentViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Puts what was written into the PDF beside the screen's own work.
 *
 * Google's library does it on the main thread. With a large shaded area that's most of a second,
 * and many on a device that's busy: nothing answers until then, what the pen does can get lost, and
 * after five seconds Android offers to close the app.
 *
 * Whatever is written while it goes on would be lost, since the library then forgets all it had: so
 * the pen has to wait (Hand.hold).
 */
internal object Saver {
  /** Runs the library's own save, with its PDF's slow step on another thread. */
  @JvmStatic
  fun run(model: EditableDocumentViewModel, save: Runnable) {
    val real = model.editablePdfDocument
    if (real == null) {
      save.run()
      return
    }
    @Suppress("MissingUseCall") // the library closes the real one
    val aside = Aside(real)
    model.editablePdfDocument = aside
    try {
      save.run()
    } finally {
      model.editablePdfDocument = real // the save has taken it by now
    }
  }

  private class Aside(private val real: EditablePdfDocument) : EditablePdfDocument by real {
    override suspend fun applyEdits(editsDraft: EditsDraft): List<String> =
      withContext(Dispatchers.IO) { real.applyEdits(editsDraft) }
  }
}

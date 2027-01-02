package study.pane.app

import android.content.Context
import java.io.File

/** The journals of this device, and what reads them as a wksht opens. */
internal object Journals {
  private var folder: JournalFolder? = null

  /** One at a time, in the order the screens came: the last to open a journal is who it's of. */
  private val reads = JournalFolder.oneThread("journal.reads")

  /** Gives where they are. */
  @Synchronized
  fun of(context: Context): JournalFolder =
    folder
      ?: JournalFolder(File(context.filesDir, "journal"), FileJournalDisk(Store::settleNames))
        .also { folder = it }

  /** Does this beside the screen's own work, after what was asked before. */
  fun aside(work: () -> Unit) {
    reads.execute(work)
  }
}

package study.pane.app

/**
 * What the journal of a wksht says happened, one after the other.
 *
 * These are the app's own types, and none of Google's library: what's in a file has to be read by
 * every later version of the app, whatever the library is by then. Nothing in here is known by the
 * library's key, since each save gives a stroke another one. What's gone or moved is known by its
 * look (JournaledMark.look).
 */
internal sealed interface JournalEntry {
  /** One thing that was written: a stroke, or all the pieces of a large pencil stroke. */
  data class Put(val marks: List<JournaledMark>) : JournalEntry

  /**
   * Something that's told once more, and is in here already unless a save has it: what wasn't on
   * its page yet as a save took the pages, and what Redo puts back.
   */
  data class Again(val marks: List<JournaledMark>) : JournalEntry

  /** What went in one step, such as all that one rub erased, by how each looks. */
  data class Gone(val looks: List<JournaledMark>) : JournalEntry

  /** What moved in one step: how each looked before, and what it is now. */
  data class Moved(val marks: List<Pair<JournaledMark, JournaledMark>>) : JournalEntry

  /** A save takes the pages now: what's before this is in it, and what comes after isn't. */
  data object Taken : JournalEntry

  /** The save that took the pages last is this file. It's said before the file is in its place. */
  data class Saved(val file: PdfFingerprint) : JournalEntry

  /** One that only a newer version of the app knows, or that can't be read. It's passed over. */
  data class Unknown(val kind: Int) : JournalEntry
}

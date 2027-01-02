package study.pane.app

/**
 * What a journal says, up to the first entry that isn't whole.
 *
 * start: where the first entry begins, in bytes, and good: how far it's right. isDamaged: whether
 * more comes after an entry that's wrong. An app that's ended, or a device that crashes, only
 * leaves the end cut off.
 */
internal class JournalContent(
  val header: Header,
  val entries: List<Located>,
  val start: Int,
  val good: Int,
  val isDamaged: Boolean,
) {
  /** The wksht it's of, and the PDF it comes after: none for notes without a file yet. */
  data class Header(val path: String, val after: PdfFingerprint?)

  /** An entry, and where it is in its file: from start, up to end. */
  data class Located(val entry: JournalEntry, val start: Int, val end: Int)

  /**
   * Gives what this PDF doesn't have of it, or nothing when the PDF isn't one this journal knows.
   *
   * It's all of it for the PDF that it comes after. Once a save is in its place and the app ended
   * before the new journal was, it's what came after that save took the pages.
   *
   * It can be both: when all is erased again, the PDF from before takes the save's place. Then the
   * pages were as that one is when the save took them, so what's from before that is erased.
   */
  fun since(pdf: PdfFingerprint?): List<JournalEntry>? {
    val after = header.after
    val all = entries.map { it.entry }
    val from = all.from(pdf)
    val isAfter = if (after == null) pdf == null else after.isSame(pdf)
    return if (from == null && isAfter) all else from?.let(all::drop)
  }
}

/**
 * Gives where what this save doesn't have begins: after it took the pages, and not after another
 * save did. None: it was never told of.
 */
internal fun List<JournalEntry>.from(save: PdfFingerprint?): Int? {
  val saved = indexOfLast { it is JournalEntry.Saved && it.file.isSame(save) }
  if (saved < 0) return null
  return take(saved).lastIndexOf(JournalEntry.Taken) + 1
}

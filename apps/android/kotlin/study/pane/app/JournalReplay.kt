package study.pane.app

/**
 * Gives the strokes and highlights to put on the pages again, in the order they were written.
 *
 * Each is given once, also when it was told twice: what's written while a save goes on can be. One
 * that's on its page already is left out, so doing this twice gives the same page. Two are the same
 * only to the last bit, and no nearer: one you wrote right over another is a second one.
 *
 * That's enough. What a save has is never in here (JournalContent.since), though it has other
 * numbers than what was written.
 */
internal fun List<JournalEntry>.strokesToPutBack(
  there: Collection<JournaledMark>,
): List<List<JournaledMark>> {
  val known = there.mapTo(mutableSetOf()) { it.withoutPen() }
  return asSequence()
    .filterIsInstance<JournalEntry.Put>()
    .map { put -> put.marks.filter { known.add(it.withoutPen()) } }
    .filter { it.isNotEmpty() }
    .toList()
}

/** The library knows nothing of how the pen made it. */
private fun JournaledMark.withoutPen() = if (this is JournaledMark.Ink) copy(pen = null) else this

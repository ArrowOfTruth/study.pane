package study.pane.app

/**
 * Gives the strokes and highlights to put on the pages again, in the order they were written.
 *
 * Each is given once, also when it was told twice: what's written while a save goes on can be. One
 * that's on its page already is left out, so doing this twice gives the same page. Two are the same
 * only to the last bit, and no nearer: one you wrote right over another is a second one.
 *
 * What the journal had before it was on its page, and is something else there, is gone (Gone): it's
 * found only as just that, since what it became can have the same look.
 *
 * That's enough. What a save has is never in here (JournalContent.since), though it has other
 * numbers than what was written.
 */
internal fun List<JournalEntry>.strokesToPutBack(
  there: Collection<JournaledMark>,
): List<List<JournaledMark>> {
  val known = there.mapTo(mutableSetOf()) { it.withoutPen() }
  val steps = mutableListOf<List<JournaledMark>>()
  for (entry in this) {
    if (entry is JournalEntry.Put) {
      steps += entry.marks.filter { known.add(it.withoutPen()) }
    } else if (entry is JournalEntry.Gone) {
      val gone = entry.looks.mapTo(mutableSetOf()) { it.withoutPen() }
      steps.replaceAll { step -> step.filterNot { it.withoutPen() in gone } }
    }
  }
  return steps.filter { it.isNotEmpty() }
}

/** Says whether these are the same to the last bit, whatever is known of how the pen made them. */
internal fun List<JournaledMark>.isSame(other: List<JournaledMark>): Boolean =
  map { it.withoutPen() } == other.map { it.withoutPen() }

/** The library knows nothing of how the pen made it. */
private fun JournaledMark.withoutPen() = if (this is JournaledMark.Ink) copy(pen = null) else this

package study.pane.app

/**
 * Gives the strokes and highlights to put on the pages again, in the order they were written.
 *
 * Each that was written is given, also when two look the same to the last bit, as two marks along
 * the same words do. What's only told once more (Again) is given when it isn't among them. One
 * that's on its page already is left out, so doing this twice gives the same page.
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
  val onPage = there.mapTo(mutableSetOf()) { it.withoutPen() }
  val known = mutableSetOf<JournaledMark>()
  val steps = mutableListOf<List<JournaledMark>>()
  for (entry in this) {
    when (entry) {
      is JournalEntry.Put -> {
        known += entry.marks.map { it.withoutPen() }
        steps += entry.marks.filter { it.withoutPen() !in onPage }
      }
      is JournalEntry.Again ->
        steps += entry.marks.filter { it.withoutPen() !in onPage && known.add(it.withoutPen()) }
      is JournalEntry.Gone -> {
        val gone = entry.looks.mapTo(mutableSetOf()) { it.withoutPen() }
        known -= gone
        steps.replaceAll { step -> step.filterNot { it.withoutPen() in gone } }
      }
      is JournalEntry.Moved,
      JournalEntry.Taken,
      is JournalEntry.Saved,
      is JournalEntry.Unknown -> Unit
    }
  }
  return steps.filter { it.isNotEmpty() }
}

/** Says whether these are the same to the last bit, whatever is known of how the pen made them. */
internal fun List<JournaledMark>.isSame(other: List<JournaledMark>): Boolean =
  map { it.withoutPen() } == other.map { it.withoutPen() }

/** The library knows nothing of how the pen made it. */
private fun JournaledMark.withoutPen() = if (this is JournaledMark.Ink) copy(pen = null) else this

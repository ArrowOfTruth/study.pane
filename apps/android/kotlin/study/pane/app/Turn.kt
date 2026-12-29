package study.pane.app

/**
 * Something done to what's on the page, that may have to wait its turn: a save goes first.
 *
 * What's written meanwhile came after it, so its step for Undo goes under those of that.
 */
internal open class Turn {
  /** What was written after it. */
  protected val later: MutableList<Staying> = mutableListOf()

  /** Hears that a stroke begins after it. */
  fun wrote(stroke: Staying) {
    later.add(stroke)
  }

  /** Says whether a step wrote one of the strokes after it, by the names of what that wrote. */
  fun isBefore(names: List<String>): Boolean = later.any { it.isIt(names) }
}

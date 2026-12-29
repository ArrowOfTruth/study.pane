package study.pane.app

/**
 * A stroke that a rub of the eraser leaves (Sweep).
 *
 * It was being written when the pen's button was pressed, or it was begun after the rub.
 *
 * It comes onto its page only a moment after it ends, and gets its names there: more than one for a
 * large pencil stroke, which is in pieces. Until then the library knows it as `ink`. A highlighter
 * on words makes no ink but a mark along them, `mark`, which is in `marks` until it's on its page.
 */
internal class Staying(
  private val ink: Any?,
  private val mark: Any?,
  private val marks: Map<*, *>,
) {
  private var inks = emptyList<String>()
  private var lights = emptyList<String>()
  private var isInking = ink != null

  /** Says whether any of it still has to come onto its page. Along words, no ink does. */
  fun isComing(): Boolean = mark in marks || isInking && lights.isEmpty()

  /** Says whether any of it is on its page. */
  fun isThere(): Boolean = inks.isNotEmpty() || lights.isNotEmpty()

  /**
   * Hears that these are on their page, in this order, as the last there are.
   *
   * `last` gives the names of one, counted back from the last.
   */
  fun inked(ids: List<*>, last: (Int) -> List<String>) {
    val at = ids.indexOf(ink)
    if (!isInking || at < 0) return
    isInking = false
    inks = last(ids.lastIndex - at)
  }

  /**
   * Hears that a mark is on its page, by these names.
   *
   * It isn't said which. One before this can come first, and this one is out of `marks` right after
   * its own turn, so the last that's heard is its own.
   */
  fun marked(last: List<String>) {
    if (mark in marks) lights = last
  }

  /** Hears each stroke's name after a save, by the one before it. */
  fun renamed(names: Map<String, String>) {
    inks = inks.map { names[it] ?: it }
    lights = lights.map { names[it] ?: it }
  }

  /** Says whether it's this stroke, by its names. */
  fun isIt(names: List<String>): Boolean = names.any { it in inks || it in lights }
}

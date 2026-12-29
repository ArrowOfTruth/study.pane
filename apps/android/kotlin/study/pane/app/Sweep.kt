package study.pane.app

import androidx.pdf.annotation.content.KeyedPdfAnnotation

/**
 * One rub of the eraser, from where it comes down until it's lifted. It's one step for Undo.
 *
 * It takes only what was on the page when it passed over it, though it can be a while before it may
 * look there: a save goes first. So it leaves what was written after it, and what was being written
 * when the pen's button was pressed, `stays`.
 */
internal class Sweep(private val stays: Staying? = null) {
  /** Where it went, not looked at yet. */
  val path: ArrayDeque<Rub.Way> = ArrayDeque()

  /** Whether the pen is lifted. */
  var isLifted: Boolean = false

  /** What's on the pages it's on, once that's read. */
  var strokes: Strokes? = null

  /** What was written after it. */
  private val later = mutableListOf<Staying>()

  /** What it took away. */
  private val gone = mutableSetOf<String>()

  /** Whether it can't tell anymore what it has to leave. */
  private var isLost = false

  /** Hears that a stroke begins after it. */
  fun wrote(stroke: Staying) {
    later.add(stroke)
  }

  /** Says whether a step wrote one of the strokes after it, by the names of what that wrote. */
  fun isBefore(names: List<String>): Boolean = later.any { it.isIt(names) }

  /**
   * Hears each stroke's name after a save by the one before it, or nothing if they aren't known.
   *
   * Then it takes nothing more: better a stroke too many than one of yours too few.
   */
  fun renamed(names: Map<String, String>?) {
    val all = later + listOfNotNull(stays)
    if (names == null) isLost = isLost || all.any(Staying::isThere)
    if (names != null) for (its in all) its.renamed(names)
  }

  /** Gives which of these it takes on this bit of its way, each whole. They're gone then. */
  fun takes(
    strokes: List<List<KeyedPdfAnnotation>>,
    way: Rub.Way,
    near: Float,
  ): List<List<KeyedPdfAnnotation>> = strokes.filter { stroke ->
    val names = stroke.map { it.key }
    val isMine = !isLost && names.first() !in gone && !leaves(names)
    (isMine && stroke.any { Rub.hit(it.annotation, way, near) }).also { if (it) gone += names }
  }

  private fun leaves(names: List<String>) = isBefore(names) || stays?.isIt(names) == true
}

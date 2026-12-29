package study.pane.app

import androidx.pdf.annotation.content.KeyedPdfAnnotation

/**
 * Strokes that the lasso has moved, and that aren't moved on their page yet.
 *
 * `from` is each as it is there, `to` as it will be. The rubs of the eraser that were before it,
 * `rubs`, go first, and those after it wait for it.
 */
internal class Moving(
  val rubs: List<Sweep>,
  from: List<KeyedPdfAnnotation>,
  to: List<KeyedPdfAnnotation>,
) : Turn() {
  var from: List<KeyedPdfAnnotation> = from
    private set

  var to: List<KeyedPdfAnnotation> = to
    private set

  /** Hears that these were erased, and says whether anything is left to move. */
  fun lost(names: Set<String>): Boolean {
    from = from.filter { it.key !in names }
    to = to.filter { it.key !in names }
    return from.isNotEmpty()
  }

  /**
   * Hears each stroke's name after a save by the one before it, or nothing if they aren't known.
   *
   * It says whether its own are among them. If not, there's no telling anymore what it moves.
   */
  fun renamed(names: Map<String, String>?): Boolean {
    if (names == null || from.any { it.key !in names }) return false
    val named = { its: KeyedPdfAnnotation ->
      KeyedPdfAnnotation(names.getValue(its.key), its.annotation)
    }
    from = from.map(named)
    to = to.map(named)
    for (its in later) its.renamed(names)
    return true
  }

  /** Says whether it moves one of these. */
  fun has(strokes: List<KeyedPdfAnnotation>): Boolean {
    val names = from.map { it.key }
    return strokes.any { it.key in names }
  }
}

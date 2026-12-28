package study.pane.app

import androidx.pdf.annotation.content.KeyedPdfAnnotation

/**
 * The stroke that was being written when the pen's button was pressed: the eraser leaves it.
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
  private var names = emptyList<String>()
  private var isInking = ink != null
  private var hasFailed = false

  /** Says whether a mark along words still has to come: nothing else tells that one is made. */
  fun isMarking(): Boolean = !hasFailed && mark in marks

  /** Says whether any of it still has to come onto its page. */
  fun isComing(): Boolean = isInking || isMarking()

  /**
   * Hears that these are on their page, in this order, as the last there are.
   *
   * `last` gives the names of one, counted back from the last.
   */
  fun inked(ids: List<*>, last: (Int) -> List<String>) {
    val at = ids.indexOf(ink)
    if (!isInking || at < 0) return
    isInking = false
    names = last(ids.lastIndex - at)
  }

  /**
   * Hears that a mark is on its page, by these names.
   *
   * It isn't said which. One before this can come first, and this one is out of `marks` right after
   * its own turn, so the last that's heard is its own.
   */
  fun marked(last: List<String>) {
    if (mark in marks) names = last
  }

  /** Hears that the words for a mark couldn't be read: there may never be one. */
  fun failed() {
    hasFailed = true
  }

  /** Says whether it's this stroke, which can be in pieces. */
  fun isIt(stroke: List<KeyedPdfAnnotation>): Boolean = stroke.any { it.key in names }
}

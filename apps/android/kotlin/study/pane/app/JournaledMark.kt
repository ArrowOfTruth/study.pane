package study.pane.app

/** A stroke or a highlight, as it's on its page. Two are the same only to the last bit. */
internal sealed interface JournaledMark {
  /** Its page, from 0. */
  val page: Int

  /**
   * Gives only what it's known by: where it is, and each path's color, width, and two ends.
   *
   * It's as much as a save leaves alone. Of the points between, it can leave some out.
   */
  fun look(): JournaledMark

  /** A stroke: its paths as they're drawn, and how the pen made it where that's known. */
  data class Ink(
    override val page: Int,
    val bounds: Box,
    val paths: List<Path>,
    val pen: Pen? = null,
  ) : JournaledMark {
    override fun look(): Ink =
      copy(paths = paths.map { it.copy(points = it.points.ends()) }, pen = null)
  }

  /** A highlight along words: a box for each line of them. */
  data class Highlight(override val page: Int, val boxes: List<Box>, val color: Int) :
    JournaledMark {
    override fun look(): Highlight = this
  }

  /** One path of a stroke, in one color. */
  data class Path(val color: Int, val width: Float, val points: List<Point>)

  /**
   * A place on a path, in the page's points, and how the path gets there: the library's command.
   */
  data class Point(val x: Float, val y: Float, val command: Int)

  /** A box on a page, in the page's points. */
  data class Box(val left: Float, val top: Float, val right: Float, val bottom: Float)

  /** How the pen made a stroke: with which brush, and where it was when. */
  data class Pen(
    val brush: String,
    val color: Int,
    val size: Float,
    val epsilon: Float,
    val inputs: List<Input>,
  )

  /** One place of the pen: where, how many ms after the first, how hard, and how it leaned. */
  data class Input(
    val x: Float,
    val y: Float,
    val time: Long,
    val pressure: Float,
    val tilt: Float,
    val orientation: Float,
  )
}

private fun List<JournaledMark.Point>.ends() = if (size > 2) listOf(first(), last()) else this

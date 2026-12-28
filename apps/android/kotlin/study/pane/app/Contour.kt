package study.pane.app

import kotlin.math.max
import kotlin.math.min

/** Goes from one number to another: 0 is the first, and 1 the second. */
internal fun mix(from: Float, to: Float, share: Float): Float = from + (to - from) * share

/**
 * The outlines of the spots in a grid where its samples are above 0.
 *
 * Each cell between four samples gives a bit of outline from one of its sides to another, and the
 * bits are then followed from side to side. The samples at the grid's rim have to be below 0, which
 * closes every outline, and none may be 0. The rim is laid right on the edge of what's in it.
 */
internal class Contour(
  private val wide: Int,
  private val high: Int,
  private val samples: FloatArray,
) {
  /**
   * Gives each outline: its corners as x, y, x, y, and so on, and how many of those numbers count.
   *
   * The places are in samples, from the first one inside the rim. The list is used again for the
   * next one.
   */
  fun each(then: (FloatArray, Int) -> Unit) {
    val next = links()
    var corners = FloatArray(1024)
    for (start in next.indices) {
      if (next[start] < 0) continue
      var count = 0
      var side = start
      while (next[side] >= 0) {
        val to = next[side]
        next[side] = -1
        val one = side / 2
        val two = one + if (side % 2 == 0) 1 else wide
        val share = samples[one] / (samples[one] - samples[two])
        if (count + 2 > corners.size) corners = corners.copyOf(count * 2)
        corners[count++] =
          mix(
            from = rim(at = one % wide, size = wide),
            to = rim(at = two % wide, size = wide),
            share = share,
          )
        corners[count++] =
          mix(
            from = rim(at = one / wide, size = high),
            to = rim(at = two / wide, size = high),
            share = share,
          )
        side = to
      }
      then(corners, count)
    }
  }

  /**
   * Gives which side the outline goes on to from each one, or -1.
   *
   * A side is known by its first corner: the even number is the one across, the odd one down.
   */
  private fun links(): IntArray {
    val next = IntArray(wide * high * 2) { -1 }
    val corners = IntArray(4)
    val sides = IntArray(4)
    for (y in 0 until high - 1) {
      for (x in 0 until wide - 1) {
        val at = y * wide + x
        corners[0] = at
        corners[1] = at + 1
        corners[2] = at + wide + 1
        corners[3] = at + wide
        val isIn = isIn(at)
        if (corners.all { isIn(it) == isIn }) continue
        sides[0] = at * 2
        sides[1] = (at + 1) * 2 + 1
        sides[2] = (at + wide) * 2
        sides[3] = at * 2 + 1
        for (i in 0 until 4) {
          if (isIn(corners[i]) && !isIn(corners[(i + 1) % 4])) {
            next[sides[i]] = sides[back(corners, i)]
          }
        }
      }
    }
    return next
  }

  /** Gives where the outline that leaves the spot on this side of a cell comes back to it. */
  private fun back(corners: IntArray, from: Int): Int {
    var side = (from + 1) % 4
    while (!isIn(corners[(side + 1) % 4])) side = (side + 1) % 4
    return side
  }

  private fun isIn(at: Int) = samples[at] > 0

  private fun rim(at: Int, size: Int): Float = max(0, min(size - 3, at - 1)).toFloat()
}

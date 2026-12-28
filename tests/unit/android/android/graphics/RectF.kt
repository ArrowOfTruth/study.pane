package android.graphics

import kotlin.math.max
import kotlin.math.min

/** Android's box, with the same arithmetic (PointF says why). */
class RectF(
  @JvmField var left: Float,
  @JvmField var top: Float,
  @JvmField var right: Float,
  @JvmField var bottom: Float,
) {
  /** Whether nothing fits in it. */
  val isEmpty: Boolean
    get() = left >= right || top >= bottom

  constructor() : this(left = 0f, top = 0f, right = 0f, bottom = 0f)

  constructor(
    other: RectF,
  ) : this(left = other.left, top = other.top, right = other.right, bottom = other.bottom)

  /** How wide it is. */
  fun width(): Float = right - left

  /** How high it is. */
  fun height(): Float = bottom - top

  /** Its middle, across. */
  fun centerX(): Float = (left + right) / 2

  /** Its middle, down. */
  fun centerY(): Float = (top + bottom) / 2

  /** Moves it. */
  fun offset(dx: Float, dy: Float) {
    left += dx
    right += dx
    top += dy
    bottom += dy
  }

  /** Makes it smaller on every side. */
  fun inset(dx: Float, dy: Float) {
    left += dx
    right -= dx
    top += dy
    bottom -= dy
  }

  /** Makes it reach a place too. */
  fun union(x: Float, y: Float) {
    left = min(a = left, b = x)
    right = max(a = right, b = x)
    top = min(a = top, b = y)
    bottom = max(a = bottom, b = y)
  }

  /** Makes it reach around another one too, as Android does: an empty one changes nothing. */
  fun union(other: RectF) {
    if (other.isEmpty) return
    if (isEmpty) {
      left = other.left
      top = other.top
      right = other.right
      bottom = other.bottom
    } else {
      union(x = other.left, y = other.top)
      union(x = other.right, y = other.bottom)
    }
  }
}

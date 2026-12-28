package android.graphics

/**
 * Android's place on the screen, as this computer's own Java can run it.
 *
 * The Android that programs are built with has every name, and nothing behind them. These are the
 * few that the rules under test calculate with.
 */
data class PointF(@JvmField val x: Float, @JvmField val y: Float) {
  constructor() : this(x = 0f, y = 0f)
}

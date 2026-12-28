package android.graphics

/** Android's colors, read from their text (PointF says why). */
object Color {
  private const val OPAQUE = 0xff shl 24

  /** Reads "#rrggbb", which is all that a pen is kept as. */
  @JvmStatic
  fun parseColor(text: String): Int {
    require(text.matches(Regex("#[0-9A-Fa-f]{6}"))) { "Unknown color" }
    return text.drop(1).toInt(radix = 16) or OPAQUE
  }
}

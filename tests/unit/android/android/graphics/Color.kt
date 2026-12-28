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

  /** Puts one together from its red, green, and blue. */
  @JvmStatic
  fun rgb(red: Int, green: Int, blue: Int): Int =
    argb(alpha = 0xff, red = red, green = green, blue = blue)

  /** Does so with how much it covers, too. */
  @JvmStatic
  fun argb(alpha: Int, red: Int, green: Int, blue: Int): Int =
    alpha shl 24 or (red shl 16) or (green shl 8) or blue
}

package study.pane.app

import android.graphics.Color

/**
 * The color being picked: as its code, and as its hue, how strong it is, and how light.
 *
 * A gray has no hue of its own, so it keeps the one there was before it.
 */
internal class Shade(from: Int) {
  /** Its code. It's never see-through. */
  var color: Int = from or OPAQUE
    private set

  private val parts = FloatArray(3).also { Color.colorToHSV(color, it) }

  /** Its hue, from 0 to 360. */
  val hue: Float
    get() = parts[0]

  /** How strong it is, from 0 to 1. */
  val strength: Float
    get() = parts[1]

  /** How light it is, from 0 to 1. */
  val light: Float
    get() = parts[2]

  /** Takes another color by its code. */
  fun pick(to: Int) {
    val was = hue
    color = to or OPAQUE
    Color.colorToHSV(color, parts)
    if (strength == 0f) parts[0] = was
  }

  /** Takes another one by its parts. */
  fun mix(hue: Float = this.hue, strength: Float = this.strength, light: Float = this.light) {
    parts[0] = hue
    parts[1] = strength
    parts[2] = light
    color = Color.HSVToColor(parts)
  }

  companion object {
    private const val OPAQUE = 0xff shl 24
    private const val HEX = 16
    private val START = Regex("^(#|0[xX])")
    private val SHORT = Regex("[0-9a-fA-F]{3}")
    private val LONG = Regex("[0-9a-fA-F]{6}")

    /** Reads "#FF3636", "ff3636", or the short "f33", or gives nothing when it's no color yet. */
    fun of(text: String): Int? {
      val its = text.trim().replaceFirst(START, "")
      val code = if (SHORT.matches(its)) its.map { "$it$it" }.joinToString("") else its
      return if (LONG.matches(code)) code.toInt(HEX) or OPAQUE else null
    }

    /** Gives the color of these parts. */
    fun of(hue: Float, strength: Float, light: Float = 1f): Int =
      Color.HSVToColor(floatArrayOf(hue, strength, light))
  }
}

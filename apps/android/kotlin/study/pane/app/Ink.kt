package study.pane.app

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import androidx.core.graphics.toColorInt
import java.util.Locale
import kotlin.math.min
import kotlin.math.roundToInt

/** A pen: what it is, its width in points, and its color. Kept as text: "PEN 1.5 #FF3636". */
internal class Ink(val kind: String, val width: Float, color: Int) {
  /** Its color, which is never see-through. */
  val color: Int = color or OPAQUE

  /** Whether it's a highlighter. */
  val isLight: Boolean = kind == LIGHT

  private val isLead = kind == LEAD

  /** Gives which of its kind's widths it has, from 0. */
  fun step(): Int =
    if (isLight) (width / LIGHT_STEP).roundToInt() - 2 else (width / PEN_STEP).roundToInt() - 1

  /** Gives the same with another of those widths. */
  fun step(to: Int): Ink =
    Ink(kind, if (isLight) (to + 2) * LIGHT_STEP else (to + 1) * PEN_STEP, color)

  /** Gives how many widths its kind has. */
  fun steps(): Int = if (isLight) LIGHT_STEPS else PEN_STEPS

  /** Gives the same in another color. */
  fun color(to: Int): Ink = Ink(kind, width, to)

  override fun toString(): String = "$kind ${size(width)} ${hex(color)}"

  override fun equals(other: Any?): Boolean = other is Ink && other.toString() == toString()

  override fun hashCode(): Int = toString().hashCode()

  /**
   * Draws the pen standing in a box.
   *
   * Every kind has one shape, whatever its color and width (the user's rule, 2026.12.26): the same
   * body, in its own color, and a tip of its own, which is a pen's fine point, a pencil's wooden
   * cone, or a highlighter's slanted felt. The one in use stands higher, on a light ground.
   */
  fun draw(canvas: Canvas, width: Float, height: Float, dp: Float, up: Boolean) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val x = width / 2
    val half = HALF * dp
    val top = canvas.stand(paint = paint, width = width, height = height, dp = dp, up = up)
    val body = top + 11 * dp
    if (isLight) {
      val felt = 2.8f * dp
      val end = top + 7 * dp
      canvas.shape(
        paint,
        color,
        x - felt,
        top + 3.5f * dp,
        x + felt,
        top,
        x + felt,
        end,
        x - felt,
        end,
      )
      val holder = 3.4f * dp
      val from = top + 6 * dp
      canvas.shape(paint, METAL, x - holder, from, x + holder, from, x + half, body, x - half, body)
    } else {
      canvas.shape(paint, if (isLead) WOOD else METAL, x, top, x + half, body, x - half, body)
      val long = if (isLead) 4.6f else 3.6f
      val wide = half * long / 11
      canvas.shape(paint, color, x, top, x + wide, top + long * dp, x - wide, top + long * dp)
    }
    canvas.shape(paint, color, x - half, body, x + half, body, x + half, height, x - half, height)
    canvas.shine(paint = paint, x = x, half = half, top = body, height = height)
  }

  companion object {
    /** The kinds. The library has the first two; the pencil is Pencil's. */
    const val PEN: String = "PEN"
    const val LIGHT: String = "HIGHLIGHTER"
    const val LEAD: String = "PENCIL"

    /** All of them, in the order they're shown. */
    val KINDS: List<String> = listOf(PEN, LEAD, LIGHT)

    /** The widths there are: 0.5 to 10 by halves, and 8 to 80 by fours. */
    private const val PEN_STEP = 0.5f
    private const val LIGHT_STEP = 4f
    private const val PEN_STEPS = 20
    private const val LIGHT_STEPS = 19

    private const val OPAQUE = 0xff shl 24

    /** Half of how wide each is drawn, in dp. */
    private const val HALF = 5f

    private val WOOD = Color.rgb(0xe3, 0xb7, 0x78)
    private val METAL = Color.rgb(0x9a, 0x9d, 0xa3)
    private val RUBBER = Color.rgb(0xe7, 0x9a, 0xa6)
    private val SLEEVE = Color.rgb(0x5d, 0x6b, 0x7a)
    private val GROUND = Color.argb(0x24, 0x27, 0x32, 0x3d)
    private val SHINE = Color.argb(0x38, 0xff, 0xff, 0xff)

    /** Reads one, or gives nothing when that isn't one. */
    fun of(text: String): Ink? {
      val parts = text.split(' ')
      val width = parts.getOrNull(1)?.toFloatOrNull()
      val color = parts.getOrNull(2).orEmpty()
      if (width == null || color.isEmpty()) return null
      val kind = parts.first().takeIf { it in KINDS } ?: PEN
      return try {
        Ink(kind, width, color.toColorInt())
      } catch (_: IllegalArgumentException) {
        null
      }
    }

    /** Writes a color as its code. */
    fun hex(color: Int): String = String.format(Locale.ROOT, "#%06X", color and 0xffffff)

    /** Writes a width as short as it goes: 2, or 1.5. */
    fun size(width: Float): String =
      if (width == width.roundToInt().toFloat()) "${width.roundToInt()}" else "$width"

    /** Gives what a kind is called. */
    fun name(kind: String): String =
      when (kind) {
        LIGHT -> "Highlighter"
        LEAD -> "Pencil"
        else -> "Pen"
      }

    /** Gives one of this kind to start with. */
    fun first(kind: String): Ink =
      when (kind) {
        LIGHT -> Ink(kind, width = 24f, color = 0xffff00)
        LEAD -> Ink(kind, width = 1.5f, color = 0x2b2b2b)
        else -> Ink(kind, width = 1f, color = 0)
      }

    /** Draws the eraser the same way: a rubber block in its sleeve. */
    fun rubber(canvas: Canvas, width: Float, height: Float, dp: Float, up: Boolean) {
      val paint = Paint(Paint.ANTI_ALIAS_FLAG)
      val x = width / 2
      val half = HALF * dp
      val top = canvas.stand(paint = paint, width = width, height = height, dp = dp, up = up)
      val round = 2.5f * dp
      paint.color = RUBBER
      canvas.drawRoundRect(x - half, top, x + half, top + 14 * dp, round, round, paint)
      paint.color = SLEEVE
      canvas.drawRect(x - half, top + 9 * dp, x + half, height, paint)
      canvas.shine(paint = paint, x = x, half = half, top = top + 9 * dp, height = height)
    }

    /**
     * Gives where its tip is, and draws the ground under the one in use.
     *
     * That goes from the bar's top edge to its bottom (the user's choice, 2026.12.26).
     */
    private fun Canvas.stand(
      paint: Paint,
      width: Float,
      height: Float,
      dp: Float,
      up: Boolean,
    ): Float {
      if (!up) return 15 * dp
      val x = width / 2
      val half = min(x, 13 * dp)
      paint.color = GROUND
      drawRoundRect(x - half, 0f, x + half, height, 8 * dp, 8 * dp, paint)
      return 7 * dp
    }

    /** Draws a shine down the body, which also shows a black one. */
    private fun Canvas.shine(paint: Paint, x: Float, half: Float, top: Float, height: Float) {
      paint.color = SHINE
      drawRect(x - half * 0.5f, top, x - half * 0.05f, height, paint)
    }

    /** Fills a shape, from its corners: x, y, x, y, and so on. */
    private fun Canvas.shape(paint: Paint, fill: Int, vararg at: Float) {
      val path = Path()
      path.moveTo(at[0], at[1])
      for (i in 1 until at.size / 2) path.lineTo(at[2 * i], at[2 * i + 1])
      path.close()
      paint.color = fill
      drawPath(path, paint)
    }
  }
}

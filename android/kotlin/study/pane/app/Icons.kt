package study.pane.app

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable

/**
 * The app's own pictures for its buttons.
 *
 * Each is drawn in a square that is 1 wide, and takes the size and the color it's given.
 */
internal object Icons {
  private const val THIN = 0.085f
  private const val THICK = 0.1f

  /** One of them: how thick its lines are, and what draws it. */
  private class Sketch(
    private val thick: Float,
    private val sketch: Canvas.(Paint) -> Unit,
  ) : Drawable() {
    private val paint =
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
      }

    override fun draw(canvas: Canvas) {
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = thick
      paint.pathEffect = null
      canvas.save()
      canvas.translate(bounds.left.toFloat(), bounds.top.toFloat())
      canvas.scale(bounds.width().toFloat(), bounds.width().toFloat())
      canvas.sketch(paint)
      canvas.restore()
    }

    override fun setTint(tintColor: Int) {
      val alpha = paint.alpha
      paint.color = tintColor
      paint.alpha = alpha
      invalidateSelf()
    }

    override fun setAlpha(alpha: Int) {
      paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) = Unit

    @Suppress("OVERRIDE_DEPRECATION") // Android still wants one
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
  }

  /** Draws a line through these places: x, y, x, y, and so on. */
  private fun Canvas.line(paint: Paint, vararg at: Float) {
    val path = Path()
    path.moveTo(at[0], at[1])
    for (i in 2 until at.size step 2) path.lineTo(at[i], at[i + 1])
    drawPath(path, paint)
  }

  /** Gives the lasso's own: a dashed loop with its end hanging down. */
  @JvmStatic
  fun loop(): Drawable =
    Sketch(THIN) { paint ->
      paint.pathEffect = DashPathEffect(floatArrayOf(0.15f, 0.14f), 0f)
      drawOval(0.08f, 0.1f, 0.92f, 0.68f, paint)
      paint.pathEffect = null
      val end = Path()
      end.moveTo(0.3f, 0.66f)
      end.cubicTo(0.16f, 0.8f, 0.42f, 0.82f, 0.28f, 0.96f)
      drawPath(end, paint)
    }

  /** Gives a page between two edges, with an arrow to each: top and bottom, or the sides. */
  @JvmStatic
  fun fit(high: Boolean): Drawable =
    Sketch(THIN) { paint ->
      if (!high) rotate(90f, 0.5f, 0.5f)
      line(paint, 0.14f, 0.06f, 0.86f, 0.06f)
      line(paint, 0.14f, 0.94f, 0.86f, 0.94f)
      line(paint, 0.5f, 0.24f, 0.5f, 0.76f)
      line(paint, 0.34f, 0.4f, 0.5f, 0.24f, 0.66f, 0.4f)
      line(paint, 0.34f, 0.6f, 0.5f, 0.76f, 0.66f, 0.6f)
    }

  /** Gives a window with the place of what's beside the page filled in (Beside). */
  @JvmStatic
  fun dock(dock: Beside.Dock): Drawable =
    Sketch(0.09f) { paint ->
      paint.strokeJoin = Paint.Join.MITER
      drawRect(0.04f, 0.14f, 0.96f, 0.86f, paint)
      paint.style = Paint.Style.FILL
      when (dock) {
        Beside.Dock.FLOAT -> drawRect(0.46f, 0.44f, 0.82f, 0.72f, paint)
        Beside.Dock.LEFT -> drawRect(0.04f, 0.14f, 0.4f, 0.86f, paint)
        Beside.Dock.RIGHT -> drawRect(0.6f, 0.14f, 0.96f, 0.86f, paint)
        Beside.Dock.TOP -> drawRect(0.04f, 0.14f, 0.96f, 0.46f, paint)
      }
    }

  /** Gives three lines: the menu, as on the main screen. */
  @JvmStatic
  fun lines(): Drawable =
    Sketch(THIN) { paint ->
      for (y in floatArrayOf(0.24f, 0.5f, 0.76f)) line(paint, 0.12f, y, 0.88f, y)
    }

  /** Gives a page with a check mark: the answers, as on the main screen. */
  @JvmStatic
  fun answers(): Drawable =
    Sketch(0.08f) { paint ->
      line(
        paint,
        *floatArrayOf(0.58f, 0.06f, 0.2f, 0.06f, 0.2f, 0.94f, 0.8f, 0.94f, 0.8f, 0.28f),
        *floatArrayOf(0.58f, 0.06f, 0.58f, 0.28f, 0.8f, 0.28f),
      )
      line(paint, 0.36f, 0.62f, 0.46f, 0.72f, 0.65f, 0.5f)
    }

  /** Gives an arrow's head: the way back. */
  @JvmStatic
  fun back(): Drawable = Sketch(THICK) { paint -> line(paint, 0.6f, 0.2f, 0.3f, 0.5f, 0.6f, 0.8f) }

  /** Gives two arrows, one each way. */
  @JvmStatic
  fun swap(): Drawable =
    Sketch(THICK) { paint ->
      line(paint, 0.08f, 0.3f, 0.92f, 0.3f)
      line(paint, 0.72f, 0.1f, 0.92f, 0.3f, 0.72f, 0.5f)
      line(paint, 0.08f, 0.7f, 0.92f, 0.7f)
      line(paint, 0.28f, 0.5f, 0.08f, 0.7f, 0.28f, 0.9f)
    }

  /** Gives a plus. */
  @JvmStatic
  fun plus(): Drawable =
    Sketch(THIN) { paint ->
      line(paint, 0.5f, 0.2f, 0.5f, 0.8f)
      line(paint, 0.2f, 0.5f, 0.8f, 0.5f)
    }

  /** Gives an X. */
  fun cross(): Drawable =
    Sketch(THICK) { paint ->
      line(paint, 0.16f, 0.16f, 0.84f, 0.84f)
      line(paint, 0.84f, 0.16f, 0.16f, 0.84f)
    }

  /** Gives play's triangle, or while it plays, pause. */
  fun play(on: Boolean): Drawable =
    Sketch(THICK) { paint ->
      paint.style = Paint.Style.FILL
      if (on) {
        drawRect(0.16f, 0.08f, 0.4f, 0.92f, paint)
        drawRect(0.6f, 0.08f, 0.84f, 0.92f, paint)
      } else {
        line(paint, 0.16f, 0.04f, 0.96f, 0.5f, 0.16f, 0.96f)
      }
    }
}

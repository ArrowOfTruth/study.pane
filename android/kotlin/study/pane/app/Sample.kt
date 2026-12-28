package study.pane.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PathMeasure
import android.view.View
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Shows a stroke of a pen, as wide as on a wksht that fills the screen.
 *
 * It's pressed lightly at the start, and hard at the end.
 */
internal class Sample(context: Context) : View(context) {
  private val round = Look.px(context, 10f).toFloat()

  /** How many pixels a point is on that wksht. */
  private val scale = resources.displayMetrics.widthPixels / PAGE
  private val white = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val line = Path()
  private var pen = Ink.first(Ink.PEN)

  /** How much pressing counts. */
  private var level = 0

  /** Shows this pen. */
  fun show(pen: Ink, level: Int) {
    this.pen = pen
    this.level = level
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val wide = width.toFloat()
    val high = height.toFloat()
    canvas.drawRoundRect(0f, 0f, wide, high, round, round, white)
    line.rewind()
    line.moveTo(wide * 0.14f, high * 0.6f)
    line.cubicTo(
      wide * 0.35f,
      high * 0.05f,
      wide * 0.6f,
      high * 1.05f,
      wide * 0.86f,
      high * 0.4f,
    )
    ink.color = pen.color
    ink.strokeCap = if (pen.kind == Ink.PEN) Paint.Cap.ROUND else Paint.Cap.BUTT
    ink.strokeWidth = min(high * 0.8f, pen.width * scale)
    if (pen.isLight) {
      ink.alpha = LIGHT
      canvas.drawPath(line, ink)
    } else {
      press(canvas, ink.strokeWidth)
    }
  }

  private fun press(canvas: Canvas, width: Float) {
    val measure = PathMeasure(line, false)
    val from = FloatArray(2)
    val to = FloatArray(2)
    for (i in 0..PARTS) {
      measure.getPosTan(measure.length * i / PARTS, to, null)
      val force = 0.06f + 0.64f * i / PARTS
      if (pen.kind == Ink.LEAD) {
        ink.alpha = dark(force)
      } else {
        ink.strokeWidth = width * Press.width(level, force)
      }
      if (i > 0) canvas.drawLine(from[0], from[1], to[0], to[1], ink)
      to.copyInto(from)
    }
  }

  /** Gives how dark a pencil is at this force, up to 255. */
  private fun dark(force: Float) =
    if (level == 0) 150 else (60 + 180 * min(1f, force * 0.75f / Press.full(level))).roundToInt()

  private companion object {
    /** How wide that wksht is, in points. */
    const val PAGE = 1224f

    /** How dark a highlighter is, up to 255. */
    const val LIGHT = 102

    /** How many parts the stroke is drawn in. */
    const val PARTS = 120
  }
}

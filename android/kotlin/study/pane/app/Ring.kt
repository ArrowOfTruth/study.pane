package study.pane.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint

/** Shows which spot of the spectrum is picked: a white ring with a dark edge around its color. */
internal class Ring(context: Context) {
  private val edge = Look.px(context, 4f).toFloat()
  private val line = Look.px(context, 2f).toFloat()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  /** Draws it. */
  fun draw(canvas: Canvas, x: Float, y: Float, radius: Float, color: Int) {
    paint.style = Paint.Style.FILL
    paint.color = color
    canvas.drawCircle(x, y, radius, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = edge
    paint.color = Color.argb(DARK, 0, 0, 0)
    canvas.drawCircle(x, y, radius, paint)
    paint.strokeWidth = line
    paint.color = Color.WHITE
    canvas.drawCircle(x, y, radius, paint)
  }

  private companion object {
    /** How dark its edge is, up to 255. */
    const val DARK = 0x88
  }
}

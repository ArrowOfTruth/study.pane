package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.view.View

/** The color there was, and beside it the one picked now. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Both(context: Context, private val was: Int, private val shade: Shade) :
  View(context) {
  private val round = Look.px(context, 8f).toFloat()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val edge =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = Look.px(context, 2f).toFloat()
      color = Look.color(context, R.color.soft)
    }
  private val shape = Path()

  override fun onDraw(canvas: Canvas) {
    val wide = width.toFloat()
    val high = height.toFloat()
    shape.rewind()
    shape.addRoundRect(0f, 0f, wide, high, round, round, Path.Direction.CW)
    canvas.clipPath(shape)
    paint.color = was
    canvas.drawRect(0f, 0f, wide / 2 - 1, high, paint)
    paint.color = shade.color
    canvas.drawRect(wide / 2 + 1, 0f, wide, high, paint)
    canvas.drawPath(shape, edge) // or a dark one can't be told from the box
  }
}

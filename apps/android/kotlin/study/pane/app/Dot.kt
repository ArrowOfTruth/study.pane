package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.View
import kotlin.math.min

/** A color to pick, as a dot. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Dot(context: Context, private val color: Int) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  init {
    contentDescription = Ink.hex(color)
    accessibilityDelegate = Look.Button
  }

  /** Shows whether it's the color there is now, and tells a screen reader. */
  fun show(on: Boolean) {
    isSelected = on
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val x = width / 2f
    val y = height / 2f
    val radius = min(x, y) - Look.px(context, 4f)
    paint.style = Paint.Style.FILL
    paint.color = color
    canvas.drawCircle(x, y, radius, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = Look.px(context, if (isSelected) 3f else 1f).toFloat()
    paint.color = Look.color(context, if (isSelected) R.color.text else R.color.soft)
    canvas.drawCircle(x, y, radius, paint)
  }
}

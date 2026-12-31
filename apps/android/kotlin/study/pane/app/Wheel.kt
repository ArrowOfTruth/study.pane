package study.pane.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.SweepGradient
import android.view.View
import kotlin.math.min

/** The dot that opens every color there is. Its middle is the pen's own, if no other dot has it. */
internal class Wheel(context: Context) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val hues = HUES.map(Color::parseColor).toIntArray()

  private var around: Shader? = null

  /** The pen's color, or nothing when one of the other dots has it. */
  private var middle: Int? = null

  init {
    contentDescription = "Any color"
    accessibilityDelegate = Look.Button
  }

  /** Shows the pen's color in its middle, or only that there are more. */
  fun show(middle: Int?) {
    this.middle = middle
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    around = SweepGradient(w / 2f, h / 2f, hues, null)
  }

  override fun onDraw(canvas: Canvas) {
    val x = width / 2f
    val y = height / 2f
    val radius = min(x, y) - Look.px(context, 4f)
    paint.shader = around
    canvas.drawCircle(x, y, radius, paint)
    paint.shader = null
    paint.color = middle ?: Color.WHITE
    canvas.drawCircle(x, y, radius * if (middle == null) 0.35f else 0.7f, paint)
  }

  private companion object {
    /** All around, from red to red. */
    val HUES = listOf("#FF3B3B", "#FFE53B", "#3BFF5A", "#3BF2FF", "#3B59FF", "#FF3BF0", "#FF3B3B")
  }
}

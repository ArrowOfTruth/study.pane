package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.view.MotionEvent
import android.view.View

/** From black to the color at its lightest. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Light(context: Context, private val shade: Shade, private val then: () -> Unit) :
  View(context) {
  private val ring = Ring(context)
  private val less = Look.px(context, 3f)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  /** Shows the color as it is now. */
  fun show() {
    val round = height / 2f
    val colors = intArrayOf(Color.BLACK, Shade.of(hue = shade.hue, strength = shade.strength))
    paint.shader = LinearGradient(round, 0f, width - round, 0f, colors, null, Shader.TileMode.CLAMP)
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    show()
  }

  override fun onDraw(canvas: Canvas) {
    val wide = width.toFloat()
    val round = height / 2f
    canvas.drawRoundRect(0f, 0f, wide, height.toFloat(), round, round, paint)
    ring.draw(
      canvas = canvas,
      x = round + shade.light * (wide - 2 * round),
      y = round,
      radius = round - less,
      color = shade.color,
    )
  }

  @SuppressLint("ClickableViewAccessibility") // the boxes under it do the same
  override fun onTouchEvent(event: MotionEvent): Boolean {
    parent.requestDisallowInterceptTouchEvent(true)
    val round = height / 2f
    shade.mix(light = ((event.x - round) / (width - 2 * round)).coerceIn(0f, 1f))
    then()
    return true
  }
}

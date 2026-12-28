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

/** Every hue across, and how strong it is down. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Field(context: Context, private val shade: Shade, private val then: () -> Unit) :
  View(context) {
  private val ring = Ring(context)
  private val radius = Look.px(context, 11f).toFloat()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val hues = IntArray(HUES + 1) { Shade.of(hue = (it * 30 % 360).toFloat(), strength = 1f) }
  private val white = intArrayOf(Color.argb(0, 255, 255, 255), Color.WHITE)

  private var across: Shader? = null
  private var down: Shader? = null

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    across = LinearGradient(0f, 0f, w.toFloat(), 0f, hues, null, Shader.TileMode.CLAMP)
    down = LinearGradient(0f, 0f, 0f, h.toFloat(), white, null, Shader.TileMode.CLAMP)
  }

  override fun onDraw(canvas: Canvas) {
    val wide = width.toFloat()
    val high = height.toFloat()
    paint.shader = across
    canvas.drawRect(0f, 0f, wide, high, paint)
    paint.shader = down
    canvas.drawRect(0f, 0f, wide, high, paint)
    ring.draw(
      canvas = canvas,
      x = shade.hue / 360 * wide,
      y = (1 - shade.strength) * high,
      radius = radius,
      color = shade.color,
    )
  }

  @SuppressLint("ClickableViewAccessibility") // the boxes under it do the same
  override fun onTouchEvent(event: MotionEvent): Boolean {
    parent.requestDisallowInterceptTouchEvent(true)
    shade.mix(
      hue = (event.x / width).coerceIn(0f, 0.9999f) * 360,
      strength = 1 - (event.y / height).coerceIn(0f, 1f),
      // From black, every color would still be black
      light = if (shade.light < 0.1f) 1f else shade.light,
    )
    then()
    return true
  }

  private companion object {
    const val HUES = 12
  }
}

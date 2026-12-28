package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.MotionEvent
import android.view.View
import kotlin.math.roundToInt

/** Swatches to pick from in 13 columns: grays, and then twelve hues, from light to dark. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Grid(context: Context, private val shade: Shade, private val pick: (Int) -> Unit) :
  View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val round = Look.px(context, 4f).toFloat()
  private val line = Look.px(context, 2f).toFloat()

  private fun at(across: Int, down: Int): Int {
    if (across == 0) {
      val gray = (255 * (LAST - down) / LAST.toFloat()).roundToInt()
      return Color.rgb(gray, gray, gray)
    }
    val hue = HUES[across - 1]
    val middle = STRENGTHS.size
    return when {
      down < middle -> Shade.of(hue, STRENGTHS[down])
      down == middle -> Shade.of(hue, 0.788f)
      down == middle + 1 -> Shade.of(hue, 1f)
      else -> Shade.of(hue = hue, strength = 0.96f, light = LIGHTS[down - middle - 2])
    }
  }

  override fun onDraw(canvas: Canvas) {
    val wide = width / SIZE.toFloat()
    val high = height / SIZE.toFloat()
    var mark: Pair<Int, Int>? = null
    paint.style = Paint.Style.FILL
    for (down in 0..LAST) {
      for (across in 0..LAST) {
        val color = at(across, down)
        paint.color = color
        val left = across * wide
        val top = down * high
        canvas.drawRect(left, top, left + wide + 1, top + high + 1, paint)
        if (color == shade.color) mark = across to down
      }
    }
    val (across, down) = mark ?: return
    paint.style = Paint.Style.STROKE
    for ((color, width) in listOf(Color.argb(DARK, 0, 0, 0) to 2 * line, Color.WHITE to line)) {
      paint.color = color
      paint.strokeWidth = width
      val left = across * wide
      val top = down * high
      canvas.drawRoundRect(left, top, left + wide, top + high, round, round, paint)
    }
  }

  @SuppressLint("ClickableViewAccessibility") // the boxes under it do the same
  override fun onTouchEvent(event: MotionEvent): Boolean {
    parent.requestDisallowInterceptTouchEvent(true)
    if (event.actionMasked != MotionEvent.ACTION_CANCEL) {
      val across = (event.x * SIZE / width).toInt().coerceIn(0, LAST)
      val down = (event.y * SIZE / height).toInt().coerceIn(0, LAST)
      pick(at(across, down))
    }
    return true
  }

  private companion object {
    /** How many there are across, and down. */
    const val SIZE = 13
    const val LAST = SIZE - 1

    /** How dark the mark's edge is, up to 255. */
    const val DARK = 0xaa
    val HUES = listOf(0f, 27f, 45f, 57f, 95f, 145f, 170f, 210f, 230f, 268f, 304f, 338f)

    /** How strong the light ones are, and how light the dark ones. */
    val STRENGTHS = listOf(0.12f, 0.22f, 0.36f, 0.5f, 0.65f)
    val LIGHTS = listOf(0.9f, 0.8f, 0.7f, 0.57f, 0.42f, 0.24f)
  }
}

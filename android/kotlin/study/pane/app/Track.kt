package study.pane.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import androidx.core.graphics.withClip
import kotlin.math.min

/** A vid's timeline: the parts you've watched are filled in, as on the computer. */
internal class Track(private val context: Context, private val watched: Watched) : Drawable() {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

  /** How long the vid is, in seconds, or 0 until that's known. */
  var length: Float = 0f

  override fun draw(canvas: Canvas) {
    val half = Look.px(context, 5f).toFloat()
    val left = bounds.left.toFloat()
    val right = bounds.right.toFloat()
    val top = bounds.exactCenterY() - half
    val bottom = bounds.exactCenterY() + half
    val round = Path()
    round.addRoundRect(left, top, right, bottom, half, half, Path.Direction.CW)
    canvas.withClip(round) {
      val soft = Look.color(context, R.color.soft)
      drawColor(Color.argb(66, Color.red(soft), Color.green(soft), Color.blue(soft)))
      paint.color = Look.color(context, R.color.vid)
      if (length > 0) {
        for (part in watched.parts()) {
          val from = left + bounds.width() * min(1f, part.first / length)
          val to = left + bounds.width() * min(1f, (part.last + 1) / length)
          drawRect(from, top, to, bottom, paint)
        }
      }
    }
  }

  override fun setAlpha(alpha: Int) = Unit

  override fun setColorFilter(colorFilter: ColorFilter?) = Unit

  @Suppress("OVERRIDE_DEPRECATION") // Android still wants one
  override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}

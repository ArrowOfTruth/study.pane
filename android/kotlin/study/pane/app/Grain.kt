package study.pane.app

import android.graphics.Bitmap
import java.util.Random
import kotlin.concurrent.thread
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * The paper the pencil writes on, which is the same on every page.
 *
 * It's a fixed grain of high and low spots. A stroke colors the spots it reaches, the high ones
 * first, and more of them the harder it's pressed.
 */
internal object Grain {
  /** One of the see-through layers a pencil stroke has, so gray builds in small steps. */
  data class Layer(
    /** How dark a spot has to be to be in it. */
    val from: Float,
    /**
     * How much it covers, of 255.
     *
     * All are even: an odd one marks where a stroke begins (Pencil.whole).
     */
    val cover: Int,
  )

  /** How far apart two samples of the paper are, in points. */
  const val STEP: Float = 0.4f

  /** How many samples there are each way before the grain repeats: a power of two. */
  private const val SIZE = 512
  private const val LAST = SIZE - 1

  /** How much the grain counts beside the pressure: more looks like charcoal. */
  private const val ROUGH = 0.62f

  /** How far each sample is evened out with those around it. */
  private const val REACH = 4

  /** The layers, from the lightest. */
  val LAYERS: List<Layer> =
    listOf(
      Layer(from = 0.1f, cover = 44),
      Layer(from = 0.31f, cover = 48),
      Layer(from = 0.52f, cover = 54),
      Layer(from = 0.73f, cover = 64),
      Layer(from = 0.94f, cover = 78),
    )

  /** How wide the picture of it is, in points. */
  const val WIDE: Float = SIZE * STEP

  private val heights = heights()
  private var picture: Bitmap? = null

  /** Makes the picture ahead of the first stroke, which would wait for it. */
  fun ready() {
    thread(name = "grain") { picture() }
  }

  /**
   * Gives the paper as the ink library wants it.
   *
   * It's white, and see-through where a middling stroke wouldn't reach.
   */
  @Synchronized fun picture(): Bitmap = picture ?: drawn().also { picture = it }

  private fun drawn(): Bitmap {
    val fine = 2
    val size = SIZE * fine
    val pixels = IntArray(size * size)
    for (y in 0 until size) {
      for (x in 0 until size) {
        val dark =
          reached(dark = 0.62f, height = between(x = x / fine.toFloat(), y = y / fine.toFloat()))
        var clear = 1f
        for (layer in LAYERS) {
          clear *= 1 - layer.cover / 255f * (0.5f + (dark - layer.from) * 9).coerceIn(0f, 1f)
        }
        pixels[y * size + x] = (255 * (1 - clear)).roundToInt() shl 24 or 0xffffff
      }
    }
    return Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
  }

  /** Gives how dark a stroke this dark is on a spot this high. */
  fun reached(dark: Float, height: Float): Float = dark - ROUGH * (height - 0.35f)

  /** Gives how high the paper is at a sample. */
  fun at(x: Int, y: Int): Float = heights[(y and LAST) * SIZE + (x and LAST)]

  private fun between(x: Float, y: Float): Float {
    val left = floor(x).toInt()
    val top = floor(y).toInt()
    val across = x - left
    val down = y - top
    val upper = at(x = left, y = top) * (1 - across) + at(x = left + 1, y = top) * across
    val lower = at(x = left, y = top + 1) * (1 - across) + at(x = left + 1, y = top + 1) * across
    return upper * (1 - down) + lower * down
  }

  /** Makes smooth noise that repeats without a seam, so that a share x of it is under x. */
  private fun heights(): FloatArray {
    val random = Random(18)
    val noise = FloatArray(SIZE * SIZE) { random.nextGaussian().toFloat() }
    val smooth = evened(evened(noise, isAcross = true), isAcross = false)
    // Each height above its place, so sorting is quick
    val order = LongArray(smooth.size) { (smooth[it] * 1e6f).toLong() shl 32 or it.toLong() }
    order.sort()
    val heights = FloatArray(smooth.size)
    for (i in order.indices) heights[order[i].toInt()] = i / order.size.toFloat()
    return heights
  }

  /** Evens each sample out with those beside it, or with those over and under it. */
  private fun evened(noise: FloatArray, isAcross: Boolean): FloatArray {
    val weights =
      FloatArray(2 * REACH + 1) {
        exp(-(it - REACH) * (it - REACH) / (2 * 0.9 * 0.9)).toFloat()
      }
    return FloatArray(noise.size) { place ->
      val x = place % SIZE
      val y = place / SIZE
      var sum = 0f
      for (i in weights.indices) {
        val by = i - REACH
        val from = if (isAcross) y * SIZE + (x + by and LAST) else (y + by and LAST) * SIZE + x
        sum += weights[i] * noise[from]
      }
      sum
    }
  }
}

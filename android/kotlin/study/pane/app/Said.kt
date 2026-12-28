package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.text.LineBreaker
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import androidx.core.content.edit
import androidx.core.graphics.withTranslation
import java.io.IOException
import kotlin.math.max
import kotlin.math.roundToInt
import org.json.JSONException
import org.json.JSONObject

/**
 * What is said in a vid: its captions, white with a black edge, straight on the picture.
 *
 * The pane on the computer makes them (windows/captions.js), and a vid by itself has the same, with
 * its transcript (shared/page/captions.js). How large the captions are, or that they're off, is
 * kept for every vid on this device.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Said(activity: Activity, path: String) : View(activity) {
  /** One caption: from when until when, in seconds. */
  private data class Caption(val from: Float, val to: Float, val words: String)

  private val captions = read(activity, path)
  private val kept = activity.getSharedPreferences("captions", Context.MODE_PRIVATE)
  private val paint =
    TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      strokeJoin = Paint.Join.ROUND
    }
  private var now: Caption? = null
  private var size = kept.getInt(SIZE, USUAL).coerceIn(SIZES.indices)

  /** The one to show: none while they're off. */
  private val shown: Caption?
    get() = now.takeIf { size > 0 }

  /** Reads them. A vid plays without them too. */
  private fun read(activity: Activity, path: String): List<Caption> =
    try {
      val file = Store.file(activity, path)
      val all = file?.let { JSONObject(Store.text(it)).getJSONArray("captions") }
      List(all?.length() ?: 0) { i ->
        val its = checkNotNull(all).getJSONArray(i)
        Caption(
          from = its.getDouble(0).toFloat(),
          to = its.getDouble(1).toFloat(),
          words = its.getString(2),
        )
      }
    } catch (_: IOException) {
      emptyList()
    } catch (_: JSONException) {
      emptyList()
    }

  /** Says whether there are any. */
  fun any(): Boolean = captions.isNotEmpty()

  // ---- the captions

  /** Gives how large they are: a place in NAMES. */
  fun size(): Int = size

  /** Makes them that large. */
  fun size(to: Int) {
    size = to.coerceIn(SIZES.indices)
    kept.edit {
      putInt(SIZE, size)
      if (size > 0) putInt(ON, size)
    }
    show()
  }

  /** Turns them on or off. */
  fun flip() {
    size(if (size > 0) 0 else kept.getInt(ON, USUAL))
  }

  /** Hears where the vid is now, in ms. */
  fun at(ms: Int) {
    val time = ms / 1000f
    val last = captions.binarySearch { if (it.from <= time + 0.005f) -1 else 1 }.inv() - 1
    val caption = captions.getOrNull(last)?.takeIf { it.to > time }
    if (caption === now) return
    now = caption
    show()
  }

  /** Gives how long until the next one, or the end of this one, in ms of the vid. */
  fun next(ms: Int): Int {
    val time = ms / 1000f
    val change = now?.to ?: captions.firstOrNull { it.from > time }?.from ?: return Int.MAX_VALUE
    return max(0, (1000 * (change - time)).roundToInt())
  }

  private fun show() {
    importantForAccessibility =
      if (shown == null) IMPORTANT_FOR_ACCESSIBILITY_NO else IMPORTANT_FOR_ACCESSIBILITY_YES
    invalidate()
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    shown?.let { info.text = it.words }
  }

  // It's as large as the picture
  override fun onDraw(canvas: Canvas) {
    val words = shown?.words
    if (words == null || width == 0) return
    paint.textSize = max(11 * resources.displayMetrics.density, width * 0.034f * SIZES[size])
    val layout =
      StaticLayout.Builder.obtain(words, 0, words.length, paint, (width * 0.94f).roundToInt())
        .setAlignment(Layout.Alignment.ALIGN_CENTER)
        .setBreakStrategy(LineBreaker.BREAK_STRATEGY_BALANCED)
        .setIncludePad(false)
        .build()
    canvas.withTranslation(x = width * 0.03f, y = height - layout.height - width * 0.02f) {
      paint.style = Paint.Style.STROKE // the edge first, and the letters over its inner half
      paint.strokeWidth = paint.textSize * 0.16f
      paint.color = Look.color(context, R.color.said_edge)
      layout.draw(this)
      paint.style = Paint.Style.FILL
      paint.color = Look.color(context, R.color.said)
      layout.draw(this)
    }
  }

  companion object {
    /** What each size is called: CAPTIONS in shared/rules/rules.js. */
    val NAMES: Array<String> = arrayOf("Captions off", "Small", "Medium", "Large", "Largest")
    private val SIZES = floatArrayOf(0f, 0.75f, 1f, 1.35f, 1.75f)
    private const val SIZE = "size"
    private const val ON = "on"
    private const val USUAL = 2
  }
}

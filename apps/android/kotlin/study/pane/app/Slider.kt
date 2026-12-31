package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView

/** A line with a name over it, then less, a slider, more, and its value. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Slider(context: Context, name: String, private val set: (Int) -> Unit) :
  LinearLayout(context) {
  private val bar = SeekBar(context)
  private val says = word(size = 15f)

  init {
    orientation = VERTICAL
    addView(Look.text(context = context, words = name, size = 12f, color = R.color.soft))
    val accent = ColorStateList.valueOf(Look.color(context, R.color.accent))
    bar.progressTintList = accent
    bar.progressBackgroundTintList = ColorStateList.valueOf(Look.color(context, R.color.soft))
    bar.thumbTintList = accent
    bar.contentDescription = name
    bar.setOnSeekBarChangeListener(Moved())
    val row = LinearLayout(context)
    row.gravity = Gravity.CENTER_VERTICAL
    val high = Look.px(context, HIGH)
    row.addView(step(sign = "−", name = "$name, less", by = -1), LayoutParams(high, high))
    row.addView(bar, LayoutParams(0, high, 1f))
    row.addView(step(sign = "+", name = "$name, more", by = 1), LayoutParams(high, high))
    row.addView(says, LayoutParams(Look.px(context, 40f), high))
    addView(row)
  }

  private fun word(size: Float): TextView =
    Look.text(context = context, words = "", size = size, color = R.color.text).apply {
      setTypeface(null, Typeface.BOLD)
      gravity = Gravity.CENTER
    }

  private fun step(sign: String, name: String, by: Int): TextView =
    word(size = 24f).apply {
      text = sign
      contentDescription = name
      accessibilityDelegate = Look.Button
      setOnClickListener {
        val to = bar.progress + by
        if (to in 0..bar.max) set(to)
      }
    }

  /** Shows where it is, out of how many, and what that's called. */
  fun show(at: Int, most: Int, words: String) {
    bar.max = most
    bar.setProgress(at, false)
    says.text = words
  }

  private inner class Moved : SeekBar.OnSeekBarChangeListener {
    override fun onProgressChanged(seekBar: SeekBar, progress: Int, fromUser: Boolean) {
      if (fromUser) set(progress)
    }

    override fun onStartTrackingTouch(seekBar: SeekBar) {
      // only where it is counts
    }

    override fun onStopTrackingTouch(seekBar: SeekBar) {
      // the same
    }
  }

  private companion object {
    /** How high it is, in dp. */
    const val HIGH = 44f
  }
}

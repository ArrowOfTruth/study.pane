package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import androidx.core.content.edit

/** Picks any color: from swatches, the whole spectrum, its numbers, or the last ones used. */
internal class ColorDialog(activity: Activity, from: Int, private val then: (Int) -> Unit) :
  Box(activity) {
  private val kept = activity.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE)
  private val shade = Shade(from)
  private val both = Both(activity, shade.color, shade)

  /** The last ones used, the newest first. */
  private val recent = kept.text(RECENT).split(' ').mapNotNull(Shade::of)
  private var isSpectrum = kept.getBoolean(SPECTRUM, false)

  private val grid = Grid(activity, shade, ::pick)
  private val field = Field(activity, shade, ::changed)
  private val light = Light(activity, shade, ::changed)
  private val spectrum = Look.column(activity)
  private val tabs = listOf(tab("Swatches", false), tab("Spectrum", true))
  private val numbers =
    Numbers(activity, shade, pick = ::pick) {
      close()
      done()
    }

  init {
    val row = row()
    for (tab in tabs) share(row = row, part = tab, high = 40)
    all.addView(row)
    spectrum.addView(field, LinearLayout.LayoutParams(MATCH, px(236)))
    val under = LinearLayout.LayoutParams(MATCH, px(34))
    under.topMargin = px(14)
    spectrum.addView(light, under)
    add(grid, gap = 14, high = px(284))
    add(spectrum, gap = 14, high = px(284))
    numbers.addView(both, 0, LinearLayout.LayoutParams(px(56), px(38)))
    add(numbers, gap = 14)
    look(::show)
    last()
    // So no box starts with the keyboard up
    all.isFocusableInTouchMode = true
    for (view in tabs + listOf(all, grid, field, light)) view.setOnTouchListener(::touched)
  }

  private fun tab(name: String, on: Boolean) =
    flat(name, 15f) {
      isSpectrum = on
      kept.edit {
        putBoolean(SPECTRUM, on)
      }
      changed()
    }

  /**
   * Puts the keyboard away on a touch outside the box you type in.
   *
   * Only once the finger lifts from what it picks with: the box moves when the keyboard goes, and
   * another color would be under the finger then.
   */
  @SuppressLint("ClickableViewAccessibility") // the view still gets the touch
  private fun touched(view: View, event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> if (view === all) numbers.close() else numbers.leave()
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> numbers.close()
    }
    return false
  }

  private fun pick(color: Int) {
    shade.pick(color)
    changed()
  }

  private fun show() {
    tabs.forEachIndexed { i, tab -> Look.press(tab, isSpectrum == (i == 1), R.color.accent) }
    grid.visibility = if (isSpectrum) View.GONE else View.VISIBLE
    spectrum.visibility = if (isSpectrum) View.VISIBLE else View.GONE
    for (view in listOf(grid, field, both)) view.invalidate()
    light.show()
    numbers.show()
  }

  private fun last() {
    if (recent.isEmpty()) return
    add(text(words = "Recently used", size = 13f, color = R.color.soft), gap = 14)
    val row = row()
    for (color in recent) {
      val dot = Dot(activity, color)
      dot.setOnClickListener {
        numbers.close()
        pick(color)
      }
      look { dot.show(shade.color == color) }
      share(row = row, part = dot, high = 42)
    }
    repeat(MOST - recent.size) { share(row = row, part = View(activity), high = 42) }
    add(row, gap = 4)
  }

  private fun done() {
    val all = (listOf(shade.color) + recent).distinct().take(MOST)
    kept.edit {
      putString(RECENT, all.joinToString(" ", transform = Ink::hex))
    }
    then(shade.color)
  }

  /** Shows it. */
  fun show(yes: String) {
    ends(yes, ::done)
    open()
    all.requestFocus()
  }

  private companion object {
    const val RECENT = "recent"
    const val SPECTRUM = "spectrum"

    /** How many of the last ones it keeps. */
    const val MOST = 6
  }
}

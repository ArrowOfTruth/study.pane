package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.View
import android.widget.LinearLayout

/**
 * Changes a pen: which kind, how wide, and any color.
 *
 * `more` is a line of buttons under it: a name, then what it does with the pen as it is there.
 */
internal class PenDialog(
  activity: Activity,
  title: String,
  from: Ink,
  private val more: List<Pair<String, (Ink) -> Unit>> = emptyList(),
) : Box(activity) {
  private var pen = from
  private var level = Press.level()

  /** Each kind as it was, so going back and forth loses nothing. */
  private val others = mutableMapOf<String, Ink>()

  init {
    val head = text(words = title, size = 18f, color = R.color.text)
    head.setTypeface(null, Typeface.BOLD)
    all.addView(head)
    kinds()
    sliders()
    colors()
  }

  private fun change(to: Ink) {
    pen = to
    changed()
  }

  // ---- which kind

  /** Gives the pen as it would be of this kind: in the same color. */
  private fun of(kind: String): Ink =
    if (pen.kind == kind) pen else (others[kind] ?: Ink.first(kind)).color(pen.color)

  @SuppressLint("ViewConstructor") // only this app's code makes one
  private inner class Kind(private val kind: String) : View(activity) {
    private val dp = resources.displayMetrics.density * LARGE

    init {
      contentDescription = Ink.name(kind)
      accessibilityDelegate = Look.Button
      setOnClickListener {
        if (pen.kind != kind) {
          others[pen.kind] = pen
          change(of(kind))
        }
      }
    }

    /** Raises the one that's picked, and tells a screen reader which it is. */
    fun look() {
      isSelected = pen.kind == kind
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      of(kind)
        .draw(
          canvas = canvas,
          width = width.toFloat(),
          height = height.toFloat(),
          dp = dp,
          up = pen.kind == kind,
        )
    }
  }

  private fun kinds() {
    val row = row()
    for (name in Ink.KINDS) {
      val kind = Kind(name)
      look(kind::look)
      row.addView(kind, LinearLayout.LayoutParams(px(58), px(92)))
    }
    val sample = Sample(activity)
    look { sample.show(pen, level) }
    share(row = row, part = sample, high = 76, gap = 10)
    add(row, gap = 8)
  }

  // ---- how wide

  private fun sliders() {
    val width = Slider(activity, "Width") { change(pen.step(it)) }
    look { width.show(at = pen.step(), most = pen.steps() - 1, words = Ink.size(pen.width)) }
    add(width, gap = 6)
    val press =
      Slider(activity, "Pressure sensitivity, for every pen") { to ->
        level = to
        changed()
      }
    look {
      press.show(at = level, most = Press.MOST, words = if (level == 0) "Off" else "$level")
      // A highlighter is as wide however it's pressed
      press.visibility = if (pen.isLight) View.INVISIBLE else View.VISIBLE
    }
    add(press, gap = 2)
  }

  // ---- which color

  private fun colors() {
    val row = row()
    for (color in QUICK) {
      val dot = Dot(activity, color)
      dot.setOnClickListener { change(pen.color(color)) }
      look { dot.show(pen.color == color) }
      share(row = row, part = dot, high = 42)
    }
    val wheel = Wheel(activity)
    wheel.setOnClickListener {
      ColorDialog(activity, pen.color) { color -> change(pen.color(color)) }.show("Done")
    }
    look { wheel.show(pen.color.takeIf { it !in QUICK }) }
    share(row = row, part = wheel, high = 42)
    add(row, gap = 10)
  }

  /** Shows it. `yes` is what takes the pen as it is then. */
  fun show(yes: String, then: (Ink) -> Unit) {
    if (more.isNotEmpty()) {
      val row = row()
      more.forEachIndexed { i, (name, does) ->
        val button =
          flat(name, 14f) {
            close()
            does(pen)
          }
        button.background =
          GradientDrawable().apply {
            setColor(Look.color(activity, R.color.line))
            cornerRadius = px(18).toFloat()
          }
        share(row = row, part = button, high = 38, gap = if (i > 0) 8 else 0)
      }
      add(row, gap = 14)
    }
    ends(yes) {
      Press.set(activity.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE), level)
      then(pen)
    }
    open()
  }

  private companion object {
    /** How much larger the kinds are here than in the bar. */
    const val LARGE = 1.5f

    /** The colors that are one tap away. */
    val QUICK: List<Int> =
      listOf(
          "#FF3636",
          "#FFC933",
          "#FAEB00",
          "#2DEBCF",
          "#3392FF",
          "#1A47FF",
          "#9933FF",
          "#000000",
        )
        .map(Color::parseColor)
  }
}

package study.pane.app

import android.R as Android
import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.CheckBox
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.toDrawable
import androidx.core.view.updateLayoutParams
import java.util.function.IntConsumer
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * How every screen looks, by the same list as the pane's pages.
 *
 * R.color.* and R.dimen.round are made from apps/shared/page/style.css when the app is built. A
 * color has one meaning everywhere, and no screen has colors of its own. There is one theme, light,
 * whatever the device is set to. Every screen is the pane's design: soft light behind, panels and
 * buttons of glass on it, and round corners.
 */
internal object Look {
  /** The height of a bar, and the least of anything to tap, in dp. */
  const val HIGH: Int = 48

  /** The largest text that has room for a row of short words on one line. */
  private const val ONE_LINE = 1.3f

  /** Google's own line between a phone's window and a tablet's, in dp. */
  const val SMALL: Int = 600

  private const val GLASS = 0.38f
  private const val RIM = 0.45f
  private const val TINT = 0.62f
  private const val WRAP = LinearLayout.LayoutParams.WRAP_CONTENT
  private const val MATCH = LinearLayout.LayoutParams.MATCH_PARENT
  private const val PLAIN = 0xffffff

  private val lights =
    listOf(
      Light(color = R.color.glow4, x = .64f, y = -.02f, w = .42f, h = .42f),
      Light(color = R.color.glow3, x = .52f, y = 1.05f, w = .52f, h = .48f),
      Light(color = R.color.glow2, x = .89f, y = .42f, w = .45f, h = .62f),
      Light(color = R.color.glow1, x = .13f, y = .29f, w = .46f, h = .60f),
    )

  /** Gives one of the app's colors. */
  fun color(context: Context, id: Int): Int = context.getColor(id)

  /** Says whether this window is as small as a phone's, whichever way it's held. */
  fun small(configuration: Configuration): Boolean =
    min(configuration.screenWidthDp, configuration.screenHeightDp) < SMALL

  /** Says whether text is so much larger than usual that a row of short words needs two lines. */
  fun needsTwo(configuration: Configuration): Boolean = configuration.fontScale > ONE_LINE

  /** Lets a bar's words go on on another line with larger text, and the bar be higher then. */
  fun grows(bar: View, words: TextView) {
    if (bar.resources.configuration.fontScale <= 1) return
    words.isSingleLine = false
    words.ellipsize = null
    val edge = px(bar.context, 4)
    words.setPadding(words.paddingLeft, edge, words.paddingRight, edge)
    bar.minimumHeight = px(bar.context, HIGH)
    for (view in listOf(bar, words)) {
      view.updateLayoutParams { height = ViewGroup.LayoutParams.WRAP_CONTENT }
    }
  }

  /** Turns dp into pixels. */
  fun px(context: Context, dp: Float): Int =
    (dp * context.resources.displayMetrics.density).roundToInt()

  private fun px(context: Context, dp: Int) = px(context, dp.toFloat())

  /** Makes a filled shape with the corners a box has, and an edge if there is one (0: none). */
  fun shape(context: Context, fill: Int, edge: Int): GradientDrawable =
    shape(
      context = context,
      fill = fill,
      edge = edge,
      round = context.resources.getDimension(R.dimen.round),
    )

  /** Makes the same with the ends of a button or a bar: half circles. */
  fun pill(context: Context, fill: Int, edge: Int): GradientDrawable =
    shape(context = context, fill = fill, edge = edge, round = px(context, 99).toFloat())

  private fun shape(context: Context, fill: Int, edge: Int, round: Float) =
    GradientDrawable().apply {
      setColor(fill)
      cornerRadius = round
      if (edge != 0) setStroke(max(1, px(context, 1)), edge)
    }

  /**
   * A shape smaller than what it's behind, by so many pixels at each side, and above and below.
   *
   * A plain InsetDrawable would also take the place of the button's own padding.
   */
  private class Inset(shape: Drawable, side: Int, above: Int) :
    InsetDrawable(shape, side, above, side, above) {
    override fun getPadding(padding: Rect): Boolean {
      padding.setEmpty()
      return false
    }
  }

  /** Gives so much of a color (0 to 1), as style.css mixes its own: glass, its edge, a button. */
  private fun mix(color: Int, much: Float) = color and PLAIN or ((255 * much).roundToInt() shl 24)

  /** One of the lights behind: its color, its middle, and how far it goes across and down. */
  private data class Light(val color: Int, val x: Float, val y: Float, val w: Float, val h: Float)

  /**
   * Draws the soft light behind everything, still, as on the main screen (.home in style.css).
   *
   * It's drawn small once, and stretched, so it costs nothing while a page moves under the pen.
   */
  fun glow(context: Context): Drawable {
    val size = 96
    val bitmap = createBitmap(size, size)
    val canvas = Canvas(bitmap)
    canvas.drawColor(color(context, R.color.bg))
    val paint = Paint(Paint.DITHER_FLAG)
    for (light in lights) {
      val color = color(context, light.color)
      val gradient = RadialGradient(0f, 0f, 1f, color, color and PLAIN, Shader.TileMode.CLAMP)
      val place = Matrix()
      place.setScale(light.w * size, light.h * size)
      place.postTranslate(light.x * size, light.y * size)
      gradient.setLocalMatrix(place)
      paint.setShader(gradient)
      canvas.drawPaint(paint)
    }
    val picture = bitmap.toDrawable(context.resources)
    picture.isFilterBitmap = true
    picture.setDither(true)
    return Stretched(picture)
  }

  private class Stretched(picture: Drawable) : InsetDrawable(picture, 0) {
    override fun getIntrinsicWidth() = -1

    override fun getIntrinsicHeight() = -1
  }

  /**
   * Shows a screen that isn't your work.
   *
   * The light goes behind Android's own bars too, and what's on it stays clear of them.
   */
  fun behind(activity: Activity, view: View) {
    val all = FrameLayout(activity)
    all.background = glow(activity)
    all.addView(view, FrameLayout.LayoutParams(MATCH, MATCH))
    clear(activity.window)
    all.setOnApplyWindowInsetsListener { its, insets ->
      // clear of the keyboard too, while there is one
      val kinds =
        WindowInsets.Type.systemBars() or
          WindowInsets.Type.displayCutout() or
          WindowInsets.Type.ime()
      val room = insets.getInsets(kinds)
      its.setPadding(room.left, room.top, room.right, room.bottom)
      WindowInsets.CONSUMED
    }
    activity.setContentView(all)
  }

  @Suppress("DEPRECATION") // a newer Android does it by itself, and an older one has only this
  private fun clear(window: Window) {
    window.setDecorFitsSystemWindows(false)
    window.statusBarColor = Color.TRANSPARENT
    window.navigationBarColor = Color.TRANSPARENT
    window.isNavigationBarContrastEnforced = false
  }

  /**
   * Makes a menu or a question of frosted glass: what's behind it shows through, blurred.
   *
   * Where the device can't blur (Android 11, or a battery saver), it's solid, so the words are as
   * easy to read.
   */
  fun glass(window: Window, fill: Int, edge: Int) {
    val context = window.context
    window.decorView // before it has one, asking for a blur crashes
    val hasBlur = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
    val isClear = hasBlur && window.windowManager.isCrossWindowBlurEnabled
    if (isClear) window.setBackgroundBlurRadius(px(context, 28))
    val through = if (isClear) fill and PLAIN or (0xd8 shl 24) else fill
    window.setBackgroundDrawable(shape(context, through, edge))
    window.setElevation(px(context, 6).toFloat())
  }

  // ---- lists and settings

  /** Makes a column. */
  fun column(context: Context): LinearLayout =
    LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }

  /** Makes a line of text, in one of the app's colors. */
  fun text(context: Context, words: String, size: Float, color: Int): TextView =
    TextView(context).apply {
      text = words
      textSize = size
      setTextColor(color(context, color))
    }

  /** Makes text that says more about something. */
  fun soft(context: Context, words: String): TextView =
    text(context = context, words = words, size = 14f, color = R.color.soft)

  /** Makes a heading, which a screen reader can go to. */
  fun heading(context: Context, words: String, size: Float, color: Int): TextView =
    text(context = context, words = words, size = size, color = color).apply {
      typeface = medium()
      isAccessibilityHeading = true
    }

  /** Makes a list's own panel of glass. */
  fun list(context: Context): LinearLayout =
    column(context).apply {
      background =
        shape(
          context = context,
          fill = mix(color(context, R.color.pill), GLASS),
          edge = mix(color(context, R.color.shine), RIM),
          round = resources.getDimension(R.dimen.big),
        )
      setPadding(px(context, 8), px(context, 2), px(context, 8), px(context, 2))
    }

  /** Makes a button: a pill of glass, as on the computer. The main one of a screen is filled in. */
  fun button(
    context: Context,
    words: String,
    main: Boolean,
    then: View.OnClickListener,
  ): TextView {
    val button =
      text(
        context = context,
        words = words,
        size = 15f,
        color = if (main) R.color.card else R.color.text,
      )
    button.typeface = medium()
    button.gravity = Gravity.CENTER
    button.minHeight = px(context, HIGH)
    button.minWidth = px(context, HIGH)
    button.setPadding(px(context, 20), 0, px(context, 20), 0)
    val accent = color(context, R.color.accent)
    val fill = if (main) accent else mix(color(context, R.color.pill), TINT)
    val focused = pill(context, fill, 0)
    focused.setStroke(px(context, 3), if (main) color(context, R.color.text) else accent)
    val pressed =
      pill(
        context = context,
        fill = if (main) fill else color(context, R.color.accent_soft),
        edge = accent,
      )
    val gap = px(context, 3)
    // where the keyboard is, while pressed, and otherwise
    val states = StateListDrawable()
    states.addState(
      intArrayOf(Android.attr.state_focused),
      Inset(shape = focused, side = 0, above = gap),
    )
    states.addState(
      intArrayOf(Android.attr.state_pressed),
      Inset(shape = pressed, side = 0, above = gap),
    )
    states.addState(intArrayOf(), Inset(shape = pill(context, fill, 0), side = 0, above = gap))
    button.background = states
    button.defaultFocusHighlightEnabled = false
    button.isFocusable = true
    button.setOnClickListener(then)
    button.accessibilityDelegate = Button
    return button
  }

  /** Makes one of a few, side by side: the one that's picked is filled in, as on the computer. */
  fun pick(context: Context, names: Array<String>, then: IntConsumer): LinearLayout {
    val row = LinearLayout(context)
    row.background = pill(context = context, fill = color(context, R.color.side), edge = 0)
    val pad = px(context, 4)
    row.setPadding(pad, pad, pad, pad)
    row.isBaselineAligned = false // or one with two lines is lower than the row
    names.forEachIndexed { i, name ->
      val button = button(context, name, main = false) { then.accept(i) }
      button.setPadding(px(context, 20), px(context, 6), px(context, 20), px(context, 6))
      row.addView(button, LinearLayout.LayoutParams(0, MATCH, 1f))
    }
    return row
  }

  /** Shows which one is picked. */
  fun picked(row: LinearLayout, which: Int) {
    val context = row.context
    for (i in 0 until row.childCount) {
      val button = row.getChildAt(i) as TextView
      val isOn = i == which
      val fill = if (isOn) color(context, R.color.accent) else 0
      val focused = pill(context, fill, 0)
      val line = color(context, if (isOn) R.color.text else R.color.accent)
      focused.setStroke(px(context, 3), line)
      val states = StateListDrawable()
      states.addState(intArrayOf(Android.attr.state_focused), focused)
      states.addState(intArrayOf(), pill(context, fill, 0))
      button.background = states
      button.setTextColor(color(context, if (isOn) R.color.card else R.color.text))
      button.isSelected = isOn
    }
  }

  /** Makes a row of a list that says something: what, and more about it below. */
  fun row(context: Context, what: TextView, more: TextView): LinearLayout =
    column(context).apply {
      setPadding(px(context, 8), px(context, 10), px(context, 8), px(context, 10))
      addView(what)
      addView(more)
    }

  /** Makes a checkbox. */
  fun check(context: Context, then: View.OnClickListener?): CheckBox =
    CheckBox(context).apply {
      textSize = 15f
      setTextColor(color(context, R.color.text))
      minHeight = px(context, 52)
      buttonTintList =
        ColorStateList(
          arrayOf(intArrayOf(Android.attr.state_checked), intArrayOf()),
          intArrayOf(color(context, R.color.done), color(context, R.color.soft)),
        )
      background = null // no ripple
      setPadding(px(context, 6), 0, px(context, 12), 0)
      setOnClickListener(then)
    }

  // ---- the bars around your work

  /** Makes a bar of glass that floats on the light: its buttons go in it. */
  fun bar(context: Context): LinearLayout =
    LinearLayout(context).apply {
      gravity = Gravity.CENTER_VERTICAL
      background = pane(context)
      setPadding(px(context, 5), 0, px(context, 5), 0)
      isClickable = true // a touch between two buttons isn't for the page
    }

  /**
   * Puts the same pill of glass around a row that is part of a window.
   *
   * It's a little smaller than the row, so nothing moves.
   */
  fun floats(row: View) {
    val context = row.context
    row.background = Inset(shape = pane(context), side = px(context, 4), above = px(context, 2))
    row.setPadding(px(context, 7), 0, px(context, 10), 0)
  }

  /** Fills a round button in: the main one of a screen, as on the computer. */
  fun main(button: ImageView) {
    val context = button.context
    val round = pill(context = context, fill = color(context, R.color.accent), edge = 0)
    button.background = Inset(shape = round, side = px(context, 1), above = px(context, 4))
    button.drawable.setTint(color(context, R.color.card))
  }

  private fun pane(context: Context): Drawable {
    val rim = mix(color(context, R.color.shine), RIM)
    return pill(context = context, fill = mix(color(context, R.color.pill), GLASS), edge = rim)
  }

  private fun medium() = Typeface.create("sans-serif-medium", Typeface.NORMAL)

  /** Gives the gap around a bar, which is less on a phone. */
  fun gap(context: Context): Int = px(context, if (small(context.resources.configuration)) 4 else 8)

  /** Makes the line along the top of your work: the way back at the left, then the bar. */
  fun strip(context: Context, back: View, bar: View): LinearLayout {
    val strip = LinearLayout(context)
    val high = px(context, HIGH)
    strip.setPadding(gap(context), 0, gap(context), 0)
    strip.isClickable = true
    strip.addView(back, LinearLayout.LayoutParams(high, high))
    val rest = LinearLayout.LayoutParams(0, high, 1f)
    rest.leftMargin = px(context, 8)
    strip.addView(bar, rest)
    return strip
  }

  /** Makes the round button that goes back. */
  fun back(context: Context, name: String, then: View.OnClickListener): View =
    Tool(context, Icons.back()).apply {
      background = pane(context)
      contentDescription = name
      setOnClickListener(then)
    }

  /** Makes what says where you are ("Page 3 of 6"): a pill of its own. */
  fun place(context: Context, then: View.OnClickListener?): TextView =
    word(context, "", then).apply {
      background = pane(context)
      setPadding(px(context, 12), 0, px(context, 12), 0)
      setSingleLine()
    }

  /** Makes a bar's title. */
  fun title(context: Context, words: String): TextView =
    text(context = context, words = words, size = 15f, color = R.color.text).apply {
      typeface = medium()
      gravity = Gravity.CENTER_VERTICAL
      setSingleLine()
      ellipsize = TextUtils.TruncateAt.END
      setPadding(px(context, 12), 0, px(context, 4), 0)
    }

  /**
   * Makes a bar's button that is a word: a small pill, but as high as the bar to tap.
   *
   * With nothing to do, it's only words.
   */
  fun word(context: Context, words: String, then: View.OnClickListener?): TextView =
    text(context = context, words = words, size = 14f, color = R.color.text).apply {
      gravity = Gravity.CENTER
      typeface = medium()
      if (then != null) background = tint(context)
      val pad = px(context, if (small(resources.configuration)) 11 else 15)
      setPadding(pad, 0, pad, 0)
      minWidth = px(context, 42)
      setOnClickListener(then)
      layoutParams = LinearLayout.LayoutParams(WRAP, px(context, HIGH))
      accessibilityDelegate = Button
    }

  private fun tint(context: Context): Drawable {
    val glass = pill(context = context, fill = mix(color(context, R.color.pill), TINT), edge = 0)
    return Inset(shape = glass, side = px(context, 2), above = px(context, 5))
  }

  /**
   * Shows whether a bar's button is on.
   *
   * It's filled in with the color of what it's about (accent, vid, or done), as on the computer.
   */
  fun press(view: View, on: Boolean, color: Int) {
    val context = view.context
    val isWord = view is TextView
    view.background =
      when {
        on -> {
          val filled = pill(context = context, fill = color(context, color), edge = 0)
          Inset(shape = filled, side = px(context, if (isWord) 2 else 1), above = px(context, 5))
        }
        isWord -> tint(context)
        else -> null
      }
    val ink = color(context, if (on) R.color.card else R.color.text)
    if (view is TextView) view.setTextColor(ink)
    if (view is ImageView) {
      view.drawable.setTint(ink)
      view.invalidate()
    }
    view.isSelected = on
  }

  /** Tells a screen reader that it's a button. */
  object Button : View.AccessibilityDelegate() {
    override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
      super.onInitializeAccessibilityNodeInfo(host, info)
      info.className = "android.widget.Button"
    }
  }

  /** Gives your work the whole screen. A swipe from the edge shows the clock and the battery. */
  fun whole(activity: Activity) {
    val all = activity.findViewById<View>(Android.id.content)
    if (all.background == null) all.background = glow(activity) // it shows between the pages too
    all.setOnApplyWindowInsetsListener { its, insets ->
      // nothing goes under a phone's camera
      val room = insets.getInsets(WindowInsets.Type.displayCutout())
      its.setPadding(room.left, room.top, room.right, room.bottom)
      insets
    }
    all.requestApplyInsets()
    bars(activity, there = false)
  }

  /** Shows Android's own bars (the clock, and Back), or puts them away. */
  fun bars(activity: Activity, there: Boolean) {
    val controller = activity.window.insetsController ?: return
    controller.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    val bars = WindowInsets.Type.systemBars()
    if (there) controller.show(bars) else controller.hide(bars)
  }

  /** Sees that no view turns gray when a key is pressed. */
  fun plain(view: View) {
    view.defaultFocusHighlightEnabled = false
    if (view is ViewGroup) for (i in 0 until view.childCount) plain(view.getChildAt(i))
  }
}

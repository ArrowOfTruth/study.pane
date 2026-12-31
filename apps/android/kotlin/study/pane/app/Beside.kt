package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.SharedPreferences
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.edit
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * A window over the wksht, or beside it, for what the wksht goes with.
 *
 * That's its vid (Vid), its book (Book), or what you type in a class (Typed). It floats where you
 * drag it, or docks to the left, the right, or the top, and the page makes room. In a small window,
 * as on a phone, it's always docked: on top when that's upright, and beside the page when it lies
 * on its side. `what` is its name, `rows` how many bars it has, `dock` where it is at first, and
 * `side` how much of the room it takes when it's docked.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal abstract class Beside(
  protected val activity: Activity,
  private val home: Room,
  private val what: String,
  private val rows: Int,
  dock: Dock,
  side: Float,
) : FrameLayout(activity) {
  /** Where it can be. The order is how it's kept. */
  enum class Dock {
    FLOAT,
    LEFT,
    RIGHT,
    TOP,
  }

  /** The screen it's on. */
  interface Room {
    /** Makes this much room beside the page. It's settled once nothing is being dragged. */
    fun room(left: Int, top: Int, right: Int, settled: Boolean)

    /** Closes the window. */
    fun close()
  }

  protected val main: Handler = Handler(Looper.getMainLooper())
  private val density = resources.displayMetrics.density
  private val docks = mutableMapOf<Dock, View>()
  private val corner = Handle(activity, isCorner = true)
  private val edge = Handle(activity, isCorner = false)
  private var mode = Dock.entries[saved().getInt("mode", dock.ordinal)]

  // Parts of the room there is: where it floats, how wide, and how much of it a docked one takes
  private var left = saved().getFloat("left", 0.58f)
  private var top = saved().getFloat("top", 0.03f)
  private var wide = saved().getFloat("width", 0.4f)
  private var side = saved().getFloat("side", side)

  /** The room, and how high the bar over it is. */
  private var roomWide = 0
  private var roomHigh = 0
  private var above = 0

  // Where a drag began, and the place or the size it had then
  private var fromX = 0f
  private var fromY = 0f
  private var fromLeft = 0f
  private var fromTop = 0f
  private var fromSize = 0f

  /** Whether the finger went anywhere since it came down: if not, it's a tap. */
  private var isMoved = false

  init {
    background = Look.glow(activity)
    val round = resources.getDimension(R.dimen.round)
    outlineProvider =
      object : ViewOutlineProvider() {
        override fun getOutline(view: View, outline: Outline) {
          outline.setRoundRect(0, 0, view.width, view.height, round)
        }
      }
    clipToOutline = true
    isClickable = true // nothing here is for the page under it
    contentDescription = "${what.replaceFirstChar(Char::uppercaseChar)} window"
  }

  /** Gives its picture's or page's width, for a height of 1. */
  protected abstract fun shape(): Float

  /** Says whether its pages and the wksht's can go together. */
  abstract fun turns(): Boolean

  /** Closes what's in it for good. */
  abstract fun close()

  /** Hears a headset's button, for what plays, and says whether that was for it. */
  open fun headset(event: KeyEvent): Boolean = false

  /** Has what's in it stop, and keep what it has. */
  open fun pause() {}

  protected fun saved(): SharedPreferences =
    activity.getSharedPreferences("$what.window", Context.MODE_PRIVATE)

  protected fun px(dp: Int): Int = (dp * density).roundToInt()

  protected fun row(): LinearLayout =
    LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }

  /** Adds the places it can go, and closing it. You drag it by its title. */
  @SuppressLint("ClickableViewAccessibility") // the buttons do the same
  protected fun places(head: LinearLayout, title: TextView) {
    val names =
      listOf(
        Dock.LEFT to "Dock the $what left",
        Dock.TOP to "Dock the $what on top",
        Dock.RIGHT to "Dock the $what right",
        Dock.FLOAT to "Float the $what",
      )
    for ((to, name) in names) {
      val button = button(name, Icons.dock(to)) { dock(to) }
      docks[to] = button
      head.addView(button)
    }
    title.setOnTouchListener { _, event -> drag(event) }
    head.addView(button("Close the $what", Icons.cross()) { home.close() })
  }

  /** Adds what to resize it by, over the rest of it. */
  @SuppressLint("ClickableViewAccessibility") // a tap is a click too (resize)
  protected fun grips() {
    for (handle in listOf(corner, edge)) {
      handle.contentDescription = "Resize the $what"
      handle.accessibilityDelegate = Look.Button
      handle.setOnClickListener { step() }
      handle.setOnTouchListener { view, event -> resize(view, event) }
    }
    addView(corner, LayoutParams(px(30), px(30), Gravity.BOTTOM or Gravity.END))
    addView(edge)
  }

  protected fun button(name: String, icon: Drawable, then: OnClickListener): ImageView {
    icon.setTint(Look.color(activity, R.color.text))
    return ImageView(activity).apply {
      setPadding(px(10), px(13), px(10), px(13))
      setImageDrawable(icon)
      contentDescription = name
      setOnClickListener(then)
      layoutParams = LinearLayout.LayoutParams(px(42), px(ROW))
    }
  }

  // ---- where it is

  /** Gives the place it has now: yours, unless the window is too small for that one. */
  private fun place(): Dock {
    val window = resources.configuration
    return when {
      !Look.small(window) -> mode
      window.screenWidthDp <= window.screenHeightDp -> Dock.TOP
      mode == Dock.LEFT -> Dock.LEFT
      else -> Dock.RIGHT
    }
  }

  /** Puts it in its place: the room there is, with a bar this high over it. */
  fun lay(width: Int, height: Int, bar: Int) {
    roomWide = width
    roomHigh = height - bar
    above = bar
    lay(isSettled = true)
  }

  protected fun lay(isSettled: Boolean) {
    if (roomWide <= 0 || roomHigh <= 0) return
    val mode = place()
    val isSmall = Look.small(resources.configuration)
    for ((dock, button) in docks) {
      val isSide = dock == Dock.LEFT || dock == Dock.RIGHT
      button.visibility = if (!isSmall || mode != Dock.TOP && isSide) VISIBLE else GONE
      Look.press(button, dock == mode, R.color.accent)
    }
    val across = (roomWide * side.coerceIn(LEAST, MOST)).roundToInt()
    val down = (roomHigh * side.coerceIn(LEAST, MOST)).roundToInt()
    val inside = getChildAt(0)
    val margins = inside.layoutParams as LayoutParams
    val grip = px(GRIP)
    margins.setMargins(
      if (mode == Dock.RIGHT) grip else 0,
      0,
      if (mode == Dock.LEFT) grip else 0,
      if (mode == Dock.TOP) grip else 0,
    )
    inside.layoutParams = margins
    corner.visibility = if (mode == Dock.FLOAT) VISIBLE else GONE
    edge.visibility = if (mode == Dock.FLOAT) GONE else VISIBLE
    edge.layoutParams =
      when (mode) {
        Dock.LEFT -> LayoutParams(grip, MATCH, Gravity.END)
        Dock.RIGHT -> LayoutParams(grip, MATCH, Gravity.START)
        Dock.FLOAT,
        Dock.TOP -> LayoutParams(MATCH, grip, Gravity.BOTTOM)
      }
    layoutParams =
      when (mode) {
        Dock.FLOAT -> floating()
        Dock.LEFT -> LayoutParams(across, MATCH)
        Dock.RIGHT -> LayoutParams(across, MATCH, Gravity.END or Gravity.TOP)
        Dock.TOP -> LayoutParams(MATCH, down)
      }.apply { topMargin += above }
    home.room(
      left = if (mode == Dock.LEFT) across else 0,
      top = if (mode == Dock.TOP) down else 0,
      right = if (mode == Dock.RIGHT) across else 0,
      settled = isSettled,
    )
  }

  /** Gives the place of one that floats, all of it in the room there is. */
  private fun floating(): LayoutParams {
    val width = floats(wide)
    val height = min(roomHigh, (width / shape()).roundToInt() + px(rows * ROW))
    val place = LayoutParams(width, height)
    place.leftMargin = within(left * roomWide, roomWide - width).roundToInt()
    place.topMargin = within(top * roomHigh, roomHigh - height).roundToInt()
    return place
  }

  /** Gives how wide one that floats is, when it would have this much of the room. */
  private fun floats(part: Float): Int {
    val most = min(roomWide.toFloat(), (roomHigh - px(rows * ROW)) * shape())
    return max(px(LEAST_WIDE).toFloat(), min(part * roomWide, most)).roundToInt()
  }

  /** Gives the place, from 0 to the last one there's room for. */
  private fun within(at: Float, last: Int): Float = max(0f, min(at, last.toFloat()))

  private fun dock(to: Dock) {
    mode = to
    keep()
    lay(isSettled = true)
  }

  private fun keep() {
    saved().edit {
      putInt("mode", mode.ordinal)
      putFloat("left", left)
      putFloat("top", top)
      putFloat("width", wide)
      putFloat("side", side)
    }
  }

  /** Drags it by its title. A docked one comes loose. In a small window it stays docked. */
  private fun drag(event: MotionEvent): Boolean {
    if (Look.small(resources.configuration)) return true
    val place = layoutParams as LayoutParams
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        fromX = event.rawX
        fromY = event.rawY
        fromLeft = place.leftMargin.toFloat()
        fromTop = (place.topMargin - above).toFloat()
      }
      MotionEvent.ACTION_MOVE -> {
        val across = event.rawX - fromX
        val down = event.rawY - fromY
        if (mode == Dock.FLOAT || hypot(x = across, y = down) >= px(24)) move(across, down)
      }
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> keep()
    }
    return true
  }

  private fun move(across: Float, down: Float) {
    if (mode != Dock.FLOAT) loosen()
    val place = layoutParams as LayoutParams
    left = within(fromLeft + across, roomWide - place.width) / roomWide
    top = within(fromTop + down, roomHigh - place.height) / roomHigh
    lay(isSettled = false)
  }

  /** Has a docked one float under your finger, wherever it was. */
  private fun loosen() {
    val (x, y) = IntArray(2).also((parent as View)::getLocationOnScreen)
    mode = Dock.FLOAT
    lay(isSettled = true)
    fromLeft = fromX - x - (layoutParams as LayoutParams).width / 2f
    fromTop = max(0f, fromY - y - above - px(ROW) / 2f)
  }

  /** Gives it the next of three sizes, and after the largest the smallest. */
  private fun step() {
    val isLoose = place() == Dock.FLOAT
    val now = if (isLoose) width.toFloat() / roomWide else side
    val next =
      SIZES.firstOrNull { (if (isLoose) floats(it).toFloat() / roomWide else it) > now + NEAR }
        ?: SIZES.first()
    if (isLoose) wide = next else side = next
    keep()
    lay(isSettled = true)
  }

  /**
   * Drags the corner of a floating one, or the edge between a docked one and the page.
   *
   * A tap there does without dragging.
   */
  private fun resize(handle: View, event: MotionEvent): Boolean {
    val mode = place()
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        isMoved = false
        fromX = event.rawX
        fromY = event.rawY
        fromSize =
          when (mode) {
            Dock.FLOAT -> width.toFloat()
            Dock.TOP -> side * roomHigh
            Dock.LEFT,
            Dock.RIGHT -> side * roomWide
          }
      }
      MotionEvent.ACTION_MOVE -> {
        val across = event.rawX - fromX
        val down = event.rawY - fromY
        val far = ViewConfiguration.get(context).scaledTouchSlop
        if (hypot(x = across, y = down) >= far) isMoved = true
        resize(mode = mode, across = across, down = down)
        lay(isSettled = false)
      }
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> {
        keep()
        lay(isSettled = true)
        if (event.actionMasked == MotionEvent.ACTION_UP && !isMoved) handle.performClick()
      }
    }
    return true
  }

  private fun resize(mode: Dock, across: Float, down: Float) {
    if (mode == Dock.FLOAT) {
      val to = max(fromSize + across, fromSize + down * shape())
      wide = max(px(LEAST_WIDE).toFloat(), min(roomWide - left * roomWide, to)) / roomWide
      return
    }
    val part =
      when (mode) {
        Dock.LEFT -> (fromSize + across) / roomWide
        Dock.RIGHT -> (fromSize - across) / roomWide
        Dock.FLOAT,
        Dock.TOP -> (fromSize + down) / roomHigh
      }
    side = part.coerceIn(LEAST, MOST)
  }

  /** What you take hold of to resize: lines in the corner, or a bar along the edge. */
  @SuppressLint("ViewConstructor") // only this one makes them
  private class Handle(context: Context, private val isCorner: Boolean) : View(context) {
    private val thick = 2 * resources.displayMetrics.density
    private val paint =
      Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Look.color(context, R.color.soft)
        strokeWidth = thick
        strokeCap = Paint.Cap.ROUND
      }

    init {
      if (!isCorner) setBackgroundColor(Look.color(context, R.color.line))
    }

    override fun onDraw(canvas: Canvas) {
      val wide = width.toFloat()
      val high = height.toFloat()
      if (isCorner) {
        val inset = 2 * thick
        for (part in floatArrayOf(0.35f, 0.6f)) {
          canvas.drawLine(
            wide - inset,
            high * part + inset,
            wide * part + inset,
            high - inset,
            paint,
          )
        }
      } else {
        val long = 1.5f * min(wide, high)
        val across = if (wide < high) 0f else long
        val down = if (wide < high) long else 0f
        val x = wide / 2
        val y = high / 2
        canvas.drawLine(x - across, y - down, x + across, y + down, paint)
      }
    }
  }

  protected companion object {
    /** How high each of its bars is, in dp. */
    const val ROW: Int = Look.HIGH
    private const val GRIP = 16
    private const val LEAST_WIDE = 280

    /** How much of the room a docked one takes, at least and at most. */
    private const val LEAST = 0.2f
    private const val MOST = 0.7f

    /** The sizes a tap goes to, and how near one is still the same. */
    private val SIZES = listOf(0.3f, 0.45f, 0.6f)
    private const val NEAR = 0.01f
    private const val MATCH = LayoutParams.MATCH_PARENT
  }
}

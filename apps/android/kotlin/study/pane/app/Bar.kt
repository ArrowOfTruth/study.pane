package study.pane.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.graphics.drawable.Drawable
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.isGone
import androidx.core.view.isVisible
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * The line along the top: the way back, a floating bar, and which page it is.
 *
 * The bar has the tools, then the eraser and your favorite pens, which get slimmer to fit and then
 * scroll, then the answers, the eye, and the menu: a drop-down with what isn't for writing, and
 * what there's no room for. The bar is as high as it can be: any more would cover the page (the
 * user, 2026.12.26). The page starts under it. In a small window, as on a phone, the tools and the
 * pens are put away until Pens brings them out, on a second line of the same bar, and what doesn't
 * fit goes to the menu too. The pen writes either way.
 */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Bar(activity: Activity, favorites: View, home: View, val place: TextView) :
  LinearLayout(activity) {
  /**
   * What the bar offers.
   *
   * With no `view`, it's only in the menu. `goes` is how soon it leaves for the menu when there's
   * no room, 1 first, or 0 for never.
   */
  class Item(val view: View?, val goes: Int, val does: Runnable) {
    /** Whether it's offered now. */
    var isThere: Boolean = true

    /** Whether it's for writing, and goes with the pens. */
    var isTool: Boolean = false

    /** What it's called in the menu, if it can be there. */
    var says: (() -> String)? = null

    /** Whether it's filled in there, and with which color. */
    var isOn: () -> Boolean = { false }
    var color: Int = R.color.accent

    /** Says whether it's in the menu now. */
    fun isOut(): Boolean = isThere && says != null && (view == null || view.isGone)
  }

  private val density = resources.displayMetrics.density
  private val items = mutableListOf<Item>()

  /** What hears that the bar has another height, and that the tools were just put away. */
  var resized: Runnable? = null
  var hidden: Runnable? = null

  // The line: the way back, the bar (top), and the page. On a phone the pens have a bar of their
  // own under it
  private val line = LinearLayout(activity)
  private val top = Look.bar(activity)
  private val pens = LinearLayout(activity)
  private val tools = LinearLayout(activity)
  private val rest = LinearLayout(activity)
  private val placed = item(place, goes = 0) { place.performClick() }

  /** Whether the pens have a line of their own: not known until there's a width. */
  private var isTwo: Boolean? = null
  private var isSmall = false

  /** Whether you want the tools, in a small window. */
  private var isWanted = false
  private var bring: Item? = null
  private var more: Item? = null

  init {
    orientation = VERTICAL
    isClickable = true // a touch between two buttons isn't for the page
    place.contentDescription = PAGES
    placed.says = { PAGES }
    for (part in listOf(line, top, tools, rest, pens)) part.gravity = Gravity.CENTER_VERTICAL
    pens.setPadding(px(2), 0, px(2), 0)
    pens.addView(favorites, LayoutParams(WRAP, MATCH, 1f)) // as wide as its pens, or as fits
    tools.setPadding(px(2), 0, 0, 0)
    rest.setPadding(0, 0, px(2), 0)
    top.addView(tools, LayoutParams(WRAP, MATCH))
    top.addView(pens, LayoutParams(0, MATCH, 1f))
    top.addView(rest, LayoutParams(WRAP, MATCH))
    line.addView(home, LayoutParams(px(HIGH), px(HIGH)))
    line.addView(View(activity), LayoutParams(0, 1, 1f))
    line.addView(top, LayoutParams(MATCH, px(HIGH)))
    line.addView(View(activity), LayoutParams(0, 1, 1f))
    line.addView(place)
    addView(line, LayoutParams(MATCH, px(HIGH)))
  }

  private fun px(dp: Int): Int = (dp * density).roundToInt()

  /** Gives how high it is. Nothing is over or under it: that room is the page's. */
  fun high(): Int = px(HIGH) * if (isTwo == true && hasPens()) 2 else 1

  /** Says whether the tools and the pens are out. The pen itself always writes. */
  fun hasPens(): Boolean = !isSmall || isWanted

  /** Says whether the window is small. */
  fun isSmall(): Boolean = isSmall

  /** Brings the tools and the pens out in a small window, or puts them away. */
  fun bring(on: Boolean) {
    isWanted = on
    arrange()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w != oldw) post(::arrange)
  }

  /** Puts each part where there's room for it. */
  fun arrange() {
    val was = high()
    val window = resources.configuration
    isSmall = Look.small(window)
    if (width == 0) return
    // Lying on its side, one line is all it can spare
    val isLow = isSmall && window.screenWidthDp > window.screenHeightDp
    val hasTwo = isSmall && !isLow
    val gap = Look.gap(context)
    setPadding(gap, 0, gap, 0)
    val isWide = width >= px(900)
    for (item in items) {
      // Held upright, the pens need it more
      if (item.view is Tool) item.view.layoutParams.width = px(if (isSmall || isWide) WIDE else 32)
    }
    pens.takeIf { hasPens() }?.measure(0, 0)
    val full = if (hasPens()) pens.measuredWidth else 0
    val row = width - 2 * gap - px(HIGH) - px(8)
    val forPens =
      when {
        isLow -> 260
        !isWide -> 230
        else -> 18 * Scroll.LEAST.toInt() + 100
      }
    val room =
      row -
        px(10) -
        (if (isSmall) 0 else px(16)) -
        if (hasTwo || !hasPens()) 0 else min(full, px(forPens))
    val shown = fitting(room)
    for (item in items) item.view?.isVisible = item in shown
    val isMoved = isTwo != hasTwo
    if (isMoved) split(hasTwo)
    val isGone = pens.isVisible && !hasPens()
    pens.isVisible = hasPens()
    val end = rest.layoutParams as LayoutParams
    end.weight = if (hasTwo || !hasPens()) 1f else 0f
    rest.layoutParams = end
    // As wide as what's in it, in the middle, and never wider than there's room for
    val page = if (isSmall) 0 else wide(listOf(placed)) + px(8)
    val all = top.layoutParams as LayoutParams
    all.width = if (isSmall) row else min(row - page, wide(shown) - page + px(8) + full + px(16))
    if (isSmall) all.leftMargin = px(8)
    top.layoutParams = all
    if (isMoved || was != high()) resized?.run()
    if (isGone) hidden?.run()
  }

  /** Gives what the bar has room for. The menu is there only when it has something in it. */
  private fun fitting(room: Int): List<Item> {
    val shown = items.filterTo(mutableListOf()) { isShown(it) }
    val hasMenu =
      isSmall ||
        items.any { it.isThere && it.view == null && it.says != null } ||
        wide(shown) > room
    if (hasMenu) more?.let(shown::add)
    while (wide(shown) > room) {
      val first = shown.filter { it.goes > 0 }.minOfOrNull { it.goes } ?: break
      shown.removeAll { it.goes == first } // the two ways to fit go together
    }
    return shown
  }

  private fun isShown(item: Item): Boolean =
    when {
      !item.isThere || item.view == null || item === more -> false
      item === bring -> isSmall
      item === placed -> !isSmall
      else -> hasPens() || !item.isTool
    }

  /** Gives the pens a line of their own, or puts them back between the tools and the rest. */
  private fun split(on: Boolean) {
    isTwo = on
    (pens.parent as LinearLayout).removeView(pens)
    if (on) {
      addView(pens, LayoutParams(MATCH, px(HIGH)))
    } else {
      top.addView(pens, 1, LayoutParams(0, MATCH, 1f))
    }
    pens.background = if (on) Look.bar(context).background else null
    top.gravity = Gravity.CENTER_VERTICAL
    rest.gravity = Gravity.CENTER_VERTICAL or Gravity.END
  }

  private fun wide(shown: List<Item>): Int = shown.mapNotNull { it.view }.sumOf(::wide)

  private fun wide(view: View): Int {
    val given = view.layoutParams.width
    if (given > 0) return given
    view.measure(0, MeasureSpec.makeMeasureSpec(px(HIGH), MeasureSpec.EXACTLY))
    return view.measuredWidth
  }

  // ---- what it offers

  private fun item(view: View, goes: Int, then: OnClickListener): Item {
    val item = Item(view, goes) { then.onClick(view) }
    items.add(item)
    return item
  }

  /** Gives a button its line in the menu. */
  fun says(view: View, words: () -> String) {
    for (item in items) if (item.view === view) item.says = words
  }

  /** Adds one that is always in the menu, filled in while it's on. */
  fun menu(says: () -> String, color: Int, on: () -> Boolean, does: Runnable): Item {
    val item = Item(null, 0, does)
    item.says = says
    item.color = color
    item.isOn = on
    items.add(item)
    return item
  }

  /** Gives what the menu has now: what had no room, and what is always there. */
  fun out(): List<Item> = items.filter(Item::isOut)

  private fun add(
    row: LinearLayout,
    name: String,
    icon: Drawable,
    goes: Int,
    then: OnClickListener,
  ): Item {
    val tool = Tool(context, icon)
    tool.contentDescription = name
    tool.setOnClickListener(then)
    row.addView(tool, LayoutParams(px(WIDE), px(HIGH)))
    return item(tool, goes, then)
  }

  /** Adds a tool for writing, which goes with the pens. */
  fun tool(name: String, icon: Drawable, then: OnClickListener): Tool {
    val item = add(row = tools, name = name, icon = icon, goes = 0, then = then)
    item.isTool = true
    return checkNotNull(item.view) as Tool
  }

  /** Adds a way to fit the page. */
  fun fit(name: String, icon: Drawable, goes: Int, then: OnClickListener): View =
    checkNotNull(add(row = tools, name = name, icon = icon, goes = goes, then = then).view)

  /** Adds a picture after the pens. */
  fun eye(name: String, icon: Drawable, goes: Int, then: OnClickListener): View =
    checkNotNull(add(row = rest, name = name, icon = icon, goes = goes, then = then).view)

  /** Adds one that is on or off, and in the menu when there's no room. */
  fun eye(
    name: String,
    icon: Drawable,
    goes: Int,
    color: Int,
    on: () -> Boolean,
    does: Runnable,
  ): Item {
    val item = add(row = rest, name = name, icon = icon, goes = goes) { does.run() }
    item.says = { name }
    item.color = color
    item.isOn = on
    return item
  }

  /** Adds the button that brings the pens out in a small window. */
  fun bring(then: OnClickListener): TextView {
    val word = Look.word(context, "Pens", then)
    rest.addView(word)
    bring = item(word, goes = 0, then)
    return word
  }

  /** Adds the menu's button. */
  fun more(then: OnClickListener): Tool {
    val item = add(row = rest, name = "Menu", icon = Icons.lines(), goes = 0, then = then)
    more = item
    return checkNotNull(item.view) as Tool
  }

  /** Shows the drop-down under it. */
  fun drop(activity: Activity) {
    val out = out()
    val button = more?.view
    if (out.isEmpty() || button == null) return
    val dialog = Dialog(activity, R.style.Drop)
    val all = Look.column(activity)
    all.setPadding(px(4), px(4), px(4), px(4))
    all.minimumWidth = px(190)
    for (item in out) all.addView(line(item, dialog), LayoutParams(MATCH, WRAP))
    val scroll = ScrollView(activity) // a phone on its side is lower than the list
    scroll.overScrollMode = OVER_SCROLL_NEVER
    scroll.addView(all)
    dialog.setContentView(scroll)
    val window = checkNotNull(dialog.window)
    val (left, top) = IntArray(2).also(button::getLocationInWindow)
    val its = window.attributes
    its.gravity = Gravity.TOP or Gravity.END
    its.x = max(px(4), button.rootView.width - left - button.width)
    its.y = top + px(HIGH) + px(2)
    its.fitInsetsTypes = 0 // the same places as on the wksht under it
    window.attributes = its
    window.setLayout(WRAP, WRAP)
    Look.glass(
      window = window,
      fill = Look.color(activity, R.color.card),
      edge = Look.color(activity, R.color.line),
    )
    dialog.show()
    window.insetsController?.let { bars ->
      bars.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      bars.hide(WindowInsets.Type.systemBars())
    }
  }

  private fun line(item: Item, dialog: Dialog): TextView {
    val line =
      Look.word(context, item.says?.invoke().orEmpty()) {
        dialog.dismiss()
        item.does.run()
      }
    line.gravity = Gravity.CENTER_VERTICAL or Gravity.START
    line.setPadding(px(14), px(6), px(18), px(6))
    line.minHeight = px(HIGH) // and more where larger text needs two lines
    if (item.isOn()) Look.press(line, true, item.color) else line.background = null
    return line
  }

  private companion object {
    /** Each line and each tool, in dp. */
    const val HIGH = Look.HIGH
    const val WIDE = 36
    const val MATCH = LayoutParams.MATCH_PARENT
    const val WRAP = LayoutParams.WRAP_CONTENT
    const val PAGES = "Pages"
  }
}

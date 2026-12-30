package study.pane.app

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.Context
import android.graphics.Canvas
import android.util.Log
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.edit
import androidx.lifecycle.lifecycleScope
import androidx.pdf.view.annotation.AnnotationToolbarView
import androidx.pdf.view.annotation.AnnotationToolbarView.AnnotationToolbarListener
import androidx.pdf.view.annotation.AnnotationToolbarViewModel
import androidx.pdf.view.annotation.brush.model.BrushSizes
import androidx.pdf.view.annotation.colorpalette.model.Color
import androidx.pdf.view.annotation.colorpalette.model.getPenPaletteItems
import androidx.pdf.view.annotation.state.AnnotationToolbarState
import androidx.pdf.view.annotation.state.ToolAttributes
import androidx.pdf.view.annotation.tool.AnnotationToolInfo
import androidx.pdf.view.annotation.tool.Highlighter
import androidx.pdf.view.annotation.tool.Pen
import java.util.Locale
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

/**
 * The pens: the one in use, with any width and color, and your favorites, in a bar that scrolls.
 *
 * The eraser is first in it. At its end are the button for the next bar, and the +. The library's
 * own row does the work out of sight, so it and the PDF always agree. `changes` hears that another
 * tool is about to be picked, and `changed` that one is, and that there's something else to undo or
 * redo.
 */
internal class Pens(
  private val screen: AppCompatActivity,
  toolbar: AnnotationToolbarView,
  private val changes: () -> Unit,
  private val changed: () -> Unit,
) {
  /** The bar. */
  val scroll: Scroll = Scroll(screen)

  private val density = screen.resources.displayMetrics.density
  private val kept = screen.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE)
  private val favorites = Favorites(kept)

  /** Each kind as it was last used. */
  private val own =
    Ink.KINDS.associateWithTo(mutableMapOf()) {
      Ink.of(kept.text(it)) ?: Ink.first(it)
    }

  /** The kind in use, or the one before the eraser or the lasso. */
  private var kind = Ink.PEN
  private var hasBegun = false

  private val tools = its(toolbar, "viewModel") as AnnotationToolbarViewModel
  private val theirs = its(toolbar, "annotationToolbarListener") as AnnotationToolbarListener
  private val like = getPenPaletteItems(screen).first() as Color

  private val state: AnnotationToolbarState
    get() = tools.state.value

  private val row = LinearLayout(screen)
  private val rubber = Rubber()
  private val swap =
    Look.text(context = screen, words = "", size = 11f, color = R.color.text).apply {
      includeFontPadding = false
      gravity = Gravity.CENTER_HORIZONTAL
    }
  private val plus = Tool(screen, Icons.plus())

  init {
    Press.load(kept)
    toolbar.setAnnotationToolbarListener(Listener())
    scroll.addView(row)
    rubber.contentDescription = "Eraser"
    rubber.accessibilityDelegate = Look.Button
    rubber.setOnClickListener { erase() }
    plus.contentDescription = "Add a favorite pen"
    plus.setOnClickListener {
      PenDialog(screen, "New favorite pen", mine()).show("Add", ::add)
    }
    val arrows = Icons.swap()
    arrows.setTint(Look.color(screen, R.color.text))
    arrows.setBounds(0, 0, px(17f), px(17f))
    swap.setCompoundDrawables(null, arrows, null, null)
    swap.accessibilityDelegate = Look.Button
    swap.setOnClickListener { swap() }
    swap.setOnLongClickListener {
      bars()
      true
    }
    fill()
    screen.lifecycleScope.launch { tools.state.collect { changed() } }
  }

  private fun its(toolbar: AnnotationToolbarView, name: String) =
    History.get(AnnotationToolbarView::class.java, name, toolbar)

  private fun px(dp: Float): Int = (dp * density).roundToInt()

  /** Has the library use the pen's own width, since its row knows only five. */
  private inner class Listener : AnnotationToolbarListener {
    override fun onToolChanged(toolInfo: AnnotationToolInfo) {
      val isPen = toolInfo is Pen || toolInfo is Highlighter
      theirs.onToolChanged(if (isPen) tool(mine()) else toolInfo)
    }

    override fun onUndo() {
      // the bar has its own
    }

    override fun onRedo() {
      // the bar has its own
    }

    override fun onAnnotationVisibilityChanged(isVisible: Boolean) {
      theirs.onAnnotationVisibilityChanged(isVisible)
    }
  }

  private fun tool(pen: Ink): AnnotationToolInfo =
    if (pen.isLight) Highlighter(pen.width, pen.color, null) else Pen(pen.width, pen.color)

  // ---- the one in use

  private fun mine() = own.getValue(kind)

  /** Hears that the PDF is open: takes up the last pen again. */
  fun begin() {
    hasBegun = true
    val last = own[kept.getString("tool", null)] ?: own.getValue(Ink.PEN)
    use(shown(last))
  }

  /**
   * Gives this pen when it's a favorite, and otherwise the first favorite like it.
   *
   * Only the favorites show which pen is in use.
   */
  private fun shown(pen: Ink): Ink {
    val all = favorites.pens
    if (all.isEmpty() || pen in all) return pen
    return all.find { it.kind == pen.kind } ?: all.first()
  }

  /** Gives the pen in use, or nothing for the eraser and the lasso. */
  fun now(): Ink? = if (isAny() && !isErasing()) mine() else null

  /** Says whether the eraser is in use. */
  fun isErasing(): Boolean = state.selectedTool == ERASER

  /** Says whether a pen or the eraser is in use, and not the lasso. */
  fun isAny(): Boolean = state.selectedTool != null

  /** Says whether what you wrote shows. */
  fun isVisible(): Boolean = state.isAnnotationVisible

  /** Hides all ink, or shows it again. */
  fun hide() {
    update(state.copy(isAnnotationVisible = !isVisible()))
    theirs.onAnnotationVisibilityChanged(isVisible())
    changed()
  }

  private fun use(pen: Ink) {
    take(pen)
    favorites.use(pen)
    kept.edit {
      putString(pen.kind, pen.toString())
      putString("tool", pen.kind)
    }
    select(if (pen.isLight) Ink.LIGHT else Ink.PEN)
    // One that is scrolled out of sight
    row.post { row.getChildAt(1 + favorites.pens.indexOf(pen))?.let(scroll::see) }
  }

  private fun take(pen: Ink) {
    kind = pen.kind
    own[kind] = pen
  }

  private fun select(tool: String?) {
    val hasColors = tool != null && tool != ERASER
    update(state.copy(selectedTool = tool, isColorPaletteEnabled = hasColors))
    changed()
  }

  private fun update(to: AnnotationToolbarState) {
    changes()
    val pen = if (kind == Ink.LIGHT) Ink.PEN else kind
    tools.updateState(
      to.copy(
        showBrushSizeSlider = false,
        showColorPalette = false,
        penState = attributes(own.getValue(pen)),
        highlighterState = attributes(own.getValue(Ink.LIGHT)),
      ),
    )
  }

  /** Gives a pen as the library's row keeps it, for its color there. */
  private fun attributes(pen: Ink): ToolAttributes {
    val sizes = if (pen.isLight) BrushSizes.highlightBrushSizes else BrushSizes.penBrushSizes
    val near = sizes.indices.minBy { abs(sizes[it] - pen.width) }
    val color = like.copy(color = pen.color, contentDescription = Ink.hex(pen.color))
    return ToolAttributes(
      selectedBrushSizeIndex = near,
      selectedColorIndex = 0,
      paletteItem = color,
    )
  }

  /** Takes up the eraser, or goes back to the pen before it. */
  private fun erase() {
    if (isErasing()) {
      back()
    } else {
      select(ERASER)
      scroll.see(rubber)
    }
  }

  /** Takes up no pen: the lasso has the page. */
  fun none() {
    select(null)
  }

  /** Takes up the pen before the eraser or the lasso. */
  fun back() {
    use(mine())
  }

  // ---- more than one bar

  /** Has the next bar take this one's place. With only one, it's to make another. */
  private fun swap() {
    if (favorites.count < 2) bars() else show((favorites.at + 1) % favorites.count)
  }

  private fun show(bar: Int) {
    favorites.show(bar)
    arrive()
  }

  /**
   * Shows the bar there is now, with the pen last used on it.
   *
   * The eraser or the lasso stays on, and that pen is the one after it.
   */
  private fun arrive() {
    fill()
    val pen = favorites.last ?: shown(mine())
    scroll.scrollTo(0, 0)
    if (now() == null) take(pen) else use(pen)
  }

  /** Goes to a bar, makes one, or removes the one that shows. */
  private fun bars() {
    val at = favorites.at
    val all =
      (0 until favorites.count)
        .filter { it != at }
        .mapTo(mutableListOf<Pair<String, () -> Unit>>()) { bar ->
          "Go to bar ${bar + 1} (${count(favorites.size(bar))})" to { show(bar) }
        }
    all.add("New bar, empty" to { make(emptyList()) })
    all.add("New bar, a copy of this one" to { make(favorites.pens) })
    if (favorites.count > 1) all.add("Remove this bar" to ::ask)
    val names = all.map { it.first }.toTypedArray()
    Opener.still(
      AlertDialog.Builder(screen)
        .setTitle("Favorites bar ${at + 1} of ${favorites.count}")
        .setItems(names) { _, which -> all[which].second() }
        .setNegativeButton("Close", null)
        .create(),
    )
  }

  private fun count(pens: Int) = if (pens == 1) "1 pen" else "$pens pens"

  private fun ask() {
    val pens = favorites.pens.size
    val go = if (pens == 1) "goes" else "go"
    Opener.still(
      AlertDialog.Builder(screen)
        .setTitle("Remove bar ${favorites.at + 1}?")
        .setMessage("Its ${count(pens)} $go with it. What you wrote stays.")
        .setPositiveButton("Remove") { _, _ ->
          favorites.drop()
          arrive()
        }
        .setNegativeButton("Cancel", null)
        .create(),
    )
  }

  private fun make(pens: List<Ink>) {
    favorites.make(pens)
    arrive()
    if (pens.isEmpty()) Opener.say(screen, "Add pens to it with the +.")
  }

  // ---- your favorites

  private fun add(pen: Ink) {
    if (pen in favorites.pens) {
      Opener.say(screen, "That pen is in your favorites already.")
    } else {
      favorites.add(pen)
      fill()
    }
    use(pen)
  }

  /** Changes the one in this place. */
  private fun change(place: Int) {
    val more =
      listOf<Pair<String, (Ink) -> Unit>>(
        "◀ Move" to { move(from = place, to = place - 1, pen = it) },
        "Move ▶" to { move(from = place, to = place + 1, pen = it) },
        "Remove" to { remove(place) },
      )
    val dialog =
      PenDialog(
        activity = screen,
        title = "Change favorite pen",
        from = favorites.pens[place],
        more = more,
      )
    dialog.show("Done") { pen ->
      favorites.set(place, pen)
      fill()
      use(pen)
    }
  }

  private fun move(from: Int, to: Int, pen: Ink) {
    favorites.move(from = from, to = to, pen = pen)
    fill()
  }

  /** Takes one out. If it's the pen in use, the one that takes its place there is next. */
  private fun remove(place: Int) {
    val was = favorites.pens[place]
    favorites.remove(place)
    fill()
    val pens = favorites.pens
    if (pens.isEmpty() || was in pens || was != own[was.kind]) return
    val next = pens[min(place, pens.size - 1)]
    if (was == now()) {
      use(next)
    } else if (kind == was.kind) { // the eraser or the lasso is on: this is the pen after it
      take(next)
    }
  }

  // ---- how it looks

  /** The eraser. */
  @SuppressLint("ViewConstructor") // only this app's code makes one
  private inner class Rubber : View(screen) {
    override fun onDraw(canvas: Canvas) {
      Ink.rubber(
        canvas = canvas,
        width = width.toFloat(),
        height = height.toFloat(),
        dp = density,
        up = isSelected,
      )
    }
  }

  /** A favorite. The one in use opens when it's tapped, to be changed. */
  @SuppressLint("ViewConstructor") // only this app's code makes one
  private inner class Favorite(private val pen: Ink, private val place: Int) : View(screen) {
    init {
      val name = Ink.name(pen.kind).lowercase(Locale.ROOT)
      contentDescription =
        "Favorite ${place + 1}: $name ${Ink.size(pen.width)}, ${Ink.hex(pen.color)}"
      accessibilityDelegate = Look.Button
      tag = Scroll.PEN
      setOnClickListener { if (pen == now()) change(place) else use(pen) }
      setOnLongClickListener {
        change(place)
        true
      }
    }

    fun look() {
      isSelected = pen == now()
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      pen.draw(
        canvas = canvas,
        width = width.toFloat(),
        height = height.toFloat(),
        dp = density,
        up = pen == now(),
      )
    }
  }

  private fun fill() {
    row.removeAllViews()
    val high = px(Look.HIGH.toFloat())
    row.addView(rubber, LinearLayout.LayoutParams(px(END), high))
    val bars = favorites.count
    val isOne = bars < 2
    swap.text = if (isOne) "" else "${favorites.at + 1}"
    swap.setPadding(0, px(if (isOne) 15.5f else 9f), 0, 0)
    swap.contentDescription =
      if (isOne) {
        "Add another favorites bar"
      } else {
        "Swap favorites bars (${favorites.at + 1} of $bars)"
      }
    favorites.pens.forEachIndexed { place, pen ->
      row.addView(Favorite(pen, place), LinearLayout.LayoutParams(px(Scroll.MOST), high))
    }
    for (view in listOf(swap, plus)) row.addView(view, LinearLayout.LayoutParams(px(END), high))
    look() // these are new ones
  }

  /** Raises the one in use, and tells a screen reader which it is. */
  fun look() {
    if (!hasBegun) return
    rubber.isSelected = isErasing()
    rubber.invalidate()
    for (i in 0 until row.childCount) (row.getChildAt(i) as? Favorite)?.look()
  }

  companion object {
    private const val ERASER = "ERASER" // the library's name for it

    /** How wide the eraser is, and the two at the end, in dp. */
    private const val END = 30f

    /**
     * Gives the library's row widths for handwriting, in points.
     *
     * Its own start at 3, and it begins with the second one.
     */
    @Suppress("DontDowncastCollectionTypes") // the library's own list has to change, not a copy
    fun thin() {
      try {
        val sizes = BrushSizes.penBrushSizes as MutableList<Int>
        listOf(1, 2, 3, 5, 8).forEachIndexed(sizes::set)
      } catch (e: UnsupportedOperationException) {
        Log.w("pane", "the pen keeps the library's widths", e)
      }
    }
  }
}

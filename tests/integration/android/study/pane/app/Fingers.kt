package study.pane.app

import android.graphics.Color
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.SeekBar

/**
 * The small parts you press, drag, and type in: a tool, a slider, the row of pens, and a color.
 *
 * Each is on a screen by itself, gets a touch that goes a little wrong, and says what it is.
 */
internal class Fingers(private val on: Inside) {
  private val screen = on.open(MainActivity::class)

  /** What a slider was set to, last. */
  private var said = -1

  private var picked = 0
  private var done = 0
  private val shade = Shade(Color.RED)

  /** Does all of it. */
  fun run() {
    tools()
    sliders()
    wheel()
    numbers()
    roles()
    on.close(screen)
  }

  private fun show(view: View, wide: Int, high: Int) {
    on.main { screen.addContentView(view, ViewGroup.LayoutParams(wide, high)) }
    on.wait("it's there") { view.width == wide && view.height == high }
  }

  private fun touch(view: View, action: Int, x: Float, y: Float) {
    on.main {
      val its = Inside.touch(action, x = x, y = y)
      view.dispatchTouchEvent(its)
      its.recycle()
    }
  }

  /** A tap counts when the finger lifts on the tool, or only just beside it, and else doesn't. */
  private fun tools() {
    var taps = 0
    val tool = Tool(screen, Icons.loop())
    tool.setOnClickListener { taps++ }
    show(tool, SIZE, SIZE)
    val lifts = { x: Float, y: Float ->
      taps = 0
      touch(view = tool, action = MotionEvent.ACTION_DOWN, x = 50f, y = 50f)
      touch(view = tool, action = MotionEvent.ACTION_MOVE, x = x, y = y)
      touch(view = tool, action = MotionEvent.ACTION_UP, x = x, y = y)
      on.waitForIdleSync()
      taps
    }
    check(lifts(60f, 60f) == 1 && lifts(-2f, 50f) == 1) { "a tap is lost" }
    for ((x, y) in listOf(-FAR to 50f, FAR to 50f, 50f to -FAR, 50f to FAR)) {
      check(lifts(x, y) == 0) { "it's pressed though the finger went to $x, $y" }
    }
  }

  /** Its two buttons stop at its ends, and it says so only when you move it. */
  private fun sliders() {
    val slider = Slider(screen, WIDTH) { said = it }
    show(slider, wide = 800, high = 300)
    val presses = { at: Int, name: String ->
      on.main { slider.show(at = at, most = 4, words = "$at") }
      said = -1
      on.main { check(checkNotNull(on.find(slider, "$WIDTH, $name")).performClick()) }
      said
    }
    check(presses(2, "more") == 3 && presses(2, "less") == 1)
    check(presses(4, "more") == -1 && presses(0, "less") == -1) { "it goes past its end: $said" }
    val bar = Its(slider).get<SeekBar>("bar")
    val at = bar.height / 2f
    touch(view = bar, action = MotionEvent.ACTION_DOWN, x = 5f, y = at)
    for (x in listOf(bar.width / 2f, bar.width - 5f)) {
      touch(view = bar, action = MotionEvent.ACTION_MOVE, x = x, y = at)
    }
    touch(view = bar, action = MotionEvent.ACTION_UP, x = bar.width - 5f, y = at)
    check(said == 4) { "it's dragged to its end, and says $said" }
  }

  /** A mouse's wheel moves the pens sideways, and moving the mouse over them does nothing. */
  private fun wheel() {
    val scroll = Scroll(screen)
    val row = LinearLayout(screen)
    val pens = List(40) { View(screen).apply { tag = Scroll.PEN } }
    for (pen in pens) row.addView(pen, LinearLayout.LayoutParams(1, SIZE))
    scroll.addView(row)
    show(scroll, wide = 300, high = SIZE)
    val moves = { action: Int, by: Float ->
      on.main {
        scroll.onGenericMotionEvent(mouse(action, by))
        scroll.scrollX
      }
    }
    check(moves(MotionEvent.ACTION_HOVER_MOVE, -1f) == 0) { "it goes on without the wheel" }
    check(moves(MotionEvent.ACTION_SCROLL, -1f) > 0) { "the wheel does nothing" }
    check(moves(MotionEvent.ACTION_SCROLL, 1f) == 0) { "the wheel doesn't go back" }
    on.main { scroll.see(pens.last()) }
    val end = scroll.scrollX
    on.main { scroll.see(pens[pens.size - 4]) }
    check(end > 0 && scroll.scrollX == end) { "it moves though the pen shows" }
    on.main { scroll.see(pens.first()) }
    check(scroll.scrollX == 0) { "the first pen is still out of sight" }
  }

  private fun mouse(action: Int, wheel: Float): MotionEvent {
    val who = MotionEvent.PointerProperties().apply { toolType = MotionEvent.TOOL_TYPE_MOUSE }
    val at = MotionEvent.PointerCoords().apply { setAxisValue(MotionEvent.AXIS_VSCROLL, wheel) }
    val now = SystemClock.uptimeMillis()
    val from = InputDevice.SOURCE_MOUSE
    val all = arrayOf(at)
    return MotionEvent.obtain(now, now, action, 1, arrayOf(who), all, 0, 0, 1f, 1f, 0, 0, from, 0)
  }

  /** A color's numbers: none that isn't a color is taken, and Done only takes a whole one. */
  private fun numbers() {
    val pick = { color: Int ->
      picked = color
      shade.pick(color)
    }
    val numbers = Numbers(context = screen, shade = shade, pick = pick, done = { done++ })
    show(numbers, wide = 900, high = 300)
    on.main(numbers::show)
    val all = Its(numbers).get<List<EditText>>("all")
    val box = { name: String -> all.first { "${it.contentDescription}" == name } }
    val green = box("Green")
    val types = { its: EditText, text: String ->
      picked = 0
      on.main { its.setText(text) }
      picked
    }
    check(types(green, "128") == Color.rgb(255, 128, 0)) { "it took $picked" }
    for (text in listOf("300", "")) {
      check(types(green, text) == 0) { "it took a color with \"$text\" green" }
      check(finishes(green) == 0) { "it's done, with no color" }
    }
    check(types(green, "12") == Color.rgb(255, 12, 0))
    check(finishes(green) == 2) { "Done and Enter counted $done times" }
    check(types(box("Hex"), "#12") == 0 && types(box("Hex"), "#123") == Color.rgb(17, 34, 51))
    on.main { box("Hex").requestFocus() }
    check(types(green, "1") == Color.rgb(17, 1, 51))
    on.main {
      green.requestFocus()
      shade.pick(Color.BLUE)
      numbers.show()
    }
    check("${green.text}" == "1") { "what's being typed is written over" }
    on.main(numbers::close)
    on.main(numbers::close) // none is typed in, unless Android went back to the first
    on.main(numbers::show)
    check("${box("Blue").text}" == "255") { "it doesn't show the picked color" }
  }

  /** What a screen reader hears of each: that it's a button, and whether it's the one picked. */
  private fun roles() {
    val slider = Slider(screen, WIDTH) {}
    show(slider, wide = 800, high = 301)
    val steps =
      listOf("less", "more").map { checkNotNull(on.main { on.find(slider, "$WIDTH, $it") }) }
    val dot = Dot(screen, Color.RED)
    val alone = listOf(Tool(screen, Icons.loop()), dot, Wheel(screen))
    for (view in alone) show(view, SIZE, SIZE)
    val all = alone + steps
    for (view in all) check(role(view) == BUTTON) { "$view is a ${role(view)}" }
    for (isOn in listOf(true, false)) {
      on.main { dot.show(isOn) }
      check(on.main { dot.createAccessibilityNodeInfo().isSelected } == isOn) { "a picked color" }
    }
  }

  private fun role(view: View): String = on.main {
    "${view.createAccessibilityNodeInfo().className}"
  }

  /** Presses the keyboard's own Done, and then Enter, down and up. Gives how often it's taken. */
  private fun finishes(box: EditText): Int {
    done = 0
    on.main { box.onEditorAction(EditorInfo.IME_ACTION_DONE) }
    for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
      on.main {
        box.requestFocus()
        box.dispatchKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_ENTER))
      }
    }
    return done
  }

  companion object {
    /** What a button says it is. */
    const val BUTTON: String = "android.widget.Button"
    private const val FAR = 400f
    private const val SIZE = 100
    private const val WIDTH = "Width"
  }
}

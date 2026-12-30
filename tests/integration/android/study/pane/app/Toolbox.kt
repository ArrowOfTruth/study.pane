package study.pane.app

import android.content.SharedPreferences
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import androidx.core.content.edit

/**
 * The pens on the bar: favorites added twice, changed, moved, and removed, and more than one bar.
 */
internal class Toolbox(private val on: Inside) {
  private val screen = on.open(WkshtActivity::class) { putExtra("path", Inside.WKSHT) }
  private val desk = on.until("the wksht") { screen.desk?.takeIf { it.sheet.isReady } }
  private val pens = desk.pens
  private val favorites = Its(pens).get<Favorites>("favorites")

  /** Does all of it. */
  fun run() {
    on.wait("a pen in use") { pens.now() != null }
    roles()
    adds()
    kinds()
    erases()
    swaps()
    begins()
    bars()
    empties()
    on.close(screen)
  }

  /** Finds the favorite in this place, from 1, and does something with it. */
  private fun favorite(n: Int, does: (View) -> Boolean) {
    val its = on.main {
      val row = Its(pens).get<ViewGroup>("row")
      row.getChildAt(n)
    }
    on.main { check(does(its)) }
  }

  private fun all() = on.main { favorites.pens }

  /** All on the bar are buttons to a screen reader, and so is all in the box for a pen. */
  private fun roles() {
    val buttons = { views: List<View> ->
      on.main {
        for (view in views) {
          val its = view.createAccessibilityNodeInfo()
          check("${its.className}" == Fingers.BUTTON) { "${its.contentDescription}: no button" }
        }
      }
    }
    val row = Its(pens).get<ViewGroup>("row")
    buttons(List(row.childCount) { row.getChildAt(it) })
    favorite(1, View::performLongClick)
    val pen = all().first()
    val kinds = Ink.KINDS.map { shown(Ink.name(it)) }
    buttons(kinds + listOf(CANCEL, "Done").map(::shown))
    val picked = { on.main { Ink.KINDS.filterIndexed { i, _ -> kinds[i].isSelected } } }
    check(picked() == listOf(pen.kind)) { "picked: ${picked()}, and not ${pen.kind}" }
    val other = Ink.KINDS.first { it != pen.kind }
    on.press(Ink.name(other))
    check(picked() == listOf(other)) { "then it's ${picked()}, and not $other" }
    on.press(CANCEL)
  }

  private fun shown(name: String): View =
    on.until(name) {
      // the one in front first: the bar behind it has a pen too
      WindowInspector.getGlobalWindowViews().asReversed().firstNotNullOfOrNull { on.find(it, name) }
    }

  /** One that's there already isn't there twice. */
  private fun adds() {
    val had = all()
    on.press("Add a favorite pen")
    on.press("Add")
    check(all() == had) { "it's there twice" }
    favorite(1, View::performLongClick)
    on.press(CANCEL)
  }

  /** Another kind of pen keeps the color, and going back loses nothing. */
  private fun kinds() {
    favorite(1, View::performClick)
    if (!on.has("Change favorite pen")) favorite(1, View::performClick)
    val pen = checkNotNull(on.main(pens::now))
    for (kind in listOf(Ink.LIGHT, pen.kind, pen.kind)) on.press(Ink.name(kind))
    on.press("Done")
    check(on.main(pens::now) == pen)
  }

  /** The eraser is on and off again, also when the bar goes out of sight. */
  private fun erases() {
    rub()
    check(on.main { pens.isErasing() && pens.now() == null })
    rub()
    check(!on.main(pens::isErasing))
    rub()
    remove() // the pen before it goes meanwhile
    check(on.main(pens::isErasing))
    on.main(pens::back)
    on.press("Lasso")
    on.press("Lasso")
    check(!on.main { desk.lasso.on() })
  }

  /** Presses the bar's eraser. The PDF library has one of its own, out of sight. */
  private fun rub() {
    on.main { check(Its(pens).get<View>("rubber").performClick()) }
  }

  /** With the eraser on, another bar only brings its own pen for after it. */
  private fun swaps() {
    val old = on.main { Its(pens).ask<Ink>("mine") }
    on.press(MORE)
    on.press("New bar, empty")
    val other = old.color(0x123456)
    on.main { Its(pens).call("add", other) }
    rub()
    on.press(SWAP)
    check(on.main(pens::isErasing)) { "the eraser is off" }
    rub()
    check(on.main(pens::now) == old) { "it isn't the pen last used on that bar" }
    on.press("Swap favorites bars (1 of 2)")
    check(on.main(pens::now) == other)
    remove() // the one in use, which was the only one
    check(on.main(pens::now) == other) { "there's no pen at all" }
    on.main { Its(pens).call("ask") }
    on.press(REMOVE)
    on.wait("one bar") { favorites.count == 1 }
    check(on.main { pens.now() in favorites.pens }) { "a pen that no bar has is in use" }
  }

  /** The pen you had last isn't a favorite anymore: the first one like it is, or just the first. */
  private fun begins() {
    val was = all()
    val gone = Ink(Ink.LIGHT, 7f, 0x654321)
    val begins = { kind: String ->
      on.main {
        Its(pens).get<SharedPreferences>("kept").edit { putString("tool", kind) }
        pens.begin()
        pens.now()
      }
    }
    on.main { Its(pens).call("take", gone) }
    val like = checkNotNull(begins(Ink.LIGHT))
    check(like == was.first { it.kind == Ink.LIGHT }) { "it's $like, which isn't one like it" }
    on.main {
      Its(pens).call("take", gone)
      Its(pens).call("back")
    }
    check(on.main(pens::now) == gone) { "a pen of your own can't be used" }
    check(begins(Ink.PEN)?.kind == Ink.PEN)
  }

  /** Takes the pen in use, or the one that's next, out of the bar. */
  private fun remove() {
    val last = on.main { Its(pens).ask<Ink>("mine") }
    favorite(1 + all().indexOf(last), View::performLongClick)
    on.press(REMOVE)
    check(last !in all())
  }

  private fun bars() {
    on.press(MORE)
    on.press("New bar, a copy of this one")
    check(on.main { favorites.count } == 2)
    on.press(SWAP)
    on.main { Its(pens).call("bars") }
    on.press("Remove this bar")
    on.press(CANCEL)
    on.main { Its(pens).call("bars") }
    on.press("Remove this bar")
    on.press(REMOVE)
    check(on.main { favorites.count } == 1)
  }

  /** A bar with no pens left, and one with a single pen. */
  private fun empties() {
    while (all().isNotEmpty()) {
      val n = all().size
      favorite(1, View::performLongClick)
      on.press(REMOVE)
      check(all().size == n - 1)
    }
    on.main { pens.begin() }
    on.press("Add a favorite pen")
    on.press("Add")
    check(all().size == 1)
    on.press(MORE)
    on.press("New bar, empty")
    on.press(SWAP)
    on.main { Its(pens).call("ask") }
    on.press(REMOVE)
    check(all().isEmpty())
  }

  private companion object {
    const val CANCEL = "Cancel"
    const val MORE = "Add another favorites bar"
    const val REMOVE = "Remove"
    const val SWAP = "Swap favorites bars (2 of 2)"
  }
}

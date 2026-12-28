package study.pane.app

import android.view.View
import android.view.ViewGroup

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
    adds()
    kinds()
    erases()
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

  /** One that's there already isn't there twice. */
  private fun adds() {
    val had = all()
    on.press("Add a favorite pen")
    on.press("Add")
    check(all() == had) { "it's there twice" }
    favorite(1, View::performLongClick)
    on.press("Cancel")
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

  /** Takes the pen in use, or the one that's next, out of the bar. */
  private fun remove() {
    val last = on.main { Its(pens).ask<Ink>("mine") }
    favorite(1 + all().indexOf(last), View::performLongClick)
    on.press(REMOVE)
    check(last !in all())
  }

  private fun bars() {
    on.press("Add another favorites bar")
    on.press("New bar, a copy of this one")
    check(on.main { favorites.count } == 2)
    on.press(SWAP)
    on.main { Its(pens).call("bars") }
    on.press("Remove this bar")
    on.press("Cancel")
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
    on.press("Add another favorites bar")
    on.press("New bar, empty")
    on.press(SWAP)
    on.main { Its(pens).call("ask") }
    on.press(REMOVE)
    check(all().isEmpty())
  }

  private companion object {
    const val REMOVE = "Remove"
    const val SWAP = "Swap favorites bars (2 of 2)"
  }
}

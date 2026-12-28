package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Your bars of pens, and that none is lost: not by an update, and not by closing the app. */
internal class FavoritesTest {
  private val pen = Ink(Ink.PEN, 1f, 0xff shl 24)
  private val other = Ink(Ink.PEN, 2f, 0xff shl 24)

  private fun kept(pens: String, vararg more: Pair<String, Any>) =
    Settings(PENS to pens, "set" to 3, *more)

  private fun List<Ink>.words() = joinToString("|")

  @Test
  fun `a new app has two bars, and the second has pens for the pencils`() {
    val its = Favorites(Settings())
    assertEquals(2, its.count)
    assertEquals(14, its.pens.size)
    assertTrue(its.pens.any { it.kind == Ink.LEAD })
    its.show(1)
    assertEquals(14, its.pens.size)
    assertTrue(its.pens.none { it.kind == Ink.LEAD })
  }

  @Test
  fun `the pens you added to the first set are still there after the new ones`() {
    val mine = "PEN 3 #112233"
    val its = Favorites(Settings(PENS to "PEN 1 #000000|PEN 1 #DD0000|$mine"))
    assertEquals(15, its.pens.size)
    assertEquals(mine, "${its.pens.last()}")
  }

  @Test
  fun `the bar you were on stays the one you're on when another comes before it`() {
    val its = Favorites(Settings(PENS to "$pen/$other", "set" to 2, "bar" to 1))
    assertEquals(3, its.count)
    assertEquals(2, its.at)
    assertEquals(listOf(other), its.pens)
  }

  @Test
  fun `what you change is there when the app opens again`() {
    val settings = kept("$pen")
    val its = Favorites(settings)
    its.add(other)
    its.use(other)
    its.make(emptyList())
    its.add(pen)
    val again = Favorites(settings)
    assertEquals(1, again.at)
    assertEquals(listOf(pen), again.pens)
    assertNull(again.last)
    again.show(0)
    assertEquals(listOf(pen, other), again.pens)
    assertEquals(other, again.last)
  }

  @Test
  fun `a pen moves one place, and not past the end`() {
    val its = Favorites(kept("PEN 1 #000000|PEN 2 #000000|PEN 3 #000000"))
    its.move(from = 0, to = 1, pen = its.pens[0])
    assertEquals(MOVED, its.pens.words())
    its.move(from = 2, to = 3, pen = its.pens[2])
    assertEquals(MOVED, its.pens.words())
    its.move(from = 0, to = -1, pen = its.pens[0])
    assertEquals(MOVED, its.pens.words())
  }

  @Test
  fun `a pen that's taken out isn't the last one used anymore`() {
    val its = Favorites(kept("$pen|$other"))
    its.use(other)
    its.remove(1)
    assertNull(its.last)
    assertEquals(listOf(pen), its.pens)
  }

  @Test
  fun `after the last bar is removed, the one before it shows`() {
    val its = Favorites(kept("$pen/$other", "bar" to 1))
    its.drop()
    assertEquals(1, its.count)
    assertEquals(listOf(pen), its.pens)
  }

  @Test
  fun `an empty bar stays one`() {
    assertEquals(2, Favorites(kept("$pen/")).count)
  }

  private companion object {
    /** What the setting is called that has them. */
    const val PENS = "favorites"
    const val MOVED = "PEN 2 #000000|PEN 1 #000000|PEN 3 #000000"
  }
}

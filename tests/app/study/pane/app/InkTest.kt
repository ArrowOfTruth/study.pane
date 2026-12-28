package study.pane.app

import org.junit.jupiter.api.Assertions.assertAll
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** A pen, and the text it's kept as. */
internal class InkTest {
  @ParameterizedTest
  @ValueSource(strings = ["PEN 1 #000000", "PENCIL 1.5 #CB3439", "HIGHLIGHTER 24 #C9D131"])
  fun `a pen that's kept comes back the same`(text: String) {
    assertEquals(text, checkNotNull(Ink.of(text)).toString())
  }

  @ParameterizedTest
  @ValueSource(strings = ["", "PEN", "PEN 1", "PEN wide #000000", "PEN 1 black"])
  fun `text that isn't a pen gives none`(text: String) {
    assertNull(Ink.of(text))
  }

  @Test
  fun `a kind nobody knows is a pen`() {
    assertEquals("PEN 2 #000000", Ink.of("CRAYON 2 #000000")?.toString())
  }

  @Test
  fun `every step of its width is one that comes back`() {
    for (kind in Ink.KINDS) {
      val pen = Ink.first(kind)
      for (step in 0 until pen.steps()) {
        assertEquals(step, pen.step(step).step(), "$kind, step $step")
      }
    }
  }

  @Test
  fun `the widths go from the thinnest to the widest`() {
    val pen = Ink.first(Ink.PEN)
    val light = Ink.first(Ink.LIGHT)
    assertAll(
      { assertEquals(0.5f, pen.step(0).width) },
      { assertEquals(10f, pen.step(pen.steps() - 1).width) },
      { assertEquals(8f, light.step(0).width) },
      { assertEquals(80f, light.step(light.steps() - 1).width) },
    )
  }

  @Test
  fun `another color or width is another pen, and the see-through part of a color doesn't count`() {
    val pen = Ink(Ink.PEN, 1f, 0x123456)
    assertAll(
      { assertEquals(pen, Ink(Ink.PEN, 1f, BLACK or 0x123456)) },
      { assertEquals(pen.hashCode(), Ink(Ink.PEN, 1f, BLACK or 0x123456).hashCode()) },
      { assertNotEquals(pen, pen.color(0x123457)) },
      { assertNotEquals(pen, pen.step(5)) },
      { assertNotEquals(pen, Ink(Ink.LEAD, 1f, 0x123456)) },
      { assertNotEquals(pen, "PEN 1 #123456") },
    )
  }

  @Test
  fun `each kind has its name`() {
    assertEquals(listOf("Pen", "Pencil", "Highlighter"), Ink.KINDS.map(Ink::name))
  }
}

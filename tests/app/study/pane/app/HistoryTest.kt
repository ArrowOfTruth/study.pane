package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

/** A save gives every stroke a new name, and Undo has to know each one again. */
internal class HistoryTest {
  private fun spot(at: Float) = stroke(box(left = at, top = at, right = at + 10, bottom = at + 10))

  @Test
  fun `they're the same ones in the same order, though saving rounds their places`() {
    val before = mapOf(3 to named(spot(at = 0f), spot(at = 50f)))
    val after = mapOf(3 to named(spot(at = 100f), spot(at = 0.4f), spot(at = 49.8f)).drop(1))
    assertEquals(mapOf("0" to "1", "1" to "2"), History.names(was = before, now = after))
  }

  @Test
  fun `one that was written since, at the end, changes nothing`() {
    val before = mapOf(3 to named(spot(at = 0f)))
    val after = mapOf(3 to named(spot(at = 0f), spot(at = 50f)))
    assertEquals(mapOf("0" to "0"), History.names(was = before, now = after))
  }

  @Test
  fun `when one is missing, none are known`() {
    val before = mapOf(3 to named(spot(at = 0f), spot(at = 50f)))
    assertNull(History.names(was = before, now = mapOf(3 to named(spot(at = 0f)))))
  }

  @Test
  fun `when one is somewhere else, none are known`() {
    val before = mapOf(3 to named(spot(at = 0f)))
    assertNull(History.names(was = before, now = mapOf(3 to named(spot(at = 20f)))))
  }
}

package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** How a save that failed in the back is tried again. */
internal class SavesTest {
  @Test
  fun `the first time is right away, and then it waits twice as long each time`() {
    assertTrue(Saves.pause(fails = 0) < 1000)
    assertEquals(listOf(5, 10, 20, 40), (1..4).map { Saves.pause(fails = it).toInt() / 1000 })
  }

  @Test
  fun `it never waits longer than ten minutes, however often it failed`() {
    for (fails in listOf(8, 11, 100, Int.MAX_VALUE)) assertEquals(600_000, Saves.pause(fails))
  }
}

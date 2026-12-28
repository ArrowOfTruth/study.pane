package study.pane.app

import org.json.JSONArray
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What counts as watched: only what was really played. */
internal class WatchedTest {
  private val its = Watched()

  @Test
  fun `what plays on is one piece, and a jump isn't played`() {
    assertFalse(its.isOn())
    for (at in listOf(0.0, 1.0, 2.0)) its.at(at, speed = 1f)
    its.at(60.0, speed = 1f) // too far for a second
    its.at(61.0, speed = 1f)
    its.at(30.0, speed = 1f) // back
    its.jump()
    its.at(31.0, speed = 1f)
    assertTrue(its.isOn() && its.hasNew())
    assertEquals("[[0.0,2.0],[60.0,61.0]]", "${its.take()}")
    assertFalse(its.hasNew())
    assertEquals(listOf(0..2, 60..61), its.parts().toList())
  }

  @Test
  fun `the pieces from before count too, and what makes no sense doesn't`() {
    its.add(null)
    its.add(JSONArray("[[0, 10], [10, 5], 7, [20.5, 29.5]]"))
    assertEquals(listOf(0..9, 20..29), its.parts().toList())
    assertEquals(20, its.percent(100))
    assertEquals(100, its.percent(10))
    assertEquals(0, its.percent(0))
  }
}

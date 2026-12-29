package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Which stroke the eraser leaves, once it's on its page. */
internal class StayingTest {
  private val strokes = listOf("0", "1", "2")
  private val marks = mutableMapOf(EARLIER to 1, OWN to 2)

  /** Gives which of the strokes stay. */
  private fun Staying.stay() = strokes.filter { isIt(listOf(it)) }

  @Test
  fun `of several that come together, it's the one that was being written`() {
    val its = Staying(ink = OWN, mark = null, marks = marks)
    its.inked(listOf(EARLIER)) { listOf("0") }
    assertTrue(its.isComing())
    its.inked(listOf(OWN, "later")) { back -> listOf("${2 - back}") }
    assertFalse(its.isComing())
    assertEquals(listOf("1"), its.stay())
  }

  @Test
  fun `a mark on words that comes before its own isn't it`() {
    val its = Staying(ink = null, mark = OWN, marks = marks)
    its.marked(listOf("0"))
    marks -= EARLIER
    assertTrue(its.isComing())
    its.marked(listOf("1"))
    marks -= OWN
    its.marked(listOf("2"))
    assertFalse(its.isComing())
    assertEquals(listOf("1"), its.stay())
  }

  @Test
  fun `a highlight along words has no ink to wait for`() {
    val its = Staying(ink = OWN, mark = OWN, marks = marks)
    assertFalse(its.isThere())
    its.marked(listOf("1"))
    marks -= OWN
    assertFalse(its.isComing())
    assertTrue(its.isThere())
  }

  private companion object {
    const val EARLIER = "earlier"
    const val OWN = "own"
  }
}

package study.pane.app

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** How long a mark along words is waited for. */
internal class MarkingTest {
  private var time = 0L
  private val its = Marking { time }

  @Test
  fun `a mark is waited for until its words are read`() {
    assertFalse(its.isBusy(emptySet()))
    assertTrue(its.isBusy(setOf("one")))
    time += Marking.LONGEST - 1
    assertTrue(its.isBusy(setOf("one")))
    assertFalse(its.isBusy(emptySet()))
  }

  @Test
  fun `one that never comes is waited for once, and not for good`() {
    its.isBusy(setOf(NEVER))
    time += Marking.LONGEST
    assertFalse(its.isBusy(setOf(NEVER)))
    time += 1
    assertFalse(its.isBusy(setOf(NEVER)))
  }

  @Test
  fun `the next one is waited for though one before it never comes`() {
    its.isBusy(setOf(NEVER))
    time += Marking.LONGEST
    assertTrue(its.isBusy(setOf(NEVER, "next")))
    assertFalse(its.isBusy(setOf(NEVER)))
  }

  private companion object {
    const val NEVER = "never"
  }
}

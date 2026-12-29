package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What the lasso moved, for as long as it waits: it stays the same strokes. */
internal class MovingTest {
  private val from = stroke(box(left = 10f, top = 10f, right = 50f, bottom = 50f))
  private val to = stroke(box(left = 10f, top = 90f, right = 50f, bottom = 130f))

  /** Two strokes that are moved, by the names 0 and 1. */
  private val its = Moving(rubs = emptyList(), from = named(from, from), to = named(to, to))

  private fun names() = its.from.map { it.key } to its.to.map { it.key }

  @Test
  fun `a save gives it the new names, and each stroke keeps both its places`() {
    assertTrue(its.renamed(mapOf("0" to "a", "1" to "b", "2" to "c")))
    assertEquals(listOf("a", "b") to listOf("a", "b"), names())
    assertEquals(listOf(from, from), its.from.map { it.annotation })
    assertEquals(listOf(to, to), its.to.map { it.annotation })
  }

  @Test
  fun `it can't be moved anymore when a name isn't known`() {
    assertFalse(its.renamed(mapOf("0" to "a")))
    assertFalse(its.renamed(emptyMap()))
  }

  @Test
  fun `what's erased of it isn't moved, and the rest is`() {
    assertTrue(its.lost(setOf("0", "7")))
    assertEquals(listOf("1") to listOf("1"), names())
    assertTrue(its.has(named(from, from)))
    assertFalse(its.has(named(from)))
    assertFalse(its.lost(setOf("1")))
  }

  @Test
  fun `what's written after it is, also under its new name`() {
    val ink = "its own name while it's drawn"
    val stroke = Staying(ink = ink, mark = null, marks = emptyMap<String, String>())
    its.wrote(stroke)
    stroke.inked(listOf(ink)) { listOf("2") }
    assertTrue(its.isBefore(listOf("2")))
    assertFalse(its.isBefore(listOf("0")))
    its.renamed(mapOf("0" to "a", "1" to "b", "2" to "c"))
    assertTrue(its.isBefore(listOf("c")))
  }
}

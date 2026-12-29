package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What one rub of the eraser takes: only what was there when it passed over it. */
internal class SweepTest {
  private val box = stroke(box(left = 10f, top = 10f, right = 50f, bottom = 50f))

  /** Three strokes in the same place, by the names 0, 1, and 2. */
  private val page = named(box, box, box)
  private val way = Rub.Way(page = 0, x = 0f, y = 30f, toX = 100f, toY = 30f)

  /** Makes a stroke that's on its page by these names. */
  private fun written(vararg names: String): Staying {
    val its = Staying(ink = OWN, mark = null, marks = emptyMap<String, String>())
    its.inked(listOf(OWN)) { names.toList() }
    return its
  }

  /** Has it pass over all three, and gives the names of what it took. */
  private fun Sweep.takes(strokes: List<List<String>> = listOf(listOf("0"), listOf("1"))) =
    takes(strokes.map { names -> page.filter { it.key in names } }, way, near = 2f).map { its ->
      its.map { it.key }
    }

  @Test
  fun `what was there goes, and only once`() {
    val its = Sweep()
    assertEquals(listOf(listOf("0"), listOf("1")), its.takes())
    assertEquals(emptyList<List<String>>(), its.takes())
  }

  @Test
  fun `what's written after it stays, all its pieces, and the next rub takes it`() {
    val its = Sweep()
    its.wrote(written("1", "2"))
    val strokes = listOf(listOf("0"), listOf("1", "2"))
    assertEquals(listOf(listOf("0")), its.takes(strokes))
    assertEquals(strokes, Sweep().takes(strokes))
  }

  @Test
  fun `a stroke stays that isn't on its page yet when the rub is over`() {
    val its = Sweep()
    val late = Staying(ink = OWN, mark = null, marks = emptyMap<String, String>())
    its.wrote(late)
    late.inked(listOf(OWN)) { listOf("1") }
    assertEquals(listOf(listOf("0")), its.takes())
  }

  @Test
  fun `the stroke under the pen's button stays, but came before the rub`() {
    val its = Sweep(stays = written("0"))
    its.wrote(written("2"))
    assertEquals(listOf(listOf("1")), its.takes())
    assertFalse(its.isBefore(listOf("0")))
    assertTrue(its.isBefore(listOf("2")))
  }

  @Test
  fun `it stays after a save too, when it has another name`() {
    val its = Sweep(stays = written(WAS))
    its.wrote(written(OTHER))
    its.renamed(mapOf(WAS to "0", OTHER to "1", "was 2" to "2"))
    assertEquals(listOf(listOf("2")), its.takes(listOf(listOf("0"), listOf("1"), listOf("2"))))
    assertTrue(its.isBefore(listOf("1")))
  }

  @Test
  fun `one that wasn't in that save keeps its name`() {
    val its = Sweep()
    its.wrote(written("1"))
    its.renamed(mapOf(WAS to "0"))
    assertEquals(listOf(listOf("0")), its.takes())
  }

  @Test
  fun `it takes nothing when a save lost the names of what it has to leave`() {
    val its = Sweep()
    its.wrote(written(OTHER))
    its.renamed(null)
    assertEquals(emptyList<List<String>>(), its.takes())
  }

  @Test
  fun `lost names mean nothing to a rub that has nothing to leave`() {
    val its = Sweep()
    its.renamed(null)
    assertEquals(listOf(listOf("0"), listOf("1")), its.takes())
  }

  private companion object {
    const val OWN = "own"
    const val WAS = "was 0"
    const val OTHER = "was 1"
  }
}

package study.pane.app

import android.graphics.RectF
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.PdfAnnotation
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What the eraser reaches. */
internal class RubTest {
  private val near = 2f

  private val box = stroke(box(left = 10f, top = 10f, right = 50f, bottom = 50f))

  /** A ring: a box with a smaller one cut out, which goes round the other way. */
  private val ring =
    stroke(
      box(left = 10f, top = 10f, right = 50f, bottom = 50f) +
        outline(20f, 20f, 20f, 40f, 40f, 40f, 40f, 20f),
    )

  private fun line(top: Float) = RectF(left = 0f, top = top, right = 100f, bottom = top + 10)

  /** Moves the eraser from one place to another, and says whether it took the stroke. */
  private fun PdfAnnotation.hitFrom(x: Float, y: Float, toX: Float, toY: Float): Boolean =
    Rub.hit(this, Rub.Way(page = 0, x = x, y = y, toX = toX, toY = toY), near)

  /** The same, for a tap. */
  private fun PdfAnnotation.hitAt(x: Float, y: Float): Boolean =
    hitFrom(x = x, y = y, toX = x, toY = y)

  @Test
  fun `a flick across it is seen, though it was never over it when it was looked at`() {
    assertTrue(box.hitFrom(x = 0f, y = 30f, toX = 100f, toY = 30f))
  }

  @Test
  fun `it's enough to come near its edge`() {
    assertTrue(box.hitAt(x = 8.5f, y = 30f))
  }

  @Test
  fun `further away it stays`() {
    assertFalse(box.hitAt(x = 7f, y = 30f))
  }

  @Test
  fun `by the corner, the way there is measured and not the box around it`() {
    assertFalse(box.hitAt(x = 8.2f, y = 8.2f))
  }

  @Test
  fun `the middle of a filled shape counts`() {
    assertTrue(box.hitAt(x = 30f, y = 30f))
  }

  @Test
  fun `the hole in a ring doesn't`() {
    assertFalse(ring.hitAt(x = 30f, y = 30f))
  }

  @Test
  fun `the last side, which is only closed by itself, counts`() {
    assertTrue(box.hitFrom(x = 5f, y = 30f, toX = 15f, toY = 30f))
  }

  @Test
  fun `that side goes back to where the outline began`() {
    val triangle = stroke(outline(10f, 10f, 50f, 10f, 50f, 50f))
    assertTrue(triangle.hitAt(x = 29f, y = 31f))
  }

  @Test
  fun `a highlight goes when any of its lines is touched`() {
    val lines = listOf(line(top = 0f), line(top = 40f))
    val marked = HighlightAnnotation(0, lines, BLACK)
    assertTrue(marked.hitAt(x = 50f, y = 45f))
    assertFalse(marked.hitAt(x = 50f, y = 25f))
  }

  @Test
  fun `the stroke that has to stay does, all its pieces, and nothing else`() {
    val staying = Staying(ink = "own", mark = null, marks = emptyMap<String, String>())
    val (first, second, other) = named(box, box, box)
    val way = Rub.Way(page = 0, x = 0f, y = 30f, toX = 100f, toY = 30f, staying = listOf(staying))
    assertTrue(Rub.takes(listOf(first, second), way, near))
    staying.inked(listOf("own")) { listOf("0", "1") }
    assertFalse(Rub.takes(listOf(first, second), way, near))
    assertTrue(Rub.takes(listOf(other), way, near))
    val next = Rub.Way(page = 0, x = 0f, y = 30f, toX = 100f, toY = 30f)
    assertTrue(Rub.takes(listOf(first, second), next, near))
  }
}

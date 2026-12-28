package study.pane.app

import androidx.pdf.annotation.content.StampAnnotation
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** A large pencil stroke is saved in pieces, and has to count as one again. */
internal class PencilTest {
  private val spot = box(left = 0f, top = 0f, right = 1f, bottom = 1f)

  /** Makes a piece in the pencil's first layer. The one that begins a stroke has the odd number. */
  private fun piece(begins: Boolean, color: Int = RED): StampAnnotation {
    val layer = if (begins) FIRST_LAYER + 1 else FIRST_LAYER
    return stroke(color or (layer shl 24) to spot)
  }

  /** Says which pieces were put together, by their names. */
  private fun together(vararg strokes: StampAnnotation) =
    Pencil.whole(named(*strokes)).map { its -> its.joinToString("") { it.key } }

  @Test
  fun `the pieces after the first belong to it`() {
    assertEquals(
      listOf("012"),
      together(piece(begins = true), piece(begins = false), piece(begins = false)),
    )
  }

  @Test
  fun `two strokes of the same color stay two`() {
    assertEquals(
      listOf("01", "2"),
      together(piece(begins = true), piece(begins = false), piece(begins = true)),
    )
  }

  @Test
  fun `a piece of another color isn't part of it`() {
    assertEquals(
      listOf("0", "1"),
      together(piece(begins = true), piece(begins = false, color = BLUE)),
    )
  }

  @Test
  fun `a pen's stroke in between ends it`() {
    assertEquals(
      listOf("0", "1", "2"),
      together(piece(begins = true), stroke(spot), piece(begins = false)),
    )
  }

  @Test
  fun `a pen's strokes are never put together`() {
    assertEquals(listOf("0", "1"), together(stroke(spot), stroke(spot)))
  }

  private companion object {
    const val RED = 0xcb3439
    const val BLUE = 0x3533cc
    const val FIRST_LAYER = 44
  }
}

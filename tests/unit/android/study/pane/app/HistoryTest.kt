package study.pane.app

import android.graphics.RectF
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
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
    assertNull(History.names(was = before, now = emptyMap()))
    val lower = stroke(box(left = 0f, top = 20f, right = 10f, bottom = 30f))
    assertNull(History.names(was = before, now = mapOf(3 to named(lower))))
  }

  @Test
  fun `a highlight is known by where all its lines are, and never taken for a stroke`() {
    val marks = { tops: FloatArray ->
      val lines = tops.map { RectF(left = 0f, top = it, right = 10f, bottom = it + 10) }
      mapOf(3 to listOf(KeyedPdfAnnotation("$lines", HighlightAnnotation(0, lines, BLACK))))
    }
    val before = marks(floatArrayOf(0f, 20f))
    val after = marks(floatArrayOf(0f, 21f))
    assertEquals(
      before.getValue(3).map { it.key }.zip(after.getValue(3).map { it.key }).toMap(),
      History.names(was = before, now = after),
    )
    assertNull(History.names(was = before, now = marks(floatArrayOf(0f, 40f))))
    assertNull(History.names(was = before, now = mapOf(3 to named(spot(at = 5f)))))
  }
}

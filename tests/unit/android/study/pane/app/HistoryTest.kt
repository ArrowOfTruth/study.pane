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
  fun `one is found by what it looks like, wherever it is in the list`() {
    val was =
      named(
        spot(at = 10.9f),
        stroke(RED to box(left = 20.5f, top = 20.5f, right = 30.5f, bottom = 30.5f)),
      )
    val saved = stroke(RED to box(left = 20f, top = 20f, right = 30f, bottom = 30f))
    assertEquals(
      mapOf("0" to "2", "1" to "0"),
      History.found(was, now = named(saved, spot(at = 50f), spot(at = 10f))),
    )
  }

  @Test
  fun `one isn't found when another looks the same, or none does`() {
    val was = named(spot(at = 10f))
    assertEquals(emptyMap<String, String>(), History.found(was, now = emptyList()))
    val twins = named(spot(at = 10f), spot(at = 10.5f))
    assertEquals(emptyMap<String, String>(), History.found(was, now = twins))
    val square = box(left = 10f, top = 10f, right = 20f, bottom = 20f)
    val others =
      named(
        spot(at = 12f),
        stroke(RED to square),
        stroke(box(left = 10f, top = 10f, right = 20f, bottom = 25f)),
        stroke(outline(20f, 20f, 10f, 20f, 10f, 10f, 20f, 10f)),
        stroke(BLACK to square, BLACK to square),
      )
    assertEquals(emptyMap<String, String>(), History.found(was, now = others))
  }

  @Test
  fun `those that look the same are found when all of them are looked for`() {
    val was = named(spot(at = 10f), spot(at = 10f), spot(at = 40f))
    val now = named(spot(at = 40f), spot(at = 10f), spot(at = 10f))
    assertEquals(mapOf("0" to "1", "1" to "2", "2" to "0"), History.found(was, now))
    val third = now + KeyedPdfAnnotation("3", spot(at = 10f))
    assertEquals(mapOf("2" to "0"), History.found(was, now = third))
  }

  @Test
  fun `one that's close to two others leaves none of them certain`() {
    val was = named(spot(at = 10f), spot(at = 11.8f))
    val now = named(spot(at = 10.9f), spot(at = 11.9f))
    assertEquals(emptyMap<String, String>(), History.found(was, now))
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
    assertEquals(
      emptyMap<String, String>(),
      History.found(was = before.getValue(3), now = after.getValue(3)),
    )
  }

  private companion object {
    const val RED: Int = 0xffff0000.toInt()
  }
}

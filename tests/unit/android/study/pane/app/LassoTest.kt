package study.pane.app

import android.graphics.PointF
import android.graphics.RectF
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.StampAnnotation
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** What the lasso picks: only what it goes all the way around. */
internal class LassoTest {
  private val middle = RectF(left = 40f, top = 40f, right = 60f, bottom = 60f)
  private val around = loop(0f, 0f, 100f, 0f, 100f, 100f, 0f, 100f)

  private fun loop(vararg at: Float) = at.toList().chunked(size = 2).map { (x, y) -> PointF(x, y) }

  private fun List<PointF>.picks(vararg pieces: List<PathInput>) =
    Lasso.inside(this, named(*pieces.map { stroke(it) }.toTypedArray()))

  @Test
  fun `a stroke in the middle is picked`() {
    assertTrue(around.picks(box(left = 40f, top = 40f, right = 60f, bottom = 60f)))
  }

  @Test
  fun `one beside it isn't`() {
    assertFalse(around.picks(box(left = 140f, top = 40f, right = 160f, bottom = 60f)))
  }

  @Test
  fun `one that sticks out isn't`() {
    assertFalse(around.picks(box(left = 80f, top = 40f, right = 120f, bottom = 60f)))
  }

  @Test
  fun `every piece of a pencil stroke has to be in it`() {
    val within = box(left = 40f, top = 40f, right = 60f, bottom = 60f)
    assertFalse(around.picks(within, box(left = 95f, top = 40f, right = 105f, bottom = 60f)))
    assertTrue(around.picks(within, box(left = 60f, top = 40f, right = 90f, bottom = 60f)))
  }

  @Test
  fun `also a piece that's far from the loop`() {
    val outside = box(left = 140f, top = 40f, right = 160f, bottom = 60f)
    val within = box(left = 40f, top = 40f, right = 60f, bottom = 60f)
    assertFalse(around.picks(outside, within))
  }

  @Test
  fun `a notch that cuts into a long side is seen`() {
    val notched = loop(0f, 0f, 45f, 0f, 50f, 60f, 55f, 0f, 100f, 0f, 100f, 100f, 0f, 100f)
    assertFalse(notched.picks(box(left = 20f, top = 40f, right = 80f, bottom = 80f)))
    assertTrue(notched.picks(box(left = 20f, top = 70f, right = 80f, bottom = 80f)))
  }

  @Test
  fun `where its end laps over its start counts too`() {
    val lapped =
      loop(0f, 0f, 100f, 0f, 100f, 100f, 0f, 100f, 0f, 0f, 100f, 0f, 100f, 100f, 0f, 100f)
    assertTrue(lapped.picks(box(left = 40f, top = 40f, right = 60f, bottom = 60f)))
  }

  @Test
  fun `nothing there isn't picked`() {
    assertFalse(Lasso.inside(around, emptyList()))
    assertFalse(
      Lasso.inside(around, named(StampAnnotation(0, middle, emptyList()))),
    )
  }

  @Test
  fun `a highlight belongs to its words`() {
    val marked = HighlightAnnotation(0, listOf(middle), BLACK)
    assertFalse(Lasso.inside(around, listOf(KeyedPdfAnnotation("0", marked))))
  }
}

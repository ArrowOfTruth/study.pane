package study.pane.app

import android.content.Context
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** What waits, and what you have to choose about. */
internal class AsksTest {
  @TempDir lateinit var folder: Path
  private lateinit var context: Context

  @BeforeEach
  fun begin() {
    context = Context(folder.toFile(), mutableMapOf())
  }

  private fun answer(path: String, here: String) =
    Asks.answer(context = context, path = path, pick = "mine", here = here, there = "y")

  @Test
  fun `a choice counts only for the two versions it was about`() {
    assertFalse(answer("a", here = "x"))
    val question = Asks.question(here = "x", there = "y")
    assertEquals(emptyList<String>(), Asks.take(context, mapOf("a" to question)))
    assertFalse(answer("a", here = "z"))
    assertTrue(answer("a", here = "x"))
    val newer = Asks.question(here = "x", there = "z")
    assertEquals(listOf("a"), Asks.take(context, mapOf("a" to question, "b" to newer)))
    assertEquals(emptyList<String>(), Asks.take(context, mapOf("a" to newer)))
    assertFalse(Asks.isOf(null, here = "x", there = "y"))
    assertFalse(Asks.isOf(question, here = "x", there = "z"))
  }

  @Test
  fun `once it's settled nothing of it waits`() {
    Asks.waits(context, "a", on = true)
    Asks.waits(context, "a", on = true)
    Asks.waits(context, "b", on = true)
    assertEquals(setOf("a", "b"), Asks.waiting(context))
    check(Asks.take(context, mapOf("a" to Asks.question(here = "x", there = "y"))).isEmpty())
    Asks.settled(context, "a")
    Asks.settled(context, "a")
    assertEquals(setOf("b"), Asks.waiting(context))
    assertFalse(Asks.all(context).has("a"))
  }

  @Test
  fun `questions that can't be read are asked anew`() {
    context.getSharedPreferences("sync", 0).edit().putString("asks", "no JSON").commit()
    assertFalse(Asks.all(context).keys().hasNext())
  }
}

package study.pane.app

import java.io.File
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** How it's said that syncing goes, and how new what's here is. */
internal class GoingTest : Answered() {
  private val saved
    get() = its.context.getSharedPreferences("sync", 0).edit()

  private fun now() = Going.now(its.context)

  private fun ago(minutes: Int): String {
    saved.putLong("last", System.currentTimeMillis() - minutes * 60_000L).commit()
    return Going.last(its.context)
  }

  @Test
  fun `what waits, what went wrong, and that all is well`() {
    assertEquals("not signed in, so nothing syncs.", now())
    its.signIn()
    assertEquals("Nothing has synced yet", now())
    ago(minutes = 0)
    assertEquals("Everything is up to date", now())
    saved.putString(TROUBLE, BROKE).commit()
    assertEquals(BROKE, now())
    Asks.waits(its.context, "a", on = true)
    assertEquals("It broke. 1 file waits to go to OneDrive.", now())
    Asks.waits(its.context, "b", on = true)
    saved.putString(TROUBLE, "").commit()
    assertEquals("2 files wait to go to OneDrive.", now())
  }

  @Test
  fun `what waits for your choice is not among what waits to go to OneDrive`() {
    its.signIn()
    ago(minutes = 0)
    val question = { Asks.question(here = "x", there = "y") }
    Asks.waits(its.context, "a", on = true)
    Asks.take(its.context, mapOf("a" to question()))
    assertEquals(ONE, now())
    Asks.waits(its.context, "b", on = true)
    Asks.waits(its.context, "c", on = true)
    saved.putString(TROUBLE, BROKE).commit()
    val both = "$ONE\n2 files wait to go to OneDrive."
    assertEquals("It broke.\n$both", now())
    saved.putString(TROUBLE, "").commit()
    Asks.take(its.context, mapOf("a" to question(), "b" to question(), "c" to question()))
    assertEquals("3 files wait for your choice.", now())
    // once you've chosen, it goes as any other
    Asks.answer(context = its.context, path = "a", pick = "mine", here = "x", there = "y")
    assertEquals("2 files wait for your choice.\n1 file waits to go to OneDrive.", now())
  }

  @Test
  fun `before you sign out, it says what OneDrive doesn't have, and what waits for your choice`() {
    val missing = { Going.missing(its.context) }
    assertEquals("", missing())
    Asks.waits(its.context, "a", on = true)
    assertEquals(LEFT, missing())
    Asks.waits(its.context, "b", on = true)
    assertEquals("2 files you wrote on aren't in OneDrive yet.", missing())
    val question = { Asks.question(here = "x", there = "y") }
    Asks.take(its.context, mapOf("a" to question()))
    assertEquals(
      "$LEFT $ONE",
      missing(),
    )
    Asks.take(its.context, mapOf("a" to question(), "b" to question()))
    assertEquals("2 files wait for your choice.", missing())
  }

  @Test
  fun `when it last synced, and over what`() {
    assertEquals("", Going.last(its.context))
    assertEquals("Just now", ago(minutes = 0))
    saved.putString("via", "Wi-Fi").commit()
    assertEquals("Over Wi-Fi, 5 min ago", ago(minutes = 5))
    assertTrue(ago(minutes = 60).startsWith("Over Wi-Fi, last synced on "))
  }

  @Test
  fun `how new the list from the computer is`() {
    val list = { Going.list(its.context) }
    assertEquals("", list())
    Store.begin(its.context)
    val file = File(Store.here(its.context), Store.SNAPSHOT)
    file.makeFolder()
    for (text in listOf("", "{}")) {
      file.writeText(text)
      assertEquals("", list())
    }
    file.writeText("""{"saved": 1000}""")
    assertEquals(" The list from your computer is from ${Kept.time(1000)}.", list())
  }

  private companion object {
    const val TROUBLE = "trouble"
    const val BROKE = "It broke."
    const val ONE = "1 file waits for your choice."
    const val LEFT = "1 file you wrote on isn't in OneDrive yet."
  }
}

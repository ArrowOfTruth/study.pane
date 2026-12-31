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
    saved.putString("trouble", "It broke.").commit()
    assertEquals("It broke.", now())
    Asks.waits(its.context, "a", on = true)
    assertEquals("It broke. 1 file waits to go to OneDrive.", now())
    Asks.waits(its.context, "b", on = true)
    saved.putString("trouble", "").commit()
    assertEquals("2 files wait to go to OneDrive.", now())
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

  @Test
  fun `a list that can't be read says nothing about how new it is`() {
    Store.begin(its.context)
    val file = File(Store.here(its.context), Store.SNAPSHOT)
    file.makeFolder()
    file.writeText("""{"saved": 1000}""")
    assertEquals("", unreadable(file) { Going.list(its.context) })
  }
}

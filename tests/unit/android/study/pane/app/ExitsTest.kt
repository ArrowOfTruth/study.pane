package study.pane.app

import java.time.ZoneOffset
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** How the log says why the app ended. What Android says is asked on a tablet (device_log.py). */
internal class ExitsTest {
  private val lines = { its: List<Exit> -> Exits.lines(its, ZoneOffset.UTC) }

  @Test
  fun `it says when, where the app was, and why, in Android's own words`() {
    val its = Exit(at = 1_000, reason = "LOW_MEMORY", isFront = true, words = "it's short")
    assertEquals(
      listOf("at 1970.01.01 00:00:01, in front: LOW_MEMORY, \"it's short\""),
      lines(listOf(its)),
    )
  }

  @Test
  fun `those in the back with the same reason are one line, and each in front has its own`() {
    val back = List(3) { Exit(at = it * 1_000L, reason = "OTHER", isFront = false) }
    val front = List(2) { Exit(at = 500L + it * 1_000, reason = "CRASH", isFront = true) }
    assertEquals(
      listOf(
        "at 1970.01.01 00:00:00, in front: CRASH",
        "at 1970.01.01 00:00:01, in front: CRASH",
        "at 1970.01.01 00:00:02, in the back, and 2 times before that: OTHER",
      ),
      lines((back + front).sortedBy(Exit::at)),
    )
  }
}

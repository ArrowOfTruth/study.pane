package study.pane.app

import java.io.IOException
import java.nio.file.Path
import java.util.concurrent.Executors
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** Asking again when OneDrive says to wait, and never when you stopped it. */
internal class PatienceTest {
  @TempDir lateinit var folder: Path
  private var asked = 0

  @AfterEach
  fun end() {
    Answers(folder.toFile()).use { its -> // the next sync goes on
      its.signIn()
      its.sync()
    }
    assertEquals(false, Sync.isStopped)
    assertEquals(false, Thread.interrupted())
  }

  private fun busy(wait: Int): Nothing {
    asked++
    throw Drive.Trouble("busy", wait)
  }

  private fun each(vararg jobs: () -> Int): List<Int> {
    val pool = Executors.newFixedThreadPool(2)
    try {
      return Patience.each(pool, jobs.toList())
    } finally {
      pool.shutdownNow()
    }
  }

  @Test
  fun `it waits as long as it's told, and asks at most three times`() {
    assertEquals(1, Patience.patient { if (asked == 0) busy(wait = 1) else asked })
    asked = 0
    assertEquals("busy", wrong { Patience.patient { busy(wait = 1) } })
    assertEquals(3, asked)
  }

  @Test
  fun `it doesn't ask again when that won't help, or takes too long`() {
    for (wait in listOf(-1, 61)) {
      asked = 0
      assertEquals("busy", wrong { Patience.patient { busy(wait) } })
      assertEquals(1, asked)
    }
  }

  @Test
  fun `stopped, it asks nothing more`() {
    val stop = { Patience.patient { if (asked == 0) busy(wait = 0) } }
    Thread.currentThread().interrupt()
    assertTrue(STOPPED in wrong { stop() })
    asked = 0
    val said = wrong {
      Patience.patient {
        Sync.stop()
        busy(wait = 1)
      }
    }
    assertTrue(STOPPED in said)
    assertEquals(1, asked)
    assertTrue(STOPPED in wrong { stop() })
    assertEquals(1, asked)
    assertTrue(STOPPED in wrong { each({ 1 }) })
  }

  @Test
  fun `many at once, in their order, until the first real trouble`() {
    assertEquals(listOf(1, 2, 3), each({ 1 }, { 2 }, { 3 }))
    assertEquals("no", wrong { each({ 1 }, { throw IOException("no") }) })
    assertTrue("odd" in wrong { each({ error("odd") }) })
    Thread.currentThread().interrupt()
    assertTrue(STOPPED in wrong { each({ 1 }) })
  }

  private companion object {
    const val STOPPED = "was stopped"
  }
}

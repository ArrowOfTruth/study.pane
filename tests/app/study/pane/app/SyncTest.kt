package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

/** How syncing is said to go. */
internal class SyncTest {
  @ParameterizedTest
  @CsvSource(
    "1, 1 KB",
    "999999, 999 KB",
    "1500000, 1.5 MB",
    "10000000, 10 MB",
    "1500000000, 1.5 GB",
  )
  fun `a size is said as Android says it`(size: Long, said: String) {
    assertEquals(said, Sync.mb(size))
  }
}

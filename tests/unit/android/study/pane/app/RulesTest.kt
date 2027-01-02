package study.pane.app

import java.time.YearMonth
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.ValueSource

/**
 * What comes down.
 *
 * What to do when both sides changed is tested with several devices at once (integration/syncing).
 */
internal class RulesTest {
  @ParameterizedTest
  @ValueSource(
    strings =
      [
        "kite.101/product/wkshts/lec/ch.03/kite.101.ch.03.wksht.pdf",
        "study.pane/cloud.sync/tablet/list.json",
      ],
  )
  fun `what you study with always comes`(path: String) {
    assertEquals("", Rules.kind(path))
  }

  @ParameterizedTest
  @CsvSource(
    "kite.101/source/reading/hale/chapters/ch.03.pdf, books",
    "kite.101/_untracked/source/vids/lec/ch.03/lark/one.mp4, vids",
  )
  fun `books and vids come only if you want them`(path: String, kind: String) {
    assertEquals(kind, Rules.kind(path))
  }

  @ParameterizedTest
  @ValueSource(
    strings =
      [
        "kite.101/source/reading/hale/original.pdf",
        "kite.101/source/vids/lec/ch.03/lark/one.url",
        "kite.101/source/reading/hale/readme.md",
        "kite.101/product/notes/lec/a.notes.md",
        "kite.101/agent/lec/ch.03/readme.md",
        "kite.101/_untracked/other/one.mp4",
        "kite.101/schedule.md",
        "study.pane/keys/one.txt",
        "study.pane/cloud.sync/tablet/study.pane.apk",
      ],
  )
  fun `the rest never does`(path: String) {
    assertNull(Rules.kind(path))
  }

  @ParameterizedTest
  @ValueSource(
    strings =
      [
        "study.pane/cloud.sync/progress/other/a.json",
        "study.pane/cloud.sync/progress/android/a.txt",
        "study.pane/cloud.sync/progress/devices/android/a.txt",
        "study.pane/cloud.sync/progress/devices/other/a.json",
        "study.pane/cloud.sync/tablet/link/at.other.json",
        "study.pane/cloud.sync/logs/other/2027.03.txt",
        "study.pane/cloud.sync/logs/android/notes.txt",
        "study.pane/cloud.sync/added/android.1/../../x",
        "study.pane/cloud.sync/added/files/android.1/../../x",
        "study.pane/cloud.sync/added/files/other.1/a.pdf",
        "kite.101/product/wkshts/lec/../ch.03/a.wksht.pdf",
        "kite.101/product/wkshts/lec/ch.03/a.pdf",
      ],
  )
  fun `what isn't this device's to write never goes up`(path: String) {
    assertFalse(Rules.yours(path))
  }

  @ParameterizedTest
  @ValueSource(
    strings =
      [
        "study.pane/cloud.sync/progress/devices/android/kite.101.json",
        "study.pane/cloud.sync/tablet/link/at.android.json",
        "study.pane/cloud.sync/logs/android/2027.03.txt",
        "study.pane/cloud.sync/added/files/android.1/a.pdf",
        "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf",
        "kite.101/product/notes/lec/2026.12.28/a.notes.pdf",
      ],
  )
  fun `what you write, share, and get done here goes up`(path: String) {
    assertTrue(Rules.yours(path))
    assertEquals("", Rules.kind(path))
  }

  @Test
  fun `what another device shared never comes here`() {
    assertNull(Rules.kind("study.pane/cloud.sync/added/files/other.1/a.pdf"))
  }

  @ParameterizedTest
  @CsvSource(
    "'', .git, false",
    "'', kite.101, true",
    "study.pane, cloud.sync, true",
    "study.pane, keys, false",
    "study.pane/cloud.sync, progress, true",
    "kite.101, agent, false",
    "kite.101, product, true",
  )
  fun `only the folders that something comes from are gone into`(
    at: String,
    name: String,
    isSo: Boolean,
  ) {
    assertEquals(isSo, Rules.into(at, name))
  }

  @ParameterizedTest
  @CsvSource("2026.12, true", "2025.03, true", "2027.01, false", "2027.03, false", "2027.04, false")
  fun `this month of a log and the two before it are kept`(month: String, isOver: Boolean) {
    val path = "study.pane/cloud.sync/logs/android/$month.txt"
    assertEquals(isOver, Rules.isOver(path, YearMonth.of(2027, 3)))
  }

  /** The computer takes an old one out of OneDrive. It never goes there again, and goes here. */
  @Test
  fun `an old log that's gone from OneDrive goes here too, and not before all of it was there`() {
    val decide = { here: String, base: String?, there: String?, isOver: Boolean ->
      Rules.decide(
        here = here,
        base = base,
        there = there,
        yours = true,
        own = true,
        over = isOver,
      )
    }
    assertEquals(Rules.Act.DROP, decide("a", "a", null, true))
    assertEquals(Rules.Act.UP, decide("b", "a", null, true))
    assertEquals(Rules.Act.UP, decide("a", null, null, true))
    assertEquals(Rules.Act.UP, decide("b", "a", "a", true))
    assertEquals(Rules.Act.UP, decide("a", "a", null, false))
  }
}

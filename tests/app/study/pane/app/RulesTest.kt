package study.pane.app

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.ValueSource

/**
 * What comes down.
 *
 * What to do when both sides changed is tested with several devices at once (tests/sync).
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
}

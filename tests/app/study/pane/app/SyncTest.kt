package study.pane.app

import java.nio.file.Path
import java.util.Base64
import kotlin.io.path.writeBytes
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.ValueSource

/**
 * What comes down, and OneDrive's check value of a file.
 *
 * What to do when both sides changed is tested with several devices at once (tests/sync).
 */
internal class SyncTest {
  @ParameterizedTest
  @ValueSource(
    strings =
      [
        "kite.101/product/wkshts/lec/ch.03/kite.101.ch.03.wksht.pdf",
        "study.pane/cloud.sync/tablet/list.json",
      ],
  )
  fun `what you study with always comes`(path: String) {
    assertEquals("", Sync.kind(path))
  }

  @ParameterizedTest
  @CsvSource(
    "kite.101/source/reading/hale/chapters/ch.03.pdf, books",
    "kite.101/_untracked/source/vids/lec/ch.03/lark/one.mp4, vids",
  )
  fun `books and vids come only if you want them`(path: String, kind: String) {
    assertEquals(kind, Sync.kind(path))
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
    assertNull(Sync.kind(path))
  }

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

  @Test
  fun `the check value of an empty file is all zeros`(@TempDir folder: Path) {
    val file = folder.resolve("a").apply { writeBytes(ByteArray(size = 0)) }
    assertEquals("AAAAAAAAAAAAAAAAAAAAAAAAAAA=", Sync.hash(file.toFile()))
  }

  @Test
  fun `one byte counts once, and the length after it`(@TempDir folder: Path) {
    val file = folder.resolve("a").apply { writeBytes(byteArrayOf(1)) }
    assertEquals("AQAAAAAAAAAAAAAAAQAAAAAAAAA=", Sync.hash(file.toFile()))
  }

  @Test
  fun `a longer file comes round again, as Microsoft describes it`(@TempDir folder: Path) {
    val content = ByteArray(size = 1000) { (it * 7).toByte() }
    val file = folder.resolve("a").apply { writeBytes(content) }
    assertEquals(described(content), Sync.hash(file.toFile()))
  }

  /** Works the check value out one bit at a time: each byte is put in 11 bits after the last. */
  private fun described(content: ByteArray): String {
    val bits = BooleanArray(size = 160)
    content.forEachIndexed { i, byte -> bits.mix(byte.toLong(), from = i * 11, count = 8) }
    bits.mix(content.size.toLong(), from = 96, count = 64)
    val bytes = ByteArray(size = 20)
    bits.forEachIndexed { i, on -> if (on) bytes[i / 8] = (bytes[i / 8] + (1 shl i % 8)).toByte() }
    return Base64.getEncoder().encodeToString(bytes)
  }

  private fun BooleanArray.mix(value: Long, from: Int, count: Int) {
    for (bit in 0 until count) {
      val at = (from + bit) % size
      this[at] = this[at] != (value shr bit and 1 == 1L)
    }
  }
}

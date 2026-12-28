package study.pane.app

import java.nio.file.Path
import java.util.Base64
import kotlin.io.path.writeBytes
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** OneDrive's check value of a file. */
internal class HashTest {
  @Test
  fun `the check value of an empty file is all zeros`(@TempDir folder: Path) {
    val file = folder.resolve("a").apply { writeBytes(ByteArray(size = 0)) }
    assertEquals("AAAAAAAAAAAAAAAAAAAAAAAAAAA=", Hash.of(file.toFile()))
  }

  @Test
  fun `one byte counts once, and the length after it`(@TempDir folder: Path) {
    val file = folder.resolve("a").apply { writeBytes(byteArrayOf(1)) }
    assertEquals("AQAAAAAAAAAAAAAAAQAAAAAAAAA=", Hash.of(file.toFile()))
  }

  @Test
  fun `a longer file comes round again, as Microsoft describes it`(@TempDir folder: Path) {
    val content = ByteArray(size = 1000) { (it * 7).toByte() }
    val file = folder.resolve("a").apply { writeBytes(content) }
    assertEquals(described(content), Hash.of(file.toFile()))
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

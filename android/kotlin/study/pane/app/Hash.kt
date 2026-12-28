package study.pane.app

import java.io.File
import java.io.IOException
import java.util.Base64
import kotlin.experimental.xor

/** OneDrive's own check value of a file (quickXorHash). */
internal object Hash {
  // It's a ring of 160 bits, and each byte is mixed in 11 bits further round
  private const val RING = 160
  private const val STEP = 11
  private const val BYTES = 20
  private const val LENGTH = 8

  /** Works it out: every byte, and the length at the end. */
  @JvmStatic
  @Throws(IOException::class)
  fun of(file: File): String {
    val ring = ByteArray(RING) // it comes round every 160 bytes
    var size = 0L
    file.forEachBlock(1 shl 16) { part, count ->
      for (i in 0 until count) {
        val at = ((size + i) % RING).toInt()
        ring[at] = ring[at] xor part[i]
      }
      size += count
    }
    val out = ByteArray(BYTES)
    for (i in 0 until RING) {
      val bit = i * STEP % RING
      val value = ring[i].toUByte().toInt() shl bit % 8
      val at = bit / 8
      val next = (at + 1) % BYTES
      out[at] = out[at] xor value.toByte()
      out[next] = out[next] xor (value shr 8).toByte()
    }
    for (i in 0 until LENGTH) {
      val at = BYTES - LENGTH + i
      out[at] = out[at] xor (size shr 8 * i).toByte()
    }
    return Base64.getEncoder().encodeToString(out)
  }
}

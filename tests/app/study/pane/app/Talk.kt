package study.pane.app

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64

/** OneDrive's side of the live line (Live, Wire). */
internal class Talk(private val line: Socket) {
  private val from = DataInputStream(line.getInputStream())

  /** Says something: all of it, or a piece of it. */
  fun say(words: String, kind: Int = TEXT, isLast: Boolean = true, isMasked: Boolean = false) {
    val bytes = words.toByteArray()
    val out = ByteArrayOutputStream()
    out.write(if (isLast) kind or 128 else kind)
    val masked = if (isMasked) 128 else 0
    if (bytes.size < 126) {
      out.write(masked or bytes.size)
    } else {
      out.write(masked or 126)
      out.write(bytes.size shr 8)
      out.write(bytes.size and 255)
    }
    if (isMasked) out.write(ByteArray(4))
    out.write(bytes)
    raw(out.toByteArray())
  }

  /** Sends these very bytes. */
  fun raw(bytes: ByteArray) {
    line.getOutputStream().write(bytes)
  }

  /** Hears what the app says, or nothing once it's gone. */
  fun hear(): String? =
    try {
      from.readUnsignedByte()
      val short = from.readUnsignedByte() and 127
      val size = if (short == 126) from.readUnsignedShort() else short
      val mask = from.readNBytes(4)
      val bytes = from.readNBytes(size)
      String(ByteArray(size) { i -> (bytes[i].toInt() xor mask[i and 3].toInt()).toByte() })
    } catch (_: EOFException) {
      null
    }

  companion object {
    /** Goes on with what was said before. */
    const val MORE: Int = 0

    /** Words. */
    const val TEXT: Int = 1

    /** The end. */
    const val CLOSE: Int = 8

    /** Whether the other side is there. */
    const val PING: Int = 9

    /** That it's there. */
    const val PONG: Int = 10

    /** An answer that begins one, and what's said on it. */
    fun begin(isOurs: Boolean = true, says: (Talk) -> Unit): Answer = { line, heads ->
      val key = heads.first { it.startsWith("Sec-WebSocket-Key: ") }.substringAfter(": ")
      val mark = if (isOurs) "258EAFA5-E914-47DA-95CA-C5AB0DC85B11" else "other"
      val sum = MessageDigest.getInstance("SHA-1").digest((key + mark).toByteArray())
      val accept = "Sec-WebSocket-Accept: ${Base64.getEncoder().encodeToString(sum)}"
      val all = listOf("HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", accept, "", "")
      line.getOutputStream().write(all.joinToString("\r\n").toByteArray())
      says(Talk(line))
    }
  }
}

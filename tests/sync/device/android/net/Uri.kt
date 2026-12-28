package android.net

import java.net.URLDecoder

/** Addresses. */
object Uri {
  private const val PLAIN = "_-!.~'()*"

  /** Writes text as it can stand in one. */
  @JvmStatic
  fun encode(text: String): String = buildString {
    for (byte in text.toByteArray()) {
      val letter = byte.toUByte().toInt().toChar()
      if (letter in 'a'..'z' || letter in 'A'..'Z' || letter in '0'..'9' || letter in PLAIN) {
        append(letter)
      } else {
        append("%%%02X".format(byte))
      }
    }
  }

  /** Reads that again. */
  @JvmStatic
  fun decode(text: String): String =
    URLDecoder.decode(text.replace(oldValue = "+", newValue = "%2B"), Charsets.UTF_8)
}

package android.util

import java.util.Base64

/** Bytes as letters. */
object Base64 {
  // Android's own numbers
  private const val NO_PADDING = 1
  private const val URL_SAFE = 8

  /** Writes them, all on one line. */
  @JvmStatic
  fun encodeToString(bytes: ByteArray, how: Int): String {
    val its = if (how and URL_SAFE != 0) Base64.getUrlEncoder() else Base64.getEncoder()
    return (if (how and NO_PADDING != 0) its.withoutPadding() else its).encodeToString(bytes)
  }

  /** Reads them. */
  @JvmStatic
  @Suppress("UnusedParameter") // it has to be asked just as Android's is
  fun decode(text: String, how: Int): ByteArray = Base64.getDecoder().decode(text)
}

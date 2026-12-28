package android.net

import java.net.URLDecoder

/** An address. */
class Uri private constructor(private val text: String) {
  /** Whether it's one with a place, and not only a name. */
  val isHierarchical: Boolean
    get() = ":/" in text

  /** Gives what it says for a name, or nothing. */
  fun getQueryParameter(name: String): String? =
    text
      .substringAfter(delimiter = '?', missingDelimiterValue = "")
      .split('&')
      .firstOrNull { it.startsWith("$name=") }
      ?.let { decode(it.substringAfter('=')) }

  /** Starts another one from it. */
  fun buildUpon(): Builder = Builder(text)

  override fun toString(): String = text

  /** Makes one. */
  class Builder(private var text: String) {
    /** Adds something that it says. */
    fun appendQueryParameter(name: String, value: String): Builder {
      text += "${if ('?' in text) '&' else '?'}$name=${encode(value)}"
      return this
    }

    /** Gives it. */
    fun build(): Uri = Uri(text)
  }

  /** Making one. */
  companion object {
    private const val PLAIN = "_-!.~'()*"

    /** Reads one. */
    @JvmStatic fun parse(text: String): Uri = Uri(text)

    /** Writes text as it can stand in one. */
    @JvmStatic fun encode(text: String): String = encode(text, "")

    /** The same, but for these letters. */
    @JvmStatic
    fun encode(text: String, plain: String): String = buildString {
      for (byte in text.toByteArray()) {
        val letter = byte.toUByte().toInt().toChar()
        val isPlain = letter in 'a'..'z' || letter in 'A'..'Z' || letter in '0'..'9'
        if (isPlain || letter in PLAIN || letter in plain) {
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
}

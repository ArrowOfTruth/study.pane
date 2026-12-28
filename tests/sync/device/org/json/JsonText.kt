package org.json

/** Reads JSON, one thing after the other, and writes it. */
internal class JsonText(private val text: String) {
  private var at = 0

  /** Gives the next letter that isn't a space. */
  private fun next(): Char {
    while (at < text.length && text[at] <= ' ') at++
    return text.getOrNull(at) ?: throw JSONException("it ends too soon")
  }

  private fun skip(letter: Char) {
    if (next() != letter) throw JSONException("no $letter at $at")
    at++
  }

  /** Reads whatever comes next. */
  fun value(): Any =
    when (next()) {
      '{' ->
        JSONObject().also { its ->
          inside(end = '}') {
            val name = string()
            skip(':')
            its.all[name] = value()
          }
        }
      '[' -> JSONArray().also { its -> inside(end = ']') { its.all += value() } }
      '"' -> string()
      else -> word()
    }

  /** Reads what's between two brackets, with commas in between. */
  private fun inside(end: Char, one: () -> Unit) {
    at++
    var isFirst = true
    while (next() != end) {
      if (!isFirst) skip(',')
      one()
      isFirst = false
    }
    at++
  }

  private fun word(): Any {
    val from = at
    while (at < text.length && text[at] !in ",]} \n") at++
    val word = text.substring(startIndex = from, endIndex = at)
    return word.toBooleanStrictOrNull()
      ?: word.toLongOrNull()
      ?: word.toDoubleOrNull()
      ?: throw JSONException("what is $word")
  }

  private fun string(): String {
    skip('"')
    val its = STRING.matchAt(text, at) ?: throw JSONException("it ends too soon")
    at = its.range.last + 2
    return ESCAPED.replace(its.value) { found ->
      val (code, letter) = found.destructured
      when {
        code.isNotEmpty() -> "${code.toInt(radix = 16).toChar()}"
        letter == "n" -> "\n"
        else -> letter
      }
    }
  }

  companion object {
    private val STRING = Regex("""(?:[^"\\]|\\.)*+(?=")""")
    private val ESCAPED = Regex("""\\(?:u([0-9a-f]{4})|(.))""")

    /** Writes something. */
    fun of(value: Any): String =
      when (value) {
        is JSONObject ->
          value.all.entries.joinToString(separator = ",", prefix = "{", postfix = "}") {
            "${quoted(it.key)}:${of(it.value)}"
          }
        is JSONArray ->
          value.all.joinToString(separator = ",", prefix = "[", postfix = "]", transform = ::of)
        is Number,
        is Boolean -> "$value"
        else -> quoted("$value")
      }

    private fun quoted(text: String): String = buildString {
      append('"')
      for (letter in text) {
        when {
          letter == '"' || letter == '\\' -> append('\\').append(letter)
          letter < ' ' -> append("\\u%04x".format(letter.code))
          else -> append(letter)
        }
      }
      append('"')
    }
  }
}

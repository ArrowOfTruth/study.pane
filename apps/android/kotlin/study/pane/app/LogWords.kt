package study.pane.app

import android.system.ErrnoException
import java.io.IOException
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The words of a line in the log (DeviceLog). Nothing you wrote or typed may be in it, and no key.
 *
 * device.log.ts says the same things in the same way on the computer.
 */
internal object LogWords {
  /** How long a line may be, in letters. */
  private const val LONGEST = 2000

  /** How many places of an error are written down, and of what led to it. */
  private const val PLACES = 12
  private const val FEWER = 4

  /** How far back what led to an error is followed: it can go around in a circle. */
  private const val DEEP = 4

  private const val OUT = "(left out)"

  /** One moment in a log. */
  private val TIME = DateTimeFormatter.ofPattern("uuuu.MM.dd HH:mm:ss xx", Locale.ROOT)
  private val SHORT = DateTimeFormatter.ofPattern("uuuu.MM.dd HH:mm:ss", Locale.ROOT)

  private val BREAKS = Regex("""[\p{Cntrl}\s]+""")

  /** An address on the internet: what comes after its host can let anyone in, as an upload's. */
  private val ADDRESS = Regex("""\b(\w+://)(?:[^/\s@]*@)?([^/\s?#"']+)[/?#][^\s"']*""")
  private val EMAIL = Regex("""[\w.+-]+@[\w-]+(\.[\w-]+)+""")

  /** What's said to be a key or a password. */
  private val SAID =
    Regex(
      """\b(bearer |(?:\w*token|\w*secret|password|passwd|pwd|code|key|sig)["']?\s?[=:]\s?["']?)""" +
        """[^\s"'&,;]+""",
      RegexOption.IGNORE_CASE,
    )

  /** What looks like one. */
  private val LONG = Regex("""[^\s/\\"'|:,;()<>]{24,}""")
  private val HEX = Regex("""[0-9a-fA-F]{32,}""")

  /** The app's own folder. */
  private val OWN = Regex("""/data/(?:data|user/\d+)/[\w.]+/""")

  /** Gives a moment as a log has it, without how far from UTC it is. */
  fun time(at: ZonedDateTime): String = SHORT.format(at)

  /** Gives one line: when, which version of the app, what kind of line, and its words. */
  fun line(at: ZonedDateTime, version: String, kind: String, words: String): String =
    "${TIME.format(at)} | $version | $kind | $words".replace(BREAKS, " ").trim().take(LONGEST)

  /** Gives these without what may never be in a log. */
  fun clean(words: String): String =
    words
      .replace(ADDRESS, "$1$2/...")
      .replace(EMAIL, OUT)
      .replace(SAID) { "${it.groupValues[1]}$OUT" }
      .replace(HEX, OUT)
      .replace(LONG) { if (isKey(it.value)) OUT else it.value }
      .replace(OWN, "~/")

  private fun isKey(word: String) =
    word.any(Char::isDigit) && word.any(Char::isUpperCase) && word.any(Char::isLowerCase)

  /** Gives what kind of error it is and where it came from, and never its message. */
  fun where(error: Throwable): String =
    generateSequence(error, Throwable::cause)
      .take(DEEP)
      .mapIndexed { n, its ->
        val places = its.stackTrace.take(if (n == 0) PLACES else FEWER)
        "${name(its)} at ${places.joinToString(" < ") { place(it) }}"
      }
      .joinToString("; from ")

  /**
   * Gives why something failed.
   *
   * Only the device's own errors and the app's are quoted. Any other can have what was being read
   * in its message.
   */
  fun why(error: Throwable): String {
    val all = generateSequence(error, Throwable::cause).take(DEEP + 1).toList()
    val isSafe = all.size <= DEEP && all.all { it is IOException || it is ErrnoException }
    return if (isSafe) "${name(error)}: ${clean(error.words)}" else where(error)
  }

  private fun name(error: Throwable) = error.javaClass.name.substringAfterLast('.')

  private fun place(its: StackTraceElement) =
    "${its.className}.${its.methodName}(${its.fileName}:${its.lineNumber})"
}

package study.pane.app

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Whether a file can be whole, looked at before it goes to OneDrive, and before OneDrive's takes
 * the place of the one here (Pass).
 *
 * A crash, a full disk, or a program that's stopped by force can leave one empty, cut short, or
 * with nothing but zeros in it, and syncing would take that one everywhere. The pane on a computer
 * has the same rules (apps/windows/syncing/damaged.ts).
 *
 * It only sees what's plain: a file with nothing in it, or only zeros, and a PDF or a JSON file
 * that nothing can read.
 */
internal object Damage {
  /** There's nothing in it. */
  const val EMPTY: String = "empty"

  /** Nothing can read it. */
  const val UNREAD: String = "unread"

  /** The one on this device is damaged. */
  const val HERE: String = "here"

  /** OneDrive's is. */
  const val THERE: String = "there"

  /** A PDF says at both ends what it is, within this many bytes. */
  private const val EDGE = 1024L

  private const val PIECE = 65_536

  /** Says what's wrong with a file, or nothing. The path says what kind it is. */
  fun of(file: File, path: String): String? {
    val isWhole =
      when (path.substringAfterLast('.').lowercase()) {
        "pdf" -> isPdf(file)
        "json" -> isJson(file)
        else -> hasMore(file)
      }
    return if (file.length() == 0L) EMPTY else UNREAD.takeUnless { isWhole }
  }

  /** Says whether there's anything but zeros in it. Mostly the first piece says so. */
  private fun hasMore(file: File): Boolean =
    file.inputStream().use { its ->
      val piece = ByteArray(PIECE)
      generateSequence { its.read(piece).takeIf { it > 0 } }
        .any { size -> (0 until size).any { piece[it] != 0.toByte() } }
    }

  private fun isPdf(file: File): Boolean =
    RandomAccessFile(file, "r").use { its ->
      val size = its.length()
      val edge = ByteArray(size.coerceAtMost(EDGE).toInt())
      its.readFully(edge)
      val isBegun = "%PDF-" in edge.toString(Charsets.ISO_8859_1)
      its.seek(size - edge.size)
      its.readFully(edge)
      isBegun && "%%EOF" in edge.toString(Charsets.ISO_8859_1)
    }

  // Android's own reader takes nearly anything after the end, so that's looked at too
  private fun isJson(file: File): Boolean {
    val text = file.readText().removePrefix("\uFEFF").trim()
    return try {
      if (text.startsWith("[")) JSONArray(text) else JSONObject(text)
      text.endsWith(if (text.startsWith("[")) "]" else "}")
    } catch (_: JSONException) {
      false
    }
  }

  /** Gives the text of one of your own files, and says so when it can't be one. */
  fun text(file: File): String {
    if (of(file, file.path) != null) throw IOException("${file.name} is damaged")
    return Store.text(file)
  }
}

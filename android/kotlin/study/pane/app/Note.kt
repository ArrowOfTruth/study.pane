package study.pane.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONArray

/**
 * Your class notes, the part written with the pen.
 *
 * They're plain pages with the date and the class at the top, in the course's product/notes/. To
 * WkshtActivity and Sync they're a wksht, except that a class has none until you write the first
 * stroke. shared/page/notes.js has the part you type.
 */
internal object Note {
  /** What each one's name ends in. */
  const val END: String = ".notes.pdf"
  private const val PAGES = 40

  // Letter size, in points
  private const val WIDE = 612
  private const val HIGH = 792

  /** No empty pages are as long as this, in bytes. */
  private const val LONGEST = 20_000
  private val PLACE = Regex("""[^/]+/product/notes/(lec|lab)/[0-9.]{10}/[^/]+\.notes\.pdf""")
  private val HEAD = Regex("""\(((?:[^\\()]|\\.)*)\) Tj ET""")
  private val known = ConcurrentHashMap<String, Boolean>()

  /** Says whether it's the place of one. */
  @JvmStatic fun isNote(path: String?): Boolean = path?.matches(PLACE) == true

  /** Gives the course and the class it's of, for the typed part: "kite.101|lec/2027-01-19". */
  @JvmStatic
  fun of(path: String): String {
    val parts = path.split('/')
    return "${parts[0]}|${parts[3]}/${parts[4].replace(oldChar = '.', newChar = '-')}"
  }

  /** Says what to call one, in a question about it. */
  @JvmStatic fun word(path: String?): String = if (isNote(path)) "notes page" else "wksht"

  /**
   * Opens a class's notes.
   *
   * If there are none yet, the pages are made outside the synced folder, and go to their place with
   * the first save.
   */
  @JvmStatic
  fun open(activity: Activity, path: String, head: String) {
    if (!isNote(path) || !Store.ready(activity)) {
      Opener.say(activity, "This device has to sync once before it can keep notes.")
      return
    }
    if (!WkshtActivity.can()) {
      Opener.old(activity)
      return
    }
    val intent = Intent(activity, WkshtActivity::class.java).putExtra("path", path)
    if (Store.file(activity, path) == null) {
      try {
        val file = File(activity.cacheDir, "notes/${path.substringAfterLast('/')}")
        file.parentFile?.mkdirs()
        file.writeBytes(blank(head))
        intent.putExtra("fresh", file.path)
      } catch (e: IOException) {
        Opener.say(activity, "The page couldn't be made: ${e.message.orEmpty()}")
        return
      }
    }
    activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION))
  }

  /**
   * Makes pages with a line of text at the top and a thin line under it, and nothing else.
   *
   * They share what's drawn on them, so the file is small.
   */
  @JvmStatic
  fun blank(head: String): ByteArray {
    val said =
      head.replace(Regex("""[^\x20-\x7e]"""), " ").replace(Regex("""([\\()])"""), """\\$1""")
    val words = "BT /F 13 Tf 0.31 0.32 0.29 rg 40 ${HIGH - 40} Td ($said) Tj ET"
    val line = "0.79 0.77 0.71 RG 0.8 w 40 ${HIGH - 50} m ${WIDE - 40} ${HIGH - 50} l S"
    val draw = "$words $line"
    val kids = (0 until PAGES).joinToString(" ") { "${it + 5} 0 R" }
    val size = "/MediaBox[0 0 $WIDE $HIGH]"
    val font = "/Resources<</Font<</F 3 0 R>>>>"
    val parts =
      listOf(
        "<</Type/Catalog/Pages 2 0 R>>",
        "<</Type/Pages/Count $PAGES/Kids[$kids]$size$font>>",
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
        "<</Length ${draw.length}>>stream\n$draw\nendstream",
      ) + List(PAGES) { "<</Type/Page/Parent 2 0 R/Contents 4 0 R>>" }
    val out = ByteArrayOutputStream()
    val put = { text: String -> out.write(text.toByteArray(Charsets.ISO_8859_1)) }
    put("%PDF-1.7\n")
    val places = StringBuilder("0000000000 65535 f \n")
    parts.forEachIndexed { n, part ->
      places.append("%010d 00000 n \n".format(Locale.ROOT, out.size()))
      put(lines("${n + 1} 0 obj", part, "endobj"))
    }
    val start = out.size()
    val count = parts.size + 1
    put("${lines("xref", "0 $count")}$places")
    put(lines("trailer", "<</Size $count/Root 1 0 R>>", "startxref", "$start", "%%EOF"))
    return out.toByteArray()
  }

  private fun lines(vararg words: String) = words.joinToString(separator = "") { "$it\n" }

  /**
   * Says whether nothing was ever written on them.
   *
   * Then they're the pages with their own first line, and not one letter more. The computer goes by
   * the same (windows/pages.js).
   */
  @JvmStatic
  @Throws(IOException::class)
  fun empty(file: File): Boolean {
    if (file.length() > LONGEST) return false
    val bytes = file.readBytes()
    val (head) = HEAD.find(bytes.toString(Charsets.ISO_8859_1))?.destructured ?: return false
    return blank(head.replace(Regex("""\\(.)"""), "$1")).contentEquals(bytes)
  }

  // ---- for the page (android/page/tablet.js)

  /** Gives the written ones of a course: each file's place, from the course's folder. */
  @JvmStatic
  fun written(context: Context, folder: String): String {
    val top = Store.root(context)?.let { File(it, "$folder/product/notes") }
    val all = JSONArray()
    for (side in inside(top)) {
      for (day in inside(side)) {
        inside(day)
          .filter { it.name.endsWith(END) && isWritten(it) }
          .forEach { all.put("product/notes/${side.name}/${day.name}/${it.name}") }
      }
    }
    return all.toString()
  }

  // The computer makes the pages of every class ahead of time, so that one is there says nothing
  private fun isWritten(file: File): Boolean =
    known.computeIfAbsent("${file.path}|${file.lastModified()}|${file.length()}") {
      try {
        !empty(file)
      } catch (_: IOException) {
        true
      }
    }

  private fun inside(folder: File?): List<File> = folder?.listFiles().orEmpty().sorted()
}

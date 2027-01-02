package study.pane.app

import android.util.Log
import java.io.File
import java.io.IOException
import kotlin.math.max
import org.json.JSONException
import org.json.JSONObject

/**
 * What you made that couldn't be written in its place yet: a typed note, an answer to a flashcard,
 * a checkmark, a day on the calendar, or a color.
 *
 * Android can end the app before it can be. So it waits in this folder, which is the app's own and
 * no cache, until the page that's asked next has put it in its place (apps/android/page/kept.ts).
 * That's also who knows how, when the file there changed meanwhile.
 *
 * Each thing that waits has a file of its own, which says what it is and where it belongs:
 * `{"kind": "notes", "of": "kite.101", "what": ...}`. Its name is when it began to wait. It's
 * written beside it first, and the disk has all of it, and its name, before it counts as kept. What
 * the disk doesn't take waits in the app alone, and is tried again each time.
 */
internal class Waits(private val folder: File, private val disk: Disk) {
  /** Waits until the disk really has something. */
  interface Disk {
    /** All of a file that was just written. */
    fun settle(file: File)

    /** The names of a folder's files, once one of them changed. */
    fun settleNames(folder: File)
  }

  /** Something that waits. isKept: whether the disk has it as it is now. */
  private data class One(val file: File, val what: String, val isKept: Boolean)

  private data class Of(val kind: String, val of: String)

  private val all: MutableMap<Of, One> by lazy(LazyThreadSafetyMode.NONE, ::read)

  /**
   * When the newest one began. Every name is later than all the others, whatever the clock says.
   */
  private var newest = 0L

  /** What was written, and that the disk didn't let go of yet. */
  private val left = mutableSetOf<File>()

  /** Whether the disk has the name of the folder itself. */
  private var isThere = false

  /** Gives what of a kind waits, oldest first, by what it's of: as JSON, or nothing. */
  @Synchronized
  fun held(kind: String): String {
    letGo()
    val its = all.filterKeys { it.kind == kind }
    if (its.isEmpty()) return ""
    return JSONObject(its.entries.associate { (key, one) -> key.of to one.what }).toString()
  }

  /**
   * Has this wait, in place of all that waited of the kind. With nothing, nothing of it does. Says
   * whether anything in it is new.
   */
  @Synchronized
  fun hold(kind: String, changes: String): Boolean {
    var isNew = false
    val now = if (changes.isEmpty()) JSONObject() else JSONObject(changes)
    for (key in all.keys.filter { it.kind == kind && !now.has(it.of) }) {
      all.remove(key)?.let { left += it.file }
    }
    letGo()
    for (of in now.keys()) {
      val key = Of(kind, of)
      val what = now.getString(of)
      val one = all[key]
      if (one?.what == what) continue
      // a page couldn't use it. `of` says which it was, and nothing of what's in it
      if (kind == DAMAGED) aside("what waited and is damaged: $of")
      all[key] = One(one?.file ?: next(), what, isKept = false)
      isNew = true
    }
    // What's taken from a wksht's screen is in the progress that waits. So that's kept first: with
    // only this on the disk, it would count as written, and be gone
    val (taken, rest) = all.filterValues { !it.isKept }.entries.partition { it.key.kind == TAKEN }
    for ((key, one) in rest) keep(key, one)
    if (all.all { (key, one) -> key.kind != PROGRESS || one.isKept }) {
      for ((key, one) in taken) keep(key, one)
    }
    return isNew
  }

  private fun next(): File {
    newest = max(System.currentTimeMillis(), newest + 1)
    return File(folder, "$newest$END")
  }

  private fun keep(key: Of, one: One) {
    val part = File(folder, one.file.name + TMP)
    val its = JSONObject().put("kind", key.kind).put("of", key.of).put("what", one.what)
    try {
      if (!folder.isDirectory && !folder.mkdirs()) throw IOException("can't make $folder")
      if (!isThere) folder.parentFile?.let(disk::settleNames)
      isThere = true
      part.writeText(its.toString())
      disk.settle(part)
      Store.put(from = part, to = one.file)
      disk.settleNames(folder)
      all[key] = one.copy(isKept = true)
    } catch (e: IOException) {
      Log.w("pane", "what waits is only in the app", e)
      part.delete()
    }
  }

  /**
   * Deletes what's in its place by now. After a start it would be put there again, and an older
   * note could go over a newer one. So what the disk doesn't let go of is tried each time a page
   * asks, which is also before it writes anything newer.
   */
  private fun letGo() {
    if (left.isEmpty()) return
    try {
      val gone = left.filter { it.delete() || !it.exists() }
      if (gone.isEmpty()) throw IOException("${left.size} can't be deleted")
      disk.settleNames(folder)
      left -= gone.toSet()
    } catch (e: IOException) {
      Log.w("pane", "what was written may come again", e)
    }
  }

  /**
   * Reads what waited when the app ended, oldest first.
   *
   * One that was still being written goes: what it was to take the place of is whole. One that
   * can't be read stays where it is, and holds up none of the others. It can be the progress with
   * what was taken from a wksht's screen in it. So then nothing counts as taken: it's taken again,
   * with when it was marked.
   */
  private fun read(): MutableMap<Of, One> {
    val out = linkedMapOf<Of, One>()
    var isAllRead = true
    val files = folder.listFiles().orEmpty()
    files.filter { it.name.endsWith(END + TMP) }.forEach(File::delete)
    val named = files.mapNotNull { file ->
      NAME.matchEntire(file.name)?.let { it.groupValues[1].toLong() to file }
    }
    for ((since, file) in named.sortedBy { it.first }) {
      newest = since
      try {
        val its = JSONObject(Store.text(file))
        val key = Of(kind = its.getString("kind"), of = its.getString("of"))
        out[key] = One(file = file, what = its.getString("what"), isKept = true)
      } catch (e: IOException) {
        isAllRead = false
        Log.e("pane", "what waits in ${file.name} can't be read", e)
        aside("${file.name} of what waits: it can't be read")
      } catch (e: JSONException) {
        isAllRead = false
        Log.e("pane", "what waits in ${file.name} can't be read", e)
        aside("${file.name} of what waits: it can't be read")
      }
    }
    if (!isAllRead) {
      for (key in out.keys.filter { it.kind == TAKEN }) out.remove(key)?.let { left += it.file }
    }
    return out
  }

  private fun aside(what: String) {
    DeviceLog.say(kind = "set aside", words = what)
  }

  private companion object {
    const val END = ".json"
    const val TMP = ".tmp"
    val NAME = Regex("""(\d{1,18})\.json""")

    // what the pages call them (apps/android/page/tablet.ts)
    const val PROGRESS = "progress"
    const val TAKEN = "taken"
    const val DAMAGED = "damaged"
  }
}

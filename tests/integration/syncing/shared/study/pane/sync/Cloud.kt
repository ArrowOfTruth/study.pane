package study.pane.sync

import java.util.Base64
import java.util.concurrent.ConcurrentHashMap

/**
 * OneDrive, in memory, for all the devices at once.
 *
 * Like the real one it gives every version its own tag, and refuses a file that's meant to replace
 * another version than the one it has.
 */
internal class Cloud {
  /** A file as it is at one moment, or a folder, which has no content. */
  class Entry(val id: String, val path: String, val content: ByteArray?, val tag: String) {
    /** Its name. */
    val name: String = path.substringAfterLast('/')

    /** When it was made. */
    val time: Long = System.currentTimeMillis()

    /** The folder it's in, or nothing for the first one. */
    val folder: String = path.substringBeforeLast(delimiter = '/', missingDelimiterValue = "")

    /** Its content as text. */
    val text: String?
      get() = content?.toString(Charsets.ISO_8859_1)
  }

  /** It says no: it isn't there. */
  class Gone : Exception(null, null, false, false)

  /** It says no: it changed meanwhile. */
  class Changed : Exception(null, null, false, false)

  /** Android ends the app, in the middle of anything. */
  class Ended : Error(null, null, false, false)

  /** Told who asks what, before the question arrives and after it's answered. */
  @Volatile var meanwhile: (who: String, what: String, isAfter: Boolean) -> Unit = { _, _, _ -> }

  /**
   * Told each call of the app that changes something, before it and after it (Stepped).
   *
   * Only for devices that are made for it.
   */
  @Volatile var stepped: (who: String, call: String, isAfter: Boolean) -> Unit = { _, _, _ -> }

  /** Told that a newer copy took the place of a device's open wksht, now open with this in it. */
  @Volatile var took: (who: String, text: String) -> Unit = { _, _ -> }

  /** Every stroke that was ever here. */
  val ever: MutableSet<String> = ConcurrentHashMap.newKeySet()

  private val dead = ConcurrentHashMap.newKeySet<String>()

  /** Everything, by its path. */
  private val all = sortedMapOf<String, Entry>()

  /** The ids that changed, in order. */
  private val log = mutableListOf<String>()
  private var count = 0

  init {
    folder(TOP.removeSuffix("/"))
  }

  /** Says whether the app was ended on a device. */
  fun isDead(who: String): Boolean = who in dead

  /** Ends the app there. */
  fun end(who: String): Nothing {
    dead += who
    throw Ended()
  }

  /** Starts it again. */
  fun start(who: String) {
    dead -= who
  }

  private fun full(path: String) = "$TOP$path"

  private fun place(path: String) = path.removePrefix(TOP)

  private fun next(kind: Char) = "$kind${++count}"

  private fun folder(path: String) {
    if (path.isEmpty() || path in all) return
    val new = Entry(id = next('d'), path = path, content = null, tag = next('t'))
    folder(new.folder)
    keep(new)
  }

  private fun keep(entry: Entry): Entry {
    all[entry.path] = entry
    ever += strokes(entry.text)
    changed(entry)
    return entry
  }

  private fun changed(entry: Entry) {
    log += entry.id
    all[entry.folder]?.let { log += it.id }
  }

  /** Gives what's in a folder. */
  @Synchronized
  fun list(id: String): List<Entry> {
    val folder = item(id).path
    return all.values.filter { it.folder == folder }
  }

  /** Gives one by its id. */
  @Synchronized fun item(id: String): Entry = all.values.find { it.id == id } ?: throw Gone()

  /** Gives one by its path. */
  @Synchronized fun at(path: String): Entry = all[path] ?: throw Gone()

  /** Finds the pane's own list for the app, which it finds the courses' folder by. */
  fun named(name: String): List<String> = listOf("${TOP}study.pane/cloud.sync/tablet/$name")

  /** Gives the mark of now, and the ids that changed since another one. */
  @Synchronized
  fun since(mark: String, changed: MutableSet<String>): String {
    if (mark.isNotEmpty()) changed += log.drop(mark.toInt())
    return "${log.size}"
  }

  /** Takes a new file. */
  @Synchronized
  fun add(path: String, content: ByteArray): Entry {
    if (path in all) throw Changed()
    val new = Entry(id = next('f'), path = path, content = content, tag = next('t'))
    folder(new.folder)
    return keep(new)
  }

  /** Takes a newer version of one, if the one there is still the one it had. */
  @Synchronized
  fun replace(id: String, tag: String, content: ByteArray): Entry {
    val old = item(id)
    if (old.tag != tag) throw Changed()
    return keep(Entry(id = id, path = old.path, content = content, tag = next('t')))
  }

  /** Gives its place in the courses' folder. */
  @Synchronized
  fun path(id: String): String = place(all.values.find { it.id == id }?.path.orEmpty())

  // ---- the computer: whatever it saves in its own folder is there at once

  /** Has the computer save a file. */
  @Synchronized
  fun put(path: String, text: String) {
    val old = all[full(path)]
    val content = text.toByteArray(Charsets.ISO_8859_1)
    val new =
      if (old == null) {
        add(full(path), content)
      } else {
        replace(id = old.id, tag = old.tag, content = content)
      }
    expect(new.path == full(path)) { "$path went to ${new.path}" }
  }

  /** Has the computer take one away. */
  @Synchronized
  fun remove(path: String) {
    all.remove(full(path))?.let(::changed)
  }

  /** Gives a file's text. */
  @Synchronized fun text(path: String): String? = all[full(path)]?.text

  /** Gives every file, and what's in it. */
  @Synchronized
  fun files(): Map<String, String> = buildMap {
    for (entry in all.values) entry.text?.let { put(key = place(entry.path), value = it) }
  }

  companion object {
    /** The courses' folder there. */
    const val TOP: String = "My files/courses/"

    private const val BYTES = 20
    private const val BITS = 8

    /** A class's notes with nothing on them: the app's own (Basics). */
    @Volatile var pages: String = ""

    /**
     * Gives OneDrive's check value, worked out the plain way: bit by bit, as Microsoft has it.
     *
     * The app's own is quicker, and has to give the same.
     */
    fun hash(content: ByteArray): String {
      val out = ByteArray(BYTES)
      for (i in content.indices) {
        for (bit in 0 until BITS) {
          if (content[i].toInt() shr bit and 1 != 0) {
            val at = ((i * 11L + bit) % (BYTES * BITS)).toInt()
            out[at / BITS] = (out[at / BITS].toInt() xor (1 shl at % BITS)).toByte()
          }
        }
      }
      for (i in 0 until BITS) {
        val at = BYTES - BITS + i
        out[at] = (out[at].toLong() xor (content.size.toLong() shr BITS * i)).toByte()
      }
      return Base64.getEncoder().encodeToString(out)
    }
  }
}

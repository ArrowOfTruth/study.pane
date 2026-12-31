package study.pane.app

import android.content.Context
import androidx.annotation.WorkerThread
import java.io.File
import java.io.IOException
import org.json.JSONException
import org.json.JSONObject

/**
 * What's kept from one sync to the next, and what a file there and here was.
 *
 * Losing it loses nothing: a file that's the same on both sides is simply known again. For each
 * file it has b (the check value both sides had), and h, s, and t (the file's own here, with the
 * size and time it's for).
 */
internal class Known(context: Context) {
  private val place = File(context.filesDir, "onedrive.json")

  /** Held while it's written, so that the newest is the last one there. */
  private val writing = Any()
  private val state =
    try {
      JSONObject(Store.text(place))
    } catch (_: IOException) {
      JSONObject()
    } catch (_: JSONException) {
      JSONObject()
    }
  private val files = state.optJSONObject(FILES) ?: JSONObject().also { state.put(FILES, it) }

  /** What was in each folder there, as {"<path>": {id, in: [...]}}. */
  var folders: JSONObject = state.optJSONObject(FOLDERS) ?: JSONObject()
    private set

  /** OneDrive's mark of when it was last looked at. */
  val mark: String = state.optString(MARK)

  /** When every folder was last read, changed or not. */
  @get:Synchronized
  @set:Synchronized
  var full: Long
    get() = state.optLong(FULL)
    set(value) {
      state.put(FULL, value)
    }

  /** Hears what's in every folder there, as of this mark. */
  @Synchronized
  fun saw(folders: JSONObject, mark: String) {
    this.folders = folders
    state.put(FOLDERS, folders).put(MARK, mark)
  }

  /** Has the folder of a file read again the next time. */
  fun reread(path: String) {
    synchronized(this) { folders.remove(path.substringBeforeLast('/')) }
    write()
  }

  /**
   * Writes it down.
   *
   * Never with this one's own lock held: the main thread takes that when a newer one comes for the
   * open wksht, and would wait for the disk.
   */
  @WorkerThread
  fun write() {
    synchronized(writing) {
      val text = synchronized(this) { state.toString() }
      whole(place, text)
    }
  }

  private fun entry(path: String): JSONObject =
    files.optJSONObject(path) ?: JSONObject().also { files.put(path, it) }

  /** Gives the check value both sides had the last time they were the same. */
  @Synchronized
  fun base(path: String): String? =
    files.optJSONObject(path)?.takeIf { it.has("b") }?.optString("b")

  /** Hears that both sides have the same. */
  @Synchronized
  fun base(path: String, hash: String) {
    entry(path).put("b", hash)
  }

  /**
   * Says whether OneDrive's can't be read either, such as a .pdf that isn't one.
   *
   * There's no good one to keep then, so nothing is asked about it.
   */
  @Synchronized fun isOdd(path: String): Boolean = files.optJSONObject(path)?.has(ODD) == true

  /** Hears whether it can be read, for a file that just came or went. */
  @Synchronized
  fun odd(path: String, damage: String?) {
    if (damage == Damage.UNREAD) {
      entry(path).put(ODD, true)
    } else {
      files.optJSONObject(path)?.remove(ODD)
    }
  }

  /** Hears that a file just came. It's what OneDrive has: no need to read it all again. */
  @Synchronized
  fun came(path: String, file: File, hash: String) {
    base(path, hash)
    seen(path = path, hash = hash, size = file.length(), time = file.lastModified())
  }

  @Synchronized
  private fun seen(path: String, hash: String, size: Long, time: Long) {
    entry(path).put("h", hash).put("s", size).put("t", time)
  }

  @Synchronized
  private fun seen(path: String, size: Long, time: Long): String? =
    files
      .optJSONObject(path)
      ?.takeIf { it.has("h") && it.optLong("s") == size && it.optLong("t") == time }
      ?.optString("h")

  /** Gives a file's check value, worked out again only when its size or time changed. */
  fun hash(path: String, file: File): String {
    val size = file.length()
    val time = file.lastModified()
    return seen(path, size, time)
      ?: Hash.of(file).also { seen(path = path, hash = it, size = size, time = time) }
  }

  /** Forgets a file. */
  @Synchronized
  fun forget(path: String) {
    files.remove(path)
  }

  companion object {
    private const val FILES = "files"
    private const val FOLDERS = "folders"
    private const val MARK = "mark"
    private const val FULL = "full"
    private const val ODD = "odd"

    /** Writes a file beside its place first, and then moves it there whole. */
    @WorkerThread
    fun whole(file: File, text: String) {
      val part = File("${file.path}.tmp")
      part.writeText(text)
      Store.settle(part)
      Store.put(from = part, to = file)
    }
  }
}

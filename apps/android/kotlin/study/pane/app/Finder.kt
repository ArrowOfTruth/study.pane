package study.pane.app

import android.content.Context
import java.io.IOException
import java.util.concurrent.ExecutorService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Finds every file there is to have in OneDrive, by its place in the courses' folder.
 *
 * OneDrive says which folders something changed in since the last time, and only those are read
 * again.
 */
internal class Finder(
  private val context: Context,
  private val known: Known,
  private val pool: ExecutorService,
) {
  /** A folder, by its place and its id. */
  private data class Folder(val at: String, val id: String)

  /** The ids of what changed. */
  private val changed = mutableSetOf<String>()

  /** Finds them. Every: every folder is read, changed or not. */
  fun find(every: Boolean): Map<String, Drive.Item> {
    val next = if (every || known.mark.isEmpty() || !known.folders.has("")) null else since()
    val old = if (next == null) JSONObject() else known.folders
    // before looking, so what changes meanwhile is seen the next time
    val mark = next ?: Patience.patient { Drive.since(context, "", mutableSetOf()) }
    val seen = JSONObject()
    val all = sortedMapOf<String, Drive.Item>()
    var look = listOf(Folder(at = "", id = old.optJSONObject("")?.getString(ID) ?: top()))
    while (look.isNotEmpty()) {
      val found = Patience.each(pool, look.map { folder -> { read(folder, old) } })
      look =
        look.zip(found).flatMap { (folder, inside) ->
          seen.put(folder.at, JSONObject().put(ID, folder.id).put(IN, inside))
          inside.objects().map(Drive.Item::of).mapNotNull { take(it, folder.at, all) }
        }
    }
    known.saw(seen, mark)
    return all
  }

  /** Finds what changed since the last time, or nothing when OneDrive can't say. */
  private fun since(): String? =
    try {
      Patience.patient { Drive.since(context, known.mark, changed) }
    } catch (_: Drive.Over) {
      null
    }

  /** Takes a file, or gives a folder to go into. */
  private fun take(its: Drive.Item, at: String, all: MutableMap<String, Drive.Item>): Folder? {
    val name = its.name
    if (name.isEmpty() || name == "." || name == ".." || '/' in name) {
      throw IOException(
        "OneDrive has a file with a name this device can't use, so nothing was changed.",
      )
    }
    val path = Rules.inside(at, name)
    if (its.isFile && Rules.kind(path) != null) all[path] = its
    return if (its.isFolder && Rules.into(at, name)) Folder(at = path, id = its.id) else null
  }

  /** Gives what's in a folder: as it was the last time, if nothing in it changed. */
  private fun read(folder: Folder, old: JSONObject): JSONArray {
    val had = old.optJSONObject(folder.at)
    val inside = had?.optJSONArray(IN)
    val isSame =
      had?.optString(ID) == folder.id &&
        folder.id !in changed &&
        inside.objects().none { it.optString(ID) in changed }
    if (inside != null && isSame) return inside
    try {
      return Patience.patient { Drive.list(context, folder.id) }
    } catch (e: Drive.Missing) {
      val what = "A folder in your OneDrive went away meanwhile, so nothing was changed"
      throw IOException("$what: ${folder.at}", e)
    }
  }

  private fun top(): String =
    try {
      Patience.patient { Drive.at(context, Sync.place(context)) }.id
    } catch (e: Drive.Missing) {
      val what =
        "There's no folder ${Sync.where(context)} in your OneDrive, so nothing was changed."
      throw IOException("$what If you moved it, type its new place in Settings.", e)
    }

  private companion object {
    const val ID = "id"
    const val IN = "in"
  }
}

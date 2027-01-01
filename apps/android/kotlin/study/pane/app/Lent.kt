package study.pane.app

import android.content.Context
import android.net.ConnectivityManager
import java.io.File
import java.io.IOException
import org.json.JSONException
import org.json.JSONObject

/** What isn't here, but can be had: the books, the vids, and OneDrive's version of a wksht. */
internal object Lent {
  private const val ID = "id"
  private const val NAME = "name"
  private const val SIZE = "size"
  private const val HASH = "hash"

  private fun far(context: Context) = File(context.filesDir, "onedrive.far.json")

  private fun entry(item: Drive.Item): JSONObject =
    JSONObject().put(ID, item.id).put(NAME, item.name).put(SIZE, item.size).put(HASH, item.hash)

  /** Hears what's in OneDrive, by its place. */
  fun tell(context: Context, there: Map<String, Drive.Item>) {
    val all = JSONObject()
    for ((path, item) in there) if (Rules.kind(path) != "") all.put(path, entry(item))
    Known.whole(far(context), all.toString())
  }

  private fun all(context: Context): JSONObject? =
    try {
      JSONObject(Store.text(far(context)))
    } catch (_: IOException) {
      null // no sync yet
    } catch (_: JSONException) {
      null
    }

  /** Gives their places, for the main screen's page. */
  fun far(context: Context, on: Boolean): String {
    val names = if (on) all(context)?.names() else null
    return names?.toString() ?: "[]"
  }

  /** Gives one of them, or nothing: id, name, size, and hash. */
  fun seen(context: Context, path: String): JSONObject? = all(context)?.optJSONObject(path)

  private fun isMetered(context: Context) =
    context.getSystemService(ConnectivityManager::class.java).isActiveNetworkMetered

  /**
   * Fetches one to open it now.
   *
   * It's kept where Android clears up when it needs the room. Never on the main thread.
   */
  fun lend(context: Context, path: String): File {
    val its = seen(context, path) ?: throw IOException("That file isn't on this device yet.")
    // a book's chapter that you open comes over whatever you chose to sync over
    return lend(context, its, large = Rules.kind(path) == Rules.VIDS)
  }

  /**
   * Fetches OneDrive's version of a wksht that changed in both places, to look at.
   *
   * It's only the one you're asked about, by its check value. Never on the main thread.
   */
  fun theirs(context: Context, path: String, hash: String): File {
    if (!Net.may(context, large = false) && isMetered(context)) {
      throw IOException(
        "OneDrive's version isn't on this device, and it can't come over this connection. " +
          "You can compare them on Wi-Fi.",
      )
    }
    val item =
      try {
        Drive.at(context, "${Sync.where(context)}/$path")
      } catch (_: Drive.Missing) {
        null
      }
    if (item == null || item.hash != hash) {
      Sync.kick(context, all = false)
      throw IOException("It changed in OneDrive again. You're asked again in a moment.")
    }
    return lend(context, entry(item), large = false)
  }

  private fun lend(context: Context, its: JSONObject, large: Boolean): File {
    val hash = its.optString(HASH)
    val folder = hash.replace(Regex("[^A-Za-z0-9]"), "_")
    val to = File(context.cacheDir, "lent/$folder/${its.optString(NAME)}")
    if (Drive.signedIn(context) && to.isFile) return to
    val wrong =
      when {
        !Drive.signedIn(context) -> "Sign in to OneDrive first, in Settings."
        isMetered(context) && !Net.may(context, large) ->
          "That file isn't on this device, and this connection may charge for data. " +
            "It opens on Wi-Fi."
        else -> null
      }
    if (wrong != null) throw IOException(wrong)
    to.makeFolder()
    val part = File.createTempFile("lent", ".part", context.cacheDir)
    try {
      Drive.download(context = context, id = its.optString(ID), to = part, large = large) { false }
      if (part.length() != its.optLong(SIZE) || Hash.of(part) != hash) {
        Sync.kick(context, all = false)
        throw IOException(
          "That file changed in OneDrive, or came through damaged. Try again in a moment.",
        )
      }
      Store.settle(part) // or an empty one would be opened from then on
      Store.put(part, to)
      return to
    } finally {
      part.delete()
    }
  }
}

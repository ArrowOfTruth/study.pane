package study.pane.app

import android.content.Context
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject
import study.pane.sync.Cloud

/**
 * Stands in for the app's own Drive: the same questions, answered by the Cloud in memory.
 *
 * The real one is tested on the virtual tablet (syncs, troubles).
 */
@Suppress("UnusedParameter") // it has to be asked just as the real one is
internal object Drive {
  private const val FOLDER = "folder"

  /** OneDrive. */
  lateinit var cloud: Cloud

  /** Which device this is. */
  lateinit var me: String

  private val out = ThreadLocal<Boolean>()

  /**
   * Whether it's signed out for a moment, so no sync starts by itself.
   *
   * Each thread has its own. A sync downloads on a few at once, and you can write on the file that
   * one of them is at: that mustn't end this for another, where you answer or mark something done.
   */
  var isOut: Boolean
    get() = out.get() == true
    set(on) = out.set(on)

  /** It didn't work, and trying again won't help. */
  class Trouble(message: String) : IOException(message) {
    /** How long to wait. */
    val wait: Int
      get() = -1
  }

  /** It isn't there. */
  class Missing : IOException("missing")

  /** It changed meanwhile. */
  class Changed : IOException("changed")

  /** It can't say what changed. */
  class Over : IOException("over")

  /** A file or folder there. */
  data class Item(
    val name: String,
    val id: String,
    val hash: String,
    val tag: String,
    val isFolder: Boolean,
    val isFile: Boolean,
    val size: Long,
    val time: Long,
  ) {
    companion object {
      /** Reads one. */
      fun of(its: JSONObject): Item =
        Item(
          name = its.optString("name"),
          id = its.optString("id"),
          hash = its.optString("hash"),
          tag = its.optString("tag"),
          isFolder = its.has(FOLDER),
          isFile = !its.has(FOLDER),
          size = its.optLong("size"),
          time = its.optLong("time"),
        )
    }
  }

  /** Says whether it's signed in. */
  fun signedIn(context: Context): Boolean = !isOut

  /** Asks, with whatever may go wrong before the question arrives, and before the answer does. */
  private fun <T> ask(what: String, question: () -> T): T {
    cloud.meanwhile(me, what, false)
    val answer =
      try {
        question()
      } catch (_: Cloud.Changed) {
        throw Changed()
      } catch (_: Cloud.Gone) {
        throw Missing()
      }
    cloud.meanwhile(me, what, true)
    return answer
  }

  private fun json(its: Cloud.Entry): JSONObject {
    val all =
      JSONObject()
        .put(name = "id", value = its.id)
        .put(name = "name", value = its.name)
        .put(name = "tag", value = its.tag)
    val content = its.content
    if (content == null) {
      all.put(FOLDER, true)
    } else {
      all
        .put(name = "size", value = content.size.toLong())
        .put(name = "hash", value = Cloud.hash(content))
    }
    return all.put("time", its.time)
  }

  /** Lists a folder. */
  fun list(context: Context, id: String): JSONArray =
    ask("list") { JSONArray().also { all -> cloud.list(id).map(::json).forEach(all::put) } }

  /** Gives one by its id. */
  fun item(context: Context, id: String): Item = ask("item") { Item.of(json(cloud.item(id))) }

  /** Gives one by its place. */
  fun at(context: Context, path: String): Item = ask("at") { Item.of(json(cloud.at(path))) }

  /** Gives the places of every file with this name. */
  fun named(context: Context, name: String): List<String> = ask("named") { cloud.named(name) }

  /** Gives the mark of now, and what changed since another one. */
  fun since(context: Context, mark: String, changed: MutableSet<String>): String =
    ask("since") { cloud.since(mark, changed) }

  /** Fetches a file. */
  fun download(context: Context, id: String, to: File, large: Boolean, stop: () -> Boolean) {
    ask("download ${cloud.path(id)}") {
      to.writeBytes(cloud.item(id).content ?: throw Cloud.Gone())
    }
  }

  /** Takes one up. */
  fun upload(
    context: Context,
    path: String,
    was: Item?,
    from: File,
    stop: () -> Boolean,
  ): Item {
    val content = from.readBytes()
    return ask("upload ${path.removePrefix(Cloud.TOP)}") {
      val new =
        if (was == null) {
          cloud.add(path, content)
        } else {
          cloud.replace(id = was.id, tag = was.tag, content = content)
        }
      Item.of(json(new))
    }
  }
}

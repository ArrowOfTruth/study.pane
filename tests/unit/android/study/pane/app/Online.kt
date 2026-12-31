package study.pane.app

import android.net.Uri
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONArray
import org.json.JSONObject
import study.pane.app.Answers.Companion.say

/** A OneDrive with a few files in it, for one whole sync ([Answers.sync]). */
internal class Online(private val its: Answers) {
  /** What's in each file, by its place in the courses' folder. */
  val files: MutableMap<String, String> = ConcurrentHashMap()

  /** Folders that are there also with nothing in them. */
  val folders: MutableSet<String> = ConcurrentHashMap.newKeySet()

  /** What it answers in place of what it should, for a question with these words in it. */
  val odd: MutableMap<String, Answer> = ConcurrentHashMap()

  /** What it says about a file in place of the truth. */
  val lies: MutableMap<String, JSONObject.() -> Unit> = ConcurrentHashMap()

  init {
    its.always = ::answer
    Sync.where(its.context, HERE)
  }

  private fun folders() =
    (files.keys + folders.map { "$it/" }).flatMapTo(sortedSetOf("")) { path ->
      path.indices.filter { path[it] == '/' }.map(path::take)
    }

  private fun answer(asked: String): Answer? {
    odd.entries
      .firstOrNull { it.key in asked }
      ?.let {
        return it.value
      }
    val at = asked.split(' ')[1].substringBefore('?')
    val id = Uri.decode(at.substringAfter("/items/").substringBefore('/').substringBefore(':'))
    val path = id.removePrefix(ID)
    val top = "/root:/$HERE"
    return when {
      "/root/delta" in at ->
        say(200, """{"value": [], "@odata.deltaLink": "${its.at}/me/drive/root/delta?a"}""")
      at.startsWith("/up/") -> took(Uri.decode(at.removePrefix("/up/")))
      at.startsWith("/get/") ->
        files[Uri.decode(at.removePrefix("/get/"))]?.let { say(200, it) } ?: say(404)
      top in at -> {
        val its = Uri.decode(at.substringAfter(top)).removePrefix("/")
        if (its in folders()) say(200, folder(its).toString()) else say(404)
      }
      at.endsWith("/children") -> say(200, JSONObject().put("value", inside(path)).toString())
      at.endsWith("/content") && asked.startsWith("PUT ") -> took(to(at, path))
      at.endsWith("/content") -> say(302, "", "Location" to "${its.at}/get/${Uri.encode(path)}")
      at.endsWith("/createUploadSession") ->
        say(200, """{"uploadUrl": "${its.at}/up/${Uri.encode(to(at, path))}"}""")
      path in files -> say(200, file(path).toString())
      else -> null
    }
  }

  /** Where something goes up to: a file that's there, or a new one in a folder. */
  private fun to(at: String, path: String): String {
    val name = at.substringAfter(delimiter = ":/", missingDelimiterValue = "").substringBefore(':')
    return if (name.isEmpty()) path else Rules.inside(at = path, name = Uri.decode(name))
  }

  /** What went up is what's on the device. */
  private fun took(path: String): Answer {
    files[path] = File(Store.here(its.context), path).readText()
    return say(200, file(path).toString())
  }

  private fun inside(path: String): JSONArray {
    val all = JSONArray()
    val isIn = { at: String -> at.isNotEmpty() && at.substringBeforeLast('/', "") == path }
    folders().filter(isIn).forEach { all.put(folder(it)) }
    files.keys.filter(isIn).sorted().forEach { all.put(file(it)) }
    return all
  }

  private fun item(path: String) =
    JSONObject(mapOf("name" to path.substringAfterLast('/'), "id" to ID + path))

  private fun folder(path: String) = item(path).put("folder", JSONObject())

  private fun file(path: String): JSONObject {
    val text = files.getValue(path)
    val hashes = JSONObject().put("quickXorHash", value = hash(text))
    return item(path)
      .put("file", JSONObject().put("hashes", hashes))
      .put("size", value = text.length)
      .put("eTag", value = "${text.hashCode()}")
      .apply { lies[path]?.invoke(this) }
  }

  /** Gives the check value of a file with this in it. */
  fun hash(text: String): String {
    val file = File.createTempFile("hash", null, its.context.cacheDir)
    file.writeText(text)
    return Hash.of(file).also { file.delete() }
  }

  companion object {
    /** Where the courses are in it. */
    const val HERE: String = "courses"
    private const val ID = "at."
  }
}

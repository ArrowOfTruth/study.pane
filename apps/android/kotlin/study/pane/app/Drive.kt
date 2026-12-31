package study.pane.app

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.SocketException
import java.net.UnknownHostException
import java.time.DateTimeException
import java.time.Instant
import kotlin.coroutines.ExperimentalStdlibCoroutineSupportApi
import kotlin.coroutines.debug.StackTraceRecoverable
import kotlin.math.max
import kotlin.math.min
import org.json.JSONArray
import org.json.JSONObject

/**
 * Your OneDrive: reading what's there, and uploading a file.
 *
 * There is nothing here that deletes, moves, or renames. Signing in is in Account. Everything here
 * but the questions about the state waits for the network, so never call it on the main thread.
 */
internal object Drive {
  private const val FILES = "https://graph.microsoft.com/v1.0"
  private const val SELECT = "\$select="
  private const val WHAT = "${SELECT}id,name,size,file,folder,eTag,lastModifiedDateTime"
  private const val NEXT = "@odata.nextLink"
  private const val VALUE = "value"
  private const val PARENT = "parentReference"
  private const val CONFLICT = "@microsoft.graph.conflictBehavior"

  /**
   * How much goes up at once: 10 MB.
   *
   * OneDrive wants every piece but the last to be a multiple of 320 KB, and under 60 MB.
   */
  private const val PIECE = 32 * 327_680L

  /** How many parts of a list of changes are read before looking at everything is quicker. */
  private const val PARTS = 20
  private val SECONDS = Regex("""\d{1,6}""")
  private val GOOD =
    listOf(
      HttpURLConnection.HTTP_OK,
      HttpURLConnection.HTTP_CREATED,
      HttpURLConnection.HTTP_MOVED_TEMP,
    )

  // What it answers with, besides what Java has names for
  /** It asks to wait. */
  const val BUSY: Int = 429
  private const val FULL = 507

  /**
   * Something went wrong, said in plain words.
   *
   * It's how many seconds to wait before trying again: 0 if OneDrive didn't say how many, or -1
   * when trying again won't help.
   */
  @OptIn(ExperimentalStdlibCoroutineSupportApi::class)
  class Trouble(message: String, val wait: Int = -1, cause: Throwable? = null) :
    IOException(message, cause), StackTraceRecoverable<Trouble> {
    override fun copyForStackTraceRecovery(): Trouble =
      Trouble(message = words, wait = wait, cause = this)
  }

  /** The folder isn't there. */
  class Missing : IOException("That folder isn't in your OneDrive.")

  /** The file there isn't the one that was looked at anymore, so nothing was uploaded over it. */
  class Changed : IOException("It changed in OneDrive meanwhile.")

  /** OneDrive can't say what changed since that time: everything has to be looked at. */
  class Over :
    IOException("OneDrive's list of what changed is out of date. It's looked through again soon.")

  /** A file or a folder there, as it is now. */
  data class Item(
    val name: String,
    val id: String,
    /** The check value of what's in the file (Hash), or nothing when it gave none. */
    val hash: String,
    /** Its version, which is another one after any change. */
    val tag: String,
    val isFolder: Boolean,
    val isFile: Boolean,
    val size: Long,
    /** When it was last changed, or 0 when it didn't say. */
    val time: Long,
  ) {
    companion object {
      /** Reads one from what OneDrive says. */
      fun of(its: JSONObject): Item {
        val time =
          try {
            Instant.parse(its.optString("lastModifiedDateTime")).toEpochMilli()
          } catch (_: DateTimeException) {
            0
          }
        val hashes = its.optJSONObject("file")?.optJSONObject("hashes")
        return Item(
          name = its.optString("name"),
          id = its.optString("id"),
          hash = hashes?.optString("quickXorHash").orEmpty(),
          tag = its.optString("eTag"),
          isFolder = its.has("folder"),
          isFile = its.has("file"),
          size = its.optLong("size"),
          time = time,
        )
      }
    }
  }

  /**
   * Until when OneDrive wants to be left alone.
   *
   * It holds for every question, not just the one it was the answer to.
   */
  @Volatile private var hold = 0L

  /**
   * Gives the tests' stand-in for Microsoft and for GitHub, or the real one.
   *
   * It's only ever on the device itself. Only this app can write where it's kept, and nothing in it
   * does.
   */
  fun server(context: Context, real: String): String {
    val saved = context.getSharedPreferences("onedrive", Context.MODE_PRIVATE)
    val test = saved.text("test.server")
    return if (test.matches(Regex("""http://127\.0\.0\.1:\d+"""))) test else real
  }

  private fun files(context: Context) = server(context, FILES)

  private fun item(context: Context, id: String, more: String) =
    "${files(context)}/me/drive/items/${Uri.encode(id)}$more"

  /** Says whether you're signed in. */
  fun signedIn(context: Context): Boolean = Account.signedIn(context)

  /** Says that Microsoft can't be reached. */
  fun offline(cause: Throwable? = null): Trouble =
    Trouble("Microsoft can't be reached. Check that this device is online.", cause = cause)

  // ---- reading

  /** Gives an answer that comes in parts, one after the other. */
  private fun parts(context: Context, first: String): Sequence<JSONObject> =
    generateSequence({ part(context, first) }) { its ->
      its.optString(NEXT).ifEmpty { null }?.let { part(context, it) }
    }

  private fun part(context: Context, address: String): JSONObject {
    if (!address.startsWith("${files(context)}/")) { // the pass goes to Microsoft only
      throw IOException("OneDrive's answer pointed somewhere else, so the app stopped.")
    }
    return ask(context, address).body
  }

  /** Gives what's in a folder, as OneDrive gives it, for Item. */
  fun list(context: Context, id: String): JSONArray {
    val all = JSONArray()
    for (part in parts(context, item(context, id, "/children?$WHAT&\$top=200"))) {
      // or it would look like an empty folder
      val found =
        part.optJSONArray(VALUE)
          ?: throw IOException("OneDrive's answer had no list in it, so nothing was changed.")
      found.objects().forEach(all::put)
    }
    return all
  }

  /** Gives one file or folder as it is now, by its id. */
  fun item(context: Context, id: String): Item =
    Item.of(ask(context, item(context, id, "?$WHAT")).body)

  /** Gives the same by its place from the top of OneDrive. */
  fun at(context: Context, path: String): Item {
    val address = "${files(context)}/me/drive/root:/${Uri.encode(path, "/")}?$WHAT"
    return Item.of(ask(context, address).body)
  }

  /** Gives the places, from the top of OneDrive, of every file with exactly this name. */
  fun named(context: Context, name: String): List<String> {
    val search = "search(q='${Uri.encode(name)}')?${SELECT}id,name,file&\$top=200"
    return parts(context, "${files(context)}/me/drive/root/$search")
      .flatMap { it.optJSONArray(VALUE).objects() }
      .filter { it.optString("name") == name } // it finds words in files too
      .mapNotNull { folder(context, it.optString("id")) }
      .map { "$it/$name" }
      .toList()
  }

  /** Gives the folder an item is in, from the top of OneDrive, or nothing when it's gone since. */
  private fun folder(context: Context, id: String): String? =
    try {
      val its = ask(context, item(context, id, "?${SELECT}id,name,$PARENT")).body
      val path = Uri.decode(its.optJSONObject(PARENT)?.optString("path").orEmpty())
      val top = "root:/"
      if (top in path) path.substringAfter(top) else null
    } catch (_: Missing) {
      null
    }

  /**
   * Finds what changed anywhere in OneDrive since the mark it gave last time.
   *
   * That's as the ids of those items and the folders they're in. It gives the mark for the next
   * time. Without a mark, it does only that.
   */
  fun since(context: Context, mark: String, changed: MutableSet<String>): String {
    val first = mark.ifEmpty { "${files(context)}/me/drive/root/delta?token=latest" }
    for (part in parts(context, first).take(PARTS)) {
      for (its in part.optJSONArray(VALUE).objects()) {
        changed.add(its.optString("id"))
        its.optJSONObject(PARENT)?.let { changed.add(it.optString("id")) }
      }
      val end = part.optString("@odata.deltaLink")
      if (end.isNotEmpty()) return end
    }
    throw Over() // so much changed that looking at everything is quicker
  }

  /**
   * Gives where OneDrive says that something changed, as soon as it did (Live).
   *
   * That's { notificationUrl, and until when it's good }. It only uses the pass a sync got: when
   * Microsoft wants you to sign in again, it's the sync that hears it, and says so.
   */
  fun live(context: Context): JSONObject {
    val pass = if (hold > SystemClock.elapsedRealtime()) null else Account.now()
    if (pass == null) throw IOException("no sync has signed in yet, or it wants to be left alone")
    val address = "${files(context)}/me/drive/root/subscriptions/socketIo"
    val question = Microsoft.Question(how = "GET", address = address, pass = pass)
    val answer = Microsoft.ask(context, Net.use(context, large = false), question)
    if (answer.status != HttpURLConnection.HTTP_OK) {
      // when the sign-in is over, the next sync finds it
      val isOver = answer.status == HttpURLConnection.HTTP_UNAUTHORIZED
      throw if (isOver) IOException("the sign-in is over") else no(answer)
    }
    own(context, answer.body.optString("notificationUrl"))
    return answer.body
  }

  /** Gives where what's in a file can be read, for a while, by anyone who has the address. */
  fun address(context: Context, id: String): String =
    own(context, ask(context, item(context, id, "/content")).to)

  private fun own(context: Context, address: String?): String {
    val isOwn =
      address != null &&
        (address.startsWith("https://") || address.startsWith("${server(context, "https:/")}/"))
    if (!isOwn) throw IOException("OneDrive didn't say where the file goes.")
    return address
  }

  /**
   * Writes what's in a file to a place on this device, until it's told to stop.
   *
   * Large: a book or a vid you chose to keep on this device, which only come over Wi-Fi. OneDrive
   * answers with an address that's good for a few minutes, and gets no pass.
   */
  fun download(context: Context, id: String, to: File, large: Boolean, stop: () -> Boolean) {
    val wrong =
      try {
        fetch(context = context, id = id, to = to, large = large, stop = stop)
        return
      } catch (e: UnknownHostException) {
        e
      } catch (e: SocketException) {
        e
      }
    throw offline(wrong)
  }

  private fun fetch(
    context: Context,
    id: String,
    to: File,
    large: Boolean,
    stop: () -> Boolean,
  ) {
    val network = Net.use(context, large)
    val line = Microsoft.open(network, address(context, id))
    var all = 0L
    try {
      line.setRequestProperty("Accept-Encoding", "identity")
      val status = line.responseCode
      if (status != HttpURLConnection.HTTP_OK) {
        val wait = line.getHeaderField("Retry-After")
        throw no(Microsoft.Answer(status = status, body = JSONObject(), wait = wait))
      }
      to.outputStream().use { out ->
        line.inputStream.use { its ->
          val part = ByteArray(1 shl 16)
          var count = its.read(part)
          while (count > 0 && !stop()) {
            all += count
            out.write(part, 0, count)
            Net.stay(context, network, large)
            count = its.read(part)
          }
        }
      }
    } finally {
      line.disconnect()
      Net.count(context, network, all)
    }
  }

  // ---- uploading

  /**
   * Uploads a file to its place, given from the top of OneDrive, and gives it as it's there now.
   *
   * It replaces the file that was there only if it's still that very version. A new one never
   * replaces anything.
   */
  fun upload(
    context: Context,
    path: String,
    was: Item?,
    from: File,
    stop: () -> Boolean,
  ): Item {
    val size = from.length()
    if (was != null && was.tag.isEmpty()) {
      throw IOException("OneDrive didn't say which version is there, so nothing was uploaded.")
    }
    val place =
      if (was != null) {
        item(context = context, id = was.id, more = "")
      } else {
        val folder = made(context, path.substringBeforeLast('/'))
        item(
          context = context,
          id = folder,
          more = ":/${Uri.encode(path.substringAfterLast('/'))}:",
        )
      }
    val over = if (was == null) "fail" else "replace"
    if (size == 0L) {
      val address = "$place/content?$CONFLICT=$over"
      return empty(context = context, address = address, version = was?.tag)
    }
    val how = JSONObject().put(CONFLICT, over)
    val answer =
      ask(
        context = context,
        address = "$place/createUploadSession",
        json = JSONObject().put("item", how),
        version = was?.tag,
      )
    val to = own(context, answer.body.optString("uploadUrl"))
    return RandomAccessFile(from, "r").use { its ->
      (0 until size step PIECE).firstNotNullOf { at ->
        val piece = ByteArray(min(PIECE, size - at).toInt())
        its.readFully(piece)
        if (stop()) {
          cancel(context, to)
          throw IOException("Stopped.")
        }
        put(context = context, to = to, piece = piece, at = at, size = size)
      }
    }
  }

  /** Has a file with nothing in it there: in pieces, there'd be none. */
  private fun empty(context: Context, address: String, version: String?): Item {
    val question = { pass: String ->
      Microsoft.Question(
        how = "PUT",
        address = address,
        pass = pass,
        type = "application/octet-stream",
        body = ByteArray(0),
        version = version,
      )
    }
    return Item.of(ask(context, question).body)
  }

  /** Sends one piece of a file, and gives the file once that was the last one. */
  private fun put(context: Context, to: String, piece: ByteArray, at: Long, size: Long): Item? {
    val end = at + piece.size
    val question = // this address gets no pass
      Microsoft.Question(
        how = "PUT",
        address = to,
        body = piece,
        range = "bytes $at-${end - 1}/$size",
      )
    val answer = Microsoft.ask(context, Net.use(context, large = false), question)
    val status = answer.status
    if (end < size && status == HttpURLConnection.HTTP_ACCEPTED) return null
    if (end == size && status in GOOD) {
      val its = Item.of(answer.body)
      return if (its.hash.isEmpty()) item(context, its.id) else its
    }
    val isChanged =
      status == HttpURLConnection.HTTP_CONFLICT || status == HttpURLConnection.HTTP_PRECON_FAILED
    if (!isChanged) cancel(context, to)
    throw if (isChanged) Changed() else no(answer)
  }

  private fun cancel(context: Context, to: String) {
    try {
      val question = Microsoft.Question(how = "DELETE", address = to)
      Microsoft.ask(context, Net.use(context, large = false), question)
    } catch (e: IOException) {
      Log.i("pane", "OneDrive clears it away by itself later", e)
    }
  }

  /** Gives the id of a folder, which is made if it isn't there. */
  private fun made(context: Context, path: String): String {
    try {
      return at(context, path).id
    } catch (e: Missing) {
      if ('/' !in path) throw e // never at the top of your OneDrive
    }
    val inside = made(context, path.substringBeforeLast('/'))
    val folder =
      JSONObject()
        .put("name", path.substringAfterLast('/'))
        .put("folder", JSONObject())
        .put(CONFLICT, "fail")
    try {
      ask(
        context = context,
        address = item(context = context, id = inside, more = "/children"),
        json = folder,
      )
    } catch (e: Changed) {
      Log.i("pane", "another device made it just now", e)
    }
    return at(context, path).id
  }

  // ---- asking

  private fun ask(
    context: Context,
    address: String,
    json: JSONObject? = null,
    version: String? = null,
  ): Microsoft.Answer =
    ask(context) { pass ->
      Microsoft.Question(
        how = if (json == null) "GET" else "POST",
        address = address,
        pass = pass,
        type = json?.let { "application/json" },
        body = json?.run { toString().toByteArray() },
        version = version,
      )
    }

  /** Asks it with what lets the app in, and once more with a new one when that's refused. */
  private fun ask(context: Context, question: (String) -> Microsoft.Question): Microsoft.Answer {
    val left = hold - SystemClock.elapsedRealtime()
    if (left > 0) throw busy((left / 1000).toInt() + 1)
    val pass = Account.pass(context, refused = null)
    val asks = { its: String ->
      Microsoft.ask(context, Net.use(context, large = false), question(its))
    }
    val first = asks(pass)
    val isRefused = first.status == HttpURLConnection.HTTP_UNAUTHORIZED
    val answer = if (isRefused) asks(Account.pass(context, refused = pass)) else first
    if (answer.status in GOOD) return answer
    throw when (answer.status) {
      HttpURLConnection.HTTP_CONFLICT,
      HttpURLConnection.HTTP_PRECON_FAILED -> Changed()
      HttpURLConnection.HTTP_GONE -> Over()
      else -> no(answer)
    }
  }

  private fun no(answer: Microsoft.Answer): IOException {
    val status = answer.status
    return when {
      status == HttpURLConnection.HTTP_NOT_FOUND -> Missing()
      status == BUSY || status == HttpURLConnection.HTTP_UNAVAILABLE -> {
        val seconds = answer.wait?.takeIf { it.matches(SECONDS) }?.toInt() ?: 0
        hold = max(hold, SystemClock.elapsedRealtime() + 1000L * seconds)
        busy(seconds)
      }
      status == FULL -> Trouble("Your OneDrive is full, so nothing more can be uploaded.")
      status >= HttpURLConnection.HTTP_INTERNAL_ERROR -> {
        val what = "OneDrive has a problem of its own just now ($status)."
        Trouble("$what It's tried again later.", 0)
      }
      else -> {
        val error = answer.body.optJSONObject("error")
        val why = error?.run {
          ", " + Microsoft.first(words = optString("message"), or = optString("code"))
        }
        Trouble("OneDrive said no ($status${why.orEmpty()}).")
      }
    }
  }

  private fun busy(seconds: Int): Trouble {
    val time = if (seconds == 0) "" else " $seconds seconds"
    return Trouble("OneDrive asked the app to wait$time. It's tried again after that.", seconds)
  }
}

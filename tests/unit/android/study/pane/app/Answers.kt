package study.pane.app

import android.app.job.JobScheduler
import android.content.Context
import android.content.SharedPreferences
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.security.keystore.Keys
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.Security
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** What's done with a question: the line it came on, and how it begins. */
internal typealias Answer = (line: Socket, heads: List<String>) -> Unit

/**
 * Stands in for Microsoft on this computer: it gives the answers a test wrote down, in that order.
 *
 * The device that asks is new, and signs in with [signIn].
 */
internal class Answers(folder: File) : AutoCloseable {
  /** What was asked, such as "GET /me/drive/items/i". */
  val asked: ConcurrentLinkedQueue<String> = ConcurrentLinkedQueue()
  private val next = ConcurrentLinkedQueue<Answer>()

  /** Gives the answer to a question that's always the same, or nothing. */
  @Volatile var always: (String) -> Answer? = { null }
  private val server = ServerSocket(0, 50, InetAddress.getLoopbackAddress())

  /** Where it is. */
  val at: String = "http://127.0.0.1:${server.localPort}"

  /** The device. */
  val context: Disk = Disk(folder)

  /** The device's own disk, as large as a test says. */
  class Disk(folder: File) : Context(folder, mutableMapOf()) {
    /** How much is free on it, in bytes. */
    @Volatile var free: Long = Long.MAX_VALUE

    /** Told each time the app is about to look in its settings, or to change them. */
    @Volatile var asked: () -> Unit = {}

    override val filesDir: File
      get() =
        object : File(super.filesDir.path) {
          override fun getUsableSpace() = free
        }

    override fun getSharedPreferences(name: String, mode: Int): SharedPreferences {
      asked()
      return super.getSharedPreferences(name, mode)
    }
  }

  /** The settings of the device that have to do with signing in. */
  val saved: SharedPreferences = context.getSharedPreferences("onedrive", 0)

  init {
    if (Security.getProvider("AndroidKeyStore") == null) Security.addProvider(Keys())
    ConnectivityManager.now = Network()
    JobScheduler.waiting.clear()
    thread(name = "answers", isDaemon = true) {
      generateSequence(::comes).forEach { line ->
        thread(name = "an answer", isDaemon = true) {
          try {
            line.use(::answer)
          } catch (_: IOException) {
            asked += "the app went away"
          }
        }
      }
    }
    saved.edit().putString("test.server", at).commit()
  }

  /** Waits for the next question's line. There's none anymore once the test is over. */
  private fun comes(): Socket? =
    try {
      server.accept()
    } catch (_: IOException) {
      null
    }

  override fun close() {
    server.close()
    Account.signOut(context)
    ConnectivityManager.now = Network()
  }

  /** Reads a question, and gives the next answer: that it isn't there when there's none. */
  private fun answer(line: Socket) {
    @Suppress("MissingUseCall") // it goes with its line
    val from = DataInputStream(line.getInputStream())
    val heads = generateSequence { read(from) }.takeWhile(String::isNotEmpty).toList()
    val first = heads.firstOrNull() ?: return
    asked += first.substringBeforeLast(' ')
    val sizes = heads.filter { it.startsWith("Content-Length:", ignoreCase = true) }
    from.readNBytes(sizes.sumOf { it.substringAfter(':').trim().toInt() })
    (always(first) ?: next.poll() ?: say(404))(line, heads)
  }

  /** Writes down the next answers. */
  fun next(vararg answers: Answer) {
    next += answers
  }

  /** Signs the device in. */
  fun signIn(seconds: Int = 3600) {
    next(say(200, pass(seconds)))
    Account.finish(context, back("code" to "c"))
    asked.clear()
  }

  /** Has the device sync once, and gives what went wrong. */
  fun sync(): String {
    val done = CountDownLatch(1)
    Sync.job(context, done::countDown)
    check(done.await(20, TimeUnit.SECONDS)) { "it's still syncing" }
    return Sync.trouble(context)
  }

  /** Gives what the browser comes back with, after Microsoft's page. */
  fun back(vararg says: Pair<String, String>): Uri {
    val state = checkNotNull(Account.signIn(context).getQueryParameter("state"))
    val all = says.toList() + ("state" to state)
    return Uri.parse("$BACK?" + all.joinToString("&") { (name, its) -> "$name=${Uri.encode(its)}" })
  }

  companion object {
    /** The app's own address. */
    const val BACK: String = "msal4207a0e2-a0a3-4e2b-8bf5-628398b72dfc://auth"

    /** What Microsoft lets the app in with, for this long. */
    fun pass(seconds: Int = 3600): String =
      """{"access_token": "a", "refresh_token": "r", "expires_in": $seconds}"""

    /** An answer. */
    fun say(
      status: Int,
      text: String = "{}",
      vararg heads: Pair<String, String>,
    ): Answer = { line, _ ->
      val bytes = text.toByteArray()
      val all =
        listOf("HTTP/1.1 $status -", "Connection: close", "Content-Length: ${bytes.size}") +
          heads.map { (name, its) -> "$name: $its" }
      line.getOutputStream().run {
        write((all.joinToString("\r\n") + "\r\n\r\n").toByteArray())
        write(bytes)
        flush()
      }
    }

    /** Reads the next line. */
    fun read(from: DataInputStream): String = buildString {
      var next = from.read()
      while (next >= 0 && next != '\n'.code) {
        if (next != '\r'.code) append(next.toChar())
        next = from.read()
      }
    }
  }
}

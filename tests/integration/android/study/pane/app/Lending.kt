package study.pane.app

import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import android.widget.TextView
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * What's in OneDrive and not on this device: a book, a vid, and the other version of a wksht.
 *
 * It's opened from there, unless you went on to something else meanwhile, the connection changed,
 * or there's none. What can't be had says why.
 */
internal class Lending(private val on: Inside) {
  private val context = on.targetContext
  private val net = context.getSystemService(ConnectivityManager::class.java)
  private val cloud = Cloud()

  /** Does all of it. */
  fun run() {
    Inside.signIn(context, cloud.at)
    try {
      books()
      vids()
      closed()
      compares()
    } finally {
      cloud.close()
      Account.signOut(context)
      on.asks("shell svc wifi enable")
      on.asks("shell svc data enable")
    }
  }

  /** Has a file be in OneDrive, and be here as one that was opened before, if it's to be. */
  private fun has(path: String, isHere: Boolean = false): Drive.Item {
    val item =
      Drive.Item(
        name = path.substringAfterLast('/'),
        id = "an-id",
        hash = "ahash",
        tag = "a",
        isFolder = false,
        isFile = true,
        size = 1,
        time = 0,
      )
    Lent.tell(context, mapOf(path to item))
    val here = File(context.cacheDir, "lent/${item.hash}/${item.name}")
    here.delete()
    if (isHere) Inside.pdf(here, Color.WHITE, Color.WHITE)
    return item
  }

  /** A book's chapter opens from OneDrive, but not on top of what you opened after it. */
  private fun books() {
    has(BOOK, isHere = true)
    val host = on.open(MainActivity::class)
    on.wait("it's in front", host::hasWindowFocus)
    val monitor = on.addMonitor(ReadActivity::class.java.name, null, false)
    val over = on.open(DriveActivity::class)
    on.wait("Settings in front") { over.hasWindowFocus() && !host.hasWindowFocus() }
    on.main { Opener.open(host, BOOK) }
    on.wait("it's fetched") { threads().none { "Opener" in it } }
    on.waitForIdleSync()
    check(monitor.hits == 0) { "the book came up over Settings" }
    on.close(over)
    on.wait("it's in front again", host::hasWindowFocus)
    on.close(on.opens(ReadActivity::class) { on.main { Opener.open(host, BOOK) } })
    on.removeMonitor(monitor)
    on.close(host)
  }

  /** Gives what each thread is at. */
  private fun threads(): List<String> =
    Thread.getAllStackTraces().values.map { at -> at.joinToString { it.className } }

  /** Asks where a vid can be played from, and gives that, or what's wrong. */
  private fun asks(): Pair<String?, String?> {
    val said = AtomicReference<Pair<String?, String?>>()
    val host = on.open(MapActivity::class) { putExtra("path", map()) }
    on.main { Playing.far(host, KEY) { address, wrong -> said.set(address to wrong) } }
    on.wait("an answer") { said.get() != null }
    on.close(host)
    return said.get()
  }

  private fun map(): String {
    File(Store.here(context), MAP).apply { parentFile?.mkdirs() }.writeText("Map")
    return MAP
  }

  private fun vid(at: String) = JSONObject().put(KEY, JSONObject().put("file", at)).toString()

  /** A vid's address, that it isn't there, and a connection that goes, or costs, meanwhile. */
  private fun vids() {
    Store.vids(context, vid(VID))
    has(BOOK)
    check(asks() == null to "This vid isn't in your OneDrive.")
    has(VID)
    cloud.says { MOVED to "" }
    val its = asks()
    check(its == "https://example.com/a" to null) { "it has the address, and gives $its" }
    cloud.says { "500 Oh" to "" }
    check("OneDrive has a problem" in asks().second.orEmpty())
    cloud.says {
      on.asks("shell svc wifi disable")
      wait("mobile data") { isOver(NetworkCapabilities.TRANSPORT_CELLULAR) }
      MOVED to ""
    }
    val (address, wrong) = asks()
    check(address == null) { "it plays over a connection that costs" }
    check("this connection may charge" in wrong.orEmpty()) { wrong.orEmpty() }
    on.asks("shell svc data disable")
    wait("no connection") { net.activeNetwork == null }
    check("there's no connection" in asks().second.orEmpty())
    on.asks("shell svc data enable")
    on.asks("shell svc wifi enable")
    wait("the Wi-Fi") { isOver(NetworkCapabilities.TRANSPORT_WIFI) }
  }

  /** Says whether this is the connection now. Between two of them there's none for a moment. */
  private fun isOver(kind: Int): Boolean =
    net.getNetworkCapabilities(net.activeNetwork)?.hasTransport(kind) == true

  /** Android takes longer for this than for anything the app does. */
  private fun wait(what: String, isSo: () -> Boolean) {
    var tries = 0
    while (!isSo()) {
      check(tries++ < 300) { "never happened: $what" }
      Thread.sleep(100)
    }
  }

  /** The vid's window is closed before its address comes: then nothing plays, and it's not said. */
  private fun closed() {
    Store.vids(context, vid(VID))
    val screen =
      on.open(WkshtActivity::class) {
        putExtra("path", Inside.WKSHT).putExtra("key", KEY).putExtra("vid", true)
      }
    on.wait("the wksht") { screen.desk?.run { sheet.isReady } == true }
    val desk = checkNotNull(screen.desk)
    val seen = AtomicReference<Vid>()
    cloud.says {
      on.main {
        seen.set(desk.side.film as? Vid)
        desk.side.toggle()
      }
      MOVED to ""
    }
    val asked = cloud.asked.size
    on.main { desk.side.toggle() }
    on.wait("it asked") { cloud.asked.size > asked && seen.get() != null }
    on.wait("its answer") { threads().none { "Playing" in it } }
    on.waitForIdleSync()
    check(Its(seen.get()).find("player") == null) { "it's loaded though its window is closed" }
    on.close(screen)
  }

  private fun compare(more: Intent.() -> Unit = {}): CompareActivity =
    on.open(CompareActivity::class) {
      putExtra("path", Inside.WKSHT)
      more()
    }

  /** Gives what OneDrive says about the wksht there. */
  private fun wksht(hash: String): Pair<String, String> {
    val hashes = JSONObject().put("hashes", JSONObject().put("quickXorHash", hash))
    val its = JSONObject().put("name", "a.wksht.pdf").put("id", "w").put("file", hashes)
    return "200 OK" to its.put("size", 1).toString()
  }

  private fun ask() {
    val question = Asks.question(here = "a", there = HASH).put("mine", 1).put("theirs", 1)
    Asks.take(context, emptyMap())
    Asks.take(context, mapOf(Inside.WKSHT to question))
  }

  /** OneDrive's version beside this one: there, changed once more, and come too late. */
  private fun compares() {
    val here = File(Store.here(context), Inside.WKSHT)
    val lent = File(context.cacheDir, "lent/$HASH/a.wksht.pdf")
    lent.parentFile?.mkdirs()
    here.copyTo(lent, overwrite = true)
    ask()
    cloud.says { wksht(HASH) }
    val screen = compare()
    val where = Its(screen).lazy<TextView>("where")
    on.wait("both compared") { "${where.text}" == "No page looks different" }
    on.main { Its(screen).call("pick", "both") }
    on.wait("it's chosen", screen::isDestroyed)
    ask()
    cloud.says { wksht("another") }
    val other = compare()
    on.wait("it changed once more, so there's nothing to compare", other::isDestroyed)
    check(Asks.all(context).has(Inside.WKSHT)) { "it isn't asked again" }
    ask()
    val opened = CompletableFuture<CompareActivity>()
    cloud.says {
      // It can be asked before the screen is known here
      on.close(opened.get(LONGEST, TimeUnit.SECONDS))
      wksht(HASH)
    }
    val late =
      on.opens(CompareActivity::class) {
        context.startActivity(
          Intent(context, CompareActivity::class.java)
            .putExtra("path", Inside.WKSHT)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
      }
    opened.complete(late)
    on.wait("it's closed first", late::isDestroyed)
    on.wait("OneDrive's is here") { threads().none { "CompareActivity" in it } }
    on.waitForIdleSync()
    check(Its(late).get<List<*>>("both").isEmpty()) { "it opens them on no screen" }
    Asks.take(context, emptyMap())
  }

  /**
   * Stands in for OneDrive, on this device itself.
   *
   * Each question about a file gets the answer there is now. The app also asks for what's new by
   * itself, whenever a screen comes to the front (Live): that gets none, and isn't counted.
   */
  private class Cloud : AutoCloseable {
    private val server = ServerSocket(0, 50, InetAddress.getByName(HOST))
    private val answer = AtomicReference<() -> Pair<String, String>> { "404 Gone" to "" }

    /** Where it is. */
    val at: String = "http://$HOST:${server.localPort}"

    /** What was asked about a file. */
    val asked: MutableList<String> = CopyOnWriteArrayList()

    init {
      thread(isDaemon = true) {
        while (!server.isClosed) {
          try {
            answers()
          } catch (e: IOException) {
            Log.i("test", "the app went away, or the test is over", e)
          }
        }
      }
    }

    /** Has it answer this from now on: how it went, and what it says. */
    fun says(its: () -> Pair<String, String>) {
      answer.set(its)
    }

    private fun answers() {
      server.accept().use { line ->
        val lines = line.getInputStream().bufferedReader()
        val question = lines.lineSequence().takeWhile(String::isNotEmpty).toList().first()
        val isFile = FILES.any { it in question }
        if (isFile) asked += question
        val (how, what) = if (isFile) answer.get()() else "404 Gone" to ""
        val size = "Content-Length: ${what.length}"
        val text = listOf("HTTP/1.1 $how", size, "Connection: close", "", what)
        line.getOutputStream().write(text.joinToString("\r\n").toByteArray())
      }
    }

    override fun close() {
      server.close()
    }
  }

  private companion object {
    /** How the app asks about a file: by its id here, or by its place. */
    val FILES = listOf("/items/an-id/", "/${Inside.WKSHT}?")
    const val BOOK = "test.999/source/reading/test/chapters/far.book.pdf"
    const val HASH = "theirs"
    const val HOST = "127.0.0.1"
    const val KEY = "test.999|vid:far"
    const val LONGEST = 20L
    const val MAP = "test.999/a.course.map.html"
    const val MOVED = "302 Found\r\nLocation: https://example.com/a"
    const val VID = "test.999/_untracked/source/vids/far.mkv"
  }
}

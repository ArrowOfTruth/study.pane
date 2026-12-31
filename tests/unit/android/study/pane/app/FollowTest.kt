package study.pane.app

import android.app.Activity
import android.net.wifi.WifiManager
import java.io.File
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/** What's open on your computer, heard over Wi-Fi: nothing that goes wrong with it ends the app. */
internal class FollowTest : Answered() {
  private val ended = ConcurrentLinkedQueue<Throwable>()
  private val before = Thread.getDefaultUncaughtExceptionHandler()
  private val then = Runnable {}
  private var sent = 0L

  private val link
    get() = File(Store.here(its.context), Follow.LINK)

  private val key
    get() = File(link, "key.json")

  @BeforeEach
  fun begin() {
    Thread.setDefaultUncaughtExceptionHandler { _, why -> ended += why }
    Store.begin(its.context)
    link.mkdirs()
    key.writeText("""{"key": "${KEY.toHexString()}"}""")
  }

  @AfterEach
  fun end() {
    Follow.stop(then)
    // until it has put its ear away, or the next test would find this one's
    val ear = Follow::class.java.getDeclaredField("ear").apply { isAccessible = true }
    until(LISTENS) { ear.get(Follow) == null && !listens() }
    WifiManager.isRefused = false
    Thread.setDefaultUncaughtExceptionHandler(before)
    assertEquals(emptyList<Throwable>(), ended.toList())
  }

  private fun start() = Follow.start(Activity(its.context), then)

  private fun listens() = Thread.getAllStackTraces().keys.any { it.name == "follow" && it.isAlive }

  private fun until(wrong: String, what: () -> Boolean) {
    val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(15)
    while (!what()) {
      check(System.nanoTime() < end) { wrong }
      Thread.sleep(10)
    }
  }

  private fun send(bytes: ByteArray) {
    val to = InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT)
    DatagramSocket().use { it.send(DatagramPacket(bytes, bytes.size, to)) }
  }

  /** Makes a message as the computer does, with this text in it. */
  private fun message(text: String): ByteArray {
    val start = ByteArray(12) { sent.toByte() }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(KEY, "AES"), GCMParameterSpec(128, start))
    return start + cipher.doFinal(text.toByteArray())
  }

  /** Says that this page is open there, until it's heard. */
  private fun hears(page: Int) {
    until("page $page was never heard") {
      sent++
      send(message("""{"at": $sent, "key": "k|vid:v", "path": "a.pdf", "page": $page}"""))
      Thread.sleep(50)
      Follow.vid()?.page == page
    }
  }

  @Test
  fun `what it can't make sense of is passed over, and what comes after is heard`() {
    start()
    hears(page = 1)
    send(ByteArray(40)) // made up
    send(message("no list at all"))
    hears(page = 2)
  }

  @Test
  fun `while the key's file is only half there, it hears with the key it had`() {
    start()
    hears(page = 1)
    var changed = key.lastModified()
    var page = 1
    for (half in listOf("{", """{"key": "abc"}""", """{"key": "0000"}""")) {
      key.writeText(half)
      changed += 2_000
      key.setLastModified(changed)
      hears(page = ++page)
    }
    key.setLastModified(changed + 2_000)
    unreadable(key) { hears(page = ++page) }
  }

  @Test
  fun `once no screen is in front, it stops listening`() {
    start()
    hears(page = 1)
    Follow.stop(then)
    until(LISTENS) { !listens() }
    assertEquals(null, Follow.vid())
  }

  @Test
  fun `while something else has the port it waits, and hears once that's free`() {
    DatagramSocket(PORT).use {
      start()
      Thread.sleep(500)
      assertEquals(true, listens())
    }
    hears(page = 1)
  }

  @Test
  fun `stopping while it waits to try again doesn't end the app`() {
    DatagramSocket(PORT).use {
      start()
      Thread.sleep(500)
      Follow.stop(then)
      until(LISTENS) { !listens() }
    }
  }

  @Test
  fun `a device that can't let everyone's messages through still hears its own`() {
    WifiManager.isRefused = true
    start()
    hears(page = 1)
  }

  @Test
  fun `an address that can't be left for the computer doesn't keep it from hearing`() {
    File(link, "at.${Store.device()}.json").mkdirs()
    start()
    hears(page = 1)
  }

  private companion object {
    const val PORT = 47_402
    const val LISTENS = "it still listens"
    val KEY = ByteArray(32) { it.toByte() }
  }
}

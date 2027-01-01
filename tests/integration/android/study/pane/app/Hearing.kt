package study.pane.app

import java.io.File
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

/**
 * Hearing what the computer has open: what it says, and everything else that may come.
 *
 * Packets with another key, old ones, ones that say nothing, and a key that's only half there.
 */
internal class Hearing(private val on: Inside) {
  private val context = on.targetContext
  private val link = File(Store.here(context), Follow.LINK)
  private var sent = System.currentTimeMillis()

  /** How often it was told that something changed. */
  private var told = 0

  /** Does all of it. */
  fun run() {
    val host = on.open(ShareActivity::class)
    val hears = Runnable { told++ }
    check("not ready yet" in Follow.going(context))
    link.mkdirs()
    val file = File(link, "key.json")
    on.main { Follow.start(host, hears) }
    for (text in listOf("not JSON", """{"key":"zz"}""", """{"key":"00"}""")) {
      file.writeText(text)
      file.setLastModified(sent + text.length * 1000)
      send(vid(1))
    }
    file.writeText(JSONObject().put("key", KEY.toHexString()).toString())
    send(vid(1))
    on.wait("it's not ready, but the key is there") { "not ready" !in Follow.going(context) }
    comes("the vid", vid(1)) { Follow.vid()?.page == 1 }
    check("a vid is open" in Follow.going(context))
    odd()
    comes("a book", vid(2).put("key", "test.999|wksht:x")) { Follow.vid()?.page == 2 }
    check("a book is open" in Follow.going(context))
    Follow.acted = "x"
    comes("nothing open there", JSONObject()) { Follow.vid() == null }
    check(Follow.acted == null && "last heard" in Follow.going(context))
    comes("the vid again", vid(3)) { Follow.vid()?.page == 3 }
    on.wait("the computer gone") { Follow.vid() == null }
    ends(host, hears)
    Its(Follow).set("isKeyed", true)
    Its(Follow).set("word", 0L)
    check("nothing heard yet" in Follow.going(context))
  }

  private fun vid(page: Int) =
    JSONObject().put("key", Inside.KEY).put("path", Inside.WKSHT).put("page", page)

  /** Sends one, as the computer does, with a time later than the last one's. */
  private fun send(what: JSONObject, key: ByteArray = KEY) {
    send(closed("${what.put("at", ++sent)}", key))
  }

  private fun closed(text: String, key: ByteArray): ByteArray {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    val once = ByteArray(12) { it.toByte() }
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, once))
    return once + cipher.doFinal(text.toByteArray())
  }

  private fun send(bytes: ByteArray) {
    val to = InetAddress.getLoopbackAddress()
    DatagramSocket().use { it.send(DatagramPacket(bytes, bytes.size, to, PORT)) }
  }

  /** Sends one, again and again as the computer does, until it's heard. */
  private fun comes(what: String, says: JSONObject, isSo: () -> Boolean) {
    val sends = mutableListOf<Thread>()
    var tries = 0
    on.wait(what) {
      if (tries++ % 20 == 0) sends += Thread { send(says) }.apply { start() }
      isSo()
    }
    sends.forEach(Thread::join) // one that's still to be sent would undo what comes after it
  }

  /** None of these means anything, and it goes on hearing. */
  private fun odd() {
    val was = told
    send(ByteArray(3))
    send(vid(8), KEY.reversedArray())
    send(closed("no JSON", KEY))
    send(closed("""{"key":"x"}""", KEY))
    send(closed("${vid(9).put("at", 1)}", KEY))
    send(vid(7).put("path", null))
    on.waitForIdleSync()
    check(told == was && Follow.vid()?.page == 1) { "it took one that isn't the computer's" }
  }

  /** Another screen takes over, and then none does: it stops, and begins again. */
  private fun ends(host: ShareActivity, hears: Runnable) {
    val other = Runnable {}
    on.main {
      Follow.start(host, other)
      Follow.stop(hears)
    }
    val ear = Its(Follow).find("ear")
    on.wait("three seconds") { isRun("stop") }
    check(Its(Follow).find("ear") === ear) { "it stopped though a screen is in front" }
    on.main { Follow.stop(other) }
    on.wait("nobody listening") { Its(Follow).find("ear") == null }
    on.main { Its(Follow).get<Runnable>("stop").run() }
  }

  /** Says whether the wait before it stops is over: then it's done right here, once more. */
  private fun isRun(name: String): Boolean {
    Its(Follow).get<Runnable>(name).run()
    return true
  }

  private companion object {
    val KEY = ByteArray(32) { (7 * it + 1).toByte() }
    const val PORT = 47_402
  }
}

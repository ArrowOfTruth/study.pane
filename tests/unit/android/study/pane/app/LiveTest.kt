package study.pane.app

import android.net.ConnectivityManager
import android.net.Network
import android.os.SystemClock
import java.io.IOException
import java.net.InetAddress
import java.net.Socket
import java.time.Instant
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.net.SocketFactory
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import study.pane.app.Answers.Companion.say
import study.pane.app.Talk.Companion.begin

/** The line on which OneDrive says that something changed, while the app is in front. */
internal class LiveTest : Answered() {
  private var says: (Talk) -> Unit = {}
  private var place = WHERE
  private val heard = LinkedBlockingQueue<String>()

  @BeforeEach
  fun answer() {
    its.signIn()
    Store.begin(its.context)
    // nothing else is asked for meanwhile: a sync only finds that nothing is there
    its.always = { asked ->
      when {
        ADDRESS in asked -> address()
        SOCKET in asked -> begin(says = ::says)
        else -> null
      }
    }
  }

  @AfterEach
  fun end() {
    Live.front(its.context, on = false)
    until { !hasThread("live") }
    Sync.watch.clear()
    SystemClock.ahead = 0
  }

  private fun says(on: Talk) = says.invoke(on)

  private fun address(): Answer {
    val end = Instant.now().plusSeconds(3600)
    val at = """"notificationUrl": "${its.at}$place?t=1""""
    return say(200, """{$at, "expirationDateTime": "$end"}""")
  }

  private fun hasThread(name: String) =
    Thread.getAllStackTraces().keys.any { it.name == name && it.isAlive }

  private fun until(what: () -> Boolean) {
    val end = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
    while (!what()) {
      check(System.nanoTime() < end) { "it never came to that" }
      Thread.sleep(10)
    }
  }

  private fun hears(): String? = heard.poll(10, TimeUnit.SECONDS)

  private fun listen(on: Talk) {
    generateSequence(on::hear).forEach(heard::add)
  }

  @Test
  fun `it begins as OneDrive wants it, says it's there, and hears of a change`() {
    says = { on ->
      on.say("""0{"pingInterval": 1, "pingTimeout": 1}""")
      heard += on.hear().orEmpty()
      heard += on.hear().orEmpty()
      on.say(OPEN)
      on.say("")
      on.say("2")
      heard += on.hear().orEmpty()
      repeat(2) { on.say("42$WHERE,[]") }
      on.say("6")
      listen(on)
    }
    Live.front(its.context, on = true)
    Live.front(its.context, on = true) // another screen: it's the same line
    assertEquals(listOf("40", "40$WHERE,", "3"), List(3) { hears() })
    until { "the last time on" in Live.going(its.context) }
    assertEquals(1, its.asked.count { SOCKET in it })
  }

  @Test
  fun `without a place of its own it begins with one word`() {
    place = "/"
    says = { on ->
      on.say("0{}")
      heard += on.hear().orEmpty()
      on.say("40{}")
      listen(on)
    }
    assertEquals("", Live.going(its.context))
    Live.front(its.context, on = true)
    assertEquals("40", hears())
    until { Live.going(its.context) == " OneDrive tells this device when something changes." }
  }

  @Test
  fun `closed by OneDrive, or broken, it's opened again`() {
    val ends = listOf("41", "44$WHERE,{}", "1", "0no", OPEN)
    var at = 0
    says = { on ->
      on.say(ends[at])
      if (at < ends.lastIndex) at++
      listen(on)
    }
    Live.front(its.context, on = true)
    for (count in 1 until ends.size) {
      until { its.asked.count { SOCKET in it } == count }
      Thread.sleep(100) // it waits by then, and is told not to
      Live.again()
    }
    until { Live.going(its.context).isNotEmpty() }
  }

  @Test
  fun `once its address is over, it asks for another`() {
    lateinit var line: Talk
    says = { on ->
      on.say(OPEN)
      line = on
      listen(on)
    }
    Sync.watch += Runnable { heard += "told" }
    Live.front(its.context, on = true)
    assertEquals("told", hears(), "what's on the screen isn't told that the line is open")
    until { Live.going(its.context).isNotEmpty() }
    line.say("2")
    until { "3" in heard } // an hour isn't over yet, so it stays
    assertEquals(1, its.asked.count { ADDRESS in it })
    SystemClock.ahead = TimeUnit.HOURS.toMillis(1)
    line.say("2")
    until { Live.going(its.context).isEmpty() }
    Live.again() // or it would wait a few seconds
    until { its.asked.count { ADDRESS in it } == 2 && Live.going(its.context).isNotEmpty() }
  }

  @Test
  fun `before everything has come once, nothing is asked`() {
    val saved = its.context.getSharedPreferences("sync", 0)
    saved.edit().putBoolean("moved", false).commit()
    Live.front(its.context, on = true)
    Thread.sleep(100)
    assertNull(its.asked.firstOrNull { ADDRESS in it })
  }

  @Test
  fun `it ends on a connection that may cost something, and isn't opened there`() {
    says = { on ->
      on.say(OPEN)
      listen(on)
    }
    Live.front(its.context, on = true)
    until { Live.going(its.context).isNotEmpty() }
    Net.mobile(its.context, on = false)
    ConnectivityManager.now?.can = null
    Live.again()
    until { Live.going(its.context).isEmpty() }
    val asked = its.asked.count { SOCKET in it }
    Live.again()
    Thread.sleep(200)
    assertEquals(asked, its.asked.count { SOCKET in it })
    ConnectivityManager.now = Network()
    Live.again()
    until { Live.going(its.context).isNotEmpty() }
  }

  @Test
  fun `when OneDrive doesn't want one, it isn't asked again soon`() {
    its.always = { asked -> if (ADDRESS in asked) say(400) else null }
    Live.front(its.context, on = true)
    until { its.asked.any { ADDRESS in it } }
    its.always = { asked -> if (ADDRESS in asked) say(404) else null }
    Thread.sleep(100)
    Live.again()
    until { its.asked.count { ADDRESS in it } == 2 }
    assertTrue(Live.going(its.context).isEmpty())
  }

  @Test
  fun `a line that's gone already as it's closed doesn't end the app`() {
    val ended = ConcurrentLinkedQueue<Throwable>()
    val before = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { _, why -> ended += why }
    ConnectivityManager.now = Failing(sockets = GoneAsItCloses())
    says = { on ->
      on.say("41") // OneDrive closes it, and so does the app
      listen(on)
    }
    Live.front(its.context, on = true)
    until { its.asked.any { SOCKET in it } && !hasThread("live ends") }
    Thread.sleep(200)
    Thread.setDefaultUncaughtExceptionHandler(before)
    assertEquals(emptyList<Throwable>(), ended.toList())
  }

  @ParameterizedTest
  @ValueSource(strings = ["address", "not allowed", "not ready"])
  fun `whatever goes wrong as the line opens, the app stays, and it's tried again`(what: String) {
    val ended = ConcurrentLinkedQueue<Throwable>()
    val before = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { _, why -> ended += why }
    when (what) {
      // one that makes no sense
      "address" -> its.always = { asked ->
          say(200, """{"notificationUrl": "https://a b/"}""").takeIf { ADDRESS in asked }
        }
      "not allowed" ->
        ConnectivityManager.now = Failing(sockets = Refuses(SecurityException("refused")))
      else -> ConnectivityManager.now = Failing(sockets = Refuses(IllegalStateException("refused")))
    }
    Live.front(its.context, on = true)
    until { its.asked.any { ADDRESS in it } }
    until {
      Live.again() // or it would wait a few seconds
      Thread.sleep(50)
      its.asked.count { ADDRESS in it } > 1 || ended.isNotEmpty()
    }
    Thread.setDefaultUncaughtExceptionHandler(before)
    assertEquals(emptyList<Throwable>(), ended.toList())
  }

  /** Gives lines that say they were gone already, as they're closed. */
  private class GoneAsItCloses : SocketFactory() {
    override fun createSocket(): Socket =
      object : Socket() {
        override fun close() {
          super.close()
          throw IOException("it was gone already")
        }
      }

    override fun createSocket(host: String, port: Int): Socket = error(UNUSED)

    override fun createSocket(host: String, port: Int, here: InetAddress, at: Int): Socket =
      error(UNUSED)

    override fun createSocket(host: InetAddress, port: Int): Socket = error(UNUSED)

    override fun createSocket(host: InetAddress, port: Int, here: InetAddress, at: Int): Socket =
      error(UNUSED)
  }

  /** Gives no line at all. */
  private class Refuses(private val why: RuntimeException) : SocketFactory() {
    override fun createSocket(): Socket = throw why

    override fun createSocket(host: String, port: Int): Socket = throw why

    override fun createSocket(host: String, port: Int, here: InetAddress, at: Int): Socket =
      throw why

    override fun createSocket(host: InetAddress, port: Int): Socket = throw why

    override fun createSocket(host: InetAddress, port: Int, here: InetAddress, at: Int): Socket =
      throw why
  }

  @Test
  fun `signed out, nothing is asked`() {
    Account.signOut(its.context)
    Live.front(its.context, on = true)
    Thread.sleep(100)
    assertNull(its.asked.firstOrNull { ADDRESS in it })
  }

  private companion object {
    const val UNUSED = "the line makes its own socket"
    const val ADDRESS = "subscriptions"
    const val OPEN = "40/some/where,{}"
    const val SOCKET = "socket.io"
    const val WHERE = "/some/where"
  }
}

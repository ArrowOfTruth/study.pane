package study.pane.app

import android.net.Network
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketAddress
import java.net.URI
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.net.SocketFactory
import kotlin.concurrent.thread
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import study.pane.app.Answers.Companion.say
import study.pane.app.Talk.Companion.begin

/** The WebSocket under the live line: what comes in pieces, what's odd, and what isn't OneDrive. */
internal class WireTest : Answered() {
  private val heard = LinkedBlockingQueue<String>()

  @Suppress("MissingUseCall") // whoever opens it closes it
  private fun open(at: String = "${its.at}/?t=1"): Wire =
    Wire.open(Network(), URI.create(at)) { socket: Socket -> check(!socket.isClosed) }

  private fun no(at: String = "${its.at}/?t=1") = wrong { open(at).use(Wire::read) }

  private fun hears(says: (Talk) -> Unit): String {
    its.next(begin { says(it) })
    return open().use(Wire::read)
  }

  @Test
  fun `words come whole, in pieces, and with a mask`() {
    assertEquals("hi", hears { it.say("hi") })
    assertEquals("GET /socket.io/?t=1&EIO=4&transport=websocket", its.asked.last())
    assertEquals("hi", hears { it.say("hi", isMasked = true) })
    val long = "long".repeat(100)
    assertEquals(long, hears { it.say(long) })
    val pieces = hears { other ->
      other.say("one ", isLast = false)
      other.say("two", kind = Talk.MORE)
    }
    assertEquals("one two", pieces)
  }

  @Test
  fun `it answers that it's there, and hears that the other side is`() {
    its.next(
      begin { other ->
        other.say("x", kind = Talk.PING)
        heard += other.hear().orEmpty()
        other.say("", kind = Talk.PONG)
        heard += other.hear().orEmpty()
        heard += other.hear().orEmpty()
      },
    )
    val long = "long".repeat(100)
    open("${its.at}/").use { wire ->
      wire.patience(1)
      assertEquals("", wire.read())
      assertEquals("", wire.read())
      wire.write("3")
      wire.write(long)
      assertEquals(listOf("x", "3", long), List(3) { heard.poll(5, TimeUnit.SECONDS) })
      assertEquals("too long", wrong { wire.write("x".repeat(65_536)) })
    }
    assertEquals("GET /socket.io/?EIO=4&transport=websocket", its.asked.last())
  }

  @Test
  fun `it ends when the other side does, or sends far too much`() {
    assertEquals("closed", wrong { hears { it.say("", kind = Talk.CLOSE) } })
    for (first in listOf(-1, 1)) {
      val size = ByteArray(8) { i -> if (i == 0) first.toByte() else 0 }
      val much = wrong { hears { it.raw(byteArrayOf(-127, 127) + size) } }
      assertEquals("too long", much)
    }
  }

  @Test
  fun `only OneDrive's own answer begins one`() {
    its.next(say(403))
    assertEquals("OneDrive's answer was HTTP/1.1 403 -", no())
    its.next(begin(isOurs = false) { it.say("hi") })
    assertEquals("something else answered for OneDrive", no())
    its.next(say(101))
    assertEquals("something else answered for OneDrive", no())
    its.next({ line, _ -> line.close() })
    assertEquals("no answer", no())
    its.next({ line, _ -> line.getOutputStream().write(ByteArray(9000) { 'x'.code.toByte() }) })
    assertEquals("no answer", no())
    assertEquals("OneDrive gave no address for it.", no("mailto:x"))
  }

  /** A connection on which every address leads to this port. It keeps the ones asked for. */
  private class Led(private val to: Int, private val ports: MutableList<Int>) : Network() {
    override val socketFactory: SocketFactory
      get() =
        object : SocketFactory() {
          override fun createSocket(): Socket =
            object : Socket() {
              override fun connect(endpoint: SocketAddress, timeout: Int) {
                ports += (endpoint as InetSocketAddress).port
                super.connect(InetSocketAddress(endpoint.address, to), timeout)
              }
            }

          override fun createSocket(host: String, port: Int): Socket = createSocket()

          override fun createSocket(host: InetAddress, port: Int): Socket = createSocket()

          override fun createSocket(
            host: String,
            port: Int,
            from: InetAddress,
            local: Int,
          ): Socket = createSocket()

          override fun createSocket(
            host: InetAddress,
            port: Int,
            from: InetAddress,
            local: Int,
          ): Socket = createSocket()
        }
  }

  @Test
  fun `an address without a port goes to the usual one, and only its name is said`() {
    val ports = mutableListOf<Int>()
    var said = emptyList<String>()
    val answer = begin { it.say("hi") }
    its.next({ line, heads ->
      said = heads
      answer(line, heads)
    })
    val hears = { at: String, to: Int ->
      Wire.open(Led(to, ports), URI.create(at)) {}.use(Wire::read)
    }
    assertEquals("hi", hears("http://127.0.0.1/?t=1", URI.create(its.at).port))
    assertTrue("Host: 127.0.0.1" in said, "$said")
    ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { other ->
      thread(isDaemon = true) { other.accept().close() }
      wrong { hears("https://127.0.0.1/", other.localPort) } // this one can't speak that way
    }
    assertEquals(listOf(80, 443), ports)
  }

  @Test
  fun `a safe one is only opened with the one it's meant for`() {
    Safe(folder).use { safe ->
      assertEquals("hi", open("https://localhost:${safe.port}/").use(Wire::read))
      // It's trusted, but its name is another
      assertTrue("127.0.0.1" in no("https://127.0.0.1:${safe.port}/"))
      assertEquals(1, safe.asked)
    }
  }

  @Test
  fun `one that's meant to be safe is never opened without that`() {
    ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { other ->
      thread(isDaemon = true) { other.accept().close() }
      assertTrue(no("https://127.0.0.1:${other.localPort}/").isNotEmpty())
    }
  }
}

package study.pane.app

import android.net.Network
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/** A WebSocket: the words that come on it, and the ones that go. */
internal class Wire private constructor(private val socket: Socket) : Closeable {
  private val input = DataInputStream(BufferedInputStream(socket.getInputStream()))

  /** Waits this long for the next words, in ms, before it counts as gone. */
  fun patience(ms: Int) {
    socket.soTimeout = ms.coerceIn(10_000, 300_000)
  }

  override fun close() {
    socket.close()
  }

  /** Asks the other side to speak this way, and sees that it's the right one that answers. */
  private fun begin(at: URI, host: String) {
    val key = Base64.getEncoder().encodeToString(ByteArray(16).also(SecureRandom()::nextBytes))
    val query = at.rawQuery?.let { "$it&" }.orEmpty()
    val lines =
      listOf(
        "GET /socket.io/?${query}EIO=4&transport=websocket HTTP/1.1",
        "Host: $host",
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Key: $key",
        "Sec-WebSocket-Version: 13",
      )
    val ask = lines.joinToString(separator = "") { "$it\r\n" } + "\r\n"
    socket.getOutputStream().write(ask.toByteArray(Charsets.US_ASCII))
    val first = head()
    val heads = generateSequence(::head).takeWhile(String::isNotEmpty).toList()
    if (!first.matches(Regex("""HTTP/1\.1 101\b.*"""))) {
      throw IOException("OneDrive's answer was $first")
    }
    val same = heads.lastOrNull { it.startsWith(ACCEPT, ignoreCase = true) }.orEmpty()
    val sum = MessageDigest.getInstance("SHA-1").digest((key + MARK).toByteArray())
    if (same.drop(ACCEPT.length).trim() != Base64.getEncoder().encodeToString(sum)) {
      throw IOException("something else answered for OneDrive")
    }
  }

  /** Gives the next line of the answer's beginning. */
  private fun head(): String {
    val line = StringBuilder()
    var next = input.read()
    while (next != '\n'.code) {
      if (next < 0 || line.length > 8192) throw EOFException("no answer")
      if (next != '\r'.code) line.append(next.toChar())
      next = input.read()
    }
    return line.toString()
  }

  /** Gives the next words, or none when it was only a sign that it's there. */
  fun read(): String {
    val all = ByteArrayOutputStream()
    while (true) {
      val first = input.readUnsignedByte()
      val part = part(all.size())
      when (first and 15) {
        CLOSE -> throw EOFException("closed")
        PING -> {
          write(PONG, part)
          return ""
        }
        PONG -> return ""
      }
      all.write(part)
      if (first and LAST != 0) return all.toByteArray().decodeToString()
    }
  }

  /** Reads the rest of a piece: how long it is, its mask if it has one, and what's in it. */
  private fun part(before: Int): ByteArray {
    val second = input.readUnsignedByte()
    val length =
      when (val short = second and 127) {
        126 -> input.readUnsignedShort().toLong()
        127 -> input.readLong()
        else -> short.toLong()
      }
    if (length < 0 || length + before > 1 shl 20) throw IOException("too long")
    val mask = ByteArray(4)
    if (second and MASKED != 0) input.readFully(mask)
    val part = ByteArray(length.toInt())
    input.readFully(part)
    return masked(part, mask)
  }

  /** Sends words. */
  fun write(words: String) {
    write(TEXT, words.toByteArray())
  }

  private fun write(kind: Int, bytes: ByteArray) {
    if (bytes.size > 65_535) throw IOException("too long")
    val mask = ByteArray(4).also(SecureRandom()::nextBytes)
    val out = ByteArrayOutputStream()
    out.write(LAST or kind)
    if (bytes.size < 126) {
      out.write(MASKED or bytes.size)
    } else {
      out.write(MASKED or 126)
      out.write(bytes.size shr 8)
      out.write(bytes.size and 255)
    }
    out.write(mask)
    out.write(masked(bytes, mask))
    socket.getOutputStream().write(out.toByteArray())
  }

  companion object {
    private const val ACCEPT = "Sec-WebSocket-Accept:"

    /** What a WebSocket's answer is made with: it's the same for all. */
    private const val MARK = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
    private const val TEXT = 1
    private const val CLOSE = 8
    private const val PING = 9
    private const val PONG = 10
    private const val LAST = 128
    private const val MASKED = 128

    /**
     * Opens one over this connection, and ends with it.
     *
     * `opened` hears of the socket at once, so it can be closed while this still waits.
     */
    @Suppress("MissingUseCall") // whoever opens it closes it
    fun open(net: Network, at: URI, opened: (Socket) -> Unit): Wire {
      val host = at.host ?: throw IOException("OneDrive gave no address for it.")
      val isSafe = at.scheme == "https"
      val port =
        when {
          at.port > 0 -> at.port
          isSafe -> 443
          else -> 80
        }
      val plain = net.socketFactory.createSocket()
      opened(plain)
      plain.connect(InetSocketAddress(net.getByName(host), port), 15_000)
      plain.soTimeout = 20_000
      val socket = if (isSafe) safe(plain, host, port) else plain
      opened(socket)
      val wire = Wire(socket)
      wire.begin(at, if (at.port > 0) "$host:$port" else host)
      return wire
    }

    private fun safe(plain: Socket, host: String, port: Int): SSLSocket {
      val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
      val safe = factory.createSocket(plain, host, port, true) as SSLSocket
      val its = safe.sslParameters
      its.endpointIdentificationAlgorithm = "HTTPS" // that it's really that host
      safe.sslParameters = its
      safe.startHandshake()
      return safe
    }

    private fun masked(bytes: ByteArray, mask: ByteArray): ByteArray =
      ByteArray(bytes.size) { i -> (bytes[i].toInt() xor mask[i and 3].toInt()).toByte() }
  }
}

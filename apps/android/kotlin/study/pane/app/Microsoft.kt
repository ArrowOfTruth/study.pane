package study.pane.app

import android.content.Context
import android.net.Network
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import org.json.JSONException
import org.json.JSONObject

/** Asks Microsoft something, and gives its answer. */
internal object Microsoft {
  private const val CONNECT = 15_000
  private const val READ = 30_000

  /** About what a question itself takes, in bytes. */
  private const val QUESTION = 600L
  private val LINE = Regex("[\r\n]| Trace ID:")

  /** What's asked. */
  class Question(
    /** GET, POST, PUT, or DELETE. */
    val how: String,
    /** Where. */
    val address: String,
    /** What lets the app in. */
    val pass: String? = null,
    /** What kind of thing is sent with it. */
    val type: String? = null,
    /** What's sent with it. */
    val body: ByteArray? = null,
    /** Which part of a file that is. */
    val range: String? = null,
    /** The version it's for: OneDrive refuses it for any other. */
    val version: String? = null,
  ) {
    /** Sends it. */
    fun send(line: HttpURLConnection) {
      line.instanceFollowRedirects = false
      line.setRequestProperty("Accept", "application/json")
      if (pass != null) line.setRequestProperty("Authorization", "Bearer $pass")
      if (version != null) line.setRequestProperty("If-Match", version)
      if (range != null) line.setRequestProperty("Content-Range", range)
      line.requestMethod = how
      if (body != null) {
        line.doOutput = true
        line.setFixedLengthStreamingMode(body.size) // never sent a second time by itself
        if (type != null) line.setRequestProperty("Content-Type", type)
        line.outputStream.write(body)
      }
    }
  }

  /** What it says: its number, its words, how long to wait, and where to go. */
  data class Answer(
    val status: Int,
    val body: JSONObject,
    val wait: String? = null,
    val to: String? = null,
  )

  /** Opens an address on this connection, or on any. */
  @Suppress("Deprecation") // the newer way refuses addresses that OneDrive may give
  fun open(network: Network?, address: String): HttpURLConnection {
    val url = URL(address)
    val line = (network?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
    line.connectTimeout = CONNECT
    line.readTimeout = READ
    line.useCaches = false
    return line
  }

  /**
   * Asks it on this connection.
   *
   * There's none for signing in, which is a few KB, and only when you ask for it.
   */
  fun ask(context: Context, network: Network?, question: Question): Answer {
    val wrong =
      try {
        return asked(context, network, question)
      } catch (e: UnknownHostException) {
        e
      } catch (e: SocketException) {
        e
      } catch (e: SocketTimeoutException) {
        e
      }
    throw Drive.offline(wrong)
  }

  private fun asked(context: Context, network: Network?, question: Question): Answer {
    val line = open(network, question.address)
    var all = QUESTION + (question.body?.size ?: 0)
    try {
      question.send(line)
      val status = line.responseCode
      val from =
        if (status < HttpURLConnection.HTTP_BAD_REQUEST) line.inputStream else line.errorStream
      val bytes = from?.use { it.readBytes() } ?: ByteArray(0)
      all += bytes.size
      return Answer(
        status = status,
        body = body(bytes.decodeToString(), status),
        wait = line.getHeaderField("Retry-After"),
        to = line.getHeaderField("Location"),
      )
    } finally {
      line.disconnect()
      Net.count(context, network, all)
    }
  }

  private fun body(text: String, status: Int): JSONObject =
    try {
      JSONObject(text)
    } catch (e: JSONException) {
      if (status == HttpURLConnection.HTTP_OK) {
        throw IOException(
          "This Wi-Fi may need you to sign in to it first: something else answered for Microsoft.",
          e,
        )
      }
      JSONObject()
    }

  /** Gives the first line of what it says: the rest is only numbers for its own people. */
  fun first(words: String?, or: String?): String =
    LINE.split(words.orEmpty().ifEmpty { or.orEmpty() }, limit = 2).first().trim()
}

package study.pane.app

import java.io.DataInputStream
import java.io.IOException
import java.net.InetAddress
import java.net.Socket
import java.nio.file.Path
import java.security.KeyStore
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import kotlin.concurrent.thread
import study.pane.app.Talk.Companion.begin

/**
 * Stands in for the live line's other side where it's safe (TLS), with the name "localhost".
 *
 * The device trusts it until it's closed. To each that asks it says "hi".
 */
internal class Safe(folder: Path) : AutoCloseable {
  /** How often it was asked something, once that was safe. */
  @Volatile
  var asked: Int = 0
    private set

  private val before = SSLContext.getDefault()
  private val context = context(folder)
  private val server =
    context.serverSocketFactory.createServerSocket(0, 5, InetAddress.getLoopbackAddress())

  /** Where it is. */
  val port: Int = server.localPort

  init {
    SSLContext.setDefault(context)
    thread(name = "safe answers", isDaemon = true) {
      generateSequence(::comes).forEach { line ->
        try {
          line.use(::answer)
        } catch (_: IOException) {
          // the app didn't want to talk to it
        }
      }
    }
  }

  private fun comes(): Socket? =
    try {
      server.accept()
    } catch (_: IOException) {
      null
    }

  private fun answer(line: Socket) {
    @Suppress("MissingUseCall") // it goes with its line
    val from = DataInputStream(line.getInputStream())
    val heads = generateSequence { Answers.read(from) }.takeWhile(String::isNotEmpty).toList()
    if (heads.isEmpty()) return
    asked++
    begin { it.say("hi") }(line, heads)
  }

  override fun close() {
    SSLContext.setDefault(before)
    server.close()
  }

  private companion object {
    const val WORD = "only.a.test"

    /** Makes a key for "localhost", and trusts it. */
    fun context(folder: Path): SSLContext {
      val file = folder.resolve("safe.p12").toFile()
      val tool = Path.of(System.getProperty("java.home"), "bin", "keytool").toString()
      val made =
        ProcessBuilder(
            *arrayOf(tool, "-genkeypair", "-alias", "safe", "-keyalg", "EC"),
            *arrayOf("-dname", "CN=localhost", "-ext", "SAN=dns:localhost"),
            *arrayOf("-keystore", file.path, "-storetype", "PKCS12", "-storepass", WORD),
          )
          .redirectErrorStream(true)
          .start()
      val says = made.inputStream.bufferedReader().use { it.readText() }
      check(made.waitFor() == 0) { says }
      val all = KeyStore.getInstance(file, WORD.toCharArray())
      val keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
      keys.init(all, WORD.toCharArray())
      val trusts = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
      trusts.init(all)
      return SSLContext.getInstance("TLS").apply {
        init(keys.keyManagers, trusts.trustManagers, null)
      }
    }
  }
}

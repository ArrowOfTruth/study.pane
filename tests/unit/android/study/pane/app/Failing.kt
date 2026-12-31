package study.pane.app

import android.net.Network
import java.net.URL
import java.net.URLConnection
import javax.net.SocketFactory

/**
 * A connection on which something goes wrong: for an address that [why] gives something for, and
 * for the live line's own socket when [sockets] says so.
 */
internal class Failing(
  private val sockets: SocketFactory? = null,
  private val why: (URL) -> Exception? = { null },
) : Network() {
  override val socketFactory: SocketFactory
    get() = sockets ?: super.socketFactory

  override fun openConnection(url: URL): URLConnection {
    why(url)?.let { throw it }
    return super.openConnection(url)
  }
}

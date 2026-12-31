package android.net

import java.net.InetAddress
import java.net.URL
import java.net.URLConnection
import javax.net.SocketFactory

/** A connection, and what it can. */
open class Network(@Volatile var can: NetworkCapabilities? = NetworkCapabilities()) {
  /** Opens lines on it. */
  open val socketFactory: SocketFactory
    get() = SocketFactory.getDefault()

  /** Opens an address on it. */
  open fun openConnection(url: URL): URLConnection = url.openConnection()

  /** Gives where a name is. */
  fun getByName(host: String): InetAddress = InetAddress.getByName(host)
}

package android.net

/** The connections of a device: always the same free one. What costs is tested on a tablet. */
@Suppress("UnusedParameter") // it has to be asked just as Android's is
class ConnectivityManager {
  /** The one there is. */
  val activeNetwork: Network = Network()

  /** Whether it may cost something. */
  val isActiveNetworkMetered: Boolean = false

  /** Gives what it can. */
  fun getNetworkCapabilities(network: Network?): NetworkCapabilities = NetworkCapabilities()
}

package android.net

/** The connections of a device: one that's free, until a test says otherwise. */
class ConnectivityManager {
  /** The one there is. */
  val activeNetwork: Network?
    get() = now

  /** Whether it may cost something. */
  val isActiveNetworkMetered: Boolean
    get() = now?.can?.hasCapability(NetworkCapabilities.FREE) == false

  /** Gives what it can, or nothing when it's gone. */
  fun getNetworkCapabilities(network: Network?): NetworkCapabilities? = network?.can

  /** What a test says it's on. */
  companion object {
    /** The one there is, for every one of these. */
    @Volatile var now: Network? = Network()
  }
}

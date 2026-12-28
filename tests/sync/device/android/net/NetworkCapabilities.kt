package android.net

/** What a connection can: this one is Wi-Fi, and free, unless a test says otherwise. */
class NetworkCapabilities(
  private val kind: Int = WIFI,
  private val can: List<Int> = listOf(FREE, HOME),
) {
  /** Says whether it can do this. */
  fun hasCapability(what: Int): Boolean = what in can

  /** Says whether it's of this kind. */
  fun hasTransport(kind: Int): Boolean = kind == this.kind

  /** Android's own numbers. */
  companion object {
    /** Mobile data. */
    const val MOBILE: Int = 0

    /** Wi-Fi. */
    const val WIFI: Int = 1

    /** A cable. */
    const val CABLE: Int = 3

    /** Nobody charges for it. */
    const val FREE: Int = 11

    /** It isn't roaming. */
    const val HOME: Int = 18
  }
}

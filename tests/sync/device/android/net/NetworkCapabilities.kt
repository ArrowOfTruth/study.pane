package android.net

/** What a connection can: this one is Wi-Fi, and free. */
@Suppress("FunctionOnlyReturningConstant", "UnusedParameter") // asked as Android's is
class NetworkCapabilities {
  /** Says whether it can do this. */
  fun hasCapability(what: Int): Boolean = true

  /** Says whether it's of this kind. */
  fun hasTransport(kind: Int): Boolean = kind == WIFI

  private companion object {
    const val WIFI = 1
  }
}

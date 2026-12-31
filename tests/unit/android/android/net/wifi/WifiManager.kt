package android.net.wifi

/** The device's Wi-Fi, as far as listening to what's sent to everyone on it goes. */
class WifiManager {
  /** Gives what lets such messages through while it's held. */
  @Suppress("UnusedParameter") // it has to be asked just as Android's is
  fun createMulticastLock(tag: String): MulticastLock = MulticastLock()

  /** Lets them through while it's held. */
  class MulticastLock {
    /** Whether it is. */
    var isHeld: Boolean = false
      private set

    /** Says whether it's held as often as it was taken. */
    @Suppress("UnusedParameter") // it has to be asked just as Android's is
    fun setReferenceCounted(counted: Boolean) {
      // one release is enough here
    }

    /** Takes it. */
    fun acquire() {
      if (isRefused) throw UnsupportedOperationException("this device has no such thing")
      isHeld = true
    }

    /** Lets it go. */
    fun release() {
      isHeld = false
    }
  }

  /** What a test says of it. */
  companion object {
    /** Whether it can't be had on this device. */
    @Volatile var isRefused: Boolean = false
  }
}

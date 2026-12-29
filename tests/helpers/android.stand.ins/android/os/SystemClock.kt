package android.os

/** The clock that only goes on. */
object SystemClock {
  /** How far a test has moved it on, in ms. */
  @Volatile var ahead: Long = 0

  /** Gives the time in ms. */
  @JvmStatic fun elapsedRealtime(): Long = System.nanoTime() / 1_000_000 + ahead
}

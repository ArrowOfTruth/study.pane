package android.os

/** The clock that only goes on. */
object SystemClock {
  /** Gives the time in ms. */
  @JvmStatic fun elapsedRealtime(): Long = System.nanoTime() / 1_000_000
}

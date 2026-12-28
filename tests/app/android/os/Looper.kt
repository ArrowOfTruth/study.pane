package android.os

/** A thread that does one thing after the other: here there's only the main one. */
class Looper private constructor() {
  /** The only one there is. */
  companion object {
    private val main = Looper()

    /** Gives the main one. */
    @JvmStatic fun getMainLooper(): Looper = main
  }
}

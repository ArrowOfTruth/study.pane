package android.os

/** A thread that does one thing after the other: here there's only the main one. */
class Looper private constructor() {
  /** The only one there is. */
  companion object {
    private val main = Looper()
    private val mine = ThreadLocal<Looper>()

    /** Gives the main one. */
    @JvmStatic fun getMainLooper(): Looper = main

    /** Gives this thread's own, or nothing: only the main one has one. */
    @JvmStatic fun myLooper(): Looper? = mine.get()

    /** Does this as the main thread would. */
    fun <T> asMain(what: () -> T): T {
      val before = mine.get()
      mine.set(main)
      try {
        return what()
      } finally {
        mine.set(before)
      }
    }
  }
}

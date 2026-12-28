package android.util

/** What the app writes down for whoever builds it. What it calls an error is a fault here. */
@Suppress("FunctionOnlyReturningConstant", "UnusedParameter") // asked as Android's is
object Log {
  /** The error. */
  @JvmField @Volatile var wrong: Throwable? = null

  /** Writes down an error. */
  @JvmStatic
  fun e(tag: String?, words: String?, cause: Throwable?): Int {
    wrong = cause
    return 0
  }

  /** Writes down a warning. */
  @JvmStatic fun w(tag: String?, words: String?, cause: Throwable?): Int = 0

  /** Writes down a warning, without a fault. */
  @JvmStatic fun w(tag: String?, words: String?): Int = 0

  /** Writes something down. */
  @JvmStatic fun i(tag: String?, words: String): Int = 0

  /** Writes something down, with a fault that was meant to be possible. */
  @JvmStatic fun i(tag: String?, words: String?, cause: Throwable?): Int = 0
}

package android.system

/** What Android's own calls to the system say when one fails. */
class ErrnoException(call: String) : Exception("$call failed") {
  /** Which fault it is. */
  val errno: Int
    get() = OsConstants.EIO
}

package android.os

/** Which device it is. */
object Build {
  /** Its model. */
  @JvmField var MODEL: String = ""

  /** Its Android. */
  object VERSION {
    /** Its number. */
    const val SDK_INT: Int = 36
  }
}

package android.content.pm

/** What an app is. */
data class PackageInfo(
  /** Its name for Android. */
  @JvmField val packageName: String,
  /** Its version, for people. */
  @JvmField val versionName: String?,
  /** Its version, as a number. */
  val longVersionCode: Long,
)

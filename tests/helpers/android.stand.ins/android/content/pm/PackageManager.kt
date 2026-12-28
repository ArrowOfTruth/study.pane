package android.content.pm

import java.io.File

/** Which apps are on the device: only this one, or not even that. */
@Suppress("UnusedParameter") // it has to be asked just as Android's is
class PackageManager {
  /** There's no such app. */
  class NameNotFoundException : Exception("no such app")

  /** Gives the app that's installed. */
  fun getPackageInfo(name: String, how: Int): PackageInfo = mine ?: throw NameNotFoundException()

  /** Reads an app that isn't installed: here that's a file with its name and its two versions. */
  fun getPackageArchiveInfo(path: String, how: Int): PackageInfo? {
    val says = File(path).readText().split(' ')
    if (says.size != 3) return null
    return PackageInfo(
      packageName = says[0],
      versionName = says[1].ifEmpty { null },
      longVersionCode = says[2].toLong(),
    )
  }

  /** What a test says is there. */
  companion object {
    /** The one that's installed. */
    @Volatile var mine: PackageInfo? = null
  }
}

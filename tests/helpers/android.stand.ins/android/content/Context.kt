package android.content

import android.content.pm.PackageManager
import java.io.File

/**
 * As much of Android's as the app's syncing asks for.
 *
 * What it keeps outlives the app: the disk is the device's own.
 */
open class Context(
  private val folder: File,
  private val disk: MutableMap<String, MutableMap<String, Any>>,
) {
  /** The app's own. */
  open val applicationContext: Context
    get() = this

  /** The folder for its files. */
  open val filesDir: File
    get() = made("files")

  /** The folder for what it can do without. */
  open val cacheDir: File
    get() = made("cache")

  /** The app's name for Android. */
  open val packageName: String
    get() = "study.pane.app"

  /** Which apps are on it. */
  open val packageManager: PackageManager
    get() = PackageManager()

  private fun made(name: String) = File(folder, name).also(File::mkdirs)

  /** Gives its settings of this name. */
  @Suppress("UnusedParameter") // it has to be asked just as Android's is
  open fun getSharedPreferences(name: String, mode: Int): SharedPreferences =
    synchronized(disk) { Settings(disk.getOrPut(name, ::mutableMapOf)) }

  /** Gives one of Android's own parts. */
  open fun <T> getSystemService(type: Class<T>): T = type.getDeclaredConstructor().newInstance()
}

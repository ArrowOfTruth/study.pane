package study.pane.app

import android.content.SharedPreferences
import java.io.File

/** What went wrong, in its own words, or nothing when it has none. */
internal val Throwable.words: String
  get() = message.orEmpty()

/** Gives the text that's kept by this name, or an empty one. */
internal fun SharedPreferences.text(key: String): String = getString(key, null).orEmpty()

/** Makes the folder that this file goes in. */
internal fun File.makeFolder() {
  parentFile?.mkdirs()
}

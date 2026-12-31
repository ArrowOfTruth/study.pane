package android.app

import android.content.Context
import android.content.SharedPreferences
import java.io.File

/** A screen of the app's, as far as what has no screen asks of one: it's all the app's own. */
open class Activity(private val app: Context) : Context(app.filesDir, mutableMapOf()) {
  override val applicationContext: Context
    get() = app

  override val filesDir: File
    get() = app.filesDir

  override val cacheDir: File
    get() = app.cacheDir

  override fun getSharedPreferences(name: String, mode: Int): SharedPreferences =
    app.getSharedPreferences(name, mode)
}

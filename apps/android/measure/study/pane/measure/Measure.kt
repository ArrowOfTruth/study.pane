package study.pane.measure

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.webkit.WebView
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlin.concurrent.thread
import org.jacoco.agent.rt.RT

/**
 * Writes down which lines and branches of the app have run.
 *
 * It's only in the app that's made for measuring the tests (build_app.py --measured), and never in
 * one that goes out. The tests end the app without warning, so what ran is written every little
 * while. Android starts a provider before any screen, so nothing that runs is missed.
 */
internal class Measure : ContentProvider() {
  override fun onCreate(): Boolean {
    val folder = File(checkNotNull(context).filesDir, "measured")
    folder.mkdirs()
    val file = File(folder, "${Process.myPid()}.${System.currentTimeMillis()}.exec")
    thread(isDaemon = true, name = TAG) { write(file) }
    // A web view's page starts at once, so what measures it has to be there before the first one
    WebView.setWebContentsDebuggingEnabled(true)
    val waits = File(folder, "wait")
    val here = File(folder, "here.${Process.myPid()}")
    val end = SystemClock.uptimeMillis() + LONGEST
    while (waits.exists() && !here.exists() && SystemClock.uptimeMillis() < end) {
      SystemClock.sleep(LOOKS)
    }
    if (waits.exists() && !here.exists()) Log.w(TAG, "nothing came to measure the pages")
    return true
  }

  private fun write(file: File) {
    val agent = RT.getAgent()
    val part = File("${file.path}.part")
    while (true) {
      try {
        part.writeBytes(agent.getExecutionData(false))
        Files.move(part.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE)
      } catch (e: IOException) {
        Log.w(TAG, "could not write what ran", e)
      }
      SystemClock.sleep(EVERY)
    }
  }

  override fun query(
    uri: Uri,
    projection: Array<String>?,
    selection: String?,
    selectionArgs: Array<String>?,
    sortOrder: String?,
  ): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<String>?,
  ): Int = 0

  private companion object {
    const val TAG = "measure"

    /** How often it's written, in ms. */
    const val EVERY = 400L

    /** How long the app waits for what measures its pages, and how often it looks, in ms. */
    const val LONGEST = 8000L
    const val LOOKS = 20L
  }
}

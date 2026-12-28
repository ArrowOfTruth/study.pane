package study.pane.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.content.IntentCompat
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.concurrent.thread

/**
 * Files another app shares with the study pane (Android's Share), or a link to a vid.
 *
 * They go to OneDrive, and wait in "Add files" on the computer (windows/adding.js), where you see
 * what each one is before it goes anywhere. Nothing shows but a line that says so: it's over what
 * you were in, and ends as soon as it has them.
 */
internal class ShareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (!Store.ready(this) || !Drive.signedIn(this)) {
      Opener.say(this, "Open the study pane and sign in to OneDrive first.")
      finish()
      return
    }
    // It stays until they're here: what may be read ends with it
    thread {
      Opener.say(this, take())
      runOnUiThread(::finish)
    }
  }

  /** Takes all of it, and says in words how that went. */
  private fun take(): String =
    try {
      val waits = "in Add files, in the study pane on your computer."
      when (val count = taken()) {
        0 -> "There was nothing in it to add."
        1 -> "Added. It waits $waits"
        else -> "$count files added. They wait $waits"
      }
    } catch (e: IOException) {
      failed(e)
    } catch (e: SecurityException) {
      failed(e)
    } catch (e: IllegalStateException) {
      failed(e)
    } catch (e: IllegalArgumentException) {
      failed(e)
    } catch (e: UnsupportedOperationException) {
      failed(e)
    }

  private fun failed(why: Exception): String {
    Log.w("pane", "what was shared", why)
    return "It couldn't be added: ${why.message.orEmpty()}"
  }

  /** Gives the files in it. */
  private fun files(): List<Uri> {
    val name = Intent.EXTRA_STREAM
    val type = Uri::class.java
    val all =
      if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
        IntentCompat.getParcelableArrayListExtra(intent, name, type).orEmpty()
      } else {
        listOfNotNull(IntentCompat.getParcelableExtra(intent, name, type))
      }
    // Only what the other app lets this one read, and nothing of this app's own
    return all.filter { it.scheme == "content" && it.authority != "$packageName.files" }
  }

  /** Takes all of it, and gives how many there were. */
  private fun taken(): Int {
    val time =
      LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd.HHmmss", Locale.ROOT))
    val at = "${Rules.ADDED}${Store.device()}.$time/"
    val root = checkNotNull(Store.root(this))
    val files =
      files().count { file ->
        val path = free(root, at, name(file))
        contentResolver.openInputStream(file)?.use { put(root, path, it) } != null
      }
    val text = if (files == 0) intent.getCharSequenceExtra(Intent.EXTRA_TEXT) else null
    val link = Regex("""https://[^\s"<>]+""").find(text ?: "")?.value ?: return files
    // A vid on YouTube: a link, as Windows keeps one
    val title = intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty().ifEmpty { "Link" }
    val shortcut = listOf("[InternetShortcut]", "URL=$link", "").joinToString("\r\n")
    put(root, free(root, at, clean("$title.url")), shortcut.byteInputStream())
    return files + 1
  }

  /** Keeps all of it or nothing: it's written beside the folder that syncs, and moved there. */
  private fun put(root: File, path: String, from: InputStream) {
    val part = File.createTempFile("shared", ".part", cacheDir)
    val to = File(root, path)
    try {
      part.outputStream().use { from.copyTo(it) }
      if (part.length() == 0L) throw IOException("the file is empty.")
      to.parentFile?.mkdirs()
      Files.move(part.toPath(), to.toPath())
    } finally {
      part.delete()
    }
    Sync.changed(this, path)
  }

  /** Gives what the other app calls it, or else a name by its kind. */
  private fun name(file: Uri): String {
    val columns = arrayOf(OpenableColumns.DISPLAY_NAME)
    val its =
      contentResolver.query(file, columns, null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
    if (its != null) return clean(its)
    val type = MimeTypeMap.getSingleton().getExtensionFromMimeType(contentResolver.getType(file))
    return if (type == null) SHARED else "$SHARED.$type"
  }

  private companion object {
    const val SHARED = "shared"
    const val LONGEST = 100

    /** Gives a name OneDrive and Windows can have, and never a way to another folder. */
    fun clean(name: String): String {
      val its =
        name
          .replace(Regex("""\s*[\\/:*?"<>|\p{Cntrl}#%]+\s*"""), " ")
          .replace(Regex("""^[ .~]+|[ .]+$"""), "")
          .trim()
      val dot = its.lastIndexOf('.')
      return when {
        its.isEmpty() -> SHARED
        its.length <= LONGEST -> its
        dot > its.length - 8 -> its.take(90) + its.drop(dot)
        else -> its.take(LONGEST).trim()
      }
    }

    /** Gives a path that isn't there yet: with a number, if need be. */
    fun free(root: File, at: String, name: String): String {
      val dot = name.lastIndexOf('.')
      val first = if (dot > 0) name.take(dot) else name
      val type = if (dot > 0) name.drop(dot) else ""
      return generateSequence(1) { it + 1 }
        .map { if (it == 1) at + name else "$at$first $it$type" }
        .first { !File(root, it).exists() }
    }
  }
}

package study.pane.app

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File
import java.io.FileNotFoundException

/**
 * Another app that shares files, and does it badly in every way there is.
 *
 * The address says how: study.pane.odd/<how>/<the file's name>.
 */
internal class Odd : ContentProvider() {
  override fun onCreate(): Boolean = true

  override fun query(
    uri: Uri,
    projection: Array<String>?,
    selection: String?,
    selectionArgs: Array<String>?,
    sortOrder: String?,
  ): Cursor? {
    val (how, name) = uri.pathSegments
    if (how == "silent") return null
    val its = MatrixCursor(projection ?: arrayOf("_display_name"))
    if (how != "nameless") its.addRow(arrayOf(name))
    return its
  }

  override fun getType(uri: Uri): String? =
    if (uri.lastPathSegment == "unknown") null else "application/pdf"

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val how = uri.pathSegments.first()
    wrong(how)?.let { throw it }
    val file = File(checkNotNull(context).cacheDir, "odd")
    file.writeText(if (how == "empty") "" else "what's shared")
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  /** Gives what goes wrong, or nothing. */
  private fun wrong(how: String): Exception? =
    when (how) {
      "secret" -> SecurityException("you may not read it")
      "gone" -> FileNotFoundException("it's gone")
      "state" -> IllegalStateException("it isn't ready")
      "argument" -> IllegalArgumentException("that's no file")
      "never" -> UnsupportedOperationException("it never can")
      else -> null
    }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<String>?,
  ): Int = 0

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0

  companion object {
    /** Gives the address of a file that's shared this way. */
    fun file(name: String, how: String = "fine"): Uri =
      Uri.Builder().scheme("content").authority("study.pane.odd").path("/$how/$name").build()
  }
}

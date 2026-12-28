package study.pane.app

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/**
 * Hands one file to the app it opens in, to read and never to change.
 *
 * Such as a study guide to Word, or an update to Android.
 */
internal class Files : ContentProvider() {
  private fun find(uri: Uri): File? = Store.file(checkNotNull(context), path(uri))

  override fun onCreate(): Boolean = true

  override fun getType(uri: Uri): String = Store.type(path(uri))

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw FileNotFoundException("It can only be read")
    val file = find(uri) ?: throw FileNotFoundException(path(uri))
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  override fun query(
    uri: Uri,
    projection: Array<String>?,
    selection: String?,
    selectionArgs: Array<String>?,
    sortOrder: String?,
  ): Cursor {
    val want = projection ?: ALL
    val answer = MatrixCursor(want, 1)
    find(uri)?.let { file ->
      answer.addRow(
        want.map { column ->
          when (column) {
            OpenableColumns.DISPLAY_NAME -> file.name
            OpenableColumns.SIZE -> file.length()
            TYPE -> getType(uri)
            CHANGED -> file.lastModified()
            else -> null
          }
        },
      )
    }
    return answer
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<String>?,
  ): Int = 0

  companion object {
    private const val TYPE = "mime_type"
    private const val CHANGED = "last_modified"
    private val ALL = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE, TYPE, CHANGED)

    /** Gives the address that another app can open such a file by. */
    @JvmStatic
    fun uri(path: String): Uri =
      Uri.Builder().scheme("content").authority("study.pane.app.files").path(path).build()

    private fun path(uri: Uri): String = uri.path.orEmpty().trimStart('/')
  }
}

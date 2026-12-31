package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.graphics.pdf.PdfRendererPreV
import android.graphics.pdf.RenderParams
import android.os.Build
import android.os.ParcelFileDescriptor
import android.util.Log
import android.util.Size
import androidx.annotation.RequiresApi
import androidx.annotation.RequiresExtension
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.Base64

/**
 * A PDF whose pages can be drawn with what's written on them.
 *
 * It's to compare two (CompareActivity), and for the small picture of a class note. Android 15
 * changed the name of what does it.
 */
internal interface Sheets : AutoCloseable {
  /** Gives how many pages it has. */
  fun pages(): Int

  /** Draws a page on this, over all of it. */
  fun draw(page: Int, on: Bitmap)

  /** Gives a page's size, in points. */
  fun size(page: Int): Size

  override fun close()

  @RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
  @RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
  private class Newer(file: ParcelFileDescriptor) : Sheets {
    private val pdf = PdfRenderer(file)

    override fun pages() = pdf.pageCount

    override fun size(page: Int) = pdf.openPage(page).use { Size(it.width, it.height) }

    override fun draw(page: Int, on: Bitmap) {
      pdf.openPage(page).use { it.render(on, null, null, written) }
    }

    override fun close() {
      pdf.close()
    }
  }

  @RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
  private class Older(file: ParcelFileDescriptor) : Sheets {
    private val pdf = PdfRendererPreV(file)

    override fun pages() = pdf.pageCount

    override fun size(page: Int) = pdf.openPage(page).use { Size(it.width, it.height) }

    override fun draw(page: Int, on: Bitmap) {
      pdf.openPage(page).use { it.render(on, null, null, written) }
    }

    override fun close() {
      pdf.close()
    }
  }

  companion object {
    private const val WIDE = 360
    private const val QUALITY = 80
    @RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
    private val written =
      RenderParams.Builder(RenderParams.RENDER_MODE_FOR_DISPLAY)
        .setRenderFlags(
          RenderParams.FLAG_RENDER_STAMP_ANNOTATIONS or
            RenderParams.FLAG_RENDER_HIGHLIGHT_ANNOTATIONS or
            RenderParams.FLAG_RENDER_TEXT_ANNOTATIONS or
            RenderParams.FLAG_RENDER_FREETEXT_ANNOTATIONS,
        )
        .build()

    /** Opens one. */
    @RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
    @Suppress("MissingUseCall") // whoever opens it closes it
    @SuppressLint("ObsoleteSdkInt") // Lint takes the PDF part's version for Android's
    fun of(file: File): Sheets {
      val opened = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
      val isNew = Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM
      return if (isNew) Newer(opened) else Older(opened)
    }

    /**
     * Gives the first page of a class note, small, with what's written on it.
     *
     * It's drawn once for each time the file changes, and kept in the app's own cache. Without one,
     * it's an empty text.
     */
    fun picture(context: Context, path: String): String {
      if (!WkshtActivity.can() || !Note.isNote(path)) return ""
      val file = Store.file(context, path) ?: return ""
      val content = tried("a class note's picture") { small(context, file).readBytes() }
      return content
        ?.let { "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(it) }
        .orEmpty()
    }

    /** Reads something of a PDF, or says in the log why it can't be read, and gives nothing. */
    fun <T> tried(what: String, read: () -> T): T? =
      try {
        read()
      } catch (e: IOException) {
        nothing(what, e)
      } catch (e: IllegalStateException) {
        nothing(what, e)
      } catch (e: IllegalArgumentException) {
        nothing(what, e)
      } catch (e: SecurityException) {
        nothing(what, e) // it has a password
      } catch (e: OutOfMemoryError) {
        nothing(what, e)
      }

    private fun nothing(what: String, why: Throwable): Nothing? {
      Log.w("pane", what, why)
      return null
    }

    @RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
    private fun small(context: Context, file: File): File {
      val folder = File(context.cacheDir, "notes.pictures")
      val picture = File(folder, "${file.name}.${file.lastModified()}.${file.length()}.jpg")
      if (picture.exists()) return picture
      folder.mkdirs()
      folder.listFiles { old -> old.name.startsWith("${file.name}.") }?.forEach(File::delete)
      val bitmap =
        of(file).use { sheets ->
          val size = sheets.size(0)
          val its = createBitmap(width = WIDE, height = WIDE * size.height / size.width)
          its.eraseColor(Color.WHITE)
          sheets.draw(0, its)
          its
        }
      val out = ByteArrayOutputStream()
      bitmap.compress(Bitmap.CompressFormat.JPEG, QUALITY, out)
      // its name says it's right as long as the notes are, so it has to be
      val part = File.createTempFile("picture", ".part", context.cacheDir)
      try {
        part.writeBytes(out.toByteArray())
        Store.settle(part)
        Store.put(from = part, to = picture)
      } finally {
        part.delete()
      }
      return picture
    }
  }
}

package android.graphics.pdf

import android.os.ParcelFileDescriptor
import java.io.IOException

/** Stands in for Android's PDF reader. A test's file begins with how many pages it has. */
class PdfRenderer(file: ParcelFileDescriptor) : AutoCloseable {
  /** How many there are. */
  val pageCount: Int =
    file.file.readText().substringBefore(' ').toIntOrNull()
      ?: throw IOException("file not in PDF format or corrupted")

  override fun close() {
    // nothing is held open
  }
}

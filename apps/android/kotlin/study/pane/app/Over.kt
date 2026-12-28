package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.SparseArray
import android.view.View
import androidx.core.graphics.createBitmap
import androidx.core.util.size
import androidx.core.view.isVisible
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** The answers laid over the wksht: each answer page exactly over its question page. */
@SuppressLint("ViewConstructor") // only this app's code makes one
internal class Over(context: Context, private val file: File) : View(context) {
  /** The only thread that touches the PDF. */
  private val work = Executors.newSingleThreadExecutor()
  private val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
  private val white = Paint().apply { color = Color.WHITE }
  private val places = mutableMapOf<Int, RectF>()
  private val drawn = mutableMapOf<Int, Bitmap>()

  /** How wide each page was asked for. */
  private val asked = mutableMapOf<Int, Int>()
  private var pdf: PdfRenderer? = null

  init {
    visibility = GONE
  }

  /** Says whether they show. */
  fun on(): Boolean = isVisible

  /** Hears where each question page is now, in this view. */
  fun place(pages: SparseArray<RectF>, first: Int, count: Int) {
    places.clear()
    for (i in 0 until pages.size) {
      val page = pages.keyAt(i)
      if (page in first until first + count) places[page] = RectF(pages.valueAt(i))
    }
    if (on()) {
      sharpen()
      invalidate()
    }
  }

  /** Shows them, or puts them away. */
  fun show(on: Boolean) {
    visibility = if (on) VISIBLE else GONE
    if (on) {
      sharpen()
    } else {
      drawn.clear()
      asked.clear()
    }
  }

  /** Has the pages that show drawn, sharp enough for the size they are now. */
  private fun sharpen() {
    val gone = drawn.keys - places.keys
    drawn.keys.removeAll(gone)
    asked.keys.removeAll(gone)
    for ((page, place) in places) {
      val wide = min(WIDEST, place.width().roundToInt())
      val had = asked[page]
      if (wide <= 0 || had != null && had >= wide * 0.9 && had <= wide * 2) continue
      asked[page] = wide
      work.execute {
        val bitmap = Sheets.tried("answers") { drawn(page, wide) }
        post {
          if (on() && page in places && bitmap != null) {
            drawn[page] = bitmap
            invalidate()
          }
        }
      }
    }
  }

  @Suppress("MissingUseCall") // it stays open until close
  private fun drawn(page: Int, wide: Int): Bitmap? {
    val pdf = pdf ?: open().also { pdf = it }
    if (page >= pdf.pageCount) return null
    return pdf.openPage(page).use { its ->
      val high = max(1, (wide.toFloat() * its.height / its.width).roundToInt())
      val bitmap = createBitmap(width = wide, height = high)
      bitmap.eraseColor(Color.WHITE)
      its.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
      bitmap
    }
  }

  private fun open() =
    PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY))

  override fun onDraw(canvas: Canvas) {
    for ((page, place) in places) {
      canvas.drawRect(place, white)
      drawn[page]?.let { canvas.drawBitmap(it, null, place, smooth) }
    }
  }

  /** Puts them away for good. */
  fun close() {
    work.execute { pdf?.close() }
    work.shutdown()
  }

  private companion object {
    const val WIDEST = 4096
  }
}

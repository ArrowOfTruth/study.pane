package study.pane.app

import android.view.MotionEvent
import androidx.pdf.view.PdfView

/**
 * The library's handle at a page's right edge.
 *
 * It has the page's number beside it, which the bar says already, so it's out of sight except while
 * you drag it.
 */
internal class Grip(private val pdf: PdfView) {
  private val beside = pdf.fastScrollPageIndicatorMarginEnd

  init {
    show(on = false)
  }

  /** Takes each touch on the window, before the page gets it. */
  fun touch(event: MotionEvent) {
    when (event.actionMasked) {
      MotionEvent.ACTION_UP,
      MotionEvent.ACTION_CANCEL -> show(on = false)
      MotionEvent.ACTION_DOWN -> {
        val at = IntArray(2)
        pdf.getLocationInWindow(at)
        val (left, top) = at
        pdf.fastScroller?.let {
          show(it.isPointOnThumb(x = event.x - left, y = event.y - top, viewWidth = pdf.width))
        }
      }
    }
  }

  private fun show(on: Boolean) {
    val to = if (on) beside else AWAY
    if (pdf.fastScrollPageIndicatorMarginEnd != to) {
      pdf.fastScrollPageIndicatorMarginEnd = to
    }
  }

  private companion object {
    /** How many pixels past the edge it waits. */
    const val AWAY = -100_000
  }
}

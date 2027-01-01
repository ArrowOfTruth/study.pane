package study.pane.app

import android.os.Build
import android.os.SystemClock
import android.view.MotionEvent
import androidx.annotation.RequiresExtension
import androidx.ink.authoring.InProgressStrokeId
import androidx.ink.strokes.Stroke
import androidx.pdf.annotation.PageInfoProvider
import androidx.pdf.ink.WetStrokesViewTouchHandler

/**
 * What the pen has written that isn't on its page yet, place by place.
 *
 * The ink library draws it, and hands each stroke over once it's done. It can fail to, and then it
 * still shows what it doesn't give (Guard has one such fault). So it's noted here too, and what
 * doesn't come is made from that.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Wet(private val brush: WetStrokesViewTouchHandler) {
  /** One stroke, and whether the pen was lifted. down: when it came down, which it's known by. */
  private class Line(val id: InProgressStrokeId, val down: Long, val traced: Traced) {
    var isDone = false
      private set

    /** When it was lifted. */
    var end = 0L
      private set

    /** Whether it's on its way to its page without the library. */
    var isGiven = false

    fun ends() {
      isDone = true
      end = SystemClock.uptimeMillis()
    }
  }

  /** When the pen came down for each that isn't on its page yet, also once it's let go of here. */
  private val downs = mutableMapOf<InProgressStrokeId, Long>()

  /** When the pen came down for the last one that the library began. */
  var began: Long = 0
    private set

  private val lines = mutableListOf<Line>()

  /** Says whether there's anything. */
  fun isAny(): Boolean = lines.isNotEmpty()

  /** Hears what the pen did, right after the library has. A mark along words has no ink. */
  fun hear(event: MotionEvent, isMark: Boolean) {
    val now = its(Reflected.STROKE) as? InProgressStrokeId
    val action = event.actionMasked
    when {
      isMark || action == MotionEvent.ACTION_CANCEL -> forget()
      action == MotionEvent.ACTION_DOWN -> begin(now, event)
      else -> {
        val line = lines.lastOrNull()?.takeIf { !it.isDone } ?: return
        // It was lifted, or the library has ended it at the edge of the page, before this place
        if (now !== line.id) line.ends()
        if (!line.isDone || action == MotionEvent.ACTION_UP) line.traced.add(event)
      }
    }
  }

  private fun begin(now: InProgressStrokeId?, event: MotionEvent) {
    forget() // the library lets go of one that never ended
    val page = its(Reflected.STROKE_PAGE) as? PageInfoProvider.PageInfo
    if (now == null || page == null) return
    val traced = Traced(brush.brushForInking, down = event, toPage = page.viewToPageTransform)
    traced.add(event)
    lines += Line(id = now, down = event.downTime, traced = traced)
    downs[now] = event.downTime
    began = event.downTime
  }

  /** Lets go of the one the pen is on. */
  private fun forget() {
    val its = lines.filterNot { it.isDone }
    lines.removeAll(its)
    for (line in its) downs.remove(line.id)
  }

  private fun its(name: Reflected) = History.find(name, of = brush)

  /** Hears that these are on their way to their pages: each goes there once. */
  fun given(ids: Set<InProgressStrokeId>) {
    for (line in lines) if (line.id in ids) line.isGiven = true
  }

  /** Hears that these are on their pages. */
  fun placed(ids: List<InProgressStrokeId>) {
    lines.removeAll { it.id in ids }
    downs -= ids.toSet()
  }

  /** Lets go of all of it: the library has given everything it had. */
  fun clear() {
    lines.clear()
  }

  /** Makes them, in order: also the one the pen is still on, or only those that are done. */
  fun strokes(isAll: Boolean): Map<InProgressStrokeId, Stroke> =
    lines.filter { (isAll || it.isDone) && !it.isGiven }.associate { it.id to it.traced.stroke() }

  /** Gives when the pen came down for it, until it's on its page. */
  fun down(id: InProgressStrokeId): Long? = downs[id]

  /** Gives when the first was lifted that isn't on its way to its page yet, if there's one. */
  fun first(): Long? = lines.firstOrNull { it.isDone && !it.isGiven }?.end
}

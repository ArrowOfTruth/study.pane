package study.pane.app

import android.graphics.Matrix
import android.view.MotionEvent
import androidx.ink.brush.Brush
import androidx.ink.brush.InputToolType
import androidx.ink.strokes.ImmutableStrokeInputBatch
import androidx.ink.strokes.InProgressStroke
import androidx.ink.strokes.MutableStrokeInputBatch
import androidx.ink.strokes.Stroke
import kotlin.math.PI

/**
 * A stroke as the pen drew it: with which brush, and where on its page.
 *
 * It's noted beside the ink library, which draws it and may not hand it over. toPage: how a place
 * on the screen becomes one on the page, as it was when the pen came down.
 */
internal class Traced(private val brush: Brush, down: MotionEvent, toPage: Matrix) {
  private val places = MutableStrokeInputBatch()
  private val began = down.eventTime
  private val toPage = Matrix(toPage)
  private val at = FloatArray(2)
  private val coords = MotionEvent.PointerCoords()

  /** Notes each place of a touch, or only the first when that's where the stroke ends. */
  fun add(event: MotionEvent, isOnlyFirst: Boolean = false) {
    for (i in 0..if (isOnlyFirst) 0 else event.historySize) {
      val isPast = i < event.historySize
      if (isPast) {
        event.getHistoricalPointerCoords(0, i, coords)
      } else {
        event.getPointerCoords(0, coords)
      }
      add(if (isPast) event.getHistoricalEventTime(i) else event.eventTime)
    }
  }

  private fun add(time: Long) {
    at[0] = coords.x
    at[1] = coords.y
    toPage.mapPoints(at)
    try {
      places.add(
        type = InputToolType.STYLUS,
        x = at[0],
        y = at[1],
        elapsedTimeMillis = time - began,
        pressure = coords.pressure.coerceIn(0f, 1f),
        tiltRadians = coords.getAxisValue(MotionEvent.AXIS_TILT).coerceIn(0f, UPRIGHT),
      )
    } catch (_: IllegalArgumentException) {
      // the same place twice, which the library leaves out too
    }
  }

  /** Makes it. Once nothing is added anymore, any thread may. */
  fun stroke(): Stroke {
    val its = InProgressStroke()
    its.start(brush)
    its.enqueueInputs(places, ImmutableStrokeInputBatch.EMPTY)
    its.finishInput()
    its.updateShape()
    return its.toImmutable()
  }

  private companion object {
    /** How far a pen can lean at most. */
    const val UPRIGHT = (PI / 2).toFloat()
  }
}

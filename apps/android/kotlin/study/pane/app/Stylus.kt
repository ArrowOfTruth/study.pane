package study.pane.app

import android.view.MotionEvent

/** Tells the pen from a finger, also where Samsung has numbers of its own. */
internal object Stylus {
  /** Some Samsung versions' own numbers for a stroke, while the pen's button is held. */
  private val SAMSUNG =
    mapOf(
      211 to MotionEvent.ACTION_DOWN,
      212 to MotionEvent.ACTION_UP,
      213 to MotionEvent.ACTION_MOVE,
      214 to MotionEvent.ACTION_CANCEL,
    )

  /** Says whether a touch is the pen's. */
  fun isPen(event: MotionEvent): Boolean =
    event.getToolType(0) == MotionEvent.TOOL_TYPE_STYLUS ||
      event.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER

  /**
   * Gives a touch with Samsung's own number as a plain one, which every screen understands.
   *
   * It gives nothing for any other. The plain one is to be recycled.
   */
  fun plain(event: MotionEvent): MotionEvent? {
    val action = SAMSUNG[event.actionMasked]
    if (action == null || !isPen(event)) return null
    return MotionEvent.obtain(event).also { it.action = action }
  }

  /**
   * Gives some of a touch's places as a touch of their own, which is to be recycled.
   *
   * Android hands over several places at once when the screen was busy: `historySize` older ones,
   * and the newest after them. `put` may move each place.
   */
  fun part(
    event: MotionEvent,
    places: IntRange,
    action: Int,
    put: (MotionEvent.PointerCoords) -> Unit = {},
  ): MotionEvent {
    val who = MotionEvent.PointerProperties().also { event.getPointerProperties(0, it) }
    val at = MotionEvent.PointerCoords()
    val here = arrayOf(at)
    val load = { i: Int ->
      val isPast = i < event.historySize
      if (isPast) event.getHistoricalPointerCoords(0, i, at) else event.getPointerCoords(0, at)
      put(at)
      if (isPast) event.getHistoricalEventTime(i) else event.eventTime
    }
    val part =
      MotionEvent.obtain(
        event.downTime,
        load(places.first),
        action,
        1,
        arrayOf(who),
        here,
        event.metaState,
        event.buttonState,
        1f,
        1f,
        event.deviceId,
        event.edgeFlags,
        event.source,
        event.flags,
      )
    for (i in places.drop(1)) {
      val time = load(i)
      part.addBatch(time, here, event.metaState)
    }
    return part
  }
}

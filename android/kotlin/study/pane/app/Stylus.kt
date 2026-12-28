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
}

package study.pane.app

import android.os.SystemClock

/** Knows when the pen was last at work on the wksht. Syncing asks too, on a thread of its own. */
internal class Rest {
  /** Whether the pen or a finger is down. */
  @Volatile var isDown: Boolean = false

  /** When the wksht was touched last, and when the pen was last over it. */
  @Volatile private var touched = 0L
  @Volatile private var hovered = 0L

  /** Hears that the wksht is touched. */
  fun touch() {
    touched = SystemClock.uptimeMillis()
  }

  /** Hears that the pen is over it. */
  fun hover() {
    hovered = SystemClock.uptimeMillis()
  }

  /** Lets the page turn at once. */
  fun forget() {
    touched = 0
  }

  /** Says whether it hasn't been touched for so many ms. */
  fun isStill(time: Long): Boolean = !isDown && SystemClock.uptimeMillis() - touched > time

  /** Says whether the pen hasn't been over it for so many ms. */
  fun isAway(time: Long): Boolean = SystemClock.uptimeMillis() - hovered > time

  /** Says whether the page may turn by itself. */
  fun isFree(): Boolean = isStill(QUIET) && isAway(QUIET)

  private companion object {
    /** How long it's without the pen before that, in ms. */
    const val QUIET = 3000L
  }
}

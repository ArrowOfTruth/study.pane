package study.pane.app

import android.os.SystemClock

/**
 * Says whether something that comes onto its page late is still waited for.
 *
 * That's what the lasso has moved (Lasso), and a mark along words. The library reads those words
 * again once the pen is lifted, and only then puts the mark on its page. Each reading is a job of
 * its own, and one that fails ends too. One that never ends is no longer waited for after a while.
 */
internal class Marking(private val now: () -> Long = SystemClock::uptimeMillis) {
  /** When each was seen first. */
  private val since = mutableMapOf<Any, Long>()

  /** Says whether one of these, which are all there are now, is waited for. */
  fun isBusy(all: Set<Any>): Boolean {
    since.keys.retainAll(all)
    for (its in all - since.keys) since[its] = now()
    return since.values.any { now() - it < LONGEST }
  }

  companion object {
    /** How long one is waited for, in ms: as long as a save waits for ink (Saves). */
    const val LONGEST: Long = 10_000
  }
}

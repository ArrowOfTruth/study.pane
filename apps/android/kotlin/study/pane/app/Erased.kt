package study.pane.app

import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.annotation.RequiresExtension
import kotlin.math.max
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Takes what you erased out of the PDF a little at a time, before the save that does the rest.
 *
 * Android takes strokes out of a PDF one by one, and reads all of the page again before each. A
 * line of wide pencil is some twenty of them, so after a lot was erased that can take many seconds,
 * and in a save the pen has to wait that long. Here it doesn't: nothing the library keeps changes,
 * so you can write, erase, and undo all the while, and the file stays as it is until the save.
 *
 * If something is undone that was taken out already, the PDF is read from the file again, and it's
 * as if none of it had been.
 *
 * When you leave, or it goes on for too long, all that's left on a page goes in one step. That's
 * sooner done, and it's still beside all else: the save itself does it on the main thread then, and
 * after five seconds without an answer Android can end the app. Only when a step fails, or that
 * takes too long as well, does the save do what's left by itself, as it does with a few.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Erased(private val undo: History, private val steady: Steady) {
  /** Whether a step is under way. */
  var isOn: Boolean = false
    private set

  /** It goes on when the wksht is left: the save waits for it. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  /** Google's library can fail in any way at all: that never ends the app. */
  private val says = CoroutineExceptionHandler { _, e ->
    Log.w("pane", "the save takes out the rest of what's erased by itself", e)
  }

  /** How many are taken out at once: as many as the last step says there's time for. */
  private var size = FIRST

  /** When the first step of this save began, and how often it was all put back since. */
  private var began: Long? = null
  private var backs = 0

  /** How many steps of this save have failed. */
  private var fails = 0

  /**
   * Says whether a step goes on, and begins one when there's a lot to take out.
   *
   * `then` comes after it: that's for looking again whether it's time to save. When it has to be
   * saved right now, there's only one for each page.
   */
  fun goesOn(isNow: Boolean, then: () -> Unit): Boolean {
    if (isOn) return true
    val step = next(isNow)
    if (step == null) {
      began = null
      backs = 0
      fails = 0
      return false
    }
    began = began ?: SystemClock.uptimeMillis()
    isOn = true
    scope.launch {
      // One that failed or was called off counts as put back, and the save goes on
      val its = scope.launch(Dispatchers.IO + says) { step() }
      its.join()
      if (its.isCancelled) {
        backs++
        fails++
      }
      isOn = false
      then()
    }
    return true
  }

  /** Gives what to do before the save, if there's something. */
  private fun next(isNow: Boolean): (suspend () -> Unit)? {
    val erased = undo.erased()
    val taken = steady.taken()
    val isBack = taken.any { (page, its) -> !erased[page].orEmpty().containsAll(its) }
    if (isBack) {
      return {
        backs++
        steady.back()
      }
    }
    val left = erased.mapValues { (page, its) -> its - taken[page].orEmpty() }
    val time = began?.let { SystemClock.uptimeMillis() - it } ?: 0
    val isOver = if (isNow) fails > 0 else backs > BACKS || time > LATEST
    if (isOver || left.values.sumOf { it.size } <= if (isNow) FIRST else size) return null
    val (page, its) = left.entries.first { it.value.isNotEmpty() }
    val isWhole = isNow || time > LONGEST
    return { take(page, erased.getValue(page), if (isWhole) its.size else size) }
  }

  private suspend fun take(page: Int, erased: List<String>, most: Int) {
    val took = steady.take(page, erased, most)
    if (most > size) return // it was all of the page: that says nothing about a few
    // Reading a full page can take longer than the goal: as few reads as that's worth, then
    val goal = max(GOAL, took.find)
    size = (size * goal / max(1, took.out)).toInt().coerceIn(1, size * MORE)
  }

  private companion object {
    /** How many the first step takes out, and how many times as many the next one can. */
    const val FIRST = 4
    const val MORE = 4

    /** How long a step is to take them out, in ms: a page you turn to is shown after it. */
    const val GOAL = 1000L

    /**
     * How long they can go on by a few, in ms, and when the save does the rest by itself.
     *
     * In between, all that's left on a page is taken out at once.
     */
    const val LONGEST = 60_000L
    const val LATEST = 120_000L

    /** How often the PDF can be read again for one save, as something was undone. */
    const val BACKS = 2
  }
}

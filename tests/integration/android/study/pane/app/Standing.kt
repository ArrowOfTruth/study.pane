package study.pane.app

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * How long the screen's own thread is busy, and how long it waits for something, and where.
 *
 * Only what it waits for is the app's alone: another thread, a lock, or a time. How long it takes
 * to draw, to open something, or to hear from Android is up to the computer that the virtual tablet
 * is on. So is how long the tablet stands still as a whole, and then nothing here can look either.
 */
internal class Standing {
  /** One that took long: for how long, in ms, and where it stood for most of it. */
  private data class Busy(val ms: Long = 0, val where: String = "nowhere")

  private val looper = Looper.getMainLooper()
  private val handler = Handler(looper)
  private var all = Busy()
  private var waiting = Busy()

  /** Looks so many times, a bit after one another. It fails when it waits too long. */
  fun looks(times: Int) {
    repeat(times) {
      look()
      SystemClock.sleep(STEP)
    }
  }

  /** Looks until it's so, and gives how long that took, without what it was busy with. */
  fun looks(what: String, isSo: () -> Boolean): Long {
    val end = SystemClock.uptimeMillis() + LONGEST
    var ms = 0L
    while (!isSo()) {
      check(SystemClock.uptimeMillis() < end) { "never happened: $what" }
      ms += look()
      val last = SystemClock.uptimeMillis()
      SystemClock.sleep(STEP)
      ms += since(last)
    }
    return ms
  }

  /** Gives how long it waited, in ms. */
  private fun look(): Long {
    val from = SystemClock.uptimeMillis()
    val done = CountDownLatch(1)
    handler.post { done.countDown() }
    val places = mutableMapOf<String, Long>()
    val waits = mutableMapOf<String, Long>()
    var last = from
    while (!done.await(STEP, TimeUnit.MILLISECONDS)) {
      val stack = looper.thread.stackTrace
      val state = looper.thread.state
      val now = SystemClock.uptimeMillis()
      val where = "$state ${stack.take(DEEP).joinToString(" < ", transform = ::short)}"
      places[where] = places.getOrDefault(where, 0) + now - last
      if (state != Thread.State.RUNNABLE) {
        waits[where] = waits.getOrDefault(where, 0) + since(last)
      }
      last = now
      waiting = longer(waiting, ms = waits.values.sum(), waits)
      check(waiting.ms < MOST) { "the screen waits: $waiting" }
    }
    all = longer(all, ms = SystemClock.uptimeMillis() - from, places)
    return waits.values.sum()
  }

  private fun longer(than: Busy, ms: Long, places: Map<String, Long>): Busy {
    if (ms <= than.ms) return than
    return Busy(ms, places.maxByOrNull { it.value }?.key ?: "nowhere for long")
  }

  private fun short(its: StackTraceElement) =
    "${its.className.substringAfterLast('.')}.${its.methodName}"

  /** Says what was the longest, and where. */
  override fun toString(): String =
    "the screen was busy for ${all.ms} ms at most, in ${all.where}; " +
      "and it waited for ${waiting.ms} ms at most, in ${waiting.where}"

  companion object {
    private const val STEP = 10L
    private const val DEEP = 8

    /** Nobody who looks every few ms is away for so long, in ms. */
    private const val STILL = 50L
    private const val LONGEST = 20_000L

    /** How long the app may have the screen wait, in ms. */
    private const val MOST = 500L

    /** Gives how long that is, in ms. If it's long, the tablet stood still: that doesn't count. */
    fun since(last: Long): Long = (SystemClock.uptimeMillis() - last).coerceAtMost(STILL)
  }
}

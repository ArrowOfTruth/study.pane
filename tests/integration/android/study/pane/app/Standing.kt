package study.pane.app

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * How long the screen's own thread is busy, and where it stands then.
 *
 * Android's own drawing is counted apart: how long that takes is up to the computer that the
 * virtual tablet is on. Anything else is the app's: its own code, also when that draws, and
 * whatever it waits for.
 */
internal class Standing {
  /** One that took long: for how long, in ms, and where it stood for most of it. */
  private data class Busy(val ms: Long = 0, val where: String = "nowhere")

  private val looper = Looper.getMainLooper()
  private val handler = Handler(looper)
  private var all = Busy()
  private var apart = Busy()

  /** Looks so many times, a bit after one another. It fails when the app takes too long. */
  fun looks(times: Int) {
    repeat(times) {
      look()
      SystemClock.sleep(STEP)
    }
  }

  private fun look() {
    val from = SystemClock.uptimeMillis()
    val done = CountDownLatch(1)
    handler.post { done.countDown() }
    val places = mutableMapOf<String, Long>()
    val others = mutableMapOf<String, Long>()
    var last = from
    while (!done.await(STEP, TimeUnit.MILLISECONDS)) {
      val stack = looper.thread.stackTrace
      val state = looper.thread.state
      val now = SystemClock.uptimeMillis()
      val where = "$state ${stack.take(DEEP).joinToString(" < ", transform = ::short)}"
      places[where] = places.getOrDefault(where, 0) + now - last
      if (state != Thread.State.RUNNABLE || !isDrawing(stack)) {
        others[where] = others.getOrDefault(where, 0) + now - last
      }
      last = now
      apart = longer(apart, ms = others.values.sum(), others)
      check(apart.ms < MOST) { "the screen waits, and not to draw: $apart" }
    }
    all = longer(all, ms = SystemClock.uptimeMillis() - from, places)
  }

  private fun longer(than: Busy, ms: Long, places: Map<String, Long>): Busy {
    if (ms <= than.ms) return than
    return Busy(ms, places.maxByOrNull { it.value }?.key ?: "nowhere for long")
  }

  private fun isDrawing(stack: Array<StackTraceElement>) =
    stack.none { it.className.startsWith("study.pane.") } &&
      stack.any { it.className in DRAWS || it.methodName == "performDraw" }

  private fun short(its: StackTraceElement) =
    "${its.className.substringAfterLast('.')}.${its.methodName}"

  /** Says what was the longest, and where. */
  override fun toString(): String =
    "the screen was busy for ${all.ms} ms at most, in ${all.where}; " +
      "and apart from drawing for ${apart.ms} ms, in ${apart.where}"

  private companion object {
    const val STEP = 10L
    const val DEEP = 8

    /** How long the app may keep the screen busy, in ms. */
    const val MOST = 500L
    val DRAWS =
      setOf("android.graphics.HardwareRenderer", "android.graphics.HardwareBufferRenderer")
  }
}

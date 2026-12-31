package study.pane.app

import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import java.io.File
import kotlin.math.max

/**
 * Only measures: you leave a wksht after a lot was erased, before a save or in the middle of it.
 *
 * It says how long nothing answers, how long it takes until all is in the file, and what is.
 */
internal class Leaving(private val on: Inside) {
  private var its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  /** What was in the file before you left, for the look at it afterwards. */
  private val kept = File(on.targetContext.filesDir, "leaving.pdf")

  private class Beats : Runnable {
    private val main = Handler(Looper.getMainLooper())
    private var last = SystemClock.uptimeMillis()
    var longest = 0L

    override fun run() {
      val now = SystemClock.uptimeMillis()
      longest = max(longest, now - last)
      last = now
      main.postDelayed(this, 10)
    }

    fun starts() {
      last = SystemClock.uptimeMillis()
      main.post(this)
    }

    fun ends() {
      main.removeCallbacks(this)
      longest = max(longest, SystemClock.uptimeMillis() - last)
    }
  }

  private fun until(ms: Long, isSo: () -> Boolean): Boolean {
    val end = SystemClock.uptimeMillis() + ms
    while (SystemClock.uptimeMillis() < end) {
      if (on.main(isSo)) return true
      SystemClock.sleep(20)
    }
    return false
  }

  /**
   * How many lines of wide pencil are erased, whether they're taken out in steps, how many ms after
   * the save began you leave (-1: there was none yet), and how: home, back, or icon.
   */
  fun run(case: String) {
    if (kept.exists()) return looks(case)
    val (count, steps, time, how) = case.split(" ")
    val lines = count.toInt()
    val isTaking = steps.toBoolean()
    val at = time.toLong()
    on.main { Its(its.desk.pens).call("use", Ink.of("PENCIL 12 #0000DD")) }
    repeat(lines) { line ->
      val y = 200f + 20 * line
      its.pen(*Array(40) { 20f + 14f * it to y + it % 5 * 3 }, end = MotionEvent.ACTION_UP)
    }
    on.wait("on its page") { !its.sheet.isDrawing() }
    on.main { its.desk.saves.save() }
    on.wait("saved", its::isSaved)
    on.close(its.screen)
    its = Penned(on)
    its.rests()
    val all = its.all().size
    val way = List(lines) { 206f + 20 * it }.flatMap { listOf(10f to it, 580f to it) }
    its.drag(*way.toTypedArray(), end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait("rubbed") { !its.desk.rub.isBusy() && !its.undo.isBusy }
    its.rests()
    if (!isTaking) Its(its.sheet).set("erased", null)
    its.write(its.stroke(x = 700f, y = 700f))
    on.main { Its(its.desk.pens).call("use", Ink.of("PEN 2 #000000")) }
    val began = SystemClock.uptimeMillis()
    if (at >= 0) {
      on.main {
        its.desk.rest.forget()
        its.desk.saves.save()
      }
      SystemClock.sleep(at)
      its.pen(700f to 100f, 740f to 100f, 780f to 100f, end = MotionEvent.ACTION_UP)
    }
    kept.writeBytes(file.readBytes())
    val beats = Beats()
    val left = SystemClock.uptimeMillis()
    on.main { beats.starts() }
    val old = its
    if (how == "back") on.main(old.screen::leave) else old.home()
    val gone = SystemClock.uptimeMillis() - left
    if (how == "end") {
      val isOn = until(5_000) { old.sheet.isTakingOut() }
      SystemClock.sleep(300)
      Log.i("pane", "TIMED ended in the one step: ${isOn && on.main { old.sheet.isTakingOut() }}")
      SystemClock.sleep(100) // the log gets it
      Process.killProcess(Process.myPid())
    }
    if (how == "icon") {
      on.main(old.screen::finish)
      until(30_000) { old.screen.isDestroyed }
    }
    val closed = SystemClock.uptimeMillis() - left
    val isOver =
      until(40_000) {
        old.isSaved() || !old.desk.saves.isUnderWay() && old.desk.saves.failure != null
      }
    val over = SystemClock.uptimeMillis() - began
    on.main(beats::ends)
    val written = Held.written(file)
    val said =
      "TIMED $lines lines, $all pieces, steps: $isTaking, left after $at ms by $how: " +
        "Home came after $gone ms, closed: ${old.screen.isDestroyed} ($closed ms), " +
        "over: $isOver after $over ms since the save began, the longest nothing answered " +
        "${beats.longest} ms. In the file: ${written.size}, of those written " +
        "${written.count { it.place.left > 690 }} of ${if (at >= 0) 2 else 1}"
    Log.i("pane", said)
    if (how == "home") on.close(old.screen)
    val opens = SystemClock.uptimeMillis()
    its = Penned(on)
    Log.i("pane", "TIMED opened again after ${SystemClock.uptimeMillis() - opens} ms")
    on.close(its.screen)
  }

  /** The same test once more, when the app has begun anew: what's in the wksht now. */
  private fun looks(case: String) {
    val isSame = kept.readBytes().contentEquals(file.readBytes())
    kept.delete()
    val written = Held.written(file).map { it.place.left }
    val there = its.places().map { it.left }
    Log.i(
      "pane",
      "TIMED $case, looked at anew: the file is as before: $isSame. In the file ${written.size}, " +
        "written since ${written.count { it > 690 }}. On the page ${there.size}, " +
        "written since ${there.count { it > 690 }}",
    )
    on.close(its.screen)
  }
}

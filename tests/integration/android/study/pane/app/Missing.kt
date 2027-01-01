package study.pane.app

import android.os.Process
import android.os.SystemClock
import android.view.MotionEvent

/**
 * A newer library doesn't have one of the names the app reaches for (Reflected).
 *
 * It's in the log then, once, by its name. The app does without where it can, and all that's
 * written is kept. All the other names are there, also after R8 has made the app small.
 */
internal class Missing(private val on: Inside) {
  /** Does all of it. Nothing may have looked for a name before. */
  fun run() {
    Its(Reflected.PEN_SETTER).set("method", to = NONE)
    val its = Penned(on)
    check(Its(its.sheet).find("lends") == null) { "it has what isn't there" }
    writes(its)
    on.close(its.screen)
    val again = Penned(on) // it looks for it once more, and doesn't say so again
    again.has(1)
    on.close(again.screen)
    val said = said()
    check(said.size == 1 && said.single().endsWith("${Reflected.PEN_SETTER}")) { "it said $said" }
    val gone =
      Reflected.entries.filter {
        it != Reflected.PEN_SETTER && it.isHere() && !it.isThere()
      }
    check(gone.isEmpty()) { "R8 left these out, or changed their names: $gone" }
  }

  /** Writes, marks, takes back, does again, and erases. One stroke of it stays, and is saved. */
  private fun writes(its: Penned) {
    draws(its, "PEN 4 #000000", y = FIRST)
    its.has(1)
    draws(its, "HIGHLIGHTER 24 #FFFF00", y = SECOND)
    its.has(2)
    on.main { its.sheet.step(forward = false) }
    its.has(1)
    on.main { its.sheet.step(forward = true) }
    its.has(2)
    val across = arrayOf(LEFT + 20 to FIRST - 20, LEFT + 20 to FIRST + 20)
    its.drag(*across, end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait("the end of the rub") { !its.desk.rub.isBusy() }
    its.has(1)
    on.main { its.desk.saves.save() }
    on.wait("it's saved", its::isSaved)
  }

  private fun draws(its: Penned, pen: String, y: Float) {
    on.main { Its(its.desk.pens).call("use", Ink.of(pen)) }
    SystemClock.sleep(BETWEEN) // or Android takes the two for one press
    val places = arrayOf(LEFT to y, LEFT + 30 to y, LEFT + 60 to y, LEFT + 90 to y)
    its.pen(*places, end = MotionEvent.ACTION_UP)
  }

  /** Gives what this run of the app has in the log about it. */
  private fun said(): List<String> {
    val asked = listOf("logcat", "-d", "--pid=${Process.myPid()}", "-s", "pane:E")
    return ProcessBuilder(asked).start().inputStream.bufferedReader().useLines { lines ->
      lines.filter { "Google's library has no" in it }.toList()
    }
  }

  private companion object {
    const val NONE = "none"
    const val LEFT = 100f
    const val FIRST = 160f
    const val SECOND = 260f

    /** How long between two strokes, in ms. */
    const val BETWEEN = 500L
  }
}

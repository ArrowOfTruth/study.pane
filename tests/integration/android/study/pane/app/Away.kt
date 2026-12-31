package study.pane.app

import android.content.Intent
import android.os.SystemClock
import android.view.MotionEvent
import java.io.File

/**
 * You erase a lot, go Home, and tap the app's icon at once, before a save or a second into it.
 *
 * Android then closes the wksht by itself, and asks nothing before. What you erased is taken out of
 * the PDF beside the screen (Erased), so the PDF has to stay until all of it is in the file.
 * Without that the save was called off: the erased lines were back, and what was written since the
 * last save was gone.
 */
internal class Away(private val on: Inside) {
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)
  private val wrong = mutableListOf<String>()

  fun run() {
    val main = on.open(MainActivity::class) // the wksht lies on it, as on a tablet
    for (lines in listOf(FEW, MANY)) {
      leaves(lines, into = null)
      leaves(lines, into = INTO)
    }
    on.close(main)
    check(wrong.isEmpty()) { wrong.joinToString("\n") }
  }

  /** Lines of wide pencil that are saved, erased, written beside, and left by Home and the icon. */
  private fun leaves(lines: Int, into: Long?) {
    val said = "$lines lines erased, " + (into?.let { "$it ms into the save" } ?: "before a save")
    val before = Held.written(file)
    var its = Penned(on)
    on.main { Its(its.desk.pens).call("use", Ink.of("PENCIL 12 #0000DD")) }
    repeat(lines) { line ->
      val y = TOP + APART * line
      its.pen(*Array(PLACES) { LEFT + STEP * it to y + it % 5 * 3 }, end = MotionEvent.ACTION_UP)
    }
    on.wait("$said: on its page") { !its.sheet.isDrawing() }
    on.main { its.desk.saves.save() }
    on.wait("$said: saved", its::isSaved)
    on.close(its.screen)
    its = Penned(on) // read from the file, as what you erase on another day is
    its.rests()
    val drawn = its.all().size
    val way = List(lines) { TOP + 6 + APART * it }.flatMap { listOf(10f to it, 580f to it) }
    its.drag(*way.toTypedArray(), end = MotionEvent.ACTION_UP, to = its.desk.rub::touch)
    on.wait("$said: rubbed") { !its.desk.rub.isBusy() && !its.undo.isBusy }
    its.rests()
    check(its.all().size <= drawn - lines) { "$said: the lines weren't erased" }
    its.write(its.stroke(x = ASIDE, y = LOW))
    var written = 1
    if (into != null) {
      on.main {
        Its(its.desk.pens).call("use", Ink.of("PEN 2 #000000"))
        its.desk.rest.forget()
        its.desk.saves.save()
      }
      SystemClock.sleep(into) // that far into the save is what's tried here
      its.pen(ASIDE to HIGH, ASIDE + 40 to HIGH, ASIDE + 80 to HIGH, end = MotionEvent.ACTION_UP)
      written++
    }
    its.home()
    on.asks("shell am start -W -a $MAIN -c $ICON -n study.pane.app/.MainActivity")
    on.wait("$said: Android closed it", its.screen::isDestroyed)
    its = Penned(on) // it opens once the one before has saved
    its.rests()
    val now = Held.written(file)
    val back = now.count { !it.isAside() } - before.count { !it.isAside() }
    val more = now.count { it.isAside() } - before.count { it.isAside() }
    if (back != 0)
      wrong += "$said: $back more than before are in the file, so what's erased is back"
    if (more != written) wrong += "$said: $more of the $written written since are in the file"
    on.close(its.screen)
  }

  private fun Held.Drawn.isAside() = place.left > ASIDE - 10

  private companion object {
    /** How many lines are erased: one page's step, and more than one. */
    const val FEW = 5
    const val MANY = 10

    /** How long after the save began you leave, in ms. */
    const val INTO = 1000L

    /** Where the lines are, in points: each has this many places, this far apart. */
    const val TOP = 200f
    const val APART = 20f
    const val LEFT = 20f
    const val STEP = 14f
    const val PLACES = 40

    /** Where it's written since: beside the lines, low and high on the page. */
    const val ASIDE = 700f
    const val LOW = 700f
    const val HIGH = 100f

    const val MAIN = Intent.ACTION_MAIN
    const val ICON = Intent.CATEGORY_LAUNCHER
  }
}

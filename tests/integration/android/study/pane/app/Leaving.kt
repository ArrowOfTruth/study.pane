package study.pane.app

import android.os.SystemClock
import android.view.MotionEvent
import androidx.pdf.EditablePdfDocument
import androidx.pdf.PdfWriteHandle
import java.io.File
import java.io.IOException

/** You leave a wksht while something of it isn't in the file: it's there once, whatever happens. */
internal class Leaving(private val on: Inside) {
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)
  private var its = Penned(on)

  /** The library, with no room left for what it's to write, each time. */
  private class Full(real: EditablePdfDocument) : EditablePdfDocument by real {
    override fun createWriteHandle(): PdfWriteHandle = throw IOException("no room is left")
  }

  private fun line(y: Float, end: Int? = MotionEvent.ACTION_UP) {
    its.pen(150f to y, 200f to y + 4, 250f to y, end = end)
  }

  private fun lift(y: Float) {
    on.main { its.send(its.touch(MotionEvent.ACTION_UP, x = 250f, y = y)) }
  }

  private fun inFile(count: Int) {
    val there = Held.written(file).map { it.place.top }
    check(there.size == count) { "in the file there's $there, and not $count" }
  }

  /** Opens it again: they're there. Then they're saved by themselves, and are there once still. */
  private fun again(count: Int) {
    its = Penned(on)
    its.has(count)
    on.main { its.desk.rest.forget() }
    on.wait("it's saved") { its.isSaved() }
    inFile(count)
    on.close(its.screen)
    its = Penned(on)
    its.has(count)
    on.close(its.screen)
    inFile(count)
  }

  /** You leave with the pen still writing, and lift it while that save goes on. */
  fun lifted() {
    line(300f, end = null)
    on.main(its.screen::leave)
    val sheet = Its(its.sheet)
    on.wait("its stroke is taken") { sheet.get("isGiven") }
    lift(300f)
    on.wait("the wksht closed", its.screen::isDestroyed)
    again(1)
  }

  /**
   * The screen goes while the pen waits for a save.
   *
   * What reads the PDF goes with it, so nothing can be saved then. It's there again all the same.
   */
  fun goes() {
    line(200f)
    its.rests()
    val held = Held(on, its)
    SystemClock.sleep(STILL) // so the save goes on beside the screen
    held.hold(Held.Step.APPLY, ms = LONG)
    on.main { its.desk.saves.save() }
    held.comes(Held.Step.APPLY)
    line(300f)
    check(its.sheet.isApplyEditsInProgress) { "the save was over before it was drawn" }
    on.close(its.screen)
    again(2)
  }

  /**
   * It can't be saved, also not the next times, and you leave without it: it isn't given up.
   *
   * It's there again once it's opened, and in the file with the first save that works.
   */
  @Suppress("MissingUseCall") // it's the wksht's own, which the library closes
  fun without() {
    val ys = listOf(200f, 300f, 400f)
    val model = its.sheet.model
    val full = Full(checkNotNull(model.editablePdfDocument))
    on.main { model.editablePdfDocument = full }
    for (y in ys) {
      line(y)
      its.rests()
      on.main {
        Its(its.desk.saves).set("failure", null)
        its.desk.saves.save()
      }
      on.wait("it isn't saved") { its.desk.saves.run { failure != null && !isBusy() } }
    }
    on.main(its.screen::leave)
    on.press("Leave without it")
    on.wait("the wksht closed", its.screen::isDestroyed)
    inFile(0)
    again(ys.size)
  }

  private companion object {
    /** How long the pen has to be away for a save beside the screen, in ms. */
    const val STILL = 2500L

    /** How long that one is held up, in ms. */
    const val LONG = 2000L
  }
}

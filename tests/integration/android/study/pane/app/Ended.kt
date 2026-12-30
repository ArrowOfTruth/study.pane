package study.pane.app

import android.os.SystemClock
import android.view.MotionEvent
import android.widget.TextView
import androidx.core.widget.doAfterTextChanged
import androidx.pdf.EditsDraft
import androidx.pdf.PdfEditApplyException
import androidx.pdf.annotation.content.InsertDraftEditOperation
import androidx.pdf.annotation.content.RemoveDraftEditOperation
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlinx.coroutines.runBlocking

/**
 * The program that Google's library reads the PDF in is ended while you write.
 *
 * It's one of its own, and Android can end it at any time. The library starts it again, and that
 * one knows the PDF only as it was when the wksht was opened.
 */
internal class Ended(private val on: Inside) {
  private val its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  /** Does all of it. */
  fun run() {
    after()
    names()
    during()
    amid()
    often()
    partly()
    on.close(its.screen)
  }

  private fun ends() {
    on.asks("shell kill -9 $WHICH")
  }

  private fun writes(y: Float) {
    its.write(its.stroke(x = X, y = y))
  }

  /** Rubs over one of them, and waits until it's gone. */
  private fun erases(y: Float) {
    val count = its.all().size
    its.drag(
      X + 10 to y - 6,
      X + 10 to y + 10,
      end = MotionEvent.ACTION_UP,
      to = its.desk.rub::touch,
    )
    on.wait("the end of the rub") { !its.desk.rub.isBusy() && !its.undo.isBusy }
    its.has(count - 1)
  }

  private fun saves(what: String) {
    on.main { its.desk.saves.save() }
    on.wait("$what: it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
  }

  private fun has(what: String, vararg y: Float) {
    val there = Held.written(file).map { (page, place) -> page to place.top }
    val isSo =
      there.size == y.size &&
        there.zip(y.toList()).all { (its, at) ->
          its.first == 0 && abs(its.second - at) < NEAR
        }
    check(isSo) { "$what: there's $there in the file, and not ${y.toList()}" }
  }

  /** Between two saves: the next one has everything that was written before it. */
  private fun after() {
    for (y in listOf(100f, 150f, 200f)) writes(y)
    saves("the first")
    has("the first", 100f, 150f, 200f)
    erases(150f)
    saves("one erased")
    has("one erased", 100f, 200f)
    ends()
    writes(250f)
    saves("after it was ended")
    has("after it was ended", 100f, 200f, 250f)
  }

  /** What was erased or moved before it was ended is that very stroke, and no other. */
  private fun names() {
    erases(200f)
    ends()
    writes(300f)
    erases(100f)
    saves("two erased, and ended in between")
    has("two erased, and ended in between", 250f, 300f)
  }

  /** In the middle of a save. */
  private fun during() {
    val held = Held(on, its)
    writes(350f)
    erases(250f)
    held.hold(Held.Step.WRITE, does = ::ends)
    saves("ended before it was written")
    held.hold(null)
    has("ended before it was written", 300f, 350f)
    writes(400f)
    ends()
    saves("and once more")
    has("and once more", 300f, 350f, 400f)
    held.ends()
  }

  /** While it writes the file: it stands still in the middle of that, and then it's gone. */
  private fun amid() {
    val held = Held(on, its)
    writes(450f)
    erases(300f)
    held.hold(Held.Step.WRITE) { on.asks("shell kill -STOP $WHICH") }
    on.main { its.desk.saves.save() }
    held.comes(Held.Step.WRITE)
    SystemClock.sleep(ASKED)
    ends()
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
    has("ended while it was written", 350f, 400f, 450f)
    held.ends()
  }

  /** Again and again, as when memory stays short: the save fails, and works once that's over. */
  private fun often() {
    val enough = File(on.targetContext.filesDir, "enough")
    enough.delete()
    writes(500f)
    val until = "[ ! -e $enough ] && [ \$SECONDS -lt $MOST ]"
    val goesOn = "while $until; do p=$WHICH; [ -n \"\$p\" ] && kill -9 \$p; sleep 0.05; done"
    on.asks("shell setsid sh -c '$goesOn' >/dev/null 2>&1 </dev/null &")
    val says = Its(Its(its.desk.saves).get<Ground>("ground")).get<TextView>("says")
    try {
      val failed = CountDownLatch(1) // it tries for longer than others are waited for
      says.doAfterTextChanged { if (it?.startsWith("NOT SAVED") == true) failed.countDown() }
      on.main { its.desk.saves.save() }
      check(failed.await(MOST, TimeUnit.SECONDS)) { "it never says that it isn't saved" }
    } finally {
      enough.writeText("") // also when it went wrong
    }
    saves("after it was ended many times")
    has("after it was ended many times", 350f, 400f, 450f, 500f)
    enough.delete()
  }

  /** The library takes in only a part of what it's given, and what it doesn't know is refused. */
  private fun partly() {
    val steady = Its(its.sheet).get<Steady>("steady")
    val more = InsertDraftEditOperation(its.stroke(x = X, y = 550f))
    val none = RemoveDraftEditOperation("999", 0)
    runBlocking { steady.wake() } // the library can have started one more meanwhile
    val part = runCatching { runBlocking { steady.applyEdits(EditsDraft(listOf(more, none))) } }
    check(part.exceptionOrNull() is PdfEditApplyException) { "it took in all of $part" }
    ends()
    runBlocking { steady.wake() }
    val all = runCatching { runBlocking { steady.applyEdits(EditsDraft(listOf(none))) } }
    check(all.exceptionOrNull() is IOException) { "it erased one that isn't there: $all" }
    writes(600f)
    saves("after it took in a part")
    has("after it took in a part", 350f, 400f, 450f, 500f, 550f, 600f)
  }

  private companion object {
    const val X = 100f
    const val NEAR = 3f

    /** Gives its number, on the tablet. */
    const val WHICH = "\$(pgrep -f app:androidx.pd[f])"

    /** How long that goes on at most, in seconds: also when this goes wrong, it stops. */
    const val MOST = 90L

    /** How long until it was surely asked to write, in ms: nothing tells when it was. */
    const val ASKED = 500L
  }
}

package study.pane.app

import android.graphics.pdf.PdfDocument as Pages
import android.os.DeadObjectException
import android.os.Process
import android.os.SystemClock
import android.view.MotionEvent
import android.widget.TextView
import androidx.core.widget.doAfterTextChanged
import androidx.pdf.EditsDraft
import androidx.pdf.PdfDocument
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
  private var its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)

  /** Does all of it. */
  fun run() {
    after()
    names()
    during()
    amid()
    partly(often())
    without()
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

  /**
   * One save fails, and in the next one it's ended: what you erased is those very strokes.
   *
   * Neither is in the file, so the one that's started gets both once more, one after the other. A
   * stroke's name is its place on the page, so after the first it's another one, and has to be
   * looked up again. The library keeps what it read of a page until it's asked for another one, and
   * a wksht with one page has no other.
   */
  fun later() {
    erased()
    val one = Pages()
    one.finishPage(one.startPage(Pages.PageInfo.Builder(WIDE, HIGH, 1).create()))
    file.outputStream().use(one::writeTo)
    one.close()
    its = Penned(on)
    check(its.sheet.model.editablePdfDocument?.pageCount == 1) { "it has more than one page" }
    erased()
  }

  private fun erased() {
    for (y in listOf(100f, 150f, 200f, 250f)) writes(y)
    saves("before that")
    val held = Held(on, its)
    erases(100f)
    held.hold(Held.Step.WRITE) { throw IOException("no space left") }
    on.main { its.desk.saves.save() }
    held.comes(Held.Step.WRITE)
    on.wait("that it isn't saved") { !its.desk.saves.isBusy() }
    its.rests()
    erases(150f)
    held.hold(Held.Step.WRITE, does = ::ends)
    saves("ended after one that failed")
    held.hold(null)
    has("ended after one that failed", 200f, 250f)
    erases(200f)
    saves("one erased after that")
    has("one erased after that", 250f)
    held.ends()
    on.close(its.screen)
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
  private fun often(): List<Float> {
    val enough = File(on.targetContext.filesDir, "enough")
    enough.delete()
    val here = "[ -d /proc/${Process.myPid()} ]"
    val until = "[ ! -e $enough ] && $here && [ \$SECONDS -lt $MOST ]"
    val goesOn = "while $until; do p=$WHICH; [ -n \"\$p\" ] && kill -9 \$p; sleep 0.05; done"
    on.asks("shell setsid sh -c '$goesOn' >/dev/null 2>&1 </dev/null &")
    val there = mutableListOf(350f, 400f, 450f)
    try {
      fails(there)
      // The library shows a page by itself, and doesn't expect that to go wrong
      on.main { Its(its.undo).call("draw") }
      SystemClock.sleep(SHOWN)
    } finally {
      enough.writeText("") // also when it went wrong
    }
    // It stays quiet for a while first, and then the app saves by itself
    val end = SystemClock.uptimeMillis() + QUIET
    while (!on.main { its.desk.saves.isDone() && !its.sheet.isChanged() }) {
      check(SystemClock.uptimeMillis() < end) { "it isn't saved once that's over" }
      SystemClock.sleep(500)
      on.main { its.desk.saves.save() }
    }
    its.rests()
    has("after it was ended many times", *there.toFloatArray())
    enough.delete()
    return there
  }

  /** Writes and saves until it says that it isn't saved. One can get through between two ends. */
  private fun fails(there: MutableList<Float>) {
    val steady = Its(checkNotNull(its.sheet.model.editablePdfDocument))
    on.wait("it's given up for now") { steady.get<List<Long>>("began").size == OFTEN }
    val says = Its(Its(its.desk.saves).get<Ground>("ground")).get<TextView>("says")
    val failed = CountDownLatch(1)
    says.doAfterTextChanged { if (it?.startsWith("NOT SAVED") == true) failed.countDown() }
    val end = SystemClock.uptimeMillis() + MOST * 1000
    do {
      check(SystemClock.uptimeMillis() < end) { "it never says that it isn't saved" }
      if (on.main { its.desk.saves.isDone() && !its.sheet.isChanged() }) {
        val y = there.last() + LOWER
        writes(y)
        there += y
      }
      on.main { its.desk.saves.save() }
    } while (!failed.await(1, TimeUnit.SECONDS))
  }

  /**
   * A newer library may have named what it keeps to itself otherwise: then the app does without.
   */
  @Suppress("MissingUseCall") // there is none
  private fun without() {
    val steady = checkNotNull(its.sheet.model.editablePdfDocument) as Steady
    val real = Its(steady).get<PdfDocument>("real")
    val word = Its(Reflected.PDF_WORD)
    val were = listOf("field", "found").associateWith(word::find)
    for ((part, to) in were.keys.zip(listOf("nothing", null))) word.set(part, to = to)
    check(Steady.of(real) == null) { "it does what it can't" }
    for ((part, was) in were) word.set(part, to = was)
  }

  /**
   * Puts this into the PDF, as a save does: again when there's just nothing to put it into.
   *
   * isSame: as if the program is still the one the strokes have their names from.
   */
  private fun puts(
    steady: Steady,
    draft: EditsDraft,
    isSame: Boolean = false,
  ): Result<List<String>> {
    val end = SystemClock.uptimeMillis() + QUIET
    while (true) {
      val its = runCatching {
        runBlocking {
          steady.wake()
          if (isSame) Its(steady).set("names", null)
          steady.applyEdits(draft)
        }
      }
      val wrong = its.exceptionOrNull()
      if (wrong !is DeadObjectException && wrong !is IOException) return its
      SystemClock.sleep(ASKED) // after that many ends it isn't started for a while
      check(SystemClock.uptimeMillis() < end) { "there's never anything to put it into" }
    }
  }

  /** The library takes in only a part of what it's given, and what it doesn't know is refused. */
  private fun partly(there: List<Float>) {
    val steady = Its(its.sheet).get<Steady>("steady")
    val more = InsertDraftEditOperation(its.stroke(x = X, y = 620f))
    val none = RemoveDraftEditOperation("999", 0)
    val part = puts(steady, EditsDraft(listOf(more, none)), isSame = true)
    check(part.exceptionOrNull() is PdfEditApplyException) { "it took in all of $part" }
    ends()
    val all = puts(steady, EditsDraft(listOf(none)))
    check(all.getOrNull()?.isEmpty() == true) { "one that isn't there isn't left out: $all" }
    writes(650f)
    saves("after it took in a part")
    has("after it took in a part", *there.toFloatArray(), 620f, 650f)
  }

  private companion object {
    const val X = 100f
    const val NEAR = 3f

    /** How large the page is of a wksht that has only one, in points: as large as the others. */
    const val WIDE = 1224
    const val HIGH = 720

    /** Gives its number, on the tablet. */

    /** How much lower the next one is, in points. */
    const val LOWER = 15f

    /** How often it's started before it's given up for a while (Steady). */
    const val OFTEN = 8

    /** How long the library has to show a page, in ms. */
    const val SHOWN = 1000L

    /** How long until it's surely saved once that's over, in ms. */
    const val QUIET = 60_000L
    const val WHICH = "\$(pgrep -f app:androidx.pd[f])"

    /** How long that goes on at most, in seconds: also when this goes wrong, it stops. */
    const val MOST = 90L

    /** How long until it was surely asked to write, in ms: nothing tells when it was. */
    const val ASKED = 500L
  }
}

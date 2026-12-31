package study.pane.app

import android.content.ComponentName
import android.os.DeadObjectException
import android.os.Looper
import android.view.MotionEvent
import androidx.pdf.EditsDraft
import androidx.pdf.annotation.content.UpdateDraftEditOperation
import androidx.pdf.service.connect.PdfServiceConnection
import androidx.pdf.service.connect.PdfServiceConnectionImpl
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.Continuation
import kotlin.coroutines.ContinuationInterceptor
import kotlin.math.abs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking

/**
 * What goes wrong at one very moment only, and still mustn't cost anything that was written.
 *
 * The program that reads the PDF ends just as it's started again, or each time it's asked for a
 * page. Google's libraries don't have what they had.
 */
internal class Faults(private val on: Inside) {
  private val its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)
  private val steady = Its(its.sheet).get<Steady>("steady")

  /** Does all of it. */
  fun run() {
    twice()
    there()
    pages()
    lacks()
    same()
    on.close(its.screen)
  }

  private fun ends() {
    on.asks("shell kill -9 $WHICH")
  }

  private fun saves(what: String, vararg y: Float) {
    on.main { its.desk.saves.save() }
    on.wait("$what: it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
    has(what, *y)
  }

  private fun has(what: String, vararg y: Float) {
    val there = Held.written(file).map { it.place.top }.sorted()
    val isSo =
      there.size == y.size && there.zip(y.toList()).all { (one, at) -> abs(one - at) < NEAR }
    check(isSo) { "$what: there's $there in the file, and not ${y.toList()}" }
  }

  /** What happens to something that the library is asked. */
  private enum class Goes {
    /** It's done as always. */
    ON,

    /** Nothing ever answers. */
    NOWHERE,

    /** It fails, as it does without the program. */
    WRONG,
  }

  /** Decides that for each of them, on the way to where the library does it. */
  private class Way(private val goes: () -> Goes) :
    AbstractCoroutineContextElement(ContinuationInterceptor), ContinuationInterceptor {
    override fun <T> interceptContinuation(continuation: Continuation<T>): Continuation<T> {
      val real = Dispatchers.IO.interceptContinuation(continuation)
      return Continuation(continuation.context) { answer ->
        when (goes()) {
          Goes.ON -> real.resumeWith(answer)
          Goes.NOWHERE -> Unit
          Goes.WRONG -> real.resumeWith(Result.failure(DeadObjectException()))
        }
      }
    }
  }

  /** Does something while what the library is asked goes this way. */
  private fun <T> during(goes: () -> Goes, does: () -> T): T {
    val was = Its(steady).get<CoroutineScope>("asks")
    Its(steady).set("asks", CoroutineScope(SupervisorJob() + Way(goes)))
    try {
      return does()
    } finally {
      Its(steady).set("asks", was)
    }
  }

  /** It ends, and the next one too, just as that one is given what isn't in the file yet. */
  private fun twice() {
    its.write(its.stroke(x = X, y = 100f))
    saves("the first", 100f)
    its.has(1)
    val first = runBlocking { steady.getAnnotationsForPage(0) }.single()
    // It was moved, and that isn't in the file yet
    val moved = UpdateDraftEditOperation(first.key, its.stroke(x = X, y = 160f))
    runBlocking { steady.applyEdits(EditsDraft(listOf(moved))) }
    val isFirst = AtomicBoolean(true)
    val goes = {
      if (steady.isGone() && isFirst.getAndSet(false)) {
        ends()
        Goes.NOWHERE
      } else {
        Goes.ON
      }
    }
    during(goes) {
      ends()
      its.write(its.stroke(x = X, y = 220f))
      saves("ended twice", 160f, 220f)
    }
    check(!isFirst.get()) { "it only ended once" }
    runBlocking { its.sheet.wake() } // it's there, so that does nothing
    saves("nothing more", 160f, 220f)
  }

  /** Something else has started it again just before: it isn't started a second time. */
  private fun there() {
    val real = Its(steady).get<Any>("real")
    val line = Its(real).get<PdfServiceConnection>(LINE)
    val isFirst = AtomicBoolean(true)
    val late =
      object : PdfServiceConnection by line {
        // The screen itself looks too, once a second
        override var needsToReopenDocument: Boolean
          get() = !Looper.getMainLooper().isCurrentThread && isFirst.getAndSet(false)
          set(isSo) {
            line.needsToReopenDocument = isSo
          }

        override fun onBindingDied(name: ComponentName) = line.onBindingDied(name)

        override fun onNullBinding(name: ComponentName) = line.onNullBinding(name)
      }
    val began = Its(steady).get<List<Long>>("began")
    val count = began.size
    Its(real).set(LINE, late)
    try {
      runBlocking(Dispatchers.IO) { steady.wake() }
    } finally {
      Its(real).set(LINE, line)
    }
    check(!isFirst.get() && began.size <= count) { "it's started again though it's there" }
  }

  /** A page can't be read: what asked for it is called off, and the app goes on. */
  private fun pages() {
    val began = Its(steady).get<MutableList<Long>>("began")
    val each = {
      if (steady.isGone()) {
        Goes.ON
      } else {
        began.clear() // or it isn't started again for a while
        ends()
        on.wait("it's gone") { steady.isGone() }
        Goes.WRONG
      }
    }
    for (goes in listOf(each, { Goes.WRONG })) {
      val wrong =
        during(goes) {
            runCatching { runBlocking { steady.getAnnotationsForPage(0) } }
          }
          .exceptionOrNull()
      check(wrong is CancellationException) { "it isn't called off, but ${wrong ?: "answered"}" }
      runBlocking { steady.wake() }
      began.clear()
    }
    its.write(its.stroke(x = X, y = 280f))
    saves("after it couldn't be read", 160f, 220f, 280f)
    its.has(3)
  }

  /**
   * A connection that's gone already, a save that can't be opened, and a library without a part.
   */
  private fun lacks() {
    Its(steady).call("left", PdfServiceConnectionImpl(on.targetContext))
    check(Its(its.desk.saves).call("opened", File(file.parentFile, "none.pdf")) == null)
    check(Sheet.lends(String::class.java) == null) { "it does what it can't" }
  }

  /** The pen is at the same place twice, at the very same time. */
  private fun same() {
    on.main { Its(its.desk.pens).call("use", Ink.of("PEN 4 #000000")) }
    on.main {
      its.desk.rest.touch() // so no save comes meanwhile
      its.send(its.touch(MotionEvent.ACTION_DOWN, x = X, y = 340f))
      val event = its.touch(MotionEvent.ACTION_MOVE, x = X + 50, y = 340f)
      its.send(MotionEvent.obtain(event))
      its.send(event)
      its.send(its.touch(MotionEvent.ACTION_UP, x = X + 90, y = 340f))
    }
    its.has(4)
    saves("the same place twice", 160f, 220f, 280f, 335f)
  }

  private companion object {
    const val X = 100f
    const val NEAR = 5f

    /** What the library calls its connection to the program that reads the PDF. */
    const val LINE = "connection"

    const val WHICH = "\$(pgrep -f app:androidx.pd[f])"
  }
}

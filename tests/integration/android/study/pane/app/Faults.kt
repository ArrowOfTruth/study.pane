package study.pane.app

import android.content.ComponentName
import android.os.DeadObjectException
import android.os.Looper
import android.os.SystemClock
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
 * page. A save fails when its screen is gone. Google's libraries don't have what they had.
 */
internal class Faults(private val on: Inside) {
  private var its = Penned(on)
  private val file = File(Store.here(on.targetContext), Inside.WKSHT)
  private val steady = Its(its.sheet).get<Steady>("steady")
  private val were = checkNotNull(file.parentFile).listFiles().orEmpty().toSet()

  /** Does all of it. */
  fun run() {
    twice()
    there()
    pages()
    lacks()
    same()
    gone()
    back()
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

  /** A save fails when its screen has just been made again: it's tried again without it. */
  private fun gone() {
    val old = fails(y = 400f) { false }
    on.wait("the save of the one before") { old.desk.saves.isDone() }
    has("failed without its screen", 160f, 220f, 280f, 335f, 400f)
    its.has(5)
  }

  /**
   * It fails again and again. The new screen doesn't wait for good: it opens with what's in the
   * file, and what isn't comes there later, or beside what was written since.
   */
  fun anew() {
    its.write(its.stroke(x = X, y = 100f))
    saves("the first", 100f)
    val isOver = AtomicBoolean()
    val old = fails(y = 160f) { !isOver.get() }
    // What's there if the app is ended now: the save before, whole, and nothing half done
    has("before it worked", 100f)
    its.has(1)
    check(!old.desk.saves.isDone()) { "it's let go of" }
    its.write(its.stroke(x = X, y = 220f))
    saves("on the new screen", 100f, 220f)
    isOver.set(true)
    // By itself it does that after a pause, which has grown to 10 or 20 seconds by now
    on.main { old.desk.saves.save() }
    on.wait("the save of the one before") { old.desk.saves.isDone() }
    has("on the new screen, and after that", 100f, 220f)
    val beside = checkNotNull(file.parentFile).listFiles().orEmpty().filter { it !in were }
    val there = Held.written(beside.single()).map { it.place.top }
    check(there.size == 2 && abs(there.last() - 160f) < NEAR) { "it isn't beside it: $there" }
    beside.single().delete()
    on.close(its.screen)
  }

  /**
   * Back is pressed while the new screen still waits for the save of the one before.
   *
   * It closes, and the save goes on by itself, also when it fails once.
   */
  private fun back() {
    val old = its
    val held = Held(on, old)
    val isLeft = AtomicBoolean()
    held.hold(Held.Step.APPLY) {
      on.wait("Back closes the one that waits") { isLeft.get() }
      throw DeadObjectException() // it's tried again, though nothing waits for it anymore
    }
    old.write(old.stroke(x = X, y = 460f))
    SystemClock.sleep(STILL)
    on.main { old.desk.saves.save() }
    held.comes(Held.Step.APPLY)
    val next = on.opens(WkshtActivity::class) { on.main(old.screen::recreate) }
    on.wait("it's in front") { next.hasWindowFocus() }
    check(next.desk == null) { "it doesn't wait for the save" }
    on.asks("shell input keyevent KEYCODE_BACK")
    on.wait("it's closed") { next.isDestroyed }
    check(next.desk == null && !old.desk.saves.isDone()) { "it didn't close while it waited" }
    isLeft.set(true)
    its = Penned(on) // opened again, it waits for the same save
    has("left while it waited", 160f, 220f, 280f, 335f, 400f, 460f)
    its.has(6)
  }

  /** Has saves fail after its screen was made again, as long as they're to, and gives that one. */
  private fun fails(y: Float, goesOn: () -> Boolean): Penned {
    val old = its
    val held = Held(on, old)
    val isFirst = AtomicBoolean(true)
    fun next() {
      held.hold(Held.Step.APPLY) {
        // It's only tried again once that's so, and then on the screen's own thread
        val isBeside = !Looper.getMainLooper().isCurrentThread
        if (isBeside) on.wait("its screen is gone") { old.sheet.view == null }
        if (isFirst.getAndSet(false) || goesOn()) {
          next()
          throw DeadObjectException()
        }
        held.hold(null)
      }
    }
    old.write(old.stroke(x = X, y = y))
    SystemClock.sleep(STILL) // so the save goes on beside the screen
    next()
    on.main { old.desk.saves.save() }
    held.comes(Held.Step.APPLY)
    its = Penned(on, on.opens(WkshtActivity::class) { on.main(old.screen::recreate) })
    return old
  }

  private companion object {
    const val X = 100f
    const val NEAR = 5f

    /** What the library calls its connection to the program that reads the PDF. */
    const val LINE = "connection"

    /** How long the pen has to be away for a save beside the screen, in ms (Sheet). */
    const val STILL = 2100L
    const val WHICH = "\$(pgrep -f app:androidx.pd[f])"
  }
}

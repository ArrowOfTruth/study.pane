package study.pane.app

import android.content.Intent
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.pdf.view.PdfView
import androidx.test.espresso.idling.CountingIdlingResource
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicReference

/**
 * What hardly ever happens, and mustn't close the app when it does.
 *
 * Faults of Google's libraries, a screen that closes before it began, a wksht that can't be read,
 * and a newer copy that comes while everything is busy.
 */
internal class Unlikely(private val on: Inside) {
  private val context = on.targetContext

  /** Does all of it. */
  fun run() {
    empty()
    unread()
    reads()
    val screen = on.open(WkshtActivity::class) { putExtra("path", Inside.WKSHT) }
    on.wait("the wksht") { screen.desk?.run { sheet.isReady && sheet.isSized() } == true }
    guards(checkNotNull(screen.desk))
    errors(screen)
    waits(screen)
    takes()
    on.close(screen)
  }

  /** A wksht's screen without a wksht: all that's asked of it does nothing, or closes it. */
  private fun empty() {
    val screen = on.open(WkshtActivity::class)
    on.wait("no wksht, no screen", screen::isDestroyed)
    on.main {
      screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_DOWN))
      screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_UP))
      screen.dispatchTouchEvent(Inside.touch(SAMSUNGS_DOWN))
      screen.dispatchKeyEvent(Inside.key(0))
      screen.begin(Sheet())
      screen.leave()
      Its(screen).get<Runnable>("tick").run()
      check(screen.desk == null)
    }
    check(!WkshtActivity.take(Inside.WKSHT) { true } && WkshtActivity.rests())
    check(WkshtActivity.goes() && WkshtActivity.open() == null)
    WkshtActivity.went(Inside.WKSHT)
  }

  /** A file that's no PDF. */
  private fun unread() {
    val file = File(context.cacheDir, "bad.pdf").apply { writeText("no PDF") }
    val screen = on.open(WkshtActivity::class) { putExtra("copy", file.path) }
    on.wait("it can't be read, so no screen", screen::isDestroyed)
    file.delete()
  }

  /** Each way a PDF can't be read is said in the log, and gives nothing. */
  private fun reads() {
    val all =
      listOf(
        IOException("a"),
        IllegalStateException("b"),
        IllegalArgumentException("c"),
        SecurityException("d"),
        OutOfMemoryError("e"),
      )
    for (why in all) check(Sheets.tried<String>("a test") { throw why } == null)
    check(Sheets.picture(context, Inside.WKSHT).isEmpty())
    check(Sheets.picture(context, NOTE).isEmpty()) { "there's a picture of a note that isn't" }
    val file = File(Store.here(context), NOTE)
    file.parentFile?.mkdirs()
    file.writeText("no PDF")
    check(Sheets.picture(context, NOTE).isEmpty())
    file.delete()
  }

  /** The PDF library's fault with a picture that has no size, and a page without one. */
  private fun guards(desk: Desk) {
    val fault = IllegalArgumentException(NO_SIZE)
    check(Guard.known(fault) && !Guard.known(IllegalArgumentException("another")))
    check(!Guard.known(IOException(NO_SIZE)))
    val before = checkNotNull(Thread.getDefaultUncaughtExceptionHandler())
    before.uncaughtException(Thread {}, fault) // it stays open
    val pdf = checkNotNull(desk.sheet.pdf)
    repeat(TIMES) { on.main { Its(Guard).call("again") } }
    check(Looper.getMainLooper().thread.isAlive)
    sizes(pdf, desk.screen)
  }

  /** Only the PDF library's own fault is passed over. Any other closes the app, as it should. */
  private fun errors(screen: WkshtActivity) {
    val real = Thread.getDefaultUncaughtExceptionHandler()
    val passed = AtomicReference<Throwable>()
    val fault = IllegalArgumentException(NO_SIZE)
    val other = IllegalStateException("something else")
    try {
      Thread.setDefaultUncaughtExceptionHandler { _, error -> passed.set(error) }
      Its(Guard).set("isWatching", false)
      on.main { Guard.watch(PdfView(screen)) }
      val ours = checkNotNull(Thread.getDefaultUncaughtExceptionHandler())
      ours.uncaughtException(Thread {}, fault)
      check(passed.get() == null) { "the app closes for a picture without a size" }
      ours.uncaughtException(Thread {}, other)
      check(passed.getAndSet(null) === other) { "it goes on after an error it doesn't know" }
      ours.uncaughtException(Looper.getMainLooper().thread, fault)
      check(passed.get() === fault) { "it goes on though its own thread is gone" }
    } finally {
      Thread.setDefaultUncaughtExceptionHandler(real)
      Its(Guard).set("isWatching", true)
    }
  }

  /** What waits for a view's size is done once it has one, and not before. */
  private fun sizes(pdf: PdfView, screen: WkshtActivity) {
    var isDone = false
    on.main {
      val room = FrameLayout(screen)
      val view = PdfView(screen)
      Guard.sized(pdf) { isDone = true }
      check(isDone)
      isDone = false
      Guard.sized(view) { isDone = true }
      for ((wide, high) in listOf(0 to 0, 10 to 0)) view.layout(0, 0, wide, high)
      check(!isDone)
      room.addView(view)
      screen.addContentView(room, ViewGroup.LayoutParams(20, 20))
    }
    on.wait("its size") { isDone }
  }

  /** What the pen did last goes to its page before the page is fitted, or a step is undone. */
  private fun waits(screen: WkshtActivity) {
    val desk = checkNotNull(screen.desk)
    val sheet = desk.sheet
    val counter = Its(sheet).get<CountingIdlingResource>("strokes")
    on.main {
      counter.increment()
      check(sheet.isDrawing() && !desk.isResting())
      sheet.fit(high = true)
      sheet.step(forward = false)
      check(sheet.isWaiting())
      desk.saves.save()
      counter.decrement()
    }
    on.wait("nothing waiting") { !sheet.isWaiting() && desk.saves.isDone() }
    on.wait("the page fitted") { desk.side.isHigh == true }
    on.main { sheet.onApplyEditsFailed(IOException("the page is gone")) }
    check(on.has("NOT SAVED: the page is gone"))
    heard(desk)
    on.main { sheet.spot(Intent()) }
  }

  /** A screen reader breaks in with what failed, and says nothing of what worked. */
  private fun heard(desk: Desk) {
    val says = Its(Its(desk.saves).get<Ground>("ground")).get<TextView>("says")
    check(says.accessibilityLiveRegion == View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE)
    on.main {
      Its(desk.saves).set("isUnsaved", true) // as after a write that failed
      desk.saves.save()
    }
    on.wait("it's saved after all") { says.text.startsWith("Saved") }
    check(says.accessibilityLiveRegion == View.ACCESSIBILITY_LIVE_REGION_NONE)
  }

  /** A newer copy that comes while the wait for it is broken off, or can't be put there. */
  private fun takes() {
    val out = AtomicReference<Throwable>()
    val thread = Thread {
      Thread.currentThread().interrupt()
      runCatching { WkshtActivity.take(Inside.WKSHT) { true } }.onFailure(out::set)
    }
    thread.start()
    thread.join()
    checkNotNull(out.get()) { "it went on though it was stopped" }
  }

  private companion object {
    const val NO_SIZE = "width and height must be > 0"
    const val NOTE = "test.999/product/notes/lec/2026.12.23/test.999.2026.12.23.notes.pdf"
    const val SAMSUNGS_DOWN = 211
    const val TIMES = 23
  }
}

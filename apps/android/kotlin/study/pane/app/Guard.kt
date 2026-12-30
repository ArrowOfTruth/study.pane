package study.pane.app

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import androidx.ink.authoring.ExperimentalCustomShapeWorkflowApi
import androidx.ink.authoring.InProgressShapesView
import androidx.ink.authoring.InProgressStrokesView
import androidx.pdf.view.PdfView
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Faults in Google's libraries that would close the whole app.
 *
 * Two are the PDF library's, version 1.0.0-beta01 (found 2026.12.23). Sent to a page while its view
 * has no size yet, or for a moment none, as when a phone is turned, it makes the zoom 0: the page
 * is lost, and a picture with no width or height closes the whole app, with whatever isn't saved
 * yet. So go to a page only with sized(). And if such a picture is still asked for, only that
 * picture is lost, and it's asked for again. Every other error still closes the app, as it should.
 *
 * The ink library is the other one (still).
 */
internal object Guard {
  private const val TAG = "pane"

  /** Where the library keeps the page it goes to later. */
  private const val LATER = "deferredScrollTarget"

  /** What the ink library draws with. */
  private const val DRAWS = "renderHelper"

  /** How long until it looks again whether the ink has something to be drawn on, in ms. */
  private const val SOON = 5L

  /** How long what's being drawn may take to end, in ms. */
  private const val ENDS = 1000L

  /** How often a lost picture is asked for again, at most. */
  private const val TIMES = 20
  private val views = Collections.newSetFromMap(WeakHashMap<PdfView, Boolean>())
  private val main = Handler(Looper.getMainLooper())

  /** The same, for what Android isn't to put off while the screen is to be drawn. */
  private val prompt = Handler.createAsync(Looper.getMainLooper())
  private var isWatching = false
  private var times = 0

  /**
   * Goes to a page, from 0, once the view has a size, and to no other one that was asked for
   * before.
   *
   * The library puts off going to a page whose size it hasn't read yet. It does so later even if it
   * was sent to another page since, which it knew already (found 2026.12.29).
   */
  fun go(view: PdfView, to: () -> Int?) {
    sized(view) {
      val page = to()
      if (page != null) {
        stay(view)
        view.scrollToPage(page)
      }
    }
  }

  /**
   * Has it stay where it is: a page it still was to go to is let go of. Says whether there was one.
   */
  fun stay(view: PdfView): Boolean {
    val isGoing = History.find(PdfView::class.java, LATER, view) != null
    if (isGoing) History.set(type = PdfView::class.java, field = LATER, of = view, to = null)
    return isGoing
  }

  /** Does this now, or as soon as the view has a size. */
  fun sized(view: PdfView, then: Runnable) {
    if (view.width > 0 && view.height > 0) {
      then.run()
      return
    }
    view.addOnLayoutChangeListener(
      object : View.OnLayoutChangeListener {
        override fun onLayoutChange(
          v: View,
          left: Int,
          top: Int,
          right: Int,
          bottom: Int,
          oldLeft: Int,
          oldTop: Int,
          oldRight: Int,
          oldBottom: Int,
        ) {
          if (right <= left || bottom <= top) return
          view.removeOnLayoutChangeListener(this)
          view.post { sized(view, then) }
        }
      },
    )
  }

  /**
   * Keeps the ink library still while it throws away what it draws on.
   *
   * Version 1.0.0 (found 2026.12.25) does that when a wksht closes, goes out of sight, or changes
   * size, while its own drawing thread can be in the middle of drawing there. That closed the app,
   * and the wksht just opened with it. So that thread waits, from right before the library does
   * that until right after.
   *
   * It first ends what it's in the middle of (found 2026.12.30). What was still to be done after
   * that was done to what it draws on next, such as cleaning it after a stroke that was never
   * there. Half a second later that closed the app too.
   */
  fun still(strokes: InProgressStrokesView) {
    val shapes =
      History.get(InProgressStrokesView::class.java, "inProgressShapesView", strokes) as ViewGroup
    shapes.setOnHierarchyChangeListener(
      object : ViewGroup.OnHierarchyChangeListener {
        override fun onChildViewRemoved(parent: View, child: View) = Unit

        // It's before the library listens to it, so this hears of everything first
        override fun onChildViewAdded(parent: View, child: View) {
          if (child !is SurfaceView) return
          child.holder.addCallback(Holds(shapes))
          prompt.post { Resumes(shapes).begin(child.holder) } // and this one last
        }
      },
    )
  }

  private class Holds(private val shapes: View) : SurfaceHolder.Callback {
    /** What ends the last one. */
    private var over = CountDownLatch(0)

    override fun surfaceCreated(holder: SurfaceHolder) = Unit

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
      hold()
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
      hold()
    }

    /**
     * The last one ends first: all have been told of it by now, but what ends it can still be
     * waiting for its turn. This one would wait for that, and the app stood still for 3 seconds.
     */
    private fun hold() {
      over.countDown()
      over = CountDownLatch(1)
      hold(shapes, over)
    }
  }

  /**
   * Has the ink library go on handing strokes over once it draws on something else.
   *
   * After each stroke, version 1.0.0 (found 2026.12.30) hands no other one over for half a second,
   * until it has cleaned what it drew on. If the wksht changes size in that time, as when the
   * tablet is turned, that's thrown away, and what would have ended the waiting with it: no stroke
   * got to its page anymore. One handed over before there's something new to draw on was lost too.
   * What the pen did meanwhile waited until it was used again. So it waits from the one until the
   * other, and then draws what's still to be drawn, and also for the first one, when a wksht has
   * just opened.
   */
  private class Resumes(private val shapes: View) : SurfaceHolder.Callback {
    private var last: Any? = null

    fun begin(holder: SurfaceHolder) {
      holder.addCallback(this)
      pause(shapes, on = true)
      look()
    }

    override fun surfaceCreated(holder: SurfaceHolder) = Unit

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
      look()
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
      look()
    }

    private fun look() {
      val now = place(shapes)
      if (now === last) return // it draws on the same one, and goes on by itself
      last = now
      pause(shapes, on = true)
      if (now != null) goOn(now)
    }

    private fun goOn(with: Any) {
      if (with !== last) return
      if (!isReady(with)) {
        prompt.postDelayed({ goOn(with) }, SOON)
        return
      }
      draw(shapes)
      pause(shapes, on = false)
    }
  }

  /** Gives what the ink library draws on now: another one after each change of size. */
  private fun place(shapes: View): Any? {
    val draws = part(shapes, DRAWS) ?: return null
    return History.find(type = draws.javaClass, field = "currentViewport", of = draws)
  }

  /** Says whether that has been made, not only begun, and has nothing left to be cleaned. */
  private fun isReady(place: Any): Boolean {
    val state = History.get(type = place.javaClass, field = "buffersState", of = place)
    val its = History.get(type = state.javaClass, field = "stateInternal", of = state)
    val both = (its as AtomicReference<*>).get() ?: return false
    return History.get(type = both.javaClass, field = "inactiveIsReady", of = both) as Boolean
  }

  /** Says whether something is being drawn there. To be asked on the library's drawing thread. */
  private fun isDrawing(place: Any): Boolean {
    val state = History.get(type = place.javaClass, field = "renderThreadState", of = place)
    return History.find(type = state.javaClass, field = "drawingTo", of = state) != null
  }

  /** Has it hand no stroke over, or go on with that. */
  private fun pause(shapes: View, on: Boolean) {
    val strokes = part(shapes, "inProgressStrokesManager") ?: return
    strokes.javaClass
      .getMethod("setPauseStrokeCohortHandoffs", Boolean::class.javaPrimitiveType)
      .invoke(strokes, on)
  }

  /** Has it draw what it was asked to and hasn't yet: only then is a stroke done. */
  private fun draw(shapes: View) {
    val draws = part(shapes, DRAWS) ?: return
    draws.javaClass.getMethod("requestDraw").invoke(draws)
  }

  /** Gives a part of the ink library, on the Androids where it works in this way. */
  @OptIn(ExperimentalCustomShapeWorkflowApi::class)
  private fun part(shapes: View, name: String): Any? {
    val now = History.find(InProgressShapesView::class.java, "initializedState", shapes)
    val draws = now?.let { History.get(type = it.javaClass, field = DRAWS, of = it) }
    if (now == null || draws?.javaClass?.simpleName?.endsWith("V33") != true) return null
    return History.get(type = now.javaClass, field = name, of = now)
  }

  private fun hold(shapes: View, over: CountDownLatch) {
    val draws = part(shapes, DRAWS) ?: return
    val thread =
      History.get(type = draws.javaClass, field = "renderThreadExecutor", of = draws) as Executor
    val here = CountDownLatch(1)
    val at = place(shapes)
    val end = SystemClock.uptimeMillis() + ENDS
    val stops =
      object : Runnable {
        override fun run() {
          if (at != null && isDrawing(at) && SystemClock.uptimeMillis() < end) {
            Thread.sleep(1)
            thread.execute(this) // after what's there to be done
            return
          }
          here.countDown()
          over.waits(seconds = 5)
        }
      }
    thread.execute(stops)
    if (!here.waits(seconds = 3)) Log.w(TAG, "the ink was still being drawn")
    prompt.post(over::countDown) // once everyone who listens has been told
  }

  /** Waits for it that long at most. Returns whether it came, or the waiting was broken off. */
  private fun CountDownLatch.waits(seconds: Long): Boolean =
    try {
      await(seconds, TimeUnit.SECONDS)
    } catch (_: InterruptedException) {
      Thread.currentThread().interrupt()
      true
    }

  /** Says whether this is that error of the PDF library. */
  fun known(error: Throwable): Boolean =
    error is IllegalArgumentException && error.message == "width and height must be > 0"

  /** Looks after this one too. */
  fun watch(view: PdfView) {
    views.add(view)
    if (isWatching) return
    isWatching = true
    val before = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      if (thread == Looper.getMainLooper().thread || !known(error)) {
        before?.uncaughtException(thread, error)
      } else {
        Log.w(TAG, "a page's picture had no size; asking for it again")
        main.postDelayed(::again, 300)
      }
    }
  }

  /** Has the library draw its pages anew, with another zoom, by too little to see. */
  private fun again() {
    if (times > TIMES) return
    times++
    val change = if (times % 2 == 0) 0.9995f else 1.0005f
    for (view in views) if (view.isAttachedToWindow && view.width > 0) view.zoom *= change
  }
}

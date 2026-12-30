package study.pane.app

import android.os.Handler
import android.os.Looper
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

  /** How often a lost picture is asked for again, at most. */
  private const val TIMES = 20
  private val views = Collections.newSetFromMap(WeakHashMap<PdfView, Boolean>())
  private val main = Handler(Looper.getMainLooper())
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
   */
  fun still(strokes: InProgressStrokesView) {
    val shapes =
      History.get(InProgressStrokesView::class.java, "inProgressShapesView", strokes) as ViewGroup
    shapes.setOnHierarchyChangeListener(
      object : ViewGroup.OnHierarchyChangeListener {
        override fun onChildViewRemoved(parent: View, child: View) = Unit

        // It's before the library listens to it, so this hears of everything first
        override fun onChildViewAdded(parent: View, child: View) {
          if (child is SurfaceView) child.holder.addCallback(Holds(shapes))
        }
      },
    )
  }

  private class Holds(private val shapes: View) : SurfaceHolder.Callback {
    override fun surfaceCreated(holder: SurfaceHolder) = Unit

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
      hold(shapes)
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
      hold(shapes)
    }
  }

  @OptIn(ExperimentalCustomShapeWorkflowApi::class)
  private fun hold(shapes: View) {
    val now = History.find(InProgressShapesView::class.java, "initializedState", shapes) ?: return
    val draws = History.get(type = now.javaClass, field = "renderHelper", of = now)
    if (!draws.javaClass.simpleName.endsWith("V33")) return // another Android's works otherwise
    val thread =
      History.get(type = draws.javaClass, field = "renderThreadExecutor", of = draws) as Executor
    val here = CountDownLatch(1)
    val over = CountDownLatch(1)
    thread.execute {
      here.countDown()
      over.waits(seconds = 5)
    }
    if (!here.waits(seconds = 3)) Log.w(TAG, "the ink was still being drawn")
    main.post(over::countDown) // once everyone who listens has been told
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

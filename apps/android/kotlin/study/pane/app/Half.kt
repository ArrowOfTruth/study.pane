package study.pane.app

import android.app.Activity
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.SurfaceControl
import androidx.annotation.RequiresApi

/**
 * A screen of the app that opens beside its main one: it waits for Android where Android needs it.
 *
 * Android first puts such a screen just outside the whole one, and then gives both their half. If
 * it's closed before that's done, the screen stays split, with nothing in one half. And after one
 * closes, it takes a moment until the main one has the whole screen again: one that opens meanwhile
 * is nowhere to be seen, or Android's home screen comes in front (2026.12.30).
 *
 * Android says which size each has, and when what they drew in that size is shown: only then it's
 * done. Before Android 13 an app can't hear the second, so there it goes by the sizes alone. When
 * you leave the app, there's nothing to wait for anymore. And if Android never says it, the wait
 * ends after [MOST], so nothing stays open or shut for good. All of it is on the main thread.
 */
internal class Half(private val screen: Activity) {
  private var isShown = false

  /** Whether both have their half, and Android is done with that. */
  private var isSettled = false

  /** What closes it, once it can. */
  private var closes: (() -> Unit)? = null

  /** Hears that it opens beside another one. */
  fun begins() {
    all.add(this)
  }

  /** Hears that it can be seen. */
  fun shown() {
    isShown = true
  }

  /** Hears that Android gave it or the main one another place or size. */
  fun placed() {
    isSettled = false
    look()
  }

  /** Hears that it can't be seen anymore. */
  fun hidden() {
    isShown = false
    closed()
  }

  /** Says whether it can close now: Android is done with its half, or it isn't beside anything. */
  fun isReady(): Boolean = isSettled || !isBeside()

  /** Closes it, once it can. */
  fun close(how: () -> Unit) {
    if (isReady()) {
      how()
    } else {
      // another press waits no longer than the first
      if (closes == null) later.postDelayed(::ends, this, MOST)
      closes = how
      look()
    }
  }

  private fun isBeside() = this in all && isShown && screen.isInMultiWindowMode

  private fun look() {
    if (closes == null) return
    if (!isBeside()) closed() else if (!isComing()) tells(screen) { mainShows(::settled) }
  }

  private fun settled() {
    if (isComing()) return // it moved meanwhile, and hears of that
    isSettled = true
    closed()
  }

  /** Closes it all the same, when Android never said that it's done. */
  private fun ends() {
    isSettled = true
    closed()
  }

  private fun closed() {
    val how = closes ?: return
    closes = null
    later.removeCallbacksAndMessages(this)
    how()
  }

  /** Says whether Android still has to give it or the main one its half. */
  private fun isComing(): Boolean {
    if (!Rect.intersects(whole(screen), bounds(screen))) return true
    val main = MainActivity.main()?.takeIf { isSplitHere && it.on() } ?: return false
    return bounds(main) == whole(main)
  }

  /** Hears that it closes now. */
  fun goes() {
    if (!all.remove(this)) return
    going.add(this)
    val isLast = all.none { it.screen.isInMultiWindowMode }
    if (isShown && isSplitHere && isLast && screen.isInMultiWindowMode) isEnding = true
  }

  /** Hears that it's gone. */
  fun gone() {
    all.remove(this)
    going.remove(this)
    next()
  }

  companion object {
    /**
     * The longest wait, in milliseconds.
     *
     * A known limit: if Android takes longer to give both their half, the screen can stay split, as
     * it did without the wait. It mostly takes half a second. On a virtual tablet with the
     * computer's processor full, it once took 13 seconds, and once 50 (2026.12.31).
     */
    private const val MOST = 10_000L

    private val later = Handler(Looper.getMainLooper())

    /** The ones that are open. */
    private val all = mutableSetOf<Half>()

    /** The ones that are closed, and still there. */
    private val going = mutableSetOf<Half>()

    /** What opens once those are gone, and the main one has the whole screen. */
    private val waiting = mutableListOf<() -> Unit>()

    /** Whether the screen is split because of these, and not since you split it yourself. */
    private var isSplitHere = false

    /** Whether the main one is about to get the whole screen again. */
    private var isEnding = false

    /** Does something once Android is done with a screen's size. A test puts another one here. */
    var tells: (Activity, () -> Unit) -> Unit =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ::drawn else { _, then -> then() }

    private fun whole(of: Activity) = of.windowManager.maximumWindowMetrics.bounds

    private fun bounds(of: Activity) = of.windowManager.currentWindowMetrics.bounds

    /**
     * Does this once what a screen draws in the size it has now is shown.
     *
     * Android shows that only once it's done with giving the sizes.
     */
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun drawn(of: Activity, then: () -> Unit) {
      val view = of.window.decorView
      val was = view.width
      @Suppress("MissingUseCall") // Android needs it until it's shown: it's closed then
      val shows = SurfaceControl.Transaction()
      @Suppress("MissingUseCall") // it gives the same one back
      shows.addTransactionCommittedListener(of.mainExecutor) {
        shows.close()
        // the picture can still be one from before it heard of its size
        if (view.width == was) then() else drawn(of, then)
      }
      view.rootSurfaceControl?.applyTransactionOnDraw(shows) ?: shows.apply()
      view.invalidate()
    }

    private fun mainShows(then: () -> Unit) {
      val main = MainActivity.main()
      if (main?.on() == true) tells(main, then) else then()
    }

    /** Opens a screen beside this one, once Android is done with the one before. */
    fun open(from: Activity, opens: () -> Unit) {
      waiting.add {
        if (all.isEmpty()) isSplitHere = !from.isInMultiWindowMode
        opens()
      }
      next()
      if (waiting.isNotEmpty()) later.postDelayed(::opensAll, waiting, MOST)
    }

    /** Opens it all the same, when Android never said that it's done with the one before. */
    private fun opensAll() {
      going.clear()
      ended()
    }

    private fun next() {
      if (going.isNotEmpty() || isEnding) return
      later.removeCallbacksAndMessages(waiting)
      val these = waiting.toList()
      waiting.clear()
      for (opens in these) opens()
    }

    /** Hears that Android gave the main one another place or size. */
    fun mainPlaced(main: Activity) {
      for (its in all.toList()) its.placed()
      if (isEnding && !main.isInMultiWindowMode) tells(main, ::ended)
    }

    private fun ended() {
      isEnding = false
      next()
    }

    /** Hears that the main one can't be seen anymore: what still waited to open doesn't. */
    fun mainHidden() {
      waiting.clear()
      ended()
      for (its in all.toList()) its.placed()
    }
  }
}

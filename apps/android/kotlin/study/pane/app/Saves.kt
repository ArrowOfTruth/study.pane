package study.pane.app

import android.app.AlertDialog
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.text.format.DateFormat
import android.util.Log
import androidx.annotation.RequiresExtension
import androidx.pdf.PdfWriteHandle
import java.io.File
import java.io.IOException
import java.util.Date
import kotlin.math.min
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Saves what you write into the wksht by itself: after a pause, and when you leave.
 *
 * Nothing can be written for the moment a save starts, so it waits for a pause. Each save is
 * written beside the wksht, checked, and then moved over it whole, so a crash can't leave half a
 * file. Then Sync takes it to OneDrive.
 *
 * One that fails is tried again: once a second it's seen whether it's time to (look), and in the
 * back, where nothing looks, after a pause that grows.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
internal class Saves(private val desk: Desk, private val ground: Ground) {
  /** Whether one is under way. */
  var isWriting: Boolean = false
    private set

  private val screen = desk.screen
  private val main = Handler(Looper.getMainLooper())

  /** It goes on when the wksht is left. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val again = Runnable { save() }
  private val later = Runnable { if (!screen.isFront) save() }

  /** Whether there's ink that is in the open PDF, but not in the file yet. */
  private var isUnsaved = false

  /** Whether something is saved that OneDrive doesn't have yet. */
  private var isNew = false

  /** What to do once all is saved. */
  private var after: (() -> Unit)? = null

  /** When the first of what isn't saved was seen. */
  private var firstInk = 0L
  private var waits = 0

  /** Why the last one failed, until one works. */
  var failure: Throwable? = null
    private set

  /** How many in a row have failed in the back. */
  private var fails = 0
  private var isAsking = false

  /** Whether it waits until what reads the PDF is there again. */
  private var isWaking = false

  /** Whether a save was asked for meanwhile. */
  private var isAsked = false

  /** Whether strokes were put back that the file doesn't have, and the library may not show yet. */
  private var isOwing = false

  /** Says whether one is under way, or about to be. */
  fun isBusy(): Boolean = isWriting || after != null

  /**
   * Says whether something goes on by itself, until it's saved or has failed.
   *
   * One that failed is tried again at once, and once more a few seconds later. What comes after
   * that takes too long to wait for.
   */
  fun isUnderWay(): Boolean =
    isBusy() ||
      isWaking ||
      main.hasCallbacks(again) ||
      fails <= FEW && main.hasCallbacks(later) ||
      screen.isDestroyed && desk.sheet.isShading() // it's on its way to the journal

  /** Says whether everything is in the file. */
  fun isDone(): Boolean = !isBusy() && !isUnsaved

  /** Saves, if it's time to. */
  fun look() {
    calm()
    val sheet = desk.sheet
    // Not only once there's something to save: a page you turn to would stay empty
    if (!sheet.isGone()) sheet.show() else if (!isBusy()) wake()
    desk.paper.again()
    if (!sheet.isChanged() && !desk.isOnItsWay() && !isUnsaved) {
      if (!isBusy() && sheet.undo?.isBusy == false) desk.paper.emptied()
      return
    }
    val now = SystemClock.uptimeMillis()
    if (firstInk == 0L) firstInk = now
    val isPause = desk.rest.isStill(PAUSE) && desk.rest.isAway(HOVER)
    val isLate = now - firstInk > LONGEST && desk.rest.isStill(NEAR)
    if (isPause || isLate) {
      save()
    } else if (!isWriting) {
      // What it began to read before they were there can come later than they do. Never right
      // before
      // a save: the library can fail to do both at once
      if (isOwing) sheet.undo?.reads()
      ground.say(screen.getString(R.string.not_saved))
    }
  }

  /** Hears that strokes were put back on the pages that the file doesn't have: it's to be saved. */
  fun owes() {
    isUnsaved = true
    isOwing = true
  }

  /** Has what was saved go to OneDrive. */
  fun send() {
    if (!isNew) return
    isNew = false
    Sync.kick(screen, all = false)
  }

  /** Saves, and then does something, if there's something to do. */
  fun save(then: (() -> Unit)? = null) {
    if (then != null) after = then
    val sheet = desk.sheet
    if (isWaking) isAsked = true
    if (isWriting || isWaking || sheet.isApplyEditsInProgress) return // the one under way does it
    main.removeCallbacks(again)
    if (isWaiting()) return
    val undo = sheet.undo
    if (undo != null && (undo.isBusy || sheet.isStepping())) {
      main.postDelayed(again, SOON)
      return
    }
    if (!sheet.isChanged() && !isUnsaved) {
      if (undo != null) desk.paper.emptied()
      val its = after
      after = null
      its?.invoke()
      return
    }
    if (sheet.isGone()) {
      isAsked = true
      wake()
      return
    }
    isWriting = true
    isUnsaved = true
    ground.say(screen.getString(R.string.saving))
    if (undo == null) apply() else undo.before(::apply)
  }

  /**
   * Has what reads the PDF start again, and then saves, if that was asked for.
   *
   * You can write on until then: nothing was taken from the page yet.
   */
  private fun wake() {
    if (isWaking) return
    isWaking = true
    scope.launch {
      val sheet = desk.sheet
      val wrong = wrong { sheet.wake() }
      val isNow = isAsked || after != null || !screen.isFront
      isWaking = false
      isAsked = false
      if (isNow && wrong != null && (sheet.isChanged() || isUnsaved)) {
        failed(wrong)
      } else if (isNow) {
        save()
      }
    }
  }

  /**
   * Waits for what's still on its way to its page, and says whether it does, or has failed.
   *
   * What the ink library keeps for that long is put there without it (Sheet). If that can't be done
   * either, it isn't saved, and says so: nothing you wrote is let go of silently.
   */
  private fun isWaiting(): Boolean {
    if (!desk.isOnItsWay()) {
      waits = 0
      return false
    }
    waits++
    // Once the screen is gone, the library hands nothing over anymore
    val isGone = screen.isDestroyed
    val isNow = waits == INK || isGone
    val wrong = if (isNow) wrong { desk.sheet.give(isAll = after != null || isGone) } else null
    val isOver = waits > WAITS
    if (wrong == null && !isOver) {
      main.postDelayed(again, SOON)
      return true
    }
    waits = 0
    // Here, what's still being drawn is in the next save. If you leave there is none
    val isLast = after != null || !screen.isFront
    if (wrong == null && !(isLast && desk.sheet.isDrawing())) return false
    failed(wrong ?: IOException(screen.getString(R.string.not_saved)))
    return true
  }

  private fun apply() {
    val wrong = wrong(desk.sheet::apply)
    if (wrong != null) failed(wrong)
  }

  /** Does this, and gives what went wrong: Google's library can fail in any way at all. */
  @Suppress("TooGenericExceptionCaught") // see above, and nothing you wrote may be lost by it
  private inline fun wrong(what: () -> Unit): Throwable? =
    try {
      what()
      null
    } catch (e: Throwable) {
      e
    }

  /** Hears that the library has the PDF with all of it: writes the file. */
  fun write(handle: PdfWriteHandle) {
    val part = desk.paper.beside(desk.isCopy)
    scope.launch {
      var other: String? = null
      val wrong = wrong { other = withContext(Dispatchers.IO) { put(handle, part) } }
      if (wrong == null) saved(other) else failed(wrong)
    }
  }

  /** Puts it in its place, and gives its name if that's another one now. */
  private suspend fun put(handle: PdfWriteHandle, part: File): String? =
    try {
      ParcelFileDescriptor.open(part, MODE).use { out ->
        handle.writeTo(out)
        out.fileDescriptor.sync()
      }
      place(part)
    } finally {
      part.delete() // it's only still there if something went wrong
      wrong(handle::close)?.let { Log.w(TAG, "the library's own copy stays open", it) }
    }

  /** Moves it into its place. From then on that's what the library starts with, if it has to. */
  @Suppress("MissingUseCall") // the library keeps it open
  private suspend fun place(part: File): String? {
    var start: ParcelFileDescriptor? = null
    val name =
      try {
        desk.paper.keep(part) { start = opened(it) }
      } catch (e: IOException) {
        start?.close() // it's there, but the disk may not have its name: it's saved again
        throw e
      }
    start?.let { desk.sheet.saved(it) }
    return name
  }

  /** Opens it, or gives nothing: what was given to the PDF since the save before is kept then. */
  private fun opened(file: File): ParcelFileDescriptor? =
    try {
      ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    } catch (e: IOException) {
      Log.w(TAG, "the save is there, but it can't be read", e)
      null
    }

  private fun saved(other: String?) {
    val paper = desk.paper
    isWriting = false
    isUnsaved = false
    isOwing = false
    failure = null
    DeviceLog.worked(what = "save", path = paper.path)
    firstInk = 0
    calm()
    if (!desk.isCopy && !paper.isFresh) {
      Sync.changed(screen, paper.path)
      isNew = true
      if (!screen.isFront) Sync.kick(screen, all = false) // you left it: nothing else would say so
    }
    val time = DateFormat.getTimeFormat(screen).format(Date())
    ground.say(screen.getString(R.string.saved, time))
    if (other != null) Opener.aside(screen, path = paper.path, name = other)
    // Anything written or moved since, and then it's left. In the back nothing else would do it
    if (after != null || !screen.isFront) save()
  }

  /** Lets go of trying again in the back: it's saved, in front, or closed. */
  fun calm() {
    main.removeCallbacks(later)
    fails = 0
  }

  /**
   * Tries it again in the back, for as long as Android leaves the app alone.
   *
   * The first time that's at once, with what came while the one that failed was under way: then
   * that's kept too (Unsaved).
   *
   * Also when Android has made the screen again: only this one still has what you wrote then.
   */
  private fun retry() {
    if (screen.isFront || screen.isFinishing) return
    main.removeCallbacks(later)
    main.postDelayed(later, pause(fails))
    fails++
  }

  /** Hears that it didn't work: says so, and tries again after a pause. */
  fun failed(error: Throwable) {
    Log.e(TAG, "not saved", error)
    DeviceLog.failed(what = "save", path = desk.paper.path, error = error)
    failure = error
    isWriting = false
    firstInk = SystemClock.uptimeMillis()
    desk.rest.touch()
    ground.say("NOT SAVED: ${error.words}", isFailure = true)
    if (desk.paper.isHeld()) {
      Sync.changed(screen, desk.paper.path) // it waits, and is tried again also without this screen
      if (!screen.isFront && fails == 0) Sync.kick(screen, all = false)
    }
    retry()
    if (screen.isDestroyed) keeps()
    val isLeaving = after != null
    after = null
    val isThere = !screen.isFinishing && !screen.isDestroyed
    if (isLeaving && !isAsking && isThere) ask(error)
  }

  /**
   * Puts what was drawn while that save went on on its page, though the screen is gone.
   *
   * The journal has it from then on. No save comes anymore if you closed the wksht, so it would be
   * gone otherwise.
   */
  private fun keeps() {
    val wrong = wrong { desk.sheet.give(isAll = true) }
    if (wrong != null) Log.e(TAG, "what was drawn during the save isn't kept", wrong)
  }

  private fun ask(error: Throwable) {
    isAsking = true
    val dialog =
      AlertDialog.Builder(screen)
        .setTitle("Your last writing isn't saved")
        .setMessage(error.words)
        .setPositiveButton("Try again") { _, _ ->
          isAsking = false
          save(screen::finish)
        }
        .setNeutralButton("Stay") { _, _ -> isAsking = false }
        .setNegativeButton("Leave without it") { _, _ ->
          desk.paper.leave()
          screen.finish()
        }
        .create()
    Opener.still(dialog)
  }

  companion object {
    private const val TAG = "pane"

    /** How long the pen has to be away before a save, and how long one can wait, in ms. */
    private const val PAUSE = 10_000L
    private const val LONGEST = 60_000L

    /** How long the pen can be over the page without writing, in ms. */
    private const val HOVER = 1500L

    /** How long ago the last stroke has to be when a save can't wait any longer, in ms. */
    private const val NEAR = 2000L

    /** How long until it looks again, in ms, and how often: 10 seconds, on a device that slow. */
    private const val SOON = 50L
    private const val WAITS = 200

    /** After how many of these a stroke is no longer waited for: half a second, as in Sheet. */
    private const val INK = 10

    private const val MODE =
      ParcelFileDescriptor.MODE_READ_WRITE or
        ParcelFileDescriptor.MODE_CREATE or
        ParcelFileDescriptor.MODE_TRUNCATE

    /** The first pause in the back after the one right away, and the longest, in ms. */
    private const val FIRST = 5_000L
    private const val LATEST = 600_000L

    /** How many of those a new screen of the same wksht waits for. */
    private const val FEW = 2

    /** Gives how long until it's tried again in the back, after this many that failed there. */
    fun pause(fails: Int): Long =
      if (fails == 0) SOON else min(LATEST, FIRST shl min(fails - 1, 10))
  }
}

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
import java.util.Date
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

  /** Whether there's ink that is in the open PDF, but not in the file yet. */
  private var isUnsaved = false

  /** Whether something is saved that OneDrive doesn't have yet. */
  private var isNew = false

  /** What to do once all is saved. */
  private var after: (() -> Unit)? = null

  /** When the first of what isn't saved was seen. */
  private var firstInk = 0L
  private var waits = 0
  private var isAsking = false

  /** Says whether one is under way, or about to be. */
  fun isBusy(): Boolean = isWriting || after != null

  /** Says whether everything is in the file. */
  fun isDone(): Boolean = !isBusy() && !isUnsaved

  /** Saves, if it's time to. */
  fun look() {
    val sheet = desk.sheet
    if (!sheet.isChanged() && !desk.isOnItsWay() && !isUnsaved) return
    val now = SystemClock.uptimeMillis()
    if (firstInk == 0L) firstInk = now
    val isPause = desk.rest.isStill(PAUSE) && desk.rest.isAway(HOVER)
    val isLate = now - firstInk > LONGEST && desk.rest.isStill(NEAR)
    if (isPause || isLate) {
      save()
    } else if (!isWriting) {
      ground.say(screen.getString(R.string.not_saved))
    }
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
    if (isWriting || sheet.isApplyEditsInProgress) return // the one under way does it
    main.removeCallbacks(again)
    if (desk.isOnItsWay() && waits < WAITS) {
      waits++
      main.postDelayed(again, SOON)
      return
    }
    waits = 0
    val undo = sheet.undo
    if (undo != null && (undo.isBusy || sheet.isStepping())) {
      main.postDelayed(again, SOON)
      return
    }
    if (!sheet.isChanged() && !isUnsaved) {
      val its = after
      after = null
      its?.invoke()
      return
    }
    isWriting = true
    isUnsaved = true
    ground.say(screen.getString(R.string.saving))
    if (undo == null) apply() else undo.before(::apply)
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
      desk.paper.keep(part)
    } finally {
      part.delete() // it's only still there if something went wrong
      wrong(handle::close)?.let { Log.w(TAG, "the library's own copy stays open", it) }
    }

  private fun saved(other: String?) {
    val paper = desk.paper
    isWriting = false
    isUnsaved = false
    firstInk = 0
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

  /** Hears that it didn't work: says so, and tries again after a pause. */
  fun failed(error: Throwable) {
    Log.e(TAG, "not saved", error)
    isWriting = false
    firstInk = SystemClock.uptimeMillis()
    desk.rest.touch()
    ground.say("NOT SAVED: ${error.words}", isFailure = true)
    if (desk.paper.isHeld()) {
      Sync.changed(screen, desk.paper.path) // it waits, and is tried again also without this screen
      if (!screen.isFront) Sync.kick(screen, all = false)
    }
    val isLeaving = after != null
    after = null
    if (isLeaving && !isAsking && !screen.isFinishing) ask(error)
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

  private companion object {
    const val TAG = "pane"

    /** How long the pen has to be away before a save, and how long one can wait, in ms. */
    const val PAUSE = 10_000L
    const val LONGEST = 60_000L

    /** How long the pen can be over the page without writing, in ms. */
    const val HOVER = 1500L

    /** How long ago the last stroke has to be when a save can't wait any longer, in ms. */
    const val NEAR = 2000L

    /** How long until it looks again, in ms, and how often: 10 seconds, on a device that slow. */
    const val SOON = 50L
    const val WAITS = 200

    const val MODE =
      ParcelFileDescriptor.MODE_READ_WRITE or
        ParcelFileDescriptor.MODE_CREATE or
        ParcelFileDescriptor.MODE_TRUNCATE
  }
}

package study.pane.app

import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Process
import android.util.Log
import androidx.core.content.edit
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.Executors

/**
 * This device's log: what went wrong with the app, a line for each, in a file that syncs.
 *
 * It's for whoever looks into it later, and nothing of it is on any screen. It may never get in the
 * way: a line is written in the back, one after the other, and one that can't be is let go of. What
 * may be in a line is in LogWords, and where it goes in LogFiles.
 */
internal object DeviceLog {
  private const val TAG = "pane"

  /** When the last end of the app was that's in the log. */
  private const val ENDED = "ended"

  /** What's said of a wksht that has no place: a copy that was opened to look at. */
  private const val COPY = "a copy"

  /** A note: its course, and the class it's of. */
  private val NOTE = Regex("""[a-z0-9.]{1,40} (?:lec|lab)/\d{4}-\d\d-\d\d""")

  private val turn = Executors.newSingleThreadExecutor {
    Thread(it, "log").apply { isDaemon = true }
  }

  /** What it needs of the app, once that has begun. */
  private class Its(val app: Application, val files: LogFiles) {
    val version by lazy { Update.version(app) }
  }

  @Volatile private var its: Its? = null

  /** What fails just now, by what it is. Only the log's own thread touches it. */
  private val failing = mutableMapOf<String, Failing>()

  private class Failing {
    /** Each reason is said once, or one that stays would fill the log. */
    val reasons = mutableSetOf<String>()
    var times = 0
  }

  /** The notes with both texts that were said since the app began. */
  private val both = mutableSetOf<String>()

  private var isOpened = false

  /**
   * Begins, as the app does: also when it's only to sync.
   *
   * Not in the program that reads the PDF. That's this app too, and it may touch no file.
   */
  fun begin(app: Application) {
    if (Process.isIsolated()) return
    its =
      Its(
        app,
        LogFiles(
          own = File(app.filesDir, "log"),
          synced = { folder(app) },
          disk = LogDisk { Sync.free(app) },
        ),
      )
    val before = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      crashed(thread, error)
      before?.uncaughtException(thread, error)
    }
    later { it.files.settle() } // what ended the app the last time
  }

  private fun folder(context: Context): File? =
    Store.root(context)?.let { File(it, "${Rules.LOGS}${Store.device()}") }

  /** Hears that a screen of the app opened. The first one says why the app ended before. */
  fun opened() {
    if (isOpened) return
    isOpened = true
    later { its ->
      val saved = its.app.getSharedPreferences("log", Context.MODE_PRIVATE)
      val exits = Exits.since(its.app, then = saved.getLong(ENDED, 0))
      for (words in Exits.lines(exits)) write(its, kind = "ended", words = words)
      write(its, kind = "started", words = "Android ${Build.VERSION.RELEASE}")
      exits.lastOrNull()?.let { last -> saved.edit { putLong(ENDED, last.at) } }
    }
  }

  @Suppress("TooGenericExceptionCaught") // the app is ending, and that has to go on as it would
  private fun crashed(thread: Thread, error: Throwable) {
    val its = its ?: return
    try {
      val words = "on ${thread.name}: ${LogWords.where(error)}"
      its.files.crash(line(its, kind = "crash", words = words))
    } catch (e: Throwable) {
      Log.w(TAG, "what ended the app isn't in the log", e)
    }
  }

  /** Hears that this failed: saving a wksht, by its place. */
  fun failed(what: String, path: String?, error: Throwable) {
    later { its ->
      val now = failing.getOrPut("$what ${named(path)}", ::Failing)
      now.times++
      val why = LogWords.why(error)
      if (now.reasons.add(why)) write(its, kind = "$what failed", words = "${named(path)}: $why")
    }
  }

  /** Hears that it works. It's only said when it failed before. */
  fun worked(what: String, path: String?) {
    later { its ->
      failing.remove("$what ${named(path)}")?.let { was ->
        val words = "${named(path)}: after ${was.times} that failed"
        write(its, kind = "$what works again", words = words)
      }
    }
  }

  private fun named(path: String?) = path ?: COPY

  /** Writes down anything else that went wrong, in these words of the app's own. */
  fun say(kind: String, words: String) {
    later { write(it, kind = kind, words = words) }
  }

  /** The same of a wksht, by its place. */
  fun say(kind: String, path: String?, words: String) {
    say(kind = kind, words = "${named(path)}: $words")
  }

  /**
   * Hears that a note has two texts, each typed without the other: which one, and when.
   *
   * A page says so each time it reads the note, and it's written down once.
   */
  fun both(course: String, key: String, at: Long) {
    if (!NOTE.matches("$course $key")) return // a page says this, and it may be nothing else
    val time = LogWords.time(Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()))
    later { its ->
      if (both.add("$course $key $at")) {
        val words = "$course, $key, typed at $time"
        write(its = its, kind = "both texts kept", words = words, isOnce = true)
      }
    }
  }

  private fun write(its: Its, kind: String, words: String, isOnce: Boolean = false) {
    if (isOnce && its.files.has(" | $kind | $words")) return
    its.files.write(line(its, kind = kind, words = words))
  }

  private fun line(its: Its, kind: String, words: String) =
    LogWords.line(at = ZonedDateTime.now(), version = its.version, kind = kind, words = words)

  /** Does this in the back, after what's there to be done, and lets go of it when it fails. */
  @Suppress("TooGenericExceptionCaught") // nothing may ever fail for the log
  private fun later(what: (Its) -> Unit) {
    val its = its ?: return
    turn.execute {
      try {
        what(its)
      } catch (e: Exception) {
        Log.w(TAG, "a line isn't in the log", e)
      }
    }
  }
}

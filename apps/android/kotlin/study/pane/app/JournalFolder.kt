package study.pane.app

import android.net.Uri
import androidx.annotation.WorkerThread
import java.io.File
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask

/**
 * Where the journals are, one file for each wksht.
 *
 * It's outside the synced folder, since a journal never leaves the device, and outside the cache,
 * which Android can clear. A file is called "<path>.journal", with the path written as in an
 * address. One whose name would be too long has the start of it, and a SHA-256 of all of it: so its
 * name alone doesn't say whose it is, but its header always does.
 *
 * One that can't be put back is never thrown away. It gets a name of its own here, "<when>.<its
 * name>.kept", and nothing goes over that.
 */
internal class JournalFolder(
  private val folder: File,
  private val disk: JournalDisk,
  private val thread: Executor = oneThread(),
) {
  /**
   * The journals that were opened, by their wksht's path: two of one file would undo each other.
   *
   * Only their own thread touches it. So one that's just moving to another path is there by then.
   */
  private val open = mutableMapOf<String, Journal>()

  /** Gives the journal of a wksht. It's the same one for every screen it's on. */
  @WorkerThread
  fun journal(path: String): Journal {
    val its = FutureTask {
      open.getOrPut(path) { Journal(path = path, folder = this, disk = disk, thread = thread) }
    }
    thread.execute(its)
    return its.get()
  }

  /** Hears that one is of another path now, since its save went beside a newer file. */
  @WorkerThread
  fun moved(journal: Journal, from: String, to: String) {
    open.remove(from, journal)
    open[to] = journal
  }

  /** Gives a wksht's file. */
  fun file(path: String): File {
    val name = Uri.encode(path)
    val its =
      if (name.length + END.length <= LONGEST) {
        name
      } else {
        val sum = digest(path.toByteArray())
        "${name.take(LONGEST - END.length - sum.length - 1)}.$sum"
      }
    return File(folder, its + END)
  }

  /** Gives a name to keep one under that none has yet. */
  @WorkerThread
  fun aside(file: File): File =
    generateSequence(System.currentTimeMillis()) { it + 1 }
      .map { File(folder, "$it.${file.name}$KEPT") }
      .first { !it.exists() }

  companion object {
    private const val END = ".journal"
    private const val KEPT = ".kept"

    /** The longest name a file can have. */
    private const val MOST = 255

    /** What can come around a name: when it was kept, the dot after that, and ".kept". */
    private const val AROUND = 20 + KEPT.length
    private const val LONGEST = MOST - AROUND

    /** Makes a thread that does one thing after the other. */
    fun oneThread(name: String = "journal"): Executor = Executors.newSingleThreadExecutor { work ->
      Thread(work, name).apply { isDaemon = true }
    }
  }
}

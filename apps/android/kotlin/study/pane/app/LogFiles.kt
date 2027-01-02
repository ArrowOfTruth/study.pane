package study.pane.app

import androidx.annotation.WorkerThread
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.nio.file.NoSuchFileException

/**
 * The files of this device's log: one for each month, in the folder that syncs.
 *
 * Until that folder is ready, lines wait in the app's own folder, and so does a crash: what ends
 * the app writes only one short file. What you wrote comes first: with little room left, a line
 * waits in memory, and is gone if the app ends before there's more.
 */
internal class LogFiles(
  private val own: File,
  private val synced: () -> File?,
  private val disk: LogDisk,
) {
  private val crashes = File(own, "crash.txt")
  private val early = File(own, "early.txt")

  /** What isn't in a file yet. */
  private val waiting = ArrayDeque<String>()

  /** Writes a line, and what still waits. */
  @WorkerThread
  @Synchronized
  @Throws(IOException::class)
  fun write(line: String) {
    if (waiting.size == MOST) waiting.removeFirst()
    waiting += line
    settle()
  }

  /** Puts everything that waits in its file. */
  @WorkerThread
  @Synchronized
  @Throws(IOException::class)
  fun settle() {
    if (!hasRoom()) return
    val folder = synced()
    if (folder != null) listOf(early, crashes).forEach { move(from = it, to = folder) }
    if (waiting.isEmpty()) return
    if (folder == null) add(early, waiting.toList()) else share(folder, waiting.toList())
    waiting.clear()
  }

  /** Says whether a line ends like this already, in what's here of this device's log. */
  @WorkerThread
  @Synchronized
  fun has(end: String): Boolean {
    val files = listOfNotNull(synced()?.listFiles()?.toList(), listOf(early)).flatten()
    return waiting.any { it.endsWith(end) } ||
      files.any { file -> file.isFile && file.readLines().any { it.endsWith(end) } }
  }

  /** Writes down what ends the app, in one short file, and nothing else. */
  @Throws(IOException::class)
  fun crash(line: String) {
    if (hasRoom() && crashes.length() < LARGEST) write(crashes, listOf(line))
  }

  private fun hasRoom(): Boolean {
    own.mkdirs()
    return disk.room() >= ROOM
  }

  private fun move(from: File, to: File) {
    if (!from.isFile) return
    share(to, from.readLines().filter { LINE.matchesAt(it, 0) })
    from.delete()
  }

  /** Puts each line in the file of its month. */
  private fun share(folder: File, lines: List<String>) {
    for ((month, its) in lines.groupBy { it.take(MONTHS) }) {
      val file = File(folder, "$month.txt")
      try {
        add(file, its)
      } catch (_: NoSuchFileException) {
        add(file, its) // a sync took its empty folder away just then
      } catch (_: FileNotFoundException) {
        add(file, its)
      }
    }
  }

  /** Adds those that aren't there yet, and at most so many of one day. */
  private fun add(file: File, lines: List<String>) {
    val had = if (file.isFile) file.readLines() else emptyList()
    val counts = had.groupingBy { it.take(DAYS) }.eachCount().toMutableMap()
    val new = mutableListOf<String>()
    for (line in lines.distinct() - had.toSet()) {
      val day = line.take(DAYS)
      val count = counts.getOrDefault(day, 0)
      if (count < MOST) new += if (count == MOST - 1) full(line) else line
      counts[day] = count + 1
    }
    if (new.isNotEmpty()) write(file, new)
  }

  /** The last line of a day with too many: or what's missing would be taken for quiet. */
  private fun full(line: String): String =
    line.split(" | ").take(2).joinToString(" | ") +
      " | full | $MOST lines today: no more until tomorrow"

  private fun write(file: File, lines: List<String>) {
    file.makeFolder()
    val isCut = file.length() > 0 && !file.readText().endsWith('\n') // the app ended right then
    val text = lines.joinToString(separator = "", prefix = if (isCut) "\n" else "") { "$it\n" }
    disk.append(file, text.toByteArray())
  }

  companion object {
    /** How many lines there are of one day, at most. */
    const val MOST: Int = 300

    /** With less room than this, in bytes, the log leaves it to what you write. */
    const val ROOM: Long = 1_000_000

    /** How large the file of what ended the app may get, in bytes. */
    private const val LARGEST = 50_000

    /** How long a month is at the start of a line, and a day. */
    private const val MONTHS = 7
    private const val DAYS = 10
    private val LINE = Regex("""\d{4}\.\d\d\.\d\d """)
  }
}

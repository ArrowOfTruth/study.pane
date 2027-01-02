package study.pane.app

import java.io.File
import java.io.IOException
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir

/** Where a line of the log goes, also when the disk is full or the app was ended. */
internal class LogFilesTest {
  @TempDir lateinit var temporary: Path

  private val own by lazy { temporary.resolve("log").toFile() }
  private val synced by lazy { temporary.resolve("logs/tab").toFile() }
  private var isReady = true

  /** A disk with this much room left, which what's written on it takes. */
  private class Small(var left: Long) : LogDisk({ 0 }) {
    override fun room(): Long = left

    override fun append(file: File, bytes: ByteArray) {
      if (bytes.size > left) throw IOException("No space left on device")
      super.append(file, bytes)
      left -= bytes.size
    }
  }

  private fun files(disk: LogDisk = LogDisk { Long.MAX_VALUE }) =
    LogFiles(own = own, synced = { synced.takeIf { isReady } }, disk = disk)

  private fun line(n: Int, day: String = "2027.03.09") = "$day 09:00:00 -0500 | 1 | kind | $n"

  private fun month(name: String = "2027.03") =
    File(synced, "$name.txt").takeIf(File::isFile)?.readLines()

  @Test
  fun `each line goes in the file of its month`() {
    val its = files()
    its.write(line(1))
    its.write(line(2))
    its.write(line(3, day = "2027.04.01"))
    assertEquals(listOf(line(1), line(2)), month())
    assertEquals(listOf(line(3, day = "2027.04.01")), month("2027.04"))
  }

  @Test
  fun `before the folder is ready, lines wait in the app's own, and go in the log after`() {
    isReady = false
    val its = files()
    its.write(line(1))
    its.write(line(2))
    assertFalse(synced.exists())
    isReady = true
    files().settle()
    assertEquals(listOf(line(1), line(2)), month())
    assertEquals(emptyList<String>(), own.list().orEmpty().toList())
  }

  @Test
  fun `what ended the app is in the log after the next start, once`() {
    files().crash(line(1))
    assertFalse(synced.exists()) // the app was ending: nothing else is written
    files().settle()
    files().settle()
    assertEquals(listOf(line(1)), month())
  }

  @Test
  fun `one that was put there, and couldn't be taken away, isn't there twice`() {
    files().crash(line(1))
    files().settle()
    files().crash(line(1))
    files().write(line(2))
    assertEquals(listOf(line(1), line(2)), month())
  }

  @Test
  fun `a line that was cut off leaves the next one whole`() {
    synced.mkdirs()
    File(synced, "2027.03.txt").writeText("${line(1)}\n2027.03.09 09:0")
    files().write(line(2))
    assertEquals(listOf(line(1), "2027.03.09 09:0", line(2)), month())
  }

  @Test
  fun `the last line of a full day says that it's full, and the next day has its own`() {
    val its = files()
    for (n in 1..LogFiles.MOST + 5) its.write(line(n))
    its.write(line(1, day = "2027.03.10"))
    val all = checkNotNull(month())
    assertEquals(LogFiles.MOST + 1, all.size)
    assertEquals(line(LogFiles.MOST - 1), all[LogFiles.MOST - 2])
    assertEquals(
      "2027.03.09 09:00:00 -0500 | 1 | full | 300 lines today: no more until tomorrow",
      all[LogFiles.MOST - 1],
    )
    assertEquals(line(1, day = "2027.03.10"), all.last())
  }

  @Test
  fun `it finds a line that it has, by how that ends`() {
    val its = files()
    assertFalse(its.has(" | kind | 1"))
    its.write(line(1))
    assertTrue(files().has(" | kind | 1"))
    assertFalse(files().has(" | kind | 2"))
  }

  @Test
  fun `with little room, what you write gets all of it, and the log has its lines after`() {
    val disk = Small(left = LogFiles.ROOM - 1)
    val its = files(disk)
    its.write(line(1))
    its.crash(line(2))
    assertEquals(LogFiles.ROOM - 1, disk.left) // neither took any of it
    disk.append(File(own, "journal"), ByteArray(LogFiles.ROOM.toInt() - 1)) // a stroke fits
    its.write(line(3))
    assertEquals(0, disk.left)
    disk.left = 2 * LogFiles.ROOM
    its.write(line(4))
    assertEquals(listOf(line(1), line(3), line(4)), month())
  }

  @Test
  fun `what fails all the same is there later, and only so much of it is kept`() {
    var isFull = true
    val disk =
      object : LogDisk({ Long.MAX_VALUE }) {
        override fun append(file: File, bytes: ByteArray) {
          if (isFull) throw IOException("No space left on device")
          super.append(file, bytes)
        }
      }
    val its = files(disk)
    for (n in 1..LogFiles.MOST + 1) assertThrows<IOException> { its.write(line(n)) }
    isFull = false
    its.settle()
    assertEquals(line(2), month()?.first())
  }
}

package study.pane.app

import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.file.Path
import java.util.concurrent.CountDownLatch
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** What's written is in a file within a moment, and is there when the app begins again. */
internal class JournalTest {
  @TempDir lateinit var files: Path

  /** The real disk, with no more room than this many bytes. */
  private class Disk : FileJournalDisk(settleNames = {}) {
    var room = Int.MAX_VALUE

    override fun fill(out: FileChannel, bytes: ByteArray) {
      if (bytes.size <= room) {
        super.fill(out, bytes)
        return
      }
      out.write(ByteBuffer.wrap(bytes, 0, room))
      throw IOException("No space left on device")
    }
  }

  private val disk = Disk()
  private val dir by lazy { files.resolve("journal").toFile() }
  private val blank = fingerprint("blank".toByteArray())
  private val saved = fingerprint("saved".toByteArray())

  /** The app as it begins: nothing of what was in memory is there. */
  private fun begun() = JournalFolder(dir, disk)

  private fun JournalFolder.opened(pdf: PdfFingerprint? = blank) = journal(WKSHT).open(pdf)

  /** Gives the journal of a wksht that's just been opened. */
  private fun journal() = begun().journal(WKSHT).apply { open(blank) }

  private fun Journal.write(vararg numbers: Int) {
    for (number in numbers) put { listOf(written(number)) }
  }

  private fun file(): File = begun().file(WKSHT)

  private fun names() = dir.list().orEmpty().toSet()

  @Test
  fun `each stroke is there when the app begins again, in order`() {
    val journal = journal()
    journal.write(*(1..20).toList().toIntArray())
    journal.settle()
    assertEquals(0, journal.unwritten)
    assertEquals((1..20).toList(), begun().opened().numbers())
  }

  @Test
  fun `beginning twice gives the same twice, and putting it back twice puts it there once`() {
    journal().apply { write(1, 2) }.settle()
    val first = begun().opened().entries.strokesToPutBack(emptyList()).flatten()
    val second = begun().opened().entries
    assertEquals(listOf(1, 2), first.map { it.number() })
    assertEquals(first, second.strokesToPutBack(emptyList()).flatten())
    assertEquals(emptyList<Any>(), second.strokesToPutBack(first))
  }

  @Test
  fun `what was told twice comes back once, and one that's only close to another comes back`() {
    val pen = quickPen()
    val close = written(1).let { it.copy(bounds = it.bounds.copy(left = it.bounds.left + 0.001f)) }
    val journal = journal()
    journal.put { listOf(written(1, pen = pen)) }
    journal.put { listOf(written(1)) }
    journal.put { listOf(close) }
    journal.settle()
    assertEquals(
      listOf(listOf(written(1, pen = pen)), listOf(close)),
      begun().opened().entries.strokesToPutBack(emptyList()),
    )
  }

  @Test
  fun `the pieces of one stroke stay together`() {
    val journal = journal()
    journal.put { listOf(written(1), written(2)) }
    journal.write(3)
    journal.settle()
    val its = begun().opened().entries.strokesToPutBack(emptyList())
    assertEquals(listOf(listOf(1, 2), listOf(3)), its.map { one -> one.map { it.number() } })
  }

  // ---- around a save

  @Test
  fun `a save in its place begins a new one, with only what came after it took the pages`() {
    val journal = journal()
    journal.write(1, 2)
    journal.taken()
    journal.write(3)
    journal.saved(saved)
    journal.placed(WKSHT, saved)
    journal.write(4)
    journal.settle()
    val read = JournalFormat.read(file().readBytes())
    assertEquals(JournalContent.Header(WKSHT, saved), read.header)
    assertEquals(
      listOf(3, 4).map { JournalEntry.Put(listOf(written(it))) },
      read.entries.map { it.entry },
    )
    assertEquals(listOf(3, 4), begun().opened(saved).numbers())
  }

  @Test
  fun `when a save has everything there's no journal, until something is written`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.saved(saved)
    journal.placed(WKSHT, saved)
    journal.settle()
    assertEquals(emptySet<String>(), names())
    journal.write(2)
    journal.settle()
    assertEquals(listOf(2), begun().opened(saved).numbers())
  }

  @Test
  fun `ended before the save is in its place, all of it comes back`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    assertEquals(listOf(1, 2), begun().opened(blank).numbers())
  }

  @Test
  fun `ended between its place and the new journal, only what it lacks comes back`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    val again = begun()
    assertEquals(listOf(2), again.opened(saved).numbers())
    // and the one that goes on from there is right too
    val third = fingerprint("third".toByteArray())
    again.journal(WKSHT).apply {
      write(3)
      taken()
      write(4)
      saved(third)
    }
    assertEquals(listOf(2, 3, 4), begun().opened(saved).numbers())
    assertEquals(listOf(4), begun().opened(third).numbers())
  }

  @Test
  fun `one that has nothing the save lacks goes away as the wksht opens`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.saved(saved)
    assertEquals(emptyList<Int>(), begun().opened(saved).numbers())
    assertEquals(emptySet<String>(), names())
  }

  @Test
  fun `a save that went beside a newer file goes on there`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    journal.placed(BESIDE, saved)
    journal.settle()
    assertEquals(setOf(begun().file(BESIDE).name), names())
    assertEquals(listOf(2), begun().journal(BESIDE).open(saved).numbers())
  }

  @Test
  fun `after one that failed, the next save counts from when it took the pages itself`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.taken()
    journal.write(3)
    journal.saved(saved)
    journal.placed(WKSHT, saved)
    journal.settle()
    assertEquals(listOf(3), begun().opened(saved).numbers())
  }

  @Test
  fun `a save in its place keeps what it lacks, also when the next has taken the pages by then`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    journal.taken()
    journal.write(3)
    journal.placed(WKSHT, saved)
    journal.settle()
    assertEquals(listOf(2, 3), begun().opened(saved).numbers())
    val next = fingerprint("next".toByteArray())
    journal.saved(next)
    journal.placed(WKSHT, next)
    journal.settle()
    assertEquals(listOf(3), begun().opened(next).numbers())
  }

  @Test
  fun `a save that nobody told of before keeps everything`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.placed(WKSHT, saved)
    journal.settle()
    assertEquals(listOf(1), begun().opened(saved).numbers())
  }

  @Test
  fun `notes without a file yet have one too`() {
    val journal = begun().journal(WKSHT).apply { open(null) }
    journal.write(1)
    journal.settle()
    assertEquals(listOf(1), begun().opened(null).numbers())
    assertNotNull(begun().opened(saved).aside)
  }

  // ---- nothing is thrown away

  /** Gives what's kept under another name, by the numbers of its strokes. */
  private fun kept(opened: Journal.Opened) =
    JournalFormat.read(checkNotNull(opened.aside).readBytes()).entries.flatMap { its ->
      (its.entry as? JournalEntry.Put)?.marks.orEmpty().map { it.number() }
    }

  @Test
  fun `onto someone else's PDF nothing is put, and the journal is kept whole`() {
    journal().apply {
      write(1, 2)
      taken()
      settle()
    }
    val again = begun()
    val opened = again.opened(fingerprint("newer".toByteArray()))
    assertEquals(emptyList<Int>(), opened.numbers())
    assertEquals("the PDF is another one now", opened.why)
    assertEquals(listOf(1, 2), kept(opened))
    again.journal(WKSHT).apply { write(3) }.settle()
    assertEquals(listOf(1, 2), kept(opened))
    assertEquals(listOf(3), begun().opened(fingerprint("newer".toByteArray())).numbers())
  }

  @Test
  fun `another wksht's journal under this one's name is kept, and not put back`() {
    journal().apply { write(1) }.settle()
    val other = begun().file(BESIDE)
    assertTrue(file().renameTo(other))
    val opened = begun().journal(BESIDE).open(blank)
    assertEquals("it's of another wksht", opened.why)
    assertEquals(listOf(1), kept(opened))
  }

  @Test
  fun `what's no journal, or of a later version, is kept as it is`() {
    for ((n, bytes) in listOf("nonsense".toByteArray(), ByteArray(0)).withIndex()) {
      dir.mkdirs()
      file().writeBytes(bytes)
      val again = begun()
      val opened = again.opened()
      assertArrayEquals(bytes, opened.aside?.readBytes())
      again.journal(WKSHT).apply { write(n) }.settle()
      assertEquals(listOf(n), begun().opened().numbers())
    }
  }

  @Test
  fun `after an end that was cut off it goes on right behind what's whole`() {
    journal().apply { write(1, 2) }.settle()
    file().appendBytes(JournalFormat.entry(JournalEntry.Put(listOf(written(3)))).copyOf(20))
    val again = begun()
    val opened = again.opened()
    assertEquals(listOf(1, 2), opened.numbers())
    assertNull(opened.aside)
    again.journal(WKSHT).apply { write(4) }.settle()
    assertEquals(listOf(1, 2, 4), begun().opened().numbers())
  }

  @Test
  fun `one that's damaged in the middle is kept too, since more came after that`() {
    journal().apply { write(1, 2, 3) }.settle()
    val bytes = file().readBytes()
    val second = JournalFormat.read(bytes).entries[1]
    bytes[second.end - 1]++
    file().writeBytes(bytes)
    val again = begun()
    val opened = again.opened()
    assertEquals(listOf(1), opened.numbers())
    assertEquals("a part of it is damaged", opened.why)
    assertArrayEquals(bytes, opened.aside?.readBytes())
    // What's new goes where the wrong one was, as long as that. The third isn't read behind it
    again.journal(WKSHT).apply { write(4) }.settle()
    assertEquals(listOf(1, 4), begun().opened().numbers())
  }

  @Test
  fun `one that someone took away is begun again with the next stroke`() {
    val journal = journal()
    journal.write(1)
    journal.settle()
    assertTrue(file().delete())
    journal.write(2)
    journal.settle()
    assertEquals(listOf(2), begun().opened().numbers())
  }

  // ---- when the disk doesn't take it

  @Test
  fun `what a full disk didn't take is written first once there's room, each once`() {
    val journal = journal()
    journal.write(1)
    journal.settle()
    disk.room = 30
    journal.write(2, 3)
    assertThrows(IOException::class.java) { journal.settle() }
    assertEquals(2, journal.unwritten)
    assertEquals("No space left on device", journal.failure?.message)
    assertEquals(listOf(1), begun().opened().numbers())
    disk.room = Int.MAX_VALUE
    journal.write(4)
    journal.settle()
    assertEquals(0, journal.unwritten)
    assertNull(journal.failure)
    assertEquals(listOf(1, 2, 3, 4), begun().opened().numbers())
  }

  @Test
  fun `a save isn't let to its place as long as the journal can't be told of it`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.settle()
    disk.room = 3
    assertThrows(IOException::class.java) { journal.saved(saved) }
  }

  @Test
  fun `when a new one can't be begun, the old one stays until it can`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    disk.room = 10
    journal.placed(WKSHT, saved)
    journal.write(3)
    assertThrows(IOException::class.java) { journal.settle() }
    assertEquals(listOf(2), begun().opened(saved).numbers())
    disk.room = Int.MAX_VALUE
    journal.again()
    journal.settle()
    assertEquals(listOf(2, 3), begun().opened(saved).numbers())
    assertEquals(JournalContent.Header(WKSHT, saved), JournalFormat.read(file().readBytes()).header)
  }

  @Test
  fun `another screen of the same wksht gets what's still only in memory`() {
    val folder = begun()
    val journal = folder.journal(WKSHT)
    journal.open(blank)
    journal.write(1)
    journal.settle()
    disk.room = 5
    journal.write(2)
    assertSame(journal, folder.journal(WKSHT))
    assertEquals(listOf(1, 2), folder.opened().numbers())
    disk.room = Int.MAX_VALUE
    journal.write(3)
    journal.settle()
    assertEquals(listOf(1, 2, 3), begun().opened().numbers())
  }

  @Test
  fun `something it doesn't know is counted, and the rest goes on`() {
    val journal = journal()
    journal.put { null }
    journal.put { throw IllegalStateException("the library changed") }
    journal.write(1)
    journal.settle()
    assertEquals(2, journal.unknown)
    assertEquals(listOf(1), begun().opened().numbers())
  }

  @Test
  fun `the pen never waits for the disk`() {
    val goesOn = CountDownLatch(1)
    val slow =
      object : FileJournalDisk(settleNames = {}) {
        override fun fill(out: FileChannel, bytes: ByteArray) {
          goesOn.await()
          super.fill(out, bytes)
        }
      }
    val journal = JournalFolder(dir, slow).journal(WKSHT).apply { open(blank) }
    journal.write(1, 2, 3) // it would never come back from here
    journal.taken()
    assertFalse(file().exists())
    goesOn.countDown()
    journal.settle()
    assertEquals(listOf(1, 2, 3), begun().opened().numbers())
  }

  private companion object {
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a b.wksht.pdf"
    const val BESIDE = "kite.101/product/wkshts/lec/ch.03/a b.copy.2.wksht.pdf"
  }
}

/** Gives the numbers of what this has to put back on pages with nothing on them. */
internal fun Journal.Opened.numbers(): List<Int> =
  entries.strokesToPutBack(emptyList()).flatten().map { it.number() }

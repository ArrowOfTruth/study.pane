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
  fun `what was told again comes back once, and one that's only close to another comes back`() {
    val pen = quickPen()
    val close = written(1).let { it.copy(bounds = it.bounds.copy(left = it.bounds.left + 0.001f)) }
    val journal = journal()
    journal.put { listOf(written(1, pen = pen)) }
    journal.putAgain { listOf(written(1)) }
    journal.put { listOf(close) }
    journal.settle()
    assertEquals(
      listOf(listOf(written(1, pen = pen)), listOf(close)),
      begun().opened().entries.strokesToPutBack(emptyList()),
    )
  }

  @Test
  fun `two that look the same to the last bit are two, also when one is told again`() {
    val light = JournaledMark.Highlight(page = 0, boxes = listOf(written(2).bounds), color = 2)
    val journal = journal()
    repeat(2) { journal.put(journal.early { listOf(written(it)) }) { listOf(light) } }
    journal.putAgain { listOf(light) }
    journal.settle()
    assertEquals(
      listOf(listOf(light), listOf(light)),
      begun().opened().entries.strokesToPutBack(emptyList()),
    )
  }

  @Test
  fun `one that's too large for the memory left keeps no other from the disk`() {
    val journal = journal()
    val early = journal.early { throw OutOfMemoryError("no room for it") }
    journal.put(early) { throw OutOfMemoryError("no room for it") }
    journal.write(2)
    journal.settle()
    assertEquals(1, journal.unknown)
    assertEquals(listOf(2), begun().opened().numbers())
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

  // ---- a stroke that isn't on its page yet

  /** One point between its ends is elsewhere, as when the library drew it, and not the app. */
  private fun other(number: Int): JournaledMark.Ink {
    val its = written(number)
    val path = its.paths.single()
    val (from, to) = path.points
    val between = JournaledMark.Point(x = 15f, y = 25f, command = 1)
    return its.copy(paths = listOf(path.copy(points = listOf(from, between, to))))
  }

  private fun put(vararg its: JournaledMark) = JournalEntry.Put(its.toList())

  @Test
  fun `what's told as the pen lifts is there before it's on its page`() {
    val journal = journal()
    journal.early { listOf(written(1)) }
    journal.settle()
    assertEquals(listOf(1), begun().opened().numbers())
  }

  @Test
  fun `once it's on its page just like that, nothing more is written`() {
    val journal = journal()
    val early = journal.early { listOf(written(1, pen = quickPen())) }
    journal.put(early) { listOf(written(1)) }
    journal.settle()
    assertEquals(listOf(put(written(1, pen = quickPen()))), begun().opened().entries)
  }

  @Test
  fun `once it's on its page as something else, only that comes back`() {
    val light = JournaledMark.Highlight(page = 0, boxes = listOf(written(2).bounds), color = 2)
    val journal = journal()
    val early = journal.early { listOf(written(1)) }
    val word = journal.early { listOf(written(2)) }
    journal.put(early) { listOf(other(1)) }
    journal.put(word) { listOf(light) }
    journal.settle()
    val its = begun().opened().entries
    assertEquals(listOf(listOf(other(1)), listOf(light)), its.strokesToPutBack(emptyList()))
  }

  @Test
  fun `cut off between the two, both come back, and not none`() {
    val journal = journal()
    val early = journal.early { listOf(written(1)) }
    journal.put(early) { listOf(other(1)) }
    journal.settle()
    val bytes = file().readBytes()
    val last = JournalFormat.read(bytes).entries.last()
    assertEquals(JournalEntry.Gone(listOf(written(1))), last.entry)
    file().writeBytes(bytes.copyOf(last.start + 5))
    assertEquals(
      listOf(listOf(written(1)), listOf(other(1))),
      begun().opened().entries.strokesToPutBack(emptyList()),
    )
  }

  @Test
  fun `one that never got on a page doesn't come back`() {
    val journal = journal()
    journal.dropped(journal.early { listOf(written(1)) })
    journal.write(2)
    journal.settle()
    assertEquals(listOf(2), begun().opened().numbers())
  }

  @Test
  fun `a save that takes the pages without it doesn't have it, and one after that does`() {
    val journal = journal()
    val early = journal.early { listOf(written(1)) }
    journal.taken()
    journal.saved(saved)
    assertEquals(listOf(1), begun().opened(saved).numbers())
    journal.placed(WKSHT, saved)
    journal.put(early) { listOf(written(1)) }
    journal.settle()
    assertEquals(listOf(1), begun().opened(saved).numbers())
    journal.taken()
    val next = fingerprint(NEWER)
    journal.saved(next)
    assertEquals(emptyList<Int>(), begun().opened(next).numbers())
  }

  @Test
  fun `when all else is undone, it's still there`() {
    val journal = journal()
    journal.write(1)
    journal.early { listOf(written(2)) }
    journal.emptied()
    journal.settle()
    assertEquals(listOf(2), begun().opened().numbers())
  }

  @Test
  fun `the next screen has put it back, so the save of that one has it`() {
    val folder = begun()
    val journal = folder.journal(WKSHT)
    journal.open(blank, by = "before")
    journal.early { listOf(written(1)) }
    assertEquals(listOf(1), journal.open(blank, by = "now").numbers())
    journal.taken(by = "now")
    journal.saved(saved, by = "now")
    assertEquals(emptyList<Int>(), begun().opened(saved).numbers())
  }

  @Test
  fun `one that can't be told early is told once it's on its page`() {
    val journal = journal()
    val early = journal.early { error("the ink library can't make it") }
    val none = journal.early { null }
    assertEquals(0, journal.unknown)
    journal.put(early) { listOf(written(1)) }
    journal.dropped(none)
    journal.settle()
    assertEquals(listOf(put(written(1))), begun().opened().entries)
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

  // ---- what using it turned up

  @Test
  fun `what was undone before any save doesn't come back`() {
    val journal = journal()
    journal.write(1)
    journal.emptied()
    journal.settle()
    assertEquals(emptySet<String>(), names())
    assertEquals(emptyList<Int>(), begun().opened().numbers())
    journal.write(2)
    journal.settle()
    assertEquals(listOf(2), begun().opened().numbers())
  }

  @Test
  fun `what's written right after something was undone stays`() {
    val journal = journal()
    journal.write(1)
    journal.settle()
    journal.emptied()
    journal.write(2)
    journal.settle()
    assertEquals(listOf(2), begun().opened().numbers())
  }

  @Test
  fun `once all is erased again, the PDF is the one from before, and nothing comes back`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(fingerprint("erased".toByteArray()))
    journal.saved(blank) // what really goes there: the empty one it was
    assertEquals(listOf(2), begun().opened(blank).numbers())
    journal.placed(WKSHT, blank)
    journal.settle()
    assertEquals(listOf(2), begun().opened(blank).numbers())
  }

  @Test
  fun `new notes whose writing is all erased have no file, and nothing comes back`() {
    val journal = begun().journal(WKSHT).apply { open(null) }
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    journal.placed(WKSHT, saved, now = null)
    journal.settle()
    assertEquals(listOf(2), begun().opened(null).numbers())
  }

  @Test
  fun `a save that was kept gets to its place while the next one is under way`() {
    val journal = journal()
    val next = fingerprint("next".toByteArray())
    journal.write(1)
    journal.taken()
    journal.saved(saved) // it can't get to its place, and waits
    journal.write(2)
    journal.taken()
    journal.write(3)
    journal.saved(next)
    journal.placed(WKSHT, saved) // a sync puts it there, right before the next one goes over it
    journal.settle()
    assertEquals(listOf(2, 3), begun().opened(saved).numbers())
    assertEquals(listOf(3), begun().opened(next).numbers())
  }

  @Test
  fun `the new one begins only once the disk has the name of the PDF`() {
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.write(2)
    journal.saved(saved)
    journal.placed(WKSHT, saved) { throw IOException(LATER) }
    journal.settle()
    assertEquals(listOf(1, 2), begun().opened(blank).numbers())
    assertEquals(listOf(2), begun().opened(saved).numbers())
  }

  @Test
  fun `until the disk has that name, nothing else lets go of the older one either`() {
    var isThere = false
    val journal = journal()
    journal.write(1)
    journal.taken()
    journal.saved(saved)
    journal.placed(WKSHT, saved) { if (!isThere) throw IOException(LATER) }
    journal.emptied() // nothing was written since
    journal.settle()
    assertTrue(journal.isBehind())
    assertEquals(listOf(1), begun().opened(blank).numbers())
    isThere = true
    journal.again()
    journal.settle()
    assertFalse(journal.isBehind())
    assertEquals(emptySet<String>(), names())
  }

  @Test
  fun `a save of a screen that's gone takes nothing from the one that's open now`() {
    val folder = begun()
    val journal = folder.journal(WKSHT)
    journal.open(blank, by = "old")
    journal.write(1)
    journal.open(blank, by = "new")
    journal.write(2)
    journal.taken(by = "old")
    journal.write(3)
    journal.saved(saved, by = "old")
    journal.placed(WKSHT, saved, by = "old")
    journal.emptied(by = "old")
    journal.settle()
    assertEquals(listOf(1, 2, 3), begun().opened(blank).numbers())
  }

  @Test
  fun `after a save went beside a newer file, that one has a journal of its own`() {
    val folder = begun()
    val journal = folder.journal(WKSHT)
    journal.open(blank)
    journal.write(1)
    journal.taken()
    journal.saved(saved)
    journal.placed(BESIDE, saved)
    val newer = folder.journal(WKSHT)
    assertEquals(emptyList<Int>(), newer.open(fingerprint(NEWER)).numbers())
    newer.write(2)
    journal.write(3)
    newer.settle()
    assertSame(journal, folder.journal(BESIDE))
    val again = begun()
    assertEquals(listOf(2), again.opened(fingerprint(NEWER)).numbers())
    assertEquals(listOf(3), again.journal(BESIDE).open(saved).numbers())
  }

  @Test
  fun `one that can't be put back is kept as it is, and goes on`() {
    val journal = journal()
    journal.write(1)
    journal.settle()
    val before = file().readBytes()
    val kept = checkNotNull(journal.keep())
    assertArrayEquals(before, kept.readBytes())
    journal.write(2)
    journal.settle()
    assertEquals(listOf(1, 2), begun().opened().numbers())
  }

  @Test
  fun `a damaged one is never written over, also when there's no room to keep a copy`() {
    journal().apply { write(1, 2, 3) }.settle()
    val bytes = file().readBytes()
    bytes[JournalFormat.read(bytes).entries[1].end - 1]++
    file().writeBytes(bytes)
    disk.room = 10
    val again = begun()
    val opened = again.opened()
    assertEquals(DAMAGED, opened.why)
    assertArrayEquals(bytes, opened.aside?.readBytes())
    disk.room = Int.MAX_VALUE
    again.journal(WKSHT).apply { write(4) }.settle()
    assertEquals(listOf(4), begun().opened().numbers())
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
    val opened = again.opened(fingerprint(NEWER))
    assertEquals(emptyList<Int>(), opened.numbers())
    assertEquals("the PDF is another one now", opened.why)
    assertEquals(listOf(1, 2), kept(opened))
    again.journal(WKSHT).apply { write(3) }.settle()
    assertEquals(listOf(1, 2), kept(opened))
    assertEquals(listOf(3), begun().opened(fingerprint(NEWER)).numbers())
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
    assertEquals(DAMAGED, opened.why)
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
    const val DAMAGED = "a part of it is damaged"
    const val LATER = "not yet"
    val NEWER = "newer".toByteArray()
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a b.wksht.pdf"
    const val BESIDE = "kite.101/product/wkshts/lec/ch.03/a b.copy.2.wksht.pdf"
  }
}

/** Gives the numbers of what this has to put back on pages with nothing on them. */
internal fun Journal.Opened.numbers(): List<Int> =
  entries.strokesToPutBack(emptyList()).flatten().map { it.number() }

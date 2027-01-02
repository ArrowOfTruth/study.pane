package study.pane.app

import android.content.Context
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/**
 * A save and its journal: whatever comes in between, what the file lacks is in the journal.
 *
 * Each `lacks` is the app that begins again, which has only what's on the disk.
 */
internal class PaperJournalTest {
  @TempDir lateinit var folder: Path

  /** The real disk, which can have no more room, or hear what's written. */
  private class Disk : FileJournalDisk(settleNames = {}) {
    var isFull = false
    var hears: () -> Unit = {}

    override fun fill(out: FileChannel, bytes: ByteArray) {
      if (isFull) throw IOException("No space left on device")
      super.fill(out, bytes)
      hears()
    }
  }

  private val disk = Disk()
  private val dir by lazy { folder.resolve("journal").toFile() }
  private lateinit var context: Context
  private val wksht by lazy { File(Store.here(context), WKSHT) }
  private val notes by lazy { File(Store.here(context), NOTES) }

  @BeforeEach
  fun begin() {
    context = Context(folder.toFile(), mutableMapOf())
    Store.begin(context)
    wksht.makeFolder()
    wksht.writeText(BLANK)
  }

  private fun paper(path: String = WKSHT): Paper {
    val file = File(Store.here(context), path)
    val empty = File(folder.toFile(), "new.pdf").apply { writeText(BLANK) }
    val isFresh = !file.exists()
    return Paper(
      context = context,
      file = if (isFresh) empty else file,
      path = path,
      isFresh = isFresh,
    ) {
      it.readText().substringBefore(' ').toInt()
    }
  }

  /** Opens it, and gives it with what the file lacks. */
  private fun opened(path: String = WKSHT): Pair<Paper, Journal.Opened> {
    val its = paper(path)
    return its to its.takesUp(JournalFolder(dir, disk))
  }

  private fun lacks(path: String = WKSHT): List<Int> = opened(path).second.numbers()

  private fun Paper.write(number: Int) {
    checkNotNull(journal).put { listOf(written(number)) }
  }

  private fun Paper.part(text: String): File =
    beside(copy = false).apply {
      makeFolder()
      writeText(text)
    }

  /** Has a save take the pages, and gives the name it went under when that's another one. */
  private fun Paper.saves(text: String): String? {
    checkNotNull(journal).taken(by = this)
    val part = part(text)
    try {
      return keep(part)
    } finally {
      part.delete() // as Saves does
    }
  }

  private fun Paper.settle() = checkNotNull(journal).settle()

  /** Gives how long the journals are, on the disk. */
  private fun length(): Long = dir.walk().filter { it.isFile }.sumOf { it.length() }

  /** Has nothing get to its place: a file is there where its folder should be. */
  private fun blocked(work: () -> Unit) {
    val at = checkNotNull(wksht.parentFile)
    val aside = File(at.path + ".aside")
    assertTrue(at.renameTo(aside) && at.createNewFile())
    try {
      work()
    } finally {
      assertTrue(at.delete() && aside.renameTo(at))
    }
  }

  @Test
  fun `what's in the file isn't in the journal anymore, and what came after the save is`() {
    val (its, _) = opened()
    its.write(1)
    checkNotNull(its.journal).taken(by = its)
    its.write(2)
    assertNull(its.keep(its.part(WRITTEN)))
    its.settle()
    assertEquals(WRITTEN, wksht.readText())
    assertEquals(listOf(2), lacks())
  }

  @Test
  fun `the journal knows a save before anything can find it`() {
    val (its, _) = opened()
    its.write(1)
    checkNotNull(its.journal).taken(by = its)
    its.settle()
    val part = its.part(WRITTEN)
    var whole = -1
    disk.hears = { whole = apart().count { !it.endsWith(".tmp") } }
    its.keep(part)
    disk.hears = {}
    assertEquals(0, whole)
    assertEquals(WRITTEN, wksht.readText())
  }

  @Test
  fun `a save the journal can't take goes nowhere, and all of it is in the journal`() {
    val (its, _) = opened()
    its.write(1)
    its.settle()
    disk.isFull = true
    assertThrows(IOException::class.java) { its.saves(WRITTEN) }
    assertFalse(its.isHeld())
    assertEquals(emptyList<String>(), apart())
    assertEquals(BLANK, wksht.readText())
    disk.isFull = false
    assertEquals(listOf(1), lacks())
    assertNull(its.saves(WRITTEN)) // the next one goes there
    its.settle()
    assertEquals(WRITTEN, wksht.readText())
    assertEquals(emptyList<Int>(), lacks())
  }

  @Test
  fun `a save that waits and then gets there has what it has, also without its screen`() {
    val (its, _) = opened()
    its.write(1)
    blocked { assertThrows(IOException::class.java) { its.saves(WRITTEN) } }
    assertTrue(its.isHeld())
    its.write(2)
    its.settle()
    assertEquals(listOf(1, 2), lacks())
    val before = length()
    assertEquals(setOf(WKSHT), Unsaved.settle(context))
    its.settle()
    assertTrue(length() < before) // a new journal has begun, without what that save has
    assertEquals(WRITTEN, wksht.readText())
    assertEquals(listOf(2), lacks())
  }

  @Test
  fun `also when the app was ended before it got there`() {
    val (its, _) = opened()
    its.write(1)
    blocked { assertThrows(IOException::class.java) { its.saves(WRITTEN) } }
    its.write(2)
    its.settle()
    File(unsaved(), apart().single()).copyTo(wksht, overwrite = true)
    assertEquals(listOf(2), lacks())
  }

  @Test
  fun `once all is erased again nothing comes back, wherever that stopped`() {
    val (its, _) = opened()
    its.write(1)
    its.saves(WRITTEN)
    its.write(2)
    its.saves(ERASED) // the empty one it was takes its place
    its.write(3)
    its.settle()
    assertEquals(BLANK, wksht.readText())
    assertEquals(listOf(3), lacks())
    val (next, _) = opened()
    next.saves(WRITTEN)
    next.saves(ERASED)
    next.write(4)
    next.emptied() // and from here on it goes by what's in its place
    next.write(5)
    next.settle()
    assertEquals(listOf(5), lacks())
  }

  @Test
  fun `new notes have theirs from the first stroke, and once all in them is erased too`() {
    val (its, _) = opened(NOTES)
    its.write(1)
    its.settle()
    assertEquals(listOf(1), lacks(NOTES))
    assertNull(its.saves(ERASED))
    its.settle()
    assertFalse(notes.exists())
    assertEquals(emptyList<Int>(), lacks(NOTES))
    its.write(1)
    its.emptied()
    its.write(2)
    its.settle()
    assertEquals(listOf(2), lacks(NOTES))
    its.saves(WRITTEN)
    its.write(3)
    its.settle()
    assertEquals(WRITTEN, notes.readText())
    assertEquals(listOf(3), lacks(NOTES))
  }

  @Test
  fun `beside a newer one it goes on under its own name, and the newer one has none`() {
    val (its, _) = opened()
    its.write(1)
    wksht.writeText(NEWER)
    val name = checkNotNull(its.saves(WRITTEN))
    its.write(2)
    its.settle()
    assertEquals(emptyList<Int>(), lacks())
    assertEquals(listOf(2), lacks(WKSHT.replaceAfterLast('/', name)))
  }

  @Test
  fun `a copy has no journal`() {
    val its = Paper(context = context, file = wksht, path = null, isFresh = false) { 2 }
    assertEquals(emptyList<Int>(), its.takesUp(JournalFolder(dir, disk)).numbers())
    assertNull(its.journal)
    its.emptied()
    its.again()
  }

  private fun unsaved() = File(context.filesDir, "unsaved")

  /** Gives the names of the saves that aren't in their place. */
  private fun apart(): List<String> = unsaved().list().orEmpty().toList()

  private companion object {
    const val BLANK = "2 pages"
    const val ERASED = "2 pages, all erased"
    const val NEWER = "2 pages, newer"
    const val NOTES = "kite.101/product/notes/lec/2026.12.28/kite.101.2026.12.28.notes.pdf"
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
    const val WRITTEN = "2 pages /ObjStm"
  }
}

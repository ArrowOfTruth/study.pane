package study.pane.app

import android.system.Os
import java.io.File
import java.io.IOException
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/** What becomes of a save that couldn't get into its place. Nothing you wrote is lost by it. */
internal class UnsavedTest : Answered() {
  private lateinit var there: Online

  @BeforeEach
  fun begin() {
    its.signIn()
    there = Online(its)
    there.files[LIST] = "{}"
    there.files[WKSHT] = BLANK
    for (path in listOf(WKSHT, NOTES)) there.folders += path.substringBeforeLast('/')
    synced()
  }

  private fun here(path: String) = File(Store.here(its.context), path)

  private fun synced() {
    assertEquals("", its.sync())
  }

  private fun waiting() = Asks.waiting(its.context)

  /** Gives what's written in OneDrive, and what's in each place here with that in it. */
  private fun written() = there.files.filterValues { WRITTEN in it }.toSortedMap()

  /** Opens the wksht, or notes, which have no file until something is written on them. */
  private fun paper(path: String = WKSHT, counted: () -> Unit = {}): Paper {
    val file = here(path)
    val isFresh = !file.exists()
    val empty = File(its.context.cacheDir, "empty.pdf")
    if (isFresh) empty.writeText(BLANK)
    val from = if (isFresh) empty else file
    return Paper(context = its.context, file = from, path = path, isFresh = isFresh) { its ->
      counted()
      its.readText().substringBefore(' ').toInt()
    }
  }

  private fun Paper.saves(text: String): String? {
    val part = beside(copy = false)
    part.makeFolder()
    part.writeText(text)
    return try {
      keep(part)
    } finally {
      part.delete()
    }
  }

  /** Has a save fail at the very end: there's no folder to put it in, and none can be made. */
  private fun Paper.fails(text: String) {
    val folder = checkNotNull(here(path.orEmpty()).parentFile)
    val aside = File(folder.path + ".aside")
    val isThere = folder.renameTo(aside)
    folder.makeFolder()
    folder.writeText(IN_THE_WAY)
    assertThrows(IOException::class.java) { saves(text) }
    assertTrue(folder.delete() && (!isThere || aside.renameTo(folder)))
  }

  @Test
  fun `what couldn't be saved waits, and goes up with the next sync`() {
    paper().fails(WRITTEN)
    assertEquals(BLANK, here(WKSHT).readText())
    assertEquals(setOf(WKSHT), waiting())
    synced()
    assertEquals(listOf(WRITTEN, WRITTEN), listOf(here(WKSHT).readText(), there.files[WKSHT]))
    assertTrue(waiting().isEmpty())
  }

  @Test
  fun `so does what was written on notes that have no file yet`() {
    paper(NOTES).fails(WRITTEN)
    assertEquals(setOf(NOTES), waiting())
    synced()
    assertEquals(listOf(WRITTEN, WRITTEN), listOf(here(NOTES).readText(), there.files[NOTES]))
    assertTrue(waiting().isEmpty())
  }

  @Test
  fun `when the wksht changed since, it goes beside it, and up`() {
    paper().fails(WRITTEN)
    here(WKSHT).writeText(NEWER)
    synced()
    assertEquals(NEWER, here(WKSHT).readText())
    val (at, text) = written().entries.single()
    assertTrue(at != WKSHT && text == WRITTEN && here(at).readText() == WRITTEN, at)
    assertTrue(waiting().isEmpty())
  }

  @Test
  fun `when the wksht was taken away since, it's still there, under a name of its own`() {
    paper().fails(WRITTEN)
    there.files.remove(WKSHT)
    Known(its.context).run {
      full = 0 // so every folder is read again
      write()
    }
    assertTrue(checkNotNull(here(WKSHT).parentFile).deleteRecursively())
    synced()
    val at = written().keys.single()
    assertTrue(at != WKSHT && here(at).readText() == WRITTEN, at)
    assertTrue(waiting().isEmpty())
  }

  @Test
  fun `two of the same wksht are both there`() {
    paper().fails(FIRST)
    paper().fails(SECOND)
    assertEquals(setOf(WKSHT), waiting())
    synced()
    assertEquals(FIRST, there.files[WKSHT])
    assertEquals(setOf(FIRST, SECOND), written().values.toSet())
    assertTrue(waiting().isEmpty())
  }

  @Test
  fun `the disk has a save's name before it goes to its place`() {
    val folder = apart()
    val paper = paper()
    val part = paper.beside(copy = false)
    part.makeFolder()
    part.writeText("$WRITTEN first")
    Os.waited -= folder
    var before = 0
    paper.keep(part) { _ -> before = Os.waited.count { it == folder } }
    assertEquals(1, before)
  }

  @Test
  fun `when the disk doesn't take its name, it isn't saved, but waits, and is in the next save`() {
    val paper = paper()
    Os.broken = apart()
    try {
      assertThrows(IOException::class.java) { paper.saves(FIRST) }
    } finally {
      Os.broken = null
    }
    assertTrue(paper.isHeld())
    assertEquals(BLANK, here(WKSHT).readText())
    assertEquals(setOf(WKSHT), waiting())
    // the very same screen goes on: nothing of it goes beside
    assertNull(paper.saves(SECOND))
    synced()
    assertEquals(mapOf(WKSHT to SECOND), written().toMap())
    assertTrue(waiting().isEmpty() && kept().isEmpty())
  }

  @Test
  fun `the next save that works leaves nothing of it behind`() {
    val paper = paper()
    paper.fails(FIRST)
    paper.fails(SECOND)
    assertEquals(1, kept().size)
    assertNull(paper.saves("$WRITTEN third"))
    assertTrue(kept().isEmpty() && !paper.isHeld())
    synced()
    assertEquals(mapOf(WKSHT to "$WRITTEN third"), written())
  }

  @Test
  fun `once a sync saved it, what's written after that goes over it`() {
    val paper = paper()
    paper.fails(WRITTEN)
    synced()
    assertFalse(paper.isHeld())
    assertNull(paper.saves(MORE))
    assertEquals(MORE, here(WKSHT).readText())
  }

  @Test
  fun `once a sync put it beside a newer one, it's written on there, and that's said once`() {
    val paper = paper()
    paper.fails(WRITTEN)
    here(WKSHT).writeText(NEWER)
    synced()
    val at = written().keys.single()
    assertEquals(at, paper.path)
    assertEquals(listOf(setOf(at), emptySet()), List(2) { Unsaved.aside(its.context) })
    assertNull(paper.saves(MORE))
    assertEquals(listOf(MORE, NEWER), listOf(at, WKSHT).map { here(it).readText() })
  }

  @Test
  fun `when all of it is erased again there's nothing to keep`() {
    val paper = paper(NOTES)
    paper.fails(WRITTEN)
    assertNull(paper.saves(BLANK))
    assertTrue(kept().isEmpty() && waiting().isEmpty())
    synced()
    assertFalse(here(NOTES).exists())
  }

  @Test
  fun `when you leave without it, nothing is kept, then or later`() {
    val paper = paper()
    paper.fails(WRITTEN)
    paper.leave()
    paper.fails(MORE)
    assertTrue(kept().isEmpty() && waiting().isEmpty())
    synced()
    assertEquals(BLANK, there.files[WKSHT])
  }

  @Test
  fun `one that can't be kept either only fails, and the pen test's is never kept`() {
    val inTheWay = apart().apply { writeText(IN_THE_WAY) }
    paper().fails(WRITTEN)
    assertTrue(waiting().isEmpty() && inTheWay.delete())
    val copy = File(its.context.filesDir, "pen.test/a.wksht.pdf")
    copy.makeFolder()
    copy.writeText(BLANK)
    val paper = Paper(context = its.context, file = copy, path = null, isFresh = false) { 2 }
    assertTrue(checkNotNull(copy.parentFile).renameTo(File(its.context.filesDir, "away")))
    val part = here("study.pane/a.wksht.pdf.tmp").apply { writeText(WRITTEN) }
    assertThrows(IOException::class.java) { paper.keep(part) }
    assertTrue(kept().isEmpty() && part.exists())
  }

  @Test
  fun `one that still can't get into its place stays, and nothing else waits for it`() {
    paper().fails(WRITTEN)
    val folder = checkNotNull(here(WKSHT).parentFile)
    assertTrue(folder.deleteRecursively())
    folder.writeText(IN_THE_WAY)
    val said = mutableListOf<String>()
    assertTrue(Unsaved.settle(its.context, WKSHT) { said += it.words }.isEmpty())
    assertTrue(Unsaved.settle(its.context, NOTES).isEmpty())
    assertEquals(1, said.size)
    assertEquals(setOf(WKSHT), waiting())
    assertTrue(folder.delete())
    assertEquals(1, Unsaved.settle(its.context, WKSHT).size)
    assertTrue(kept().isEmpty())
  }

  /**
   * Has the app ended as a save is written to its end, and not checked yet.
   *
   * Everything on the device is then as it was at that moment. `during` comes right before it.
   */
  private fun ends(
    path: String = WKSHT,
    text: String = WRITTEN,
    during: () -> Unit = {},
    before: Paper.() -> Unit = {},
  ) {
    val disk = its.context.filesDir
    val then = File(folder.toFile(), "then")
    var isSaving = false
    val paper =
      paper(path) {
        if (isSaving) {
          during()
          disk.copyRecursively(then, overwrite = true)
          times(from = disk, to = then)
        }
      }
    paper.before()
    isSaving = true
    paper.saves(text)
    assertTrue(disk.deleteRecursively() && then.renameTo(disk))
  }

  private fun times(from: File, to: File) {
    for (file in from.walk().filter(File::isFile)) {
      File(to, file.relativeTo(from).path).setLastModified(file.lastModified())
    }
  }

  @Test
  fun `a save that was whole as the app was ended waits, and goes up with the next sync`() {
    ends()
    assertEquals(BLANK, here(WKSHT).readText())
    assertEquals(setOf(WKSHT), waiting())
    synced()
    assertEquals(listOf(WRITTEN, WRITTEN), listOf(here(WKSHT).readText(), there.files[WKSHT]))
    assertTrue(kept().isEmpty() && waiting().isEmpty())
  }

  @Test
  fun `so does the first one of notes, but not when nothing was written on them`() {
    ends(NOTES)
    ends(OTHER, text = BLANK)
    assertEquals(setOf(NOTES, OTHER), waiting())
    synced()
    assertEquals(mapOf(NOTES to WRITTEN), written())
    assertFalse(here(OTHER).exists())
    assertTrue(kept().isEmpty() && waiting().isEmpty())
  }

  @Test
  fun `it takes the place of the one before it that couldn't be saved`() {
    ends(text = MORE) { fails(WRITTEN) }
    synced()
    assertEquals(mapOf(WKSHT to MORE), written())
    assertEquals(MORE, here(WKSHT).readText())
    assertTrue(kept().isEmpty())
  }

  @Test
  fun `it never goes over a newer one`() {
    ends()
    here(WKSHT).writeText(NEWER)
    synced()
    assertEquals(NEWER, here(WKSHT).readText())
    assertEquals(listOf(WRITTEN), written().values.toList())
  }

  @Test
  fun `one that was cut off, or hasn't all its pages, never gets there`() {
    ends()
    val whole = File(its.context.filesDir, "unsaved/${kept().single()}")
    whole.writeText("1 page /ObjStm")
    File("${whole.path}.tmp").writeText(MORE)
    synced()
    assertEquals(listOf(BLANK, BLANK), listOf(here(WKSHT).readText(), there.files[WKSHT]))
    assertTrue(kept().isEmpty() && waiting().isEmpty())
  }

  @Test
  fun `one that can't be read stays, and that's said`() {
    ends()
    val whole = File(its.context.filesDir, "unsaved/${kept().single()}")
    whole.writeText("?")
    val said = mutableListOf<String>()
    assertTrue(Unsaved.settle(its.context, WKSHT) { said += it.words }.isEmpty())
    assertEquals(listOf(1, 1), listOf(said.size, kept().size))
    assertEquals(BLANK, here(WKSHT).readText())
  }

  @Test
  fun `while a wksht is being saved, nothing else takes that save up`() {
    var saves = 0
    val paper = paper {
      if (saves++ > 0) {
        assertTrue(Unsaved.settle(its.context).isEmpty() && waiting().isEmpty())
      }
    }
    assertNull(paper.saves(WRITTEN))
    assertEquals(2, saves)
    assertEquals(WRITTEN, here(WKSHT).readText())
    assertTrue(kept().isEmpty())
  }

  /** After a save that failed in the back, a sync and the next try begin at the same moment. */
  @Test
  fun `a sync can put it in its place while the next try is under way`() {
    for (path in listOf(WKSHT, NOTES)) {
      var isTrying = false
      val paper =
        paper(path) {
          if (isTrying) assertEquals(setOf(path), Unsaved.settle(its.context))
        }
      paper.fails(WRITTEN)
      isTrying = true
      assertNull(paper.saves(MORE))
      assertEquals(MORE, here(path).readText())
      assertTrue(kept().isEmpty() && !paper.isHeld())
    }
    synced()
    assertEquals(mapOf(WKSHT to MORE, NOTES to MORE), written())
  }

  @Test
  fun `when the app is ended right then, that try is there too, beside it`() {
    ends(text = MORE, during = { Unsaved.settle(its.context) }) { fails(WRITTEN) }
    synced()
    assertEquals(WRITTEN, here(WKSHT).readText())
    assertEquals(setOf(WRITTEN, MORE), written().values.toSet())
    assertTrue(kept().isEmpty() && waiting().isEmpty())
  }

  @Test
  fun `a name that's too long for that is saved as before`() {
    val long = NOTES.replaceAfterLast('/', "${"a".repeat(200)}.notes.pdf")
    paper(long).saves(WRITTEN)
    assertEquals(WRITTEN, here(long).readText())
    assertEquals(here(long).parentFile, Os.waited.last())
  }

  /** Gives the folder of what isn't in its place yet. */
  private fun apart() = File(its.context.filesDir, "unsaved")

  /** Gives the names of those that are kept. */
  private fun kept() = apart().list().orEmpty().toList()

  private companion object {
    const val BLANK = "2 pages"
    const val LIST = "study.pane/cloud.sync/tablet/snapshot.json"
    const val NEWER = "2 pages, newer"
    const val NOTES = "kite.101/product/notes/lec/2026.12.28/kite.101.2026.12.28.notes.pdf"
    const val OTHER = "kite.101/product/notes/lec/2026.12.28/other.notes.pdf"
    const val WKSHT = "kite.101/product/wkshts/lec/ch.03/a.wksht.pdf"
    const val WRITTEN = "2 pages /ObjStm"
    const val FIRST = "$WRITTEN first"
    const val SECOND = "$WRITTEN second"
    const val MORE = "$WRITTEN more"
    const val IN_THE_WAY = "in the way"
  }
}

package study.pane.app

import android.graphics.RectF
import androidx.pdf.EditablePdfDocument
import androidx.pdf.annotation.PdfAnnotationsEditor
import androidx.pdf.annotation.content.HighlightAnnotation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.PdfAnnotation
import androidx.pdf.annotation.content.PdfObject
import androidx.pdf.annotation.content.StampAnnotation
import androidx.pdf.annotation.history.AnnotationRecordsHistoryManager
import java.io.File
import java.lang.reflect.Proxy
import java.nio.file.Path
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** Whatever Google's library is given for a page, the journal hears of it in that order. */
internal class JournalingAnnotationsManagerTest {
  @TempDir lateinit var files: Path

  private val folder by lazy {
    JournalFolder(files.toFile(), FileJournalDisk(settleNames = {}), Runnable::run)
  }
  private val journal by lazy { folder.journal("a.wksht.pdf").apply { open(null) } }

  /** A PDF with nothing on its pages. */
  private val document = standIn<EditablePdfDocument>()

  private val manager by lazy { JournalingAnnotationsManager.of(document, journal, by = journal) }

  /** Stands in for something of the library's that nobody asks anything. */
  private inline fun <reified T : Any> standIn(): T =
    Proxy.newProxyInstance(javaClass.classLoader, arrayOf(T::class.java)) { _, method, _ ->
      error("nobody asks for ${method.name}")
    } as T

  private fun spot(at: Float) = stroke(box(left = at, top = at, right = at + 1, bottom = at + 1))

  private fun entries() =
    JournalFormat.read(folder.file("a.wksht.pdf").readBytes()).entries.map { it.entry }

  private fun known(its: PdfAnnotation, pen: JournaledMark.Pen? = null) =
    checkNotNull(its.journaled(pen))

  private fun again(vararg its: PdfAnnotation) = JournalEntry.Again(its.map { known(it) })

  private fun put(vararg its: PdfAnnotation) = JournalEntry.Put(its.map { known(it) })

  @Test
  fun `it hears what the library's own editor adds, and when a save takes the pages`() {
    val editor = PdfAnnotationsEditor(AnnotationRecordsHistoryManager(), manager)
    val light =
      HighlightAnnotation(2, listOf(RectF(left = 1f, top = 2f, right = 3f, bottom = 4f)), BLACK)
    editor.addDraftAnnotation(spot(at = 1f))
    editor.addDraftAnnotation(light)
    val draft = runBlocking { manager.getAnnotationModifications() }
    editor.addDraftAnnotation(spot(at = 2f))
    assertEquals(2, draft.operations.size)
    assertEquals(
      listOf(put(spot(at = 1f)), put(light), JournalEntry.Taken, put(spot(at = 2f))),
      entries(),
    )
  }

  @Test
  fun `what was told as the pen was lifted isn't told again once it's on its page`() {
    val early = journal.early { listOf(known(spot(at = 1f), pen = quickPen())) }
    manager.made(pen = ::quickPen, early = early) { manager.addAnnotation(spot(at = 1f)) }
    manager.addAnnotation(spot(at = 2f))
    assertEquals(
      listOf(JournalEntry.Put(listOf(known(spot(at = 1f), pen = quickPen()))), put(spot(at = 2f))),
      entries(),
    )
  }

  @Test
  fun `a mark along words takes the place of its ink, and one that's done again takes none`() {
    val early = ArrayDeque(listOf(1f, 2f).map { journal.early { listOf(known(spot(at = it))) } })
    val manager =
      JournalingAnnotationsManager.of(
        document = document,
        journal = journal,
        by = journal,
        mark = early::removeFirstOrNull,
      )
    val light = spot(at = 9f) // the library makes it a stroke like any other
    manager.addAnnotation(KeyedPdfAnnotation("0_a", spot(at = 7f)))
    manager.made(pen = ::quickPen) { manager.addAnnotation(spot(at = 8f)) }
    manager.together { manager.addAnnotation(spot(at = 8.5f)) }
    assertEquals(2, early.size)
    manager.addAnnotation(light)
    assertEquals(
      listOf(2f, 7f, 8f, 8.5f, 9f),
      entries().strokesToPutBack(emptyList()).flatten().map {
        (it as JournaledMark.Ink).bounds.left
      },
    )
  }

  @Test
  fun `a stroke that's put back by its key, as Redo does, is one again`() {
    manager.addAnnotation(KeyedPdfAnnotation("0_a", spot(at = 1f)))
    manager.together {
      for (at in listOf(2f, 3f)) manager.addAnnotation(KeyedPdfAnnotation("0_$at", spot(at)))
    }
    assertEquals(listOf(again(spot(at = 1f)), again(spot(at = 2f), spot(at = 3f))), entries())
  }

  @Test
  fun `what's put there together is one entry, and each by itself is one`() {
    manager.together {
      manager.addAnnotation(spot(at = 1f))
      manager.together { manager.addAnnotation(spot(at = 2f)) }
      manager.addAnnotation(spot(at = 3f))
    }
    manager.addAnnotation(spot(at = 4f))
    assertEquals(
      listOf(put(spot(at = 1f), spot(at = 2f), spot(at = 3f)), put(spot(at = 4f))),
      entries(),
    )
  }

  @Test
  fun `what's put back from the journal isn't told to it again`() {
    manager.quietly { manager.addAnnotation(spot(at = 1f)) }
    manager.addAnnotation(spot(at = 2f))
    assertEquals(listOf(put(spot(at = 2f))), entries())
  }

  @Test
  fun `how the pen made it comes with it where that's known`() {
    val pen = quickPen()
    manager.made({ pen }) { manager.addAnnotation(spot(at = 1f)) }
    manager.addAnnotation(spot(at = 2f))
    manager.made({ pen }) {
      manager.together { for (at in listOf(3f, 4f)) manager.addAnnotation(spot(at)) }
    }
    // Two that are each a step: it's only sure of the first
    manager.made({ pen }) { for (at in listOf(5f, 6f)) manager.addAnnotation(spot(at)) }
    fun one(at: Float) = JournalEntry.Put(listOf(known(spot(at), pen)))
    val large = JournalEntry.Put(listOf(known(spot(at = 3f), pen), known(spot(at = 4f))))
    assertEquals(
      listOf(one(at = 1f), put(spot(at = 2f)), large, one(at = 5f), put(spot(at = 6f))),
      entries(),
    )
  }

  @Test
  fun `a picture isn't known to the journal, and is counted`() {
    val picture = StampAnnotation(0, RectF(), listOf(standIn<PdfObject>()))
    manager.addAnnotation(picture)
    manager.addAnnotation(spot(at = 1f))
    assertEquals(1, journal.unknown)
    assertEquals(listOf(put(spot(at = 1f))), entries())
    val curve = PathPdfObject(BLACK, 1f, listOf(PathInput(x = 1f, y = 1f, command = 256)))
    assertNull(StampAnnotation(0, RectF(), listOf(curve)).journaled())
  }

  @Test
  fun `everything goes onto its page just as it was`() {
    val line =
      listOf(
        PathInput(x = 0.1f, y = -0f, command = 0),
        PathInput(x = 1 / 3f, y = 2e9f, command = 1),
      )
    val shapes = arrayOf(BLACK to line, 0x7f000001 to line.reversed())
    val lights =
      HighlightAnnotation(
        7,
        listOf(RectF(left = 1f, top = 2f, right = 3f, bottom = 0.1f), RectF()),
        0x66ffee00,
      )
    for (its in listOf(stroke(*shapes), lights)) {
      val mark = known(its)
      assertEquals(mark, mark.annotation().journaled())
      assertEquals(its.pageNum, mark.annotation().pageNum)
      assertEquals(its.javaClass, mark.annotation().javaClass)
    }
    val stamp = known(stroke(*shapes)).annotation() as StampAnnotation
    assertEquals(stroke(*shapes).pdfObjects, stamp.pdfObjects)
  }

  @Test
  fun `a fingerprint is of what's in the file, whenever it was changed`() {
    val file = File(files.toFile(), "a.pdf").apply { writeText("abc") }
    val first = PdfFingerprint.of(file)
    assertEquals(3, first.size)
    assertEquals(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      first.sha256,
    )
    file.setLastModified(1_000_000)
    assertEquals(true, first.isSame(PdfFingerprint.of(file)))
    file.writeText("abd")
    assertEquals(false, first.isSame(PdfFingerprint.of(file)))
  }
}

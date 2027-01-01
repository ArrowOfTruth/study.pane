package study.pane.app

import android.content.Context
import android.graphics.RectF
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.Log
import androidx.pdf.EditablePdfDocument
import androidx.pdf.SandboxedPdfLoader
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.PathPdfObject
import androidx.pdf.annotation.content.PathPdfObject.PathInput
import androidx.pdf.annotation.content.StampAnnotation
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import kotlin.random.Random
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking

/**
 * Writes on a wksht, saves it, and has the app end anywhere in between, over and over.
 *
 * With Google's library, its real PDF, and the real disk, but no screen: so there's time for many.
 * After each end, the PDF and the journal together have each stroke that was finished, once and in
 * order, known by its color. Each part is made from its number, so one that goes wrong can be run
 * again by it.
 */
internal class Rounds(on: Inside, number: Int) {
  /** The app has ended: nothing happens anymore. */
  class Ended : Error("the app has ended")

  /** The real disk. The app ends after so many steps of it, before or after one of them. */
  private class Disk : FileJournalDisk(Store::settleNames) {
    var left = Int.MAX_VALUE
    var isFull = false
    val isEnded: Boolean
      get() = left <= 0

    fun step() {
      if (left > 0) left--
      if (left <= 0) throw Ended()
    }

    override fun fill(out: FileChannel, bytes: ByteArray) {
      step()
      if (isFull) throw IOException("no room is left")
      super.fill(out, bytes)
      step()
    }

    override fun move(from: File, to: File) {
      step()
      super.move(from, to)
      step()
    }

    override fun delete(file: File) {
      step()
      super.delete(file)
      step()
    }
  }

  private val context: Context = on.targetContext
  private val random = Random(number)
  private val dir = File(context.filesDir, "journal")
  private val file = File(Store.here(context), Inside.WKSHT)
  private val loader = SandboxedPdfLoader(context, Dispatchers.IO)
  private var last = 0

  /** What's on the page, as the library has it, and what's in the PDF. */
  private val page = mutableListOf<Int>()
  private var saved = emptyList<Int>()

  /** What was undone, or never was on the disk. */
  private val gone = mutableSetOf<Int>()
  private var certain = 0
  private var isUnsaved = false

  /** From one end to the next. */
  private inner class Session {
    val disk = Disk()
    val paper =
      Paper(context = context, file = file, path = Inside.WKSHT, isFresh = false) { one ->
        disk.step() // it has the name it's found by now
        WkshtActivity.count(one)
      }
    val lacks = paper.takesUp(JournalFolder(dir, disk, Runnable::run))
    val journal = checkNotNull(paper.journal)

    @Suppress("MissingUseCall") // closed once the session is over
    val document = runBlocking {
      loader.openDocument(Uri.fromFile(file)) as EditablePdfDocument
    }
    val manager: JournalingAnnotationsManager =
      JournalingAnnotationsManager.of(
        document = document,
        journal = journal,
        by = paper,
        again = ::again,
      )

    private fun again(steps: List<List<KeyedPdfAnnotation>>) {
      manager.quietly { for (stroke in steps.flatten()) manager.addAnnotation(stroke) }
    }
  }

  /** Does all of them. */
  fun run() {
    val blank = file.readBytes()
    val began = SystemClock.uptimeMillis()
    repeat(TIMES) { n ->
      if (n % EACH == 0) fresh(blank)
      try {
        round()
      } catch (e: IllegalStateException) {
        throw IllegalStateException("round $n: ${e.message.orEmpty()}", e)
      }
    }
    Log.i("pane", "$TIMES rounds took ${SystemClock.uptimeMillis() - began} ms")
  }

  private fun fresh(blank: ByteArray) {
    dir.deleteRecursively()
    File(context.filesDir, "unsaved").deleteRecursively()
    file.writeBytes(blank)
    page.clear()
    saved = emptyList()
    gone.clear()
    last = 0
    certain = 0
  }

  private fun round() {
    forgets()
    Unsaved.settle(context, Inside.WKSHT) { throw it }
    val its = Session()
    its.document.use {
      looks(its)
      its.disk.left = random.nextInt(from = 1, until = MOST)
      try {
        repeat(OFTEN) { something(its) }
      } catch (_: Ended) {
        // right in the middle of it
      } catch (e: IOException) {
        check(its.disk.isEnded) { "$e" }
      }
    }
  }

  /** What was in memory isn't there when the app begins again. */
  private fun forgets() {
    Its(Unsaved).get<MutableSet<File>>("writing").clear()
    Its(Unsaved).get<MutableMap<File, Paper>>("papers").clear()
  }

  /** Puts back what the PDF lacks, and sees that all of it is there. */
  private fun looks(its: Session) {
    check(its.lacks.why == null) { "it's put aside: ${its.lacks.why.orEmpty()}" }
    saved = numbers(its)
    its.manager.quietly {
      for (mark in its.lacks.entries.strokesToPutBack(emptyList()).flatten()) {
        its.manager.addAnnotation(mark.annotation())
      }
    }
    val there = numbers(its)
    check(there == there.distinct().sorted()) { "not each once, and in order: $there" }
    val lost = (1..certain).filter { it !in there && it !in gone }
    check(lost.isEmpty()) { "these are lost: $lost. There are $there" }
    page.clear()
    page += there
    gone += (1..last).filter { it !in there }
    certain = last
    isUnsaved = there.size > saved.size
  }

  private fun numbers(its: Session): List<Int> = runBlocking {
    its.manager.getAnnotations(0)
  }
    .map { one ->
      val path = (one.annotation as StampAnnotation).pdfObjects.first() as PathPdfObject
      path.brushColor and 0xFFFFFF
    }

  private fun something(its: Session) {
    when (random.nextInt(8)) {
      0 -> save(its)
      1 -> its.disk.isFull = random.nextInt(3) == 0
      2 -> its.journal.again()
      3 -> undo(its)
      else -> write(its)
    }
    if (its.disk.isEnded) throw Ended()
    if (its.journal.unwritten == 0) certain = last
  }

  private fun write(its: Session) {
    val number = ++last
    page += number
    val y = 20f + number % 600
    val ways = listOf(PathInput.MOVE_TO, PathInput.LINE_TO)
    val inputs = ways.zip(listOf(50f, 150f)) { way, x -> PathInput(x = x, y = y, command = way) }
    val shape = PathPdfObject(number or 0xFF000000.toInt(), 1f, inputs)
    its.manager.addAnnotation(StampAnnotation(0, RectF(50f, y, 150f, y + 2f), listOf(shape)))
  }

  /** Undoes all that the PDF lacks, as far as nothing says that it's unsaved. */
  private fun undo(its: Session) {
    if (isUnsaved) return
    runBlocking {
      val all = its.manager.getAnnotations(0)
      for (stroke in all.drop(saved.size)) its.manager.removeAnnotation(stroke.key)
    }
    gone += page.drop(saved.size)
    page.clear()
    page += saved
    its.paper.emptied()
  }

  /** Saves as the library and Saves do, and writes something meanwhile, or doesn't. */
  private fun save(its: Session) {
    isUnsaved = true
    val all = page.toList()
    runBlocking {
      val draft = its.manager.getAnnotationModifications()
      its.document.applyEdits(draft)
      if (random.nextInt(3) == 0) write(its)
      its.manager.discardChanges()
      its.manager.pages.clear()
    }
    if (its.journal.unwritten == 0) certain = last
    try {
      if (random.nextInt(6) == 0) throw IOException("the library fails")
      places(its)
      saved = all
      isUnsaved = false
    } catch (e: IOException) {
      if (its.disk.isEnded) throw e
    }
  }

  private fun places(its: Session) {
    val part = its.paper.beside(copy = false)
    val mode = ParcelFileDescriptor.MODE_READ_WRITE or ParcelFileDescriptor.MODE_CREATE
    its.document.createWriteHandle().use { handle ->
      ParcelFileDescriptor.open(part, mode or ParcelFileDescriptor.MODE_TRUNCATE).use { out ->
        runBlocking { handle.writeTo(out) }
      }
    }
    its.disk.step()
    val name = its.paper.keep(part)
    check(name == null) { "it went beside it, as ${name.orEmpty()}" }
  }

  private companion object {
    const val TIMES = 100

    /** After how many it begins anew with an empty wksht. */
    const val EACH = 10
    const val OFTEN = 30

    /** After how many steps of the disk the app ends, at most. */
    const val MOST = 60
  }
}

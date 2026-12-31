package study.pane.app

import android.os.ParcelFileDescriptor
import android.view.MotionEvent
import android.widget.TextView
import androidx.core.widget.doAfterTextChanged
import androidx.pdf.EditablePdfDocument
import androidx.pdf.PdfFeature
import androidx.pdf.PdfWriteHandle
import androidx.test.espresso.idling.CountingIdlingResource
import java.io.File
import java.io.IOException

/**
 * Saves that go wrong at their very last step, or can't wait any longer.
 *
 * The wksht that was there stays whole, it's said that yours isn't saved, and the next save has all
 * of it. And notes that you erased again leave no file.
 */
internal class Saving(private val on: Inside) {
  private val context = on.targetContext

  /** All that the wksht has said. It says why a save failed only until it looks again (Saves). */
  private val heard = mutableListOf<String>()

  /** Does all of it. */
  fun run() {
    val pen = Penned(on)
    hears(pen.desk)
    fails(pen)
    refused(pen)
    unread(pen)
    stuck(pen)
    on.close(pen.screen)
    leaves()
    erased()
  }

  private fun saves(pen: Penned) {
    on.main { pen.desk.saves.save() }
    on.wait("it's saved") { pen.desk.saves.isDone() && !pen.sheet.isChanged() }
    pen.rests()
  }

  /** Hands over a PDF that can't be written whole, for this reason or in this way. */
  private class Bad(private val why: String?) : PdfWriteHandle {
    override suspend fun writeTo(destination: ParcelFileDescriptor) {
      ParcelFileDescriptor.AutoCloseOutputStream(destination.dup()).use {
        it.write("%PDF-1.7".toByteArray())
      }
      if (why != null) throw IOException(why)
    }

    override fun close() {
      throw IOException("it can't be closed either")
    }
  }

  /** The storage is full in the middle of writing, or what's written isn't a whole PDF. */
  @Suppress("MissingUseCall") // the save closes it
  private fun fails(pen: Penned) {
    val desk = pen.desk
    val file = File(Store.here(context), Inside.WKSHT)
    saves(pen)
    val was = file.readBytes()
    pen.write(pen.stroke(x = 100f, y = 100f))
    val aside = { File(context.filesDir, "unsaved").list().orEmpty().toList() }
    check(aside().isEmpty()) { "${aside()} was there before" }
    for (why in listOf(FULL, null)) {
      unsaved {
        desk.rest.touch()
        desk.saves.write(Bad(why))
      }
      if (why != null) check("$LOST: $why" in heard) { "$heard" }
      check(file.readBytes().contentEquals(was)) { "the wksht that was there is broken" }
      check(aside().isEmpty()) { "half a file is left behind: ${aside()}" }
    }
    check(pen.sheet.isChanged()) { "it forgot that something isn't saved" }
    saves(pen)
    check(!file.readBytes().contentEquals(was) && Store.written(file))
  }

  private fun hears(desk: Desk) {
    val says = Its(Its(desk.saves).get<Ground>("ground")).get<TextView>("says")
    on.main { says.doAfterTextChanged { heard += says.text.toString() } }
  }

  /** Does this, and waits until it's said that it isn't saved. */
  private fun unsaved(does: () -> Unit) {
    on.main {
      heard.clear()
      does()
    }
    on.wait("it's said") { heard.any { it.startsWith(LOST) } }
  }

  /** Android can't write into the PDF: it's said, and the pen doesn't have to wait forever. */
  @Suppress("MissingUseCall") // it's the wksht's own, which the library closes
  private fun refused(pen: Penned) {
    val desk = pen.desk
    val model = pen.sheet.model
    val real = checkNotNull(model.editablePdfDocument)
    val no =
      object : EditablePdfDocument by real {
        override fun isFeatureSupported(feature: PdfFeature) = false
      }
    pen.write(pen.stroke(x = 100f, y = 200f))
    unsaved {
      model.editablePdfDocument = no
      desk.rest.forget() // so it's done beside the screen's own work
      desk.saves.save()
    }
    check(!Its(desk.hand).get<Boolean>("isHolding")) { "the pen waits for a save that's over" }
    on.main { model.editablePdfDocument = real }
    saves(pen)
  }

  /** What could be undone can't be read, and there's no PDF at all for a moment. */
  private fun unread(pen: Penned) {
    val desk = pen.desk
    val model = pen.sheet.model
    val real = checkNotNull(model.editablePdfDocument)
    pen.write(pen.stroke(x = 100f, y = 300f))
    unsaved {
      model.editablePdfDocument = null
      desk.rest.forget()
      desk.saves.save()
    }
    on.main {
      model.editablePdfDocument = real
      Its(pen.sheet).set(UNDO, null)
      desk.saves.save()
    }
    on.wait("it's saved without it") { desk.saves.isDone() }
    on.main { Its(pen.sheet).set(UNDO, pen.undo) }
    check(Store.written(File(Store.here(context), Inside.WKSHT)))
  }

  /** The library never hands over a stroke: after ten seconds all the others are saved. */
  private fun stuck(pen: Penned) {
    val saves = pen.desk.saves
    pen.write(pen.stroke(x = 100f, y = 400f))
    val counter = Its(pen.sheet).get<CountingIdlingResource>("strokes")
    on.main {
      counter.increment()
      saves.save()
      check(!saves.isWriting) { "it doesn't wait for the stroke" }
      Its(saves).set("waits", ENOUGH)
    }
    on.wait("the others are saved") { saves.isDone() }
    on.main(counter::decrement)
    pen.rests()
  }

  /** You leave though it can't be saved, as you chose. A screen that's closing asks nothing. */
  private fun leaves() {
    val pen = Penned(on)
    val saves = pen.desk.saves
    val fail = {
      on.main {
        Its(saves).set("after", {})
        saves.failed(IOException(FULL))
      }
    }
    fail()
    on.press("Leave without it")
    on.wait("it's left") { pen.screen.isFinishing }
    Its(saves).set("isAsking", false)
    fail()
    check(!on.has("Try again")) { "it asks though the wksht is closing" }
    on.wait("it's closed", pen.screen::isDestroyed)
  }

  /** Notes with nothing on them: no file is made, and OneDrive gets nothing. */
  private fun erased() {
    val host = on.open(MainActivity::class)
    val screen =
      on.opens(WkshtActivity::class) { on.main { Note.open(host, path = NOTE, head = "Notes") } }
    val desk = on.until("the notes") { screen.desk?.takeIf { it.sheet.isReady } }
    val undo = on.until("their history") { desk.sheet.undo }
    val count = Asks.waiting(context)
    on.main {
      undo.rubbing(on = true)
      undo.rubbing(on = false)
      Its(desk.saves).set("isUnsaved", true)
      desk.saves.save()
    }
    on.wait("the save") { desk.saves.isDone() }
    check(Store.file(context, NOTE) == null && desk.paper.isFresh) { "there are empty notes" }
    check(Asks.waiting(context) == count) { "OneDrive waits for notes that aren't there" }
    on.main { screen.dispatchTouchEvent(Inside.touch(MotionEvent.ACTION_CANCEL)) }
    on.close(screen)
    on.close(host)
  }

  private companion object {
    const val FULL = "no room is left"
    const val LOST = "NOT SAVED"
    /** How often a save waits for a stroke, at most (Saves). */
    const val ENOUGH = 200
    const val NOTE = "test.999/product/notes/lec/2026.12.24/test.999.2026.12.24.notes.pdf"
    const val UNDO = "undo"
  }
}

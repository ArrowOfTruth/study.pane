package study.pane.app

import android.content.Intent
import android.content.Intent.FLAG_ACTIVITY_NEW_TASK
import android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
import android.content.res.Configuration.ORIENTATION_LANDSCAPE
import android.content.res.Configuration.ORIENTATION_PORTRAIT
import android.graphics.RectF
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import androidx.pdf.DraftEditOperation
import androidx.pdf.DraftEditResult
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.PdfDocumentRemote
import androidx.pdf.PdfEditApplyException
import androidx.pdf.SandboxedPdfDocument
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.StampAnnotation
import androidx.pdf.annotation.processor.BatchPdfAnnotationsProcessor
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlinx.coroutines.flow.StateFlow

/** The journal while a wksht is open: what the pen, a save, and Undo make of it. */
internal class Journaling(private val on: Inside) {
  /** The real disk, which can be slow. */
  private class Disk : FileJournalDisk(Store::settleNames) {
    @Volatile var slow = 0L

    override fun fill(out: FileChannel, bytes: ByteArray) {
      SystemClock.sleep(slow)
      super.fill(out, bytes)
    }
  }

  private val disk = Disk()
  private val context = on.targetContext
  private val dir = File(context.filesDir, "journal")
  private val file = File(Store.here(context), Inside.WKSHT)
  private var its: Penned

  init {
    Its(Journals).set("folder", JournalFolder(dir, disk))
    its = Penned(on)
  }

  private val journal: Journal
    get() = checkNotNull(its.desk.paper.journal)

  /** Gives what the journal has on the disk, as the app would find it. */
  private fun noted(): List<JournaledMark> = entries().strokesToPutBack(emptyList()).flatten()

  private fun entries(): List<JournalEntry> {
    val bytes = disk.read(JournalFolder(dir, disk).file(Inside.WKSHT)) ?: return emptyList()
    return JournalFormat.read(bytes).entries.map { it.entry }
  }

  private fun saves() {
    on.main { its.desk.saves.save() }
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
  }

  private fun has(what: String, there: List<RectF>, vararg y: Float) {
    val isSo = there.size == y.size && there.zip(y.toList()).all { (a, b) -> abs(a.top - b) < NEAR }
    check(isSo) { "$what: there's ${there.map { it.top }}, and not ${y.toList()}" }
  }

  /**
   * What lands on a page while a save goes on, which the library forgets once that's over.
   *
   * It's there, it's still to be saved, and Undo and Redo know it. So with one in two pieces.
   */
  fun lands() {
    its.write(its.stroke(x = X, y = 100f))
    val held = Held(on, its)
    held.hold(Held.Step.APPLY, ms = HELD)
    on.main {
      its.desk.rest.forget() // so it's done beside the screen's own work
      its.desk.saves.save()
    }
    held.comes(Held.Step.APPLY)
    on.main {
      its.undo.add(listOf(its.stroke(x = X, y = 200f)))
      its.undo.add(listOf(its.stroke(x = X, y = 300f), its.stroke(x = X, y = 306f)))
    }
    on.wait("the save") { !its.desk.saves.isBusy() }
    held.ends()
    its.rests()
    has("after the save", its.places(), 100f, 200f, 300f, 306f)
    has(SAVED, Held.written(file).map { it.place }, 100f)
    check(its.sheet.isChanged()) { "nothing says that it isn't saved" }
    steps(forward = false)
    has("one undone", its.places(), 100f, 200f)
    steps(forward = false)
    has("both undone", its.places(), 100f)
    steps(forward = true)
    steps(forward = true)
    has("both again", its.places(), 100f, 200f, 300f, 306f)
    saves()
    has("in the file then", Held.written(file).map { it.place }, 100f, 200f, 300f, 306f)
    journal.settle()
    check(noted().isEmpty()) { "the journal still has ${noted()}" }
    on.close(its.screen)
  }

  private fun steps(forward: Boolean) {
    on.main {
      its.desk.rest.touch()
      its.undo.step(forward)
    }
    its.rests()
  }

  /**
   * The library takes in only the first of two, and a third lands meanwhile: each is there once.
   *
   * It lets go of as many as the PDF took in then, counted from the first it has by that time.
   */
  @Suppress("MissingUseCall") // it's the wksht's own, which the library closes
  fun failing() {
    its.write(its.stroke(x = X, y = 100f))
    its.write(its.stroke(x = X, y = 200f))
    val model = its.sheet.model
    val real = checkNotNull(model.editablePdfDocument)
    val part = CompletableFuture<Unit>()
    val half =
      object : EditablePdfDocument by real {
        override suspend fun applyEdits(editsDraft: EditsDraft): List<String> {
          val first = real.applyEdits(EditsDraft(editsDraft.operations.take(1)))
          part.complete(Unit)
          SystemClock.sleep(HELD)
          throw PdfEditApplyException(1, first, IOException("the second one is too much"))
        }
      }
    on.main {
      model.editablePdfDocument = half
      its.desk.rest.forget() // so it's done beside the screen's own work
      its.desk.saves.save()
    }
    part.get(LONGEST, TimeUnit.MILLISECONDS)
    on.main { its.undo.add(listOf(its.stroke(x = X, y = 300f))) }
    on.wait("it failed") { its.desk.saves.failure != null }
    on.main { model.editablePdfDocument = real }
    its.rests()
    has("after it failed", its.places(), 100f, 200f, 300f)
    saves()
    has(SAVED, Held.written(file).map { it.place }, 100f, 200f, 300f)
    journal.settle()
    check(noted().isEmpty()) { "the journal still has ${noted()}" }
    on.close(its.screen)
  }

  /** What reads the PDF, which takes everything in, and then says once that it failed. */
  private class Unsure(private val real: PdfDocumentRemote) : PdfDocumentRemote by real {
    private var isSure = false

    override fun applyDraftEdits(edits: List<DraftEditOperation>): DraftEditResult {
      val done = real.applyDraftEdits(edits)
      check(isSure.also { isSure = true }) { "Page already closed" }
      return done
    }
  }

  /**
   * A save fails, and nobody knows how much of it the PDF has taken in: each is there once after
   * it.
   *
   * It does when a page is read right then, for one.
   */
  fun unsure() {
    its.write(its.stroke(x = X, y = 100f))
    its.write(its.stroke(x = X, y = 200f))
    val steady = Its(checkNotNull(its.sheet.model.editablePdfDocument))
    val now = Unsure(steady.get<PdfDocumentRemote>("its"))
    History.set(
      Reflected.PDF_WORKS,
      of = steady.get<SandboxedPdfDocument>("real"),
      to = BatchPdfAnnotationsProcessor(now),
    )
    on.main { its.desk.saves.save() }
    on.wait("it failed") { its.desk.saves.failure != null }
    its.rests()
    has("after it failed", its.places(), 100f, 200f)
    saves()
    has(SAVED, Held.written(file).map { it.place }, 100f, 200f)
    on.close(its.screen)
  }

  /**
   * What the pen wrote is in the journal soon, as the ink library has it: also the pen's places.
   *
   * And what you undo before any save isn't in it anymore.
   */
  fun pens() {
    val times = mutableListOf<Long>()
    val kinds = listOf("PEN 2 #000000", "PENCIL 2 #0000FF", "PEN 6 #FF0000", "PENCIL 2 #2B2B2B")
    repeat(STROKES) { n ->
      on.main { Its(its.desk.pens).call("use", Ink.of(kinds[n % kinds.size])) }
      val y = 60f + n * 24f
      its.pen(150f to y, 200f to y + 4, 250f to y, end = MotionEvent.ACTION_UP, after = 0)
      while (noted().size <= n) {
        val so = SystemClock.uptimeMillis() - its.sent
        check(so < AWHILE) { "stroke ${n + 1} isn't on the disk after $so ms" }
        SystemClock.sleep(2)
      }
      times += SystemClock.uptimeMillis() - its.sent
    }
    its.rests()
    journal.settle()
    check(noted().size == STROKES) { "there are ${noted().size}, and not $STROKES" }
    times.sort()
    Log.i("pane", "pen-up to the disk, ms: middle ${times[times.size / 2]}, most ${times.last()}")
    val known = noted().count { (it as? JournaledMark.Ink)?.pen != null }
    Log.i("pane", "strokes whose pen is known: $known of ${times.size}")
    val pencils = noted().filterIsInstance<JournaledMark.Ink>().filterIndexed { n, _ -> n % 2 == 1 }
    check(pencils.all { it.pen != null }) { "the pencil's own places aren't noted" }
    repeat(STROKES) { steps(forward = false) }
    check(its.all().isEmpty() && !its.sheet.isChanged()) { "${its.all().size} are left" }
    on.main { its.desk.saves.look() }
    journal.settle()
    check(noted().isEmpty()) { "what was undone would come back" }
    on.close(its.screen)
  }

  /** The disk takes two seconds for each stroke: neither the pen nor the screen waits for it. */
  fun slowly() {
    disk.slow = 2000
    var longest = 0L
    for (y in listOf(100f, 130f, 160f, 190f)) {
      its.pen(150f to y, 200f to y + 4, 250f to y, end = MotionEvent.ACTION_UP)
      repeat(20) {
        val from = SystemClock.uptimeMillis()
        on.main {}
        longest = longest.coerceAtLeast(SystemClock.uptimeMillis() - from)
        SystemClock.sleep(10)
      }
    }
    check(noted().size < 4) { "the disk wasn't slow" }
    its.has(4)
    Log.i("pane", "the longest the screen was busy, ms: $longest")
    check(longest < disk.slow / 4) { "the screen waited for $longest ms" }
    disk.slow = 0
    journal.settle()
    check(noted().size == 4) { "there are ${noted().size}" }
    on.close(its.screen)
  }

  /**
   * The library begins to read a page, and is done only after what was put back on it is saved.
   *
   * What it read is the page from before that. It may not take the place of what's there now.
   */
  fun late() {
    late {}
  }

  /** The same, and the tablet is turned on its side and back meanwhile. */
  fun lateTurned() {
    late {
      for (way in listOf(ORIENTATION_PORTRAIT, ORIENTATION_LANDSCAPE)) {
        on.asks("shell wm user-rotation lock ${if (way == ORIENTATION_PORTRAIT) 1 else 0}")
        on.wait("the tablet turned") { its.screen.resources.configuration.orientation == way }
      }
    }
  }

  /** The same, and you go Home and come back meanwhile. */
  fun lateFromHome() {
    late {
      its.home()
      val back = Intent(context, WkshtActivity::class.java).putExtras(its.screen.intent)
      context.startActivity(back.addFlags(FLAG_ACTIVITY_NEW_TASK or FLAG_ACTIVITY_REORDER_TO_FRONT))
      on.wait("the wksht in front") { its.screen.isFront }
    }
  }

  private fun late(does: () -> Unit) {
    reopens()
    val held = Held(on, its)
    held.once(Held.Step.ANSWER, ms = HELD * 2)
    on.main(its.undo::reads)
    putsBack(held, does)
  }

  /**
   * The same on the way to the next page, when both are in view and that one is read late.
   *
   * The library draws them together, with the first as it was before the save.
   */
  fun lateOnNext() {
    reopens()
    on.main(its.undo::reads)
    on.wait("the first page") { shown().size == 1 }
    val held = Held(on, its)
    on.main(its.undo::reads)
    SystemClock.sleep(HELD)
    held.once(Held.Step.ANSWER, ms = HELD * 2)
    on.main {
      val pdf = checkNotNull(its.sheet.pdf)
      pdf.scrollBy(x = 0, y = (its.page.bottom - pdf.height / 2).toInt())
    }
    putsBack(held)
  }

  /** With one stroke that's saved, and nothing to undo, or a save would wait for that page. */
  private fun reopens() {
    its.write(its.stroke(x = X, y = 100f))
    saves()
    on.close(its.screen)
    its = Penned(on)
    its.rests()
  }

  private fun putsBack(held: Held, does: () -> Unit = {}) {
    held.comes(Held.Step.ANSWER)
    val lacks = JournalEntry.Put(listOf(checkNotNull(its.stroke(x = X, y = 200f).journaled(null))))
    on.main {
      Its(its.screen).set("lacks", to = listOf(lacks))
      its.screen.putBack(its.undo, its.desk.saves)
    }
    does()
    saves()
    SystemClock.sleep(HELD * 2)
    has("on the page", its.places(), 100f, 200f)
    has("on the screen", shown(), 100f, 200f)
    has(SAVED, Held.written(file).map { it.place }, 100f, 200f)
    held.ends()
    on.close(its.screen)
  }

  /** Gives what the library draws on the first page. */
  private fun shown(): List<RectF> {
    val state = Its(its.sheet.model).get<StateFlow<Any>>("_annotationDisplayStateFlow").value
    val page = Its(state).get<Map<Int, List<KeyedPdfAnnotation>>>("visiblePageAnnotations")[0]
    return page.orEmpty().map { (it.annotation as StampAnnotation).bounds }
  }

  /** Strokes that can't be put back: the journal is kept as it is, and it's said. */
  fun refused() {
    its.write(its.stroke(x = X, y = 100f))
    journal.settle()
    val model = Its(its.sheet.model)
    val manager = model.find(MANAGER)
    val lacks = JournalEntry.Put(noted())
    on.main {
      model.set(MANAGER, null)
      Its(its.screen).set("lacks", to = listOf(lacks))
      its.screen.putBack(its.undo, its.desk.saves)
      model.set(MANAGER, to = manager)
    }
    on.wait("it's kept") { dir.list().orEmpty().size == 2 }
    check(!its.desk.saves.isDone()) { "it thinks it's saved" }
    on.close(its.screen)
  }

  /** Another PDF came in its place meanwhile: nothing is put on that one, and nothing is lost. */
  fun another() {
    its.write(its.stroke(x = X, y = 100f))
    journal.settle()
    val bytes = checkNotNull(disk.read(JournalFolder(dir, disk).file(Inside.WKSHT)))
    its.write(its.stroke(x = X, y = 200f))
    on.main(its.screen::leave)
    on.wait("the wksht closed", its.screen::isDestroyed)
    // As it was before that, and with a PDF that nobody here knows
    dir.mkdirs()
    JournalFolder(dir, disk).file(Inside.WKSHT).writeBytes(bytes)
    file.appendBytes("\n% newer\n".toByteArray())
    Its(Journals).set("folder", JournalFolder(dir, disk))
    its = Penned(on)
    has("the newer one", its.places(), 100f, 200f)
    val kept = dir.listFiles().orEmpty().single()
    check(kept.readBytes().contentEquals(bytes)) { "what was kept isn't the same" }
    on.close(its.screen)
  }

  private companion object {
    const val SAVED = "in the file"
    const val MANAGER = "annotationsManager"
    const val X = 100f
    const val NEAR = 3f
    const val HELD = 1000L
    const val AWHILE = 1000L
    const val STROKES = 12
    const val LONGEST = 20_000L
  }
}

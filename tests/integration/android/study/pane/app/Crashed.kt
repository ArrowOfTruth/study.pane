package study.pane.app

import android.graphics.RectF
import android.os.Process
import android.os.SystemClock
import androidx.pdf.EditablePdfDocument
import androidx.pdf.PdfFeature
import androidx.pdf.annotation.content.PdfAnnotation
import java.io.File
import java.io.IOException
import java.nio.channels.FileChannel
import kotlin.math.abs

/**
 * The app is ended at an exact moment, for real, and what you wrote is there when it opens again.
 *
 * It ends its own program, so nothing of it has the time to do anything more. inside.py runs the
 * first half until that, and then the second (back), which looks at what's there.
 */
internal class Crashed(private val on: Inside) {
  /** When it's ended. */
  enum class Moment(val isSaving: Boolean = false) {
    /** A while after the last stroke, with no save. */
    RESTING,

    /** After the program that reads the PDF was ended, while strokes waited. */
    PROGRAM,

    /** After three saves in a row that failed. */
    FAILED,

    /** After a save that couldn't be noted: the disk was full. It may go nowhere. */
    UNTOLD,

    /** In the middle of writing the save. */
    WRITING(isSaving = true),

    /** The save is written, and the journal is about to hear which one it is. */
    WRITTEN(isSaving = true),

    /** The journal knows it, and it has the name it's found by. It isn't in its place. */
    NAMED(isSaving = true),

    /** It's in its place, and the new journal hasn't begun. */
    PLACED(isSaving = true),

    /** It's over, and something was written since. */
    OVER(isSaving = true),
  }

  /** The real disk, which can end the app before one of its steps, or be full. */
  private class Disk : FileJournalDisk(Store::settleNames) {
    @Volatile var isFull = false

    /** What ends the app: the next that's added to the journal, or the next journal. */
    @Volatile var ends: Moment? = null

    override fun fill(out: FileChannel, bytes: ByteArray) {
      if (isFull) throw IOException("no room is left")
      if (ends == Moment.WRITTEN) end()
      super.fill(out, bytes)
    }

    override fun replace(file: File, bytes: ByteArray) {
      if (ends == Moment.PLACED) end()
      super.replace(file, bytes)
    }

    override fun delete(file: File) {
      if (ends == Moment.PLACED) end()
      super.delete(file)
    }
  }

  private val context = on.targetContext
  private val file = File(Store.here(context), Inside.WKSHT)

  /** Where each stroke has to be, for the second half. */
  private val expected = File(context.filesDir, "expected")
  private val drawn = mutableListOf<Float>()

  // ---- the first half

  /** Writes, also while a save goes on, and ends the app at this moment. */
  fun run(moment: Moment): Nothing = run(moment, isMore = true)

  /** The same, with nothing that was written during the save. */
  fun only(moment: Moment): Nothing = run(moment, isMore = false)

  private fun run(moment: Moment, isMore: Boolean): Nothing {
    val disk = Disk()
    Its(Journals).set("folder", JournalFolder(File(context.filesDir, "journal"), disk))
    val its = Penned(on)
    writes(its, 100f)
    writes(its, 130f, 136f) // in two pieces, as a large pencil stroke
    if (moment == Moment.PROGRAM) program(its)
    if (moment == Moment.FAILED) failed(its)
    if (moment == Moment.UNTOLD) untold(its, disk)
    if (moment.isSaving) during(its = its, disk = disk, moment = moment, isMore = isMore)
    SystemClock.sleep(AWHILE)
    end()
  }

  private fun writes(its: Penned, vararg y: Float) {
    adds(its, *y)
    its.rests()
  }

  private fun adds(its: Penned, vararg y: Float) {
    val all: List<PdfAnnotation> = y.map { its.stroke(x = X, y = it) }
    drawn += y.toList()
    expected.writeText(drawn.joinToString("\n"))
    on.main {
      its.desk.rest.touch()
      its.undo.add(all)
    }
  }

  private fun saves(its: Penned) {
    on.main { its.desk.saves.save() }
    on.wait("it's saved") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
  }

  private fun program(its: Penned) {
    saves(its)
    writes(its, 160f)
    on.asks("shell kill -9 \$(pgrep -f app:androidx.pd[f])")
    adds(its, 190f)
  }

  @Suppress("MissingUseCall") // it's the wksht's own, which the library closes
  private fun failed(its: Penned) {
    val held = Held(on, its)
    for (y in listOf(160f, 190f)) {
      held.hold(Held.Step.WRITE) { throw IOException("no room is left") }
      fails(its)
      writes(its, y)
    }
    held.hold(null)
    held.ends()
    val model = its.sheet.model
    val real = checkNotNull(model.editablePdfDocument)
    on.main { model.editablePdfDocument = Refuses(real) }
    fails(its)
    writes(its, 220f)
  }

  /** The library takes nothing in. */
  private class Refuses(private val real: EditablePdfDocument) : EditablePdfDocument by real {
    override fun isFeatureSupported(feature: PdfFeature) = false
  }

  private fun fails(its: Penned) {
    val saves = its.desk.saves
    on.main {
      Its(saves).set("failure", null)
      saves.save()
    }
    on.wait("it isn't saved") { saves.failure != null && !saves.isBusy() }
  }

  private fun untold(its: Penned, disk: Disk) {
    checkNotNull(its.desk.paper.journal).settle()
    val was = file.readBytes()
    disk.isFull = true
    fails(its)
    check(file.readBytes().contentEquals(was)) { "it's saved though the journal doesn't know it" }
    val aside = File(context.filesDir, "unsaved").list().orEmpty().toList()
    check(aside.isEmpty()) { "it would still get there: $aside" }
  }

  private fun during(its: Penned, disk: Disk, moment: Moment, isMore: Boolean) {
    val journal = checkNotNull(its.desk.paper.journal)
    val held = Held(on, its)
    held.hold(Held.Step.WRITE, ms = HELD)
    on.main { its.desk.saves.save() }
    held.comes(Held.Step.WRITE)
    if (isMore) adds(its, 160f)
    journal.settle()
    if (moment == Moment.WRITING) end()
    if (moment == Moment.NAMED) Its(its.desk.paper).set("count", Paper.Count { end() })
    disk.ends = moment
    on.wait("it's saved") { its.desk.saves.isDone() }
    check(moment == Moment.OVER) { "it never came to $moment" }
    journal.settle()
  }

  // ---- the second half

  /** Opens it again: each stroke is there once, and then it's in the file. */
  fun back() {
    drawn += expected.readLines().map(String::toFloat)
    var its = Penned(on)
    opens("as it opens", its)
    on.main { its.desk.rest.forget() } // as if the pen was away for a while: it's saved by itself
    on.wait("it's in the file") { its.desk.saves.isDone() && !its.sheet.isChanged() }
    its.rests()
    has("in the file", Held.written(file).map { it.place })
    on.close(its.screen)
    its = Penned(on)
    opens("once more", its)
    checkNotNull(its.desk.paper.journal).settle()
    val left = File(context.filesDir, "journal").list().orEmpty().toList()
    check(left.isEmpty()) { "the journal is still there: $left" }
    on.close(its.screen)
  }

  /**
   * It's saved by itself right as it opens. For a moment then, the library has let go of what it
   * had, and hasn't read the page again.
   */
  private fun opens(what: String, its: Penned) {
    val end = SystemClock.uptimeMillis() + SETTLED
    while (!isSo(its.places()) && SystemClock.uptimeMillis() < end) SystemClock.sleep(100)
    has(what, its.places())
  }

  private fun isSo(there: List<RectF>) =
    there.size == drawn.size && there.zip(drawn).all { (a, y) -> abs(a.top - y) < NEAR }

  private fun has(what: String, there: List<RectF>) {
    check(isSo(there)) { "$what: there's ${there.map { it.top }}, and not $drawn" }
  }

  companion object {
    private const val X = 100f
    private const val NEAR = 3f

    /** How long a page can take to be read again after a save, in ms. */
    private const val SETTLED = 3000L

    /** Within this time each stroke has to be on the disk, in ms. */
    private const val AWHILE = 1000L

    /** How long a save is held up, in ms: enough to write something meanwhile. */
    private const val HELD = 1500L

    /** Ends the app, right here. */
    private fun end(): Nothing {
      Process.killProcess(Process.myPid())
      while (true) SystemClock.sleep(AWHILE)
    }
  }
}

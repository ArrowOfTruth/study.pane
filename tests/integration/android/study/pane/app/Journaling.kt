package study.pane.app

import android.content.Intent
import android.content.Intent.FLAG_ACTIVITY_NEW_TASK
import android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
import android.content.res.Configuration.ORIENTATION_LANDSCAPE
import android.content.res.Configuration.ORIENTATION_PORTRAIT
import android.graphics.RectF
import android.os.SystemClock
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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.random.Random
import kotlinx.coroutines.flow.StateFlow

/** The journal while a wksht is open: what the pen, a save, and Undo make of it. */
internal class Journaling(private val on: Inside) {
  /** The real disk, which can stop answering until it's let go on. */
  private class Disk : FileJournalDisk(Store::settleNames) {
    @Volatile private var goesOn = CountDownLatch(0)

    /** What it was asked for since. */
    @Volatile
    var isAsked = false
      private set

    fun stops() {
      isAsked = false
      goesOn = CountDownLatch(1)
    }

    fun goes() {
      goesOn.countDown()
    }

    private fun answers() {
      isAsked = true
      // Nothing may wait for it, so this only ends a test that fails
      if (!goesOn.await(LONGEST, TimeUnit.MILLISECONDS)) throw IOException("nobody let it go on")
    }

    override fun read(file: File): ByteArray? {
      answers()
      return super.read(file)
    }

    override fun fill(out: FileChannel, bytes: ByteArray) {
      answers()
      super.fill(out, bytes)
    }

    override fun delete(file: File) {
      answers()
      super.delete(file)
    }
  }

  private val disk = Disk()
  private val context = on.targetContext
  private val dir = File(context.filesDir, "journal")
  private val file = File(Store.here(context), Inside.WKSHT)
  private var its: Penned

  init {
    Its(Journals).set(FOLDER, JournalFolder(dir, disk))
    its = Penned(on)
  }

  private val journal: Journal
    get() = checkNotNull(its.desk.paper.journal)

  /** Gives what the journal has on the disk, as the app would find it. */
  private fun noted(): List<JournaledMark> = entries().strokesToPutBack(emptyList()).flatten()

  private fun entries(): List<JournalEntry> {
    val there = JournalFolder(dir, disk).file(Inside.WKSHT)
    val bytes = FileJournalDisk(Store::settleNames).read(there) ?: return emptyList()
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
      var so = 0L
      var last = SystemClock.uptimeMillis()
      while (noted().size <= n) {
        so += Standing.since(last)
        last = SystemClock.uptimeMillis()
        check(so < AWHILE) { "stroke ${n + 1} isn't on the disk after $so ms" }
        SystemClock.sleep(2)
      }
      times += SystemClock.uptimeMillis() - its.sent
    }
    its.rests()
    journal.settle()
    check(noted().size == STROKES) { "there are ${noted().size}, and not $STROKES" }
    times.sort()
    on.tells("pen-up to the disk, ms: middle ${times[times.size / 2]}, most ${times.last()}")
    val known = noted().count { (it as? JournaledMark.Ink)?.pen != null }
    on.tells("strokes whose pen is known: $known of ${times.size}")
    val pencils = noted().filterIsInstance<JournaledMark.Ink>().filterIndexed { n, _ -> n % 2 == 1 }
    check(pencils.all { it.pen != null }) { "the pencil's own places aren't noted" }
    repeat(STROKES) { steps(forward = false) }
    check(its.all().isEmpty() && !its.sheet.isChanged()) { "${its.all().size} are left" }
    on.main { its.desk.saves.look() }
    journal.settle()
    check(noted().isEmpty()) { "what was undone would come back" }
    on.close(its.screen)
  }

  /**
   * The journal's disk doesn't answer at all: the pen, another page, and opening a wksht go on.
   *
   * Whatever waited for it would do so until it's let go on. How long the screen is busy by the
   * clock isn't looked at, since that's up to the computer: only how long its thread waits, or
   * works, and where.
   */
  fun slowly() {
    val standing = Standing(OPENS)
    try {
      disk.stops()
      for (y in listOf(100f, 130f, 160f, 190f)) {
        its.pen(150f to y, 200f to y + 4, 250f to y, end = MotionEvent.ACTION_UP)
        standing.looks(20)
      }
      its.has(4)
      for (by in listOf(1, -1)) {
        its.screen.runOnUiThread { // it's looked at meanwhile
          val pdf = checkNotNull(its.sheet.pdf)
          pdf.scrollBy(x = 0, y = (by * its.page.height()).toInt())
        }
        standing.looks(20)
      }
      check(disk.isAsked && noted().isEmpty()) { "the disk answered" }
      disk.goes()
      journal.settle()
      check(noted().size == 4) { "there are ${noted().size}" }
      on.close(its.screen)
      disk.stops()
      val opens = CompletableFuture.supplyAsync { // it's looked at meanwhile
        on.open(WkshtActivity::class) { putExtra("path", Inside.WKSHT) }
      }
      standing.looks(100)
      val screen = opens.get(LONGEST, TimeUnit.MILLISECONDS)
      check(disk.isAsked) { "nothing was read as it opened" }
      check(screen.desk?.run { sheet.isReady } != true) { "it's there before its journal was read" }
      disk.goes()
      its = Penned(on, screen)
      its.has(4)
    } finally {
      disk.goes()
      on.tells("$standing")
    }
    on.close(its.screen)
  }

  /** The pen's button ends a stroke: it's in the journal then, though the pen is still down. */
  fun button() {
    its.pen(150f to 300f, 200f to 304f, 250f to 300f, 700f to 500f, end = null, from = 3)
    journal.settle()
    check(its.desk.isOnItsWay()) { "the library has put it on its page already" }
    check(noted().size == 1) { "there are ${noted().size} as the button is pressed" }
    on.main { its.send(its.touch(MotionEvent.ACTION_UP, x = 700f, y = 500f)) }
    its.has(1)
    endsWithNone()
  }

  /** The device ended in the middle of writing the last one: all before it comes back. */
  fun cut() {
    its.write(its.stroke(x = X, y = 100f))
    its.write(its.stroke(x = X, y = 200f))
    journal.settle()
    val there = JournalFolder(dir, disk).file(Inside.WKSHT)
    val bytes = there.readBytes()
    val pdf = file.readBytes()
    val time = file.lastModified()
    on.main(its.screen::leave)
    on.wait("the wksht closed", its.screen::isDestroyed)
    file.writeBytes(pdf)
    check(file.setLastModified(time)) { "the PDF can't get its time back" }
    dir.mkdirs()
    there.writeBytes(bytes.copyOf(bytes.size - 9))
    Its(Journals).set(FOLDER, JournalFolder(dir, disk))
    its = Penned(on)
    its.has(1)
    has("what came back", its.places(), 100f)
    its.write(its.stroke(x = X, y = 300f))
    endsWithNone()
  }

  /**
   * You leave with the pen still writing, lift it while the save goes on, and stay, as that fails.
   *
   * The stroke is on its page before the pen is lifted. So nothing of it is to come anymore.
   */
  fun stayed() {
    val held = Held(on, its)
    held.hold(Held.Step.WRITE) { throw IOException("no room is left") }
    its.pen(150f to 300f, 200f to 304f, 250f to 300f, end = null)
    on.main(its.screen::leave)
    for (n in 1..14) {
      on.main { its.send(its.touch(MotionEvent.ACTION_MOVE, x = 250f + n * 10, y = 300f)) }
      SystemClock.sleep(60)
    }
    on.main { its.send(its.touch(MotionEvent.ACTION_UP, x = 400f, y = 300f)) }
    on.wait("it asks") { Its(its.desk.saves).get("isAsking") }
    held.ends()
    on.press("Stay")
    its.has(1)
    endsWithNone()
  }

  /** The pen goes over the page's edge, where its stroke ends, and is lifted only later. */
  fun overEdge() {
    on.main {
      val pdf = checkNotNull(its.sheet.pdf)
      pdf.scrollBy(x = 0, y = (its.page.bottom - pdf.height / 2).toInt())
    }
    its.rests()
    val end = its.bottom()
    its.pen(350f to end - 60, 400f to end - 30, 420f to end + 30, end = MotionEvent.ACTION_UP)
    while (noted().isEmpty()) SystemClock.sleep(2)
    val first = (noted().first() as JournaledMark.Ink).bounds
    check(first.bottom < end + NEAR) { "it ends at ${first.bottom}, and the page at $end" }
    its.has(1)
    its.pen(150f to end - 60, 200f to end - 30, 220f to end + 30, 240f to end + 60, end = null)
    SystemClock.sleep(AWHILE * 2)
    on.main { its.send(its.touch(MotionEvent.ACTION_UP, x = 240f, y = end + 60)) }
    its.has(2)
    endsWithNone()
  }

  /**
   * Many marks around words, one soon after the other: the library puts some of them nowhere.
   *
   * It says nothing of those. What the journal has of one goes then too, and isn't taken for that
   * of the next.
   */
  fun aroundWords() {
    on.main { Its(its.desk.pens).call("use", Ink.of("HIGHLIGHTER 24 #FFFF00")) }
    val random = Random(1)
    val place = { 5f + random.nextFloat() * 420 to 62f + random.nextFloat() * 30 }
    for (n in 1..MARKS) {
      val places = List(3) { place() }
      val after = random.nextLong(from = 1, until = 12)
      its.pen(*places.toTypedArray(), end = MotionEvent.ACTION_UP, after = after)
      if (random.nextInt(3) > 0) SystemClock.sleep(random.nextLong(200))
      if (n % 8 == 0) {
        SystemClock.sleep(AWHILE)
        its.rests()
        journal.settle()
        val left = Its(journal).get<Set<*>>("early").size
        check(left == 0) { "after $n marks, $left are still waited for" }
      }
    }
    endsWithNone()
  }

  /** Two marks along the same words are two, and both come back. So does one that Redo put back. */
  fun twoMarks() {
    on.main { Its(its.desk.pens).call("use", Ink.of("HIGHLIGHTER 24 #FFFF00")) }
    repeat(2) { n ->
      its.pen(60f to 76f, 100f to 76f, 300f to 76f, end = MotionEvent.ACTION_UP)
      SystemClock.sleep(AWHILE)
      its.has(n + 1)
    }
    journal.settle()
    check(noted().distinct().size == 1) { "they aren't the same: ${noted()}" }
    check(noted().size == 2) { "there are two, and ${noted().size} would come back" }
    steps(forward = false)
    steps(forward = true)
    journal.settle()
    check(noted().size == 2) { "one was undone and put back, and ${noted().size} would come back" }
    endsWithNone()
  }

  /** What's saved is no longer in the journal, and is there once when it's opened again. */
  private fun endsWithNone() {
    saves()
    journal.settle()
    check(noted().isEmpty()) { "it's saved, and ${noted().size} would come back" }
    val before = its.places().map { it.top }
    on.close(its.screen)
    its = Penned(on)
    its.rests()
    has("opened again", its.places(), *before.toFloatArray())
    on.close(its.screen)
  }

  /**
   * The app puts nothing on the page while you write: everything on it is drawn again then.
   *
   * On a full page that takes long, and the pen lags behind. The library itself does it between two
   * strokes. What it doesn't hand over waits until the pen rests.
   */
  fun whileWriting() {
    var longest = 0L
    var last = SystemClock.uptimeMillis()
    for (n in 1..STROKES) {
      val y = 70f + n * 30
      its.pen(100f to y, 150f to y + 4, 200f to y, end = MotionEvent.ACTION_UP)
      val isGiven = on.main { Its(its.sheet).get<Boolean>("isGiven") }
      longest = longest.coerceAtLeast(SystemClock.uptimeMillis() - last)
      last = SystemClock.uptimeMillis()
      check(!isGiven || longest > RESTS) { "after $n strokes, the app put one on the page" }
      SystemClock.sleep(SHORT)
    }
    its.has(STROKES)
    endsWithNone()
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

  /** The same, and you go on at once, so no save comes: it's on the screen all the same. */
  fun lateUnsaved() {
    reopens()
    val held = Held(on, its)
    held.once(Held.Step.ANSWER, ms = HELD * 2)
    on.main(its.undo::reads)
    putBack(held)
    repeat(40) {
      on.main { its.desk.rest.touch() }
      SystemClock.sleep(HELD / 10)
    }
    check(!its.desk.saves.isDone()) { "it's saved already" }
    has("on the screen", shown(), 100f, 200f)
    held.ends()
    endsWithNone()
  }

  private fun putsBack(held: Held, does: () -> Unit = {}) {
    putBack(held)
    does()
    saves()
    SystemClock.sleep(HELD * 2)
    has("on the page", its.places(), 100f, 200f)
    has("on the screen", shown(), 100f, 200f)
    has(SAVED, Held.written(file).map { it.place }, 100f, 200f)
    held.ends()
    on.close(its.screen)
  }

  private fun putBack(held: Held) {
    held.comes(Held.Step.ANSWER)
    val lacks = JournalEntry.Put(listOf(checkNotNull(its.stroke(x = X, y = 200f).journaled(null))))
    on.main {
      Its(its.screen).set("lacks", to = listOf(lacks))
      its.screen.putBack(its.undo, its.desk.saves)
    }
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
    Its(Journals).set(FOLDER, JournalFolder(dir, disk))
    its = Penned(on)
    has("the newer one", its.places(), 100f, 200f)
    val kept = dir.listFiles().orEmpty().single()
    check(kept.readBytes().contentEquals(bytes)) { "what was kept isn't the same" }
    on.close(its.screen)
  }

  private companion object {
    const val FOLDER = "folder"
    const val SAVED = "in the file"
    const val MANAGER = "annotationsManager"
    const val X = 100f
    const val NEAR = 3f
    const val HELD = 1000L
    const val AWHILE = 1000L
    const val STROKES = 12
    const val MARKS = 40
    const val SHORT = 100L

    /** As long without the pen, and what was written may come onto its page. */
    const val RESTS = 400L
    const val LONGEST = 20_000L

    /**
     * How long the screen's thread may run on the processor at once while a wksht opens, in ms. The
     * library's own part took 119 here, and 663 on a tablet ten times slower than usual.
     */
    const val OPENS = 2000L
  }
}

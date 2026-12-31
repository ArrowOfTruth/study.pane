package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.DeadObjectException
import android.os.ParcelFileDescriptor
import android.os.RemoteException
import android.os.SystemClock
import android.system.Os
import android.system.OsConstants
import android.util.Log
import androidx.annotation.RequiresExtension
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.PdfDocument
import androidx.pdf.PdfDocumentRemote
import androidx.pdf.PdfEditApplyException
import androidx.pdf.PdfWriteHandle
import androidx.pdf.SandboxedPdfDocument
import androidx.pdf.annotation.content.DraftEditOperation
import androidx.pdf.annotation.content.InsertDraftEditOperation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.RemoveDraftEditOperation
import androidx.pdf.annotation.content.UpdateDraftEditOperation
import androidx.pdf.annotation.processor.BatchPdfAnnotationsProcessor
import androidx.pdf.service.PdfDocumentServiceImpl
import androidx.pdf.service.connect.PdfServiceConnection
import androidx.pdf.service.connect.PdfServiceConnectionImpl
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The PDF in Google's library, with nothing you wrote lost when its program ends.
 *
 * The library reads and changes the PDF in a program of its own, and Android can end that one at
 * any time, as when memory is short. The library starts it again, but with the PDF as it was when
 * the wksht was opened: without anything saved since, and without what was to be saved right then.
 * It doesn't say so, and it goes on asking the ended one to take in what you write.
 *
 * So this gives it the last saved file to start with, and what isn't in that one yet once more.
 */
@RequiresExtension(extension = Build.VERSION_CODES.S, version = WkshtActivity.NEEDS)
@SuppressLint("VisibleForTests") // the library has these of its drafts for its own tests
internal class Steady(private val real: SandboxedPdfDocument) : EditablePdfDocument by real {
  /** How long it took to take some out, and to find what's left again, in ms. */
  data class Took(val out: Long, val find: Long)

  /** What the PDF was given, and what was on those pages before, by the names it goes by there. */
  private data class Step(val draft: EditsDraft, val was: Strokes)

  /**
   * What one PDF is given, for another one, and where each of it was in the first.
   *
   * isOther: whether a stroke wasn't found, so there's more on a page now than the screen knows.
   */
  private data class Same(
    val draft: EditsDraft,
    val places: List<Int>,
    val isOther: Boolean = false,
  )

  private val line: PdfServiceConnection
    get() = real.connection

  private val turn = Mutex()

  /** What isn't in the file yet, in order. Only whoever has the turn touches it. */
  private val steps = mutableListOf<Step>()

  /** When it was started of late. Only whoever has the turn touches it. */
  private val began = mutableListOf<Long>()

  /** What the screen was told is on each page, since the PDF was last changed. */
  private val told = mutableMapOf<Int, List<KeyedPdfAnnotation>>()

  /**
   * What's out of the PDF already, by page and by the names the screen knows (take).
   *
   * The screen isn't told: until the save is done, those pages are given as they were before.
   */
  private val taken = mutableMapOf<Int, Set<String>>()

  /** A page is read, or something is taken out of it: never both at once. */
  private val still = Mutex()

  /**
   * What a stroke the screen knows is called in the program that's there now, when it's another.
   */
  private var names: Map<Int, Map<String, String>>? = null

  /** What the library is asked. */
  private val asks = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  /** The program that has all of it. */
  @Volatile private var its: PdfDocumentRemote? = line.documentBinder

  /** Whether a page couldn't be given what's on it, or has more now than it was given. */
  @Volatile private var isLacking = false

  /** The file it was given before this one: it may be reading it right now. */
  private var last: ParcelFileDescriptor? = null

  /** Says whether the program with all of it has ended. */
  fun isGone(): Boolean {
    val now = line.documentBinder
    return now == null || now !== its || !now.asBinder().isBinderAlive || line.needsToReopenDocument
  }

  /** Says whether this one has all of it, and is still there. */
  private fun isBy(one: PdfDocumentRemote?) = one === its && !isGone()

  /** Sees that there's one with all of it. */
  suspend fun wake() {
    if (!isGone()) return
    withContext(Dispatchers.IO) {
      turn.withLock {
        // The one way to see on a tablet how often it happens (adb logcat -s pane)
        Log.w("pane", "what reads the PDF has ended. Steps since the last save: ${steps.size}")
        var tries = 0
        while (isGone()) {
          if (tries++ == TRIES || isOften()) throw IOException(ENDS)
          try {
            // When it ends just as it's waited for, Android never says so
            withTimeoutOrNull(START * tries) { started() }?.let { begin(it) }
          } catch (e: RemoteException) {
            // It ended too
            Log.w("pane", "what reads the PDF isn't there yet", e)
            delay(SOON)
          }
        }
      }
    }
  }

  /**
   * Says whether it was started too often of late. One save asks it many things: each of them would
   * try for as long again, and it would never say that it isn't saved.
   */
  private fun isOften(): Boolean {
    val now = SystemClock.uptimeMillis()
    began.removeAll { now - it > LATELY }
    return began.size >= OFTEN || !began.add(now)
  }

  /** Opens the last saved file there, always from the start: so nothing goes into it twice. */
  private suspend fun begin(now: PdfDocumentRemote) {
    History.set(
      type = TYPE,
      field = WORKS,
      of = real,
      to = BatchPdfAnnotationsProcessor(now),
    )
    synchronized(told) { taken.clear() } // that's not in the file, so all of it is there again
    for (step in steps) {
      val there = step.was.mapValues { (page, was) -> called(now, page, was) }
      val same = step.draft.by(there)
      real.applyEdits(same.draft)
      if (same.isOther) isLacking = true
    }
    val all =
      synchronized(told) { told.toMap() }.mapValues { (page, was) -> called(now, page, was) }
    synchronized(told) {
      if (told.keys != all.keys) return // the screen was told of one more page: once again
      names = all
      its = now
    }
  }

  /**
   * Starts it by a name of its own, and has the library use that one.
   *
   * By the same name, Android can say it's coming and start nothing, when the one before ended
   * before it was quite there (found 2026.12.30). Or it starts one too, for the library, which then
   * asks the one that doesn't have the PDF.
   */
  private suspend fun started(): PdfDocumentRemote {
    val old = line
    val new = PdfServiceConnectionImpl(old.context)
    var isIn = false
    try {
      val its = Intent(old.context, PdfDocumentServiceImpl::class.java)
      val name = "again.${starts.incrementAndGet()}"
      val main = old.context.mainExecutor
      old.context.bindIsolatedService(its, Context.BIND_AUTO_CREATE, name, main, new)
      while (new.documentBinder == null) delay(SHORT)
      val now = new.documentBinder ?: throw DeadObjectException()
      val file = History.get(TYPE, FILE, real) as ParcelFileDescriptor
      now.openPdfDocument(file, History.find(TYPE, WORD, real) as? String)
      History.set(type = TYPE, field = LINE, of = real, to = new)
      isIn = true
      left(old)
      old.onServiceConnected(null, now.asBinder()) // what still waits there goes on with this one
      return now
    } finally {
      if (!isIn) left(new)
    }
  }

  /** Lets go of a connection, so that Android starts nothing for it any more. */
  private fun left(one: PdfServiceConnection) {
    try {
      one.context.unbindService(one)
    } catch (e: IllegalArgumentException) {
      Log.i("pane", "it wasn't connected any more", e)
    }
  }

  /**
   * Gives what these are called in this one, by what they were called.
   *
   * It has no longest time: with much on the page this can take a while. But when it ends, nobody
   * says so to what waits for it.
   */
  private suspend fun called(
    by: PdfDocumentRemote,
    page: Int,
    was: List<KeyedPdfAnnotation>,
  ): Map<String, String> {
    val answer = lent { read(page) }
    while (answer.isActive) {
      if (!by.asBinder().isBinderAlive) {
        answer.cancel()
        throw DeadObjectException()
      }
      withTimeoutOrNull(SOON) { answer.join() }
    }
    val now = answer.await()
    return History.names(was = mapOf(page to was), now = mapOf(page to now))
      ?: History.found(was, now)
  }

  /**
   * Reads what's on a page now.
   *
   * The library keeps what it read there, also when it was changed since, until it's asked for
   * another page. So first it's asked for one there never is.
   */
  private suspend fun read(page: Int): List<KeyedPdfAnnotation> {
    real.getAnnotationsForPage(real.pageCount)
    return real.getAnnotationsForPage(page)
  }

  /**
   * Asks the library for something in a job of its own, which can be left.
   *
   * What waits in the library when its program ends doesn't always hear that it's cancelled.
   */
  private fun <T> lent(ask: suspend () -> T): Deferred<T> = asks.async { ask() }

  /**
   * Asks the library for something, and again when the program ends before it's done.
   *
   * Then the library asks the next one by itself, which has the PDF without what isn't in the file,
   * or waits for good. So that answer never counts. `anew` comes before the next try, with the one
   * that was left, and `then` right with the answer.
   */
  private suspend fun <T : Any> asked(
    anew: (Job) -> Unit = {},
    then: (T) -> T = { it },
    ask: suspend () -> T,
  ): T {
    repeat(TRIES) {
      wake()
      val by = its
      val answer = lent(ask)
      try {
        while (isBy(by) && answer.isActive) withTimeoutOrNull(SOON) { answer.join() }
        if (answer.isCompleted) {
          val its = answer.await()
          synchronized(told) { if (isBy(by)) return then(its) }
        }
      } catch (e: RemoteException) {
        if (!isGone()) throw e
      } finally {
        answer.cancel()
      }
      withTimeoutOrNull(LONGEST) { answer.join() }
      anew(answer)
    }
    throw IOException(ENDS)
  }

  /**
   * Gives what's on a page.
   *
   * When it can't, what asked for it is called off. The library asks by itself to show a page, and
   * any other failure there would end the app.
   */
  override suspend fun getAnnotationsForPage(pageNum: Int): List<KeyedPdfAnnotation> =
    synchronized(told) { before(pageNum) }
      ?: still.withLock { synchronized(told) { before(pageNum) } ?: given(pageNum) }

  /** Gives a page as it was before anything was taken out of it, or nothing when all is there. */
  private fun before(page: Int): List<KeyedPdfAnnotation>? = told[page]?.takeIf { page in taken }

  private suspend fun given(pageNum: Int): List<KeyedPdfAnnotation> =
    try {
      asked(then = { told(pageNum, it) }) { real.getAnnotationsForPage(pageNum) }
    } catch (e: IOException) {
      isLacking = true
      throw CancellationException("There's nothing to read page $pageNum with.", e)
    } catch (e: RemoteException) {
      isLacking = true
      throw CancellationException("Page $pageNum couldn't be read.", e)
    }

  /** Says whether a page lacks something that's on it, and forgets it: it's to be shown again. */
  fun lacked(): Boolean = isLacking.also { isLacking = false }

  /** Gives them by the names the screen knows them by, if it does. */
  private fun told(page: Int, now: List<KeyedPdfAnnotation>): List<KeyedPdfAnnotation> {
    val known = names?.get(page)
    val back = known.orEmpty().entries.associate { (old, new) -> new to old }
    // They're only numbers, by which each program counts: one it doesn't know can have another's
    val other = if (known == null) "" else OTHER
    val its = now.map { KeyedPdfAnnotation(back[it.key] ?: "$other${it.key}", it.annotation) }
    told[page] = its
    names = names?.plus(page to its.zip(now).associate { (old, new) -> old.key to new.key })
    return its
  }

  /** Gives what's out of the PDF already, by page. */
  fun taken(): Map<Int, Set<String>> = synchronized(told) { taken.toMap() }

  /** Gives what's still in the PDF of what the screen was told is on a page. */
  private fun remaining(page: Int): List<KeyedPdfAnnotation> =
    synchronized(told) {
      told[page].orEmpty().filter { it.key !in taken[page].orEmpty() }
    }

  /** Gives all that's out already as one step, from the last to the first. */
  private fun ahead(): Step? =
    synchronized(told) {
      val was = told.filterKeys { it in taken }
      val out = was.flatMap { (page, its) ->
        its
          .filter { it.key in taken[page].orEmpty() }
          .asReversed()
          .map { RemoveDraftEditOperation(it.key, page) }
      }
      if (out.isEmpty()) null else Step(EditsDraft(out), was)
    }

  /**
   * Takes some of what's erased on a page out of the PDF before the save, beside all else.
   *
   * Each is found again by what it looks like: its name is only its place among those that are
   * left. If anything goes wrong, it's as if none of it had been taken out.
   */
  suspend fun take(page: Int, erased: List<String>, most: Int): Took = still.withLock {
    turn.withLock {
      if (isGone()) throw DeadObjectException()
      var isDone = false
      try {
        if (page !in taken()) find(page)
        val there = names.orEmpty()[page].orEmpty()
        val next = (erased - taken()[page].orEmpty()).take(most).toSet()
        // From the last to the first, or the next one would have another name by then
        val out = remaining(page).map { it.key }.filter { it in next }.asReversed()
        check(out.isNotEmpty()) { "What's erased isn't there." }
        val from = SystemClock.uptimeMillis()
        real.applyEdits(EditsDraft(out.map { RemoveDraftEditOperation(there.getValue(it), page) }))
        val then = SystemClock.uptimeMillis()
        synchronized(told) { taken[page] = taken[page].orEmpty() + out }
        find(page)
        isDone = true
        Took(out = then - from, find = SystemClock.uptimeMillis() - then)
      } finally {
        if (!isDone) again()
      }
    }
  }

  /** Finds the strokes that are left on a page again, and what each is called now. */
  private suspend fun find(page: Int) {
    val left = remaining(page)
    val now = called(its ?: throw DeadObjectException(), page, left)
    check(now.size == left.size) { "Not every stroke of page $page was found again." }
    val all =
      names
        ?: synchronized(told) {
          told.mapValues { (_, its) -> its.associate { it.key to it.key } }
        }
    names = all + (page to now)
  }

  /** Has the PDF as if nothing had been taken out of it yet: something of that was undone. */
  suspend fun back() {
    turn.withLock { again() }
    wake()
  }

  /** Has it start again from the last saved file, with what isn't in there yet (begin). */
  private fun again() {
    its = null
  }

  /**
   * Puts what was written into the PDF. It never waits, so that nothing is written meanwhile.
   *
   * So it fails when the program has ended: wake first.
   */
  override suspend fun applyEdits(editsDraft: EditsDraft): List<String> {
    if (isGone() || !turn.tryLock()) throw DeadObjectException()
    try {
      return applied(editsDraft)
    } finally {
      turn.unlock()
    }
  }

  private suspend fun applied(draft: EditsDraft): List<String> {
    val pages = draft.operations.filter { it.name != null }.map { it.pageNum }.toSet()
    val was = synchronized(told) { told.filterKeys { it in pages } }
    val rest = rest(draft)
    val same = names?.let { rest.draft.by(it) } ?: rest
    try {
      val done = real.applyEdits(same.draft)
      val left = was.mapValues { (page) -> remaining(page) }
      steps += listOfNotNull(ahead(), Step(rest.draft, left))
      synchronized(told) {
        told.clear()
        taken.clear()
        names = null
      }
      return done
    } catch (e: PdfEditApplyException) {
      val at = same.places.getOrNull(e.failureIndex)?.let(rest.places::get) ?: draft.operations.size
      steps += Step(draft.splitAt(at).first, was) // it took in as much as this
      if (taken.isNotEmpty()) again()
      throw if (at == e.failureIndex) e else PdfEditApplyException(at, e.appliedEditIds, e)
    }
  }

  /** Gives it without what's out of the PDF already. */
  private fun rest(draft: EditsDraft): Same {
    val out = taken()
    val isOut = { its: DraftEditOperation ->
      its is RemoveDraftEditOperation && its.id in out[its.pageNum].orEmpty()
    }
    val rest = draft.operations.withIndex().filterNot { isOut(it.value) }
    if (draft.operations.size - rest.size != out.values.sumOf { it.size }) {
      again() // the next save has it back
      throw IOException("Something that was taken out of the PDF isn't erased any more.")
    }
    return Same(EditsDraft(rest.map { it.value }), rest.map { it.index })
  }

  @Suppress("MissingUseCall") // the save closes it
  override fun createWriteHandle(): PdfWriteHandle = Whole(real.createWriteHandle())

  private inner class Whole(private val theirs: PdfWriteHandle) : PdfWriteHandle by theirs {
    /** Writes all of it, from the start again when the program ended meanwhile. */
    override suspend fun writeTo(destination: ParcelFileDescriptor) {
      val anew: (Job) -> Unit = { left ->
        // That one could still write into this file one day: so the next try is with a new one
        if (!left.isCompleted) throw IOException(ENDS)
        Os.ftruncate(destination.fileDescriptor, 0)
        Os.lseek(destination.fileDescriptor, 0, OsConstants.SEEK_SET)
      }
      asked(anew = anew) { theirs.writeTo(destination) }
    }
  }

  /** Hears that all of it is in this file: from now on that's what the library starts with. */
  suspend fun saved(now: ParcelFileDescriptor) {
    turn.withLock {
      val old = History.get(TYPE, FILE, real) as ParcelFileDescriptor
      History.set(type = TYPE, field = FILE, of = real, to = now)
      last?.close()
      last = old
      steps.clear()
    }
  }

  /** Lets go of what it had. The library closes the rest. */
  fun release() {
    last?.close()
    last = null
  }

  companion object {
    /** How many were started, for the name of the next. */
    private val starts = AtomicInteger()
    private val TYPE = SandboxedPdfDocument::class.java
    private const val FILE = "fileDescriptor"
    private const val LINE = "connection"
    private const val WORKS = "batchPdfAnnotationsProcessor"
    private const val WORD = "password"

    /** What the name of a stroke begins with that the screen doesn't know. */
    private const val OTHER = "other."

    /** What the library keeps to itself, and this can't do without. */
    val NEEDS: List<String> = listOf(FILE, LINE, WORKS, WORD)
    private const val ENDS = "Android keeps ending what reads the PDF."

    /** How often it's tried again when that one ends too. */
    private const val TRIES = 3

    /** How often it's started in how long, in ms: after that it has to stay quiet first. */
    private const val OFTEN = 8
    private const val LATELY = 30_000L

    /** How long it has to start and to open the PDF, in ms: each time as much more. */
    private const val START = 2500L

    /** How long until it looks whether it's there, in ms. */
    private const val SHORT = 10L

    /** How long until then, in ms. */
    private const val SOON = 100L

    /** How long one that was cancelled can take to end, in ms. */
    private const val LONGEST = 1000L

    /** The name of the stroke that it changes or takes away, or nothing for a new one. */
    private val DraftEditOperation.name: String?
      get() =
        when (this) {
          is UpdateDraftEditOperation -> id
          is RemoveDraftEditOperation -> id
          else -> null
        }

    /**
     * Gives it for this PDF, or nothing when the library has changed since: then the app does
     * without, and only a save after the program ended fails.
     */
    fun of(document: PdfDocument, needs: List<String> = NEEDS): Steady? {
      val real = document as? SandboxedPdfDocument
      val lacks = needs - TYPE.declaredFields.map { it.name }.toSet()
      if (real != null && lacks.isEmpty()) return Steady(real)
      Log.e("pane", "Google's PDF library changed: $lacks")
      return null
    }

    /**
     * Gives the same, by these names. It never guesses which stroke is meant.
     *
     * One that isn't found stays as it is, and all the rest is saved (the user, 2026.12.30). So one
     * you erased is there again, and one you moved is at both places: nothing you wrote is lost.
     */
    private fun EditsDraft.by(names: Map<Int, Map<String, String>>): Same {
      val same = operations.mapIndexedNotNull { place, its ->
        its.by(names[its.pageNum]?.get(its.name))?.let { place to it }
      }
      val isOther = operations.any { it.name != null && names[it.pageNum]?.get(it.name) == null }
      if (isOther) Log.w("pane", "A stroke that was moved or erased wasn't found again.")
      return Same(EditsDraft(same.map { it.second }), same.map { it.first }, isOther)
    }

    /** Gives the same for the stroke that has this name now, or nothing when there's none. */
    private fun DraftEditOperation.by(now: String?): DraftEditOperation? =
      when (this) {
        is UpdateDraftEditOperation ->
          if (now == null) {
            InsertDraftEditOperation(annotation)
          } else {
            UpdateDraftEditOperation(now, annotation)
          }
        is RemoveDraftEditOperation -> now?.let { RemoveDraftEditOperation(it, pageNum) }
        else -> this
      }
  }
}

package study.pane.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.DeadObjectException
import android.os.ParcelFileDescriptor
import android.os.RemoteException
import android.system.Os
import android.system.OsConstants
import android.util.Log
import androidx.annotation.RequiresExtension
import androidx.pdf.EditablePdfDocument
import androidx.pdf.EditsDraft
import androidx.pdf.PdfDocumentRemote
import androidx.pdf.PdfEditApplyException
import androidx.pdf.PdfWriteHandle
import androidx.pdf.SandboxedPdfDocument
import androidx.pdf.annotation.content.DraftEditOperation
import androidx.pdf.annotation.content.KeyedPdfAnnotation
import androidx.pdf.annotation.content.RemoveDraftEditOperation
import androidx.pdf.annotation.content.UpdateDraftEditOperation
import androidx.pdf.annotation.processor.BatchPdfAnnotationsProcessor
import androidx.pdf.service.PdfDocumentServiceImpl
import androidx.pdf.service.connect.PdfServiceConnection
import androidx.pdf.service.connect.PdfServiceConnectionImpl
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger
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
  /** What the PDF was given, and what was on those pages before, by the names it goes by there. */
  private data class Step(val draft: EditsDraft, val was: Strokes)

  private val line: PdfServiceConnection
    get() = real.connection

  private val turn = Mutex()

  /** What isn't in the file yet, in order. Only whoever has the turn touches it. */
  private val steps = mutableListOf<Step>()

  /** What the screen was told is on each page, since the PDF was last changed. */
  private val told = mutableMapOf<Int, List<KeyedPdfAnnotation>>()

  /**
   * What a stroke the screen knows is called in the program that's there now, when it's another.
   */
  private var names: Map<Int, Map<String, String>>? = null

  /** What the library is asked. */
  private val asks = CoroutineScope(SupervisorJob() + Dispatchers.IO)

  /** The program that has all of it. */
  @Volatile private var its: PdfDocumentRemote? = line.documentBinder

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
        var tries = 0
        while (isGone()) {
          if (tries++ == TRIES) throw IOException(ENDS)
          try {
            // When it ends just as it's waited for, Android never says so
            withTimeoutOrNull(START * tries) { begin() }
          } catch (e: RemoteException) {
            // It ended too
            Log.w("pane", "what reads the PDF isn't there yet", e)
            delay(SOON)
          }
        }
      }
    }
  }

  /** Opens the last saved file there, always from the start: so nothing goes into it twice. */
  private suspend fun begin() {
    val now = started()
    History.set(
      type = TYPE,
      field = "batchPdfAnnotationsProcessor",
      of = real,
      to = BatchPdfAnnotationsProcessor(now),
    )
    for (step in steps) {
      val there = step.was.mapValues { (page, was) -> called(page, was) }
      real.applyEdits(step.draft.by(there))
    }
    val all = synchronized(told) { told.toMap() }.mapValues { (page, was) -> called(page, was) }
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
      now.openPdfDocument(file, History.find(TYPE, "password", real) as? String)
      History.set(type = TYPE, field = "connection", of = real, to = new)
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

  /** Gives what these are called there now, by what they were called. */
  private suspend fun called(page: Int, was: List<KeyedPdfAnnotation>): Map<String, String> {
    val now = lent { real.getAnnotationsForPage(page) }.await()
    return History.names(was = mapOf(page to was), now = mapOf(page to now))
      ?: History.found(was, now)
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

  override suspend fun getAnnotationsForPage(pageNum: Int): List<KeyedPdfAnnotation> =
    asked(then = { told(pageNum, it) }) { real.getAnnotationsForPage(pageNum) }

  /** Gives them by the names the screen knows them by, if it does. */
  private fun told(page: Int, now: List<KeyedPdfAnnotation>): List<KeyedPdfAnnotation> {
    val known = names?.get(page)
    if (known == null) {
      told[page] = now
      names = names?.plus(page to now.associate { it.key to it.key })
      return now
    }
    val back = known.entries.associate { (old, new) -> new to old }
    return now.map { KeyedPdfAnnotation(back[it.key] ?: it.key, it.annotation) }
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
    try {
      val done = real.applyEdits(names?.let { draft.by(it) } ?: draft)
      steps += Step(draft, was)
      synchronized(told) {
        told.clear()
        names = null
      }
      return done
    } catch (e: PdfEditApplyException) {
      steps += Step(draft.splitAt(e.failureIndex).first, was) // it took in as much as this
      throw e
    }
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
  suspend fun saved(file: File) {
    val now = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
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

  private companion object {
    /** How many were started, for the name of the next. */
    val starts = AtomicInteger()
    val TYPE = SandboxedPdfDocument::class.java
    const val FILE = "fileDescriptor"
    const val ENDS = "Android keeps ending what reads the PDF."

    /** How often it's tried again when that one ends too. */
    const val TRIES = 3

    /** How long it has to start and to open the PDF, in ms: each time as much more. */
    const val START = 2500L

    /** How long until it looks whether it's there, in ms. */
    const val SHORT = 10L

    /** How long until then, in ms. */
    const val SOON = 100L

    /** How long one that was cancelled can take to end, in ms. */
    const val LONGEST = 1000L

    /** The name of the stroke that it changes or takes away, or nothing for a new one. */
    val DraftEditOperation.name: String?
      get() =
        when (this) {
          is UpdateDraftEditOperation -> id
          is RemoveDraftEditOperation -> id
          else -> null
        }

    /** Gives the same, by these names. It never guesses which stroke is meant. */
    fun EditsDraft.by(names: Map<Int, Map<String, String>>): EditsDraft =
      EditsDraft(
        operations.map { its ->
          val now = {
            names[its.pageNum]?.get(its.name)
              ?: throw IOException("A stroke that was moved or erased wasn't found again.")
          }
          when (its) {
            is UpdateDraftEditOperation -> UpdateDraftEditOperation(now(), its.annotation)
            is RemoveDraftEditOperation -> RemoveDraftEditOperation(now(), its.pageNum)
            else -> its
          }
        },
      )
  }
}

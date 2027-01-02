package study.pane.app

import android.util.Log
import androidx.annotation.WorkerThread
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executor
import java.util.concurrent.FutureTask

/**
 * What was written on a wksht since its PDF was last saved, on the disk within a moment.
 *
 * Each finished stroke is added to a file of the app's own, and the disk confirms it. A save of the
 * PDF can then fail, be late, or be ended: what it doesn't have is put back when the wksht is
 * opened again (open). JournalFormat says what's in the file, and JournalFolder where it is.
 *
 * Around a save:
 * 1. The library takes what's on the pages: taken. What's written from then on isn't in that save.
 * 2. Its file is written to its end, and isn't in its place yet: saved, with its fingerprint. Only
 *    once this is on the disk may it go there. So wherever the app is ended, and also when the file
 *    gets to its place only later (Unsaved), it's known again as this wksht's own save. Any other
 *    PDF there is someone else's, and nothing is put onto it.
 * 3. It's in its place: placed. A new journal begins, with what was written since 1.
 *
 * One thread does all of it, in order, and the pen never waits for it. What the disk didn't take
 * stays in memory, and is written first the next time (again).
 *
 * A screen of a wksht can still save while the next one of it is open already, as when Android
 * makes it again. They have this one journal. What either writes goes in it, but only the one that
 * opened it last says what a save has: `by` is that screen. The other's save doesn't have what was
 * written here since.
 */
internal class Journal(
  path: String,
  private val folder: JournalFolder,
  private val disk: JournalDisk,
  private val thread: Executor,
) {
  /**
   * What an older journal has that the PDF doesn't.
   *
   * aside: where that journal is kept when something of it can't be put back, and why it can't.
   */
  data class Opened(
    val entries: List<JournalEntry>,
    val aside: File? = null,
    val why: String? = null,
  )

  /** Why the last try failed, or nothing when the disk has everything. */
  @Volatile
  var failure: Exception? = null
    private set

  /** How many entries are only in memory. */
  @Volatile
  var unwritten: Int = 0
    private set

  /** How many strokes it couldn't write down at all, since it doesn't know what they are. */
  @Volatile
  var unknown: Int = 0
    private set

  /** Whether anything was told since it was last emptied. */
  @Volatile private var isAny = false

  // ---- only the journal's own thread touches what's below

  /**
   * A stroke that's in here since the pen was lifted, though it isn't on its page yet.
   *
   * It can't get there while a save goes on, and the ink library takes half a second otherwise.
   * marks: what it was told as, or nothing when that isn't known. Each is its own, also when two
   * look the same. Only the journal's thread asks it anything.
   */
  class Early internal constructor() {
    private var marks: List<JournaledMark> = emptyList()

    internal fun tell(marks: List<JournaledMark>) {
      this.marks = marks
    }

    internal fun isKnown() = marks.isNotEmpty()

    internal fun isJust(marks: List<JournaledMark>) = marks.isSame(this.marks)

    internal fun put() = JournalEntry.Put(marks)

    internal fun again() = JournalEntry.Again(marks)

    internal fun gone() = JournalEntry.Gone(marks)
  }

  /** Those whose place on a page no save can have: each has to come after it in here. */
  private val early = mutableSetOf<Early>()

  /** An entry that's on its way to the disk. */
  private data class Waiting(val entry: JournalEntry, val bytes: ByteArray)

  private val waiting = mutableListOf<Waiting>()

  /** The wksht, and the PDF that's open. */
  private var header = JournalContent.Header(path, after = null)
  private var file = folder.file(path)

  /** How much of the file is confirmed, in bytes, or nothing when it has to be begun. */
  private var length: Long? = null

  /** The journal from before this one: it goes once this one is on the disk, or isn't needed. */
  private var old: File? = null

  /** One that has to get another name before anything is written here: from, and to. */
  private var moves: Pair<File, File>? = null

  /**
   * A save that's in its place, when the disk didn't confirm that yet: the new one waits for it.
   */
  @Volatile private var begins: (() -> Unit)? = null

  /** The screen that opened it last. */
  private var owner: Any = this

  // ---- what's told

  /**
   * Hears that something is on its page: a stroke, or all its pieces. The thread asks what it is.
   *
   * early: what it was told as before. If it's just that, there's nothing to add. Otherwise it
   * takes that one's place: it's added first, so a cut between the two leaves one too many.
   */
  fun put(early: Early? = null, marks: () -> List<JournaledMark>?) {
    isAny = true
    add {
      val its = made { marks()?.takeIf { it.isNotEmpty() } }
      if (its == null) unknown++
      if (early != null) this.early -= early
      if (its != null && early?.isJust(its) != true) {
        val isNoted = wait(JournalEntry.Put(its))
        if (isNoted && early?.isKnown() == true) wait(early.gone())
      }
    }
  }

  /** Hears that something is back on its page, as Redo does it. It may be in here still. */
  fun putAgain(marks: () -> List<JournaledMark>?) {
    isAny = true
    add {
      val its = made { marks()?.takeIf { it.isNotEmpty() } }
      if (its == null) unknown++ else wait(JournalEntry.Again(its))
    }
  }

  /**
   * Hears of a stroke as the pen is lifted, before it's on its page.
   *
   * Once it's there, put is to be told with what this gives, or dropped if it never gets there.
   */
  fun early(marks: () -> List<JournaledMark>?): Early {
    val its = Early()
    isAny = true
    add {
      its.tell(made(marks).orEmpty())
      if (its.isKnown()) {
        early += its
        wait(its.put())
      }
    }
    return its
  }

  /** Hears that there's no such stroke on a page, and won't be. */
  fun dropped(early: Early) {
    add { if (this.early.remove(early)) wait(early.gone()) }
  }

  /** Hears that a save takes the pages now. What isn't on its page yet comes after that, too. */
  fun taken(by: Any = this) {
    add {
      if (by === owner) {
        wait(JournalEntry.Taken)
        tellEarly()
      }
    }
  }

  private fun tellEarly() {
    for (one in early) wait(one.again())
  }

  private fun add(what: () -> Unit) {
    thread.execute {
      tried {
        what()
        write()
      }
    }
  }

  /**
   * Hears that the pages are as the PDF has them: all that was written since is undone again.
   *
   * No save comes of that, so nothing else would say it, and it would be there again the next time.
   */
  fun emptied(by: Any = this) {
    if (!isAny) return
    isAny = false
    thread.execute {
      if (by === owner) {
        tried {
          placed()
          waiting.clear()
          anew()
          tellEarly()
          write()
        }
      }
    }
  }

  /** Gives what it is, or nothing: one that can't be told keeps no other from the disk. */
  @Suppress("TooGenericExceptionCaught") // it reads what Google's library gave
  private fun made(marks: () -> List<JournaledMark>?): List<JournaledMark>? =
    try {
      marks()
    } catch (e: Exception) {
      Log.e("pane", "the journal can't tell what that is", e)
      null
    } catch (e: OutOfMemoryError) { // a save still has it, and the next may be smaller
      Log.e("pane", "the journal has no memory left for that", e)
      null
    }

  /**
   * Hears which file the save is that took the pages last, before it goes to its place.
   *
   * It waits until the disk has that, and fails when it can't.
   */
  @WorkerThread
  fun saved(file: PdfFingerprint, by: Any = this) {
    ask {
      if (by === owner) {
        wait(JournalEntry.Saved(file))
        write()
      }
    }
  }

  /**
   * Hears that it's in its place, and where that is: it can be beside a newer one.
   *
   * now: the PDF that's there, or nothing when notes have no file, since all in them is erased.
   * isThere waits until the disk has the PDF's name. Until then the older journal stays: it knows
   * the PDF from before, and this one.
   */
  fun placed(
    path: String,
    file: PdfFingerprint,
    now: PdfFingerprint? = file,
    by: Any = this,
    isThere: () -> Unit = {},
  ) {
    thread.execute {
      if (by === owner) {
        tried {
          begins = { begin(path = path, save = file, now = now, isThere = isThere) }
          placed()
        }
      }
    }
  }

  private fun placed() {
    begins?.invoke()
    begins = null
  }

  private fun begin(
    path: String,
    save: PdfFingerprint,
    now: PdfFingerprint?,
    isThere: () -> Unit,
  ) {
    isThere()
    val since = since(save)
    waiting.clear()
    waiting += since
    anew()
    if (path != header.path) folder.moved(this, from = header.path, to = path)
    header = JournalContent.Header(path, after = now)
    file = folder.file(path)
    write()
  }

  /** Has the next that's written begin a new one. */
  private fun anew() {
    if (length != null) old = file
    length = null
  }

  /** Says whether there's something the disk didn't take. */
  fun isBehind(): Boolean = unwritten > 0 || failure != null || begins != null

  /** Tries again what the disk didn't take. */
  fun again() {
    thread.execute {
      tried {
        write()
        placed()
      }
    }
  }

  /** Waits until all that was told is on the disk, and fails when it can't be. */
  @WorkerThread
  fun settle() {
    ask(::write)
  }

  /**
   * Gives what this PDF lacks of what was written, before anything new is. None: notes without a
   * file yet.
   *
   * What's given stays in the journal until it's in a save. So nothing is lost when the app is
   * ended again before that.
   */
  @WorkerThread
  fun open(pdf: PdfFingerprint?, by: Any = this): Opened = ask {
    owner = by
    begins = null // the one that's there now says what it has
    early.clear() // that screen gets them on its pages from here
    opened(pdf)
  }

  /** Keeps a copy of it as it is, and gives that: something in it couldn't be put back. */
  @WorkerThread
  fun keep(): File? = ask {
    val bytes = disk.read(file)
    val to = folder.aside(file)
    if (bytes != null) disk.replace(to, bytes)
    to.takeIf { bytes != null }
  }

  // ---- what the thread does

  /** Does this, and notes how it went. Nothing that goes wrong here may end the app. */
  @Suppress("TooGenericExceptionCaught") // see above
  private fun tried(work: () -> Unit) {
    try {
      work()
      failure = null
    } catch (e: Exception) {
      failed(e)
    } catch (e: OutOfMemoryError) {
      failed(IOException(e.message, e))
    } finally {
      unwritten = waiting.size
    }
  }

  private fun failed(e: Exception) {
    // It's tried each second, and a disk stays full for long: said once
    if (failure?.message != e.message) Log.e("pane", "the journal isn't written", e)
    failure = e
  }

  /** Does this on the thread, waits for it, and fails as it does. */
  private fun <T> ask(work: () -> T): T {
    val task = FutureTask {
      try {
        work().also { failure = null }
      } catch (e: IOException) {
        failure = e
        throw e
      } finally {
        unwritten = waiting.size
      }
    }
    thread.execute(task)
    try {
      return task.get()
    } catch (e: ExecutionException) {
      throw IOException(e.cause?.message, e)
    }
  }

  /** Has it written next, and says whether there was the memory for it. */
  private fun wait(entry: JournalEntry): Boolean {
    val bytes =
      try {
        JournalFormat.entry(entry)
      } catch (e: OutOfMemoryError) { // as above
        Log.e("pane", "the journal has no memory left for that", e)
        unknown++
        return false
      }
    return waiting.add(Waiting(entry, bytes))
  }

  /** Gives these bytes, and then all that waits. */
  private fun with(before: ByteArray): ByteArray {
    val all = ByteArrayOutputStream()
    all.write(before)
    for (one in waiting) all.write(one.bytes)
    return all.toByteArray()
  }

  private fun write() {
    moves?.let { (from, to) -> disk.move(from = from, to = to) }
    moves = null
    if (waiting.isNotEmpty()) length?.let(::append)
    if (waiting.isNotEmpty()) begin()
    old?.let { if (length == null || it != file) disk.delete(it) }
    old = null
  }

  private fun append(at: Long) {
    val bytes = with(ByteArray(0))
    if (disk.append(file, at, bytes)) {
      length = at + bytes.size
      waiting.clear()
      return
    }
    // Someone took it away, or a part of it. What's left is kept, and a new one begins
    if (disk.read(file) != null) disk.move(from = file, to = folder.aside(file))
    length = null
  }

  private fun begin() {
    val bytes = with(JournalFormat.header(header))
    disk.replace(file, bytes)
    length = bytes.size.toLong()
    waiting.clear()
  }

  /**
   * Gives what this save doesn't have.
   *
   * When nobody told of it before, that's everything: a stroke that's there twice is seen and
   * erased, and one that's gone isn't.
   */
  private fun since(save: PdfFingerprint): List<Waiting> {
    val all = written() + waiting
    val from = all.map { it.entry }.from(save) ?: 0
    // The next save can have taken the pages by now, and counts from there. It can be told of too
    val lacks = all.drop(from).filterNot { (it.entry as? JournalEntry.Saved)?.file == save }
    return if (lacks.all { it.entry is JournalEntry.Taken }) emptyList() else lacks
  }

  /** Gives the entries that are in the file, each with its own bytes. */
  private fun written(): List<Waiting> {
    val bytes = length?.let { disk.read(file)?.copyOf(it.toInt()) } ?: return emptyList()
    return JournalFormat.read(bytes).entries.map {
      Waiting(it.entry, bytes.copyOfRange(fromIndex = it.start, toIndex = it.end))
    }
  }

  // ---- as the wksht opens

  private fun opened(pdf: PdfFingerprint?): Opened {
    val bytes =
      try {
        now()
      } catch (e: IOException) {
        return aside(pdf, "it can't be read: ${e.message.orEmpty()}")
      }
    if (bytes == null) {
      header = JournalContent.Header(header.path, after = pdf)
      return Opened(emptyList())
    }
    val content =
      try {
        JournalFormat.read(bytes)
      } catch (e: UnreadableJournalException) {
        return aside(pdf, e.message.orEmpty())
      }
    if (content.header.path != header.path) return aside(pdf, "it's of another wksht")
    val entries = content.since(pdf) ?: return aside(pdf, "the PDF is another one now")
    val lacks =
      when {
        content.isDamaged -> "a part of it is damaged"
        entries.any { it is JournalEntry.Unknown } -> "a newer version of the app wrote it"
        else -> null
      }
    val kept = lacks?.let { folder.aside(file) }
    if (lacks != null && kept != null) {
      try {
        disk.replace(kept, bytes)
      } catch (e: IOException) {
        Log.w("pane", "there's no room for a copy of it", e)
        return aside(pdf, lacks) // another name needs none
      }
    }
    header = JournalContent.Header(header.path, after = pdf)
    val its = entries.filter { it !is JournalEntry.Taken && it !is JournalEntry.Saved }
    if (its.isEmpty()) {
      waiting.clear()
      old = file
      length = null
      write()
    } else if (waiting.isEmpty()) {
      length = content.good.toLong()
    }
    return Opened(entries = its, aside = kept, why = lacks)
  }

  /**
   * Gives what the journal is right now, or nothing when there is none.
   *
   * Another screen of this wksht may have left something that the disk doesn't take. That counts
   * too, and goes on waiting.
   */
  private fun now(): ByteArray? {
    if (waiting.isEmpty()) return disk.read(file)
    try {
      write()
      return disk.read(file)
    } catch (e: IOException) {
      Log.w("pane", "some of the journal is only in memory", e)
    }
    val before = length?.let { disk.read(file)?.copyOf(it.toInt()) }
    return with(before ?: JournalFormat.header(header))
  }

  /**
   * Keeps an older journal under another name, whole. This one begins anew, and only after that.
   */
  private fun aside(pdf: PdfFingerprint?, why: String): Opened {
    if (waiting.isNotEmpty()) throw IOException("the disk doesn't take the older journal: $why")
    val to = folder.aside(file)
    header = JournalContent.Header(header.path, after = pdf)
    length = null
    moves = file to to
    write()
    return Opened(entries = emptyList(), aside = to, why = why)
  }
}

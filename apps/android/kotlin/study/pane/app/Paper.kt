package study.pane.app

import android.content.Context
import android.util.Log
import androidx.annotation.WorkerThread
import java.io.File
import java.io.IOException

/**
 * The file of the wksht that's open, and how a save gets into its place.
 *
 * It's written beside it first, checked, and then moved over it whole. Nothing of the screen is in
 * here, so tests/integration/syncing/ tries it with three devices at once.
 *
 * The journal hears of each save twice: before it goes to its place, and once it's there, wherever
 * that is and whoever puts it there. So each file that can come there is known by then.
 */
internal class Paper(
  private val context: Context,
  file: File,
  path: String?,
  isFresh: Boolean,
  private val count: Count,
) {
  /** Counts a file's pages, and fails when it isn't whole. */
  fun interface Count {
    /** Counts them. */
    fun of(file: File): Int
  }

  /** Where it is now. */
  @Volatile
  var file: File = file
    private set

  /** Its place in the synced folder, or nothing for the pen test's copy. */
  @Volatile
  var path: String? = path
    private set

  /** Whether there is no file of it yet: then it's empty pages outside the synced folder. */
  @Volatile
  var isFresh: Boolean = isFresh
    private set

  /** How many pages it has. */
  val pages: Int

  /** A copy of the wksht from when nothing was written on it, if it was so when it was opened. */
  private var blank: File? = null

  /** The last save, when it couldn't get into its place. */
  @Volatile private var unsaved: Unsaved.One? = null

  /** Which file that is, and which one the save is that's on its way, as the journal knows them. */
  private var held: PdfFingerprint? = null
  private var going: PdfFingerprint? = null

  /** Whether you left without what couldn't be saved. */
  private var isLeft = false

  /** What was written since the file was, on the disk. A copy has none: it goes nowhere. */
  @Volatile
  var journal: Journal? = null
    private set

  // The file as last read or written here, to see a change from outside
  private var size = file.length()
  private var changed = file.lastModified()

  init {
    pages = count.of(file)
  }

  /**
   * Gives where a save is written first: on the same disk, but not in a synced folder.
   *
   * That's where it's found again when the app is ended before it's in its place (Unsaved).
   */
  fun beside(copy: Boolean): File {
    val path = path
    if (!copy && path != null) {
      Unsaved.begin(context = context, path = path, over = over(), pages = pages, old = unsaved)
        ?.let {
          return it
        }
    }
    val folder = if (copy) file.parentFile else File(Store.root(context), "study.pane")
    return File(folder, "${file.name}.tmp")
  }

  /**
   * Takes up its journal, and gives what the file lacks of what was written.
   *
   * Before anything can be written, and after it's sure that no older save takes its place anymore.
   */
  @WorkerThread
  fun takesUp(folder: JournalFolder): Journal.Opened {
    val path = path ?: return Journal.Opened(emptyList())
    val now = if (isFresh) null else PdfFingerprint.of(file)
    val its = folder.journal(path)
    journal = its
    return its.open(now, by = this)
  }

  /** Tries again what the journal couldn't write, if there's anything. */
  fun again() {
    journal?.run { if (isBehind()) again() }
  }

  /** Hears that what's on the pages is what's in the file: whatever was written since is undone. */
  fun emptied() {
    journal?.emptied(by = this)
  }

  /** Gives the size and time of the file that a save goes over. Both are 0 when there is none. */
  private fun over() = if (isFresh) 0L to 0L else size to changed

  /**
   * Moves a finished save over the wksht, once it's sure to be whole.
   *
   * If the wksht changed from outside meanwhile (a sync), that one stays, and this one goes beside
   * it. It gives its name then, and nothing when the wksht itself was saved.
   *
   * One that can't get there is kept (Unsaved), and it fails all the same: it isn't saved yet.
   *
   * `isIn` hears where it is, before anything else can come there.
   */
  fun keep(part: File, isIn: (File) -> Unit = {}): String? {
    val whole = named(part)
    try {
      if (count.of(whole) != pages) {
        throw IOException("the saved copy has the wrong number of pages")
      }
      var isPlaced = false
      try {
        // Until it's in its place it's in Unsaved, by a name that the disk has too. Without one
        // there, its place is waited for
        if (whole != part) whole.parentFile?.let(Store::settleNames)
        val other =
          placed(whole) { place ->
            isPlaced = true
            isIn(place)
          }
        if (whole == part) file.parentFile?.let(Store::settleNames)
        return other
      } finally {
        if (!isPlaced) synchronized(Store.lock) { hold(whole) }
      }
    } finally {
      Unsaved.end(whole)
    }
  }

  /**
   * Gives a save the name it's found by when the app is ended.
   *
   * The journal knows it before that, or it could get to its place as one that nobody knows, and
   * would look like another device's. So when the journal can't take that, this save goes nowhere:
   * what was written is still in the journal, and on the pages.
   */
  private fun named(part: File): File {
    var isNamed = false
    try {
      going = told(part)
      return Unsaved.written(part).also { isNamed = true }
    } finally {
      if (!isNamed) Unsaved.end(part)
    }
  }

  /** Tells the journal of a file that's about to go to its place, and waits until it has that. */
  private fun told(file: File): PdfFingerprint? {
    val its = journal ?: return null
    val print = PdfFingerprint.of(file)
    its.saved(print, by = this)
    return print
  }

  /**
   * Puts it there. If all of it is erased, the empty one it was is copied before the lock is held,
   * since the disk is waited for. When that isn't the right one anymore by then, it's done again.
   *
   * `isIn` is told with the lock still held, as keep says.
   */
  private fun placed(part: File, isIn: (File) -> Unit): String? {
    var tries = TRIES
    while (true) {
      val empty = empty(part)
      try {
        synchronized(Store.lock) {
          val isRight = !isAsIs() || source(part) == empty.from
          if (isRight || --tries == 0) return place(part, empty).also { isIn(file) }
        }
      } finally {
        empty.copy.delete()
      }
    }
  }

  /** Says whether nothing changed the wksht from outside. */
  private fun isAsIs() = !isFresh && file.lastModified() == changed && file.length() == size

  private fun place(part: File, empty: Empty): String? =
    when {
      isFresh -> begin(part)
      isAsIs() -> {
        erased(part, empty)
        into(file, part)
      }
      else -> into(Store.beside(file), part)
    }

  /** Keeps a save that couldn't get into its place, in place of the one before it. */
  private fun hold(part: File) {
    val path = path
    if (path == null || isLeft || !part.isFile) return
    val old = unsaved
    try {
      if (old != null) {
        Store.put(from = part, to = old.file)
      } else {
        unsaved =
          Unsaved.keep(context = context, part = part, paper = this, path = path, over = over())
      }
      held = going
    } catch (e: IOException) {
      Log.w("pane", "what couldn't be saved couldn't be kept either", e)
    }
  }

  /** Says whether what couldn't be saved is kept. */
  fun isHeld(): Boolean = unsaved != null

  /** Lets go of what couldn't be saved, by your own choice. From now on nothing of it is kept. */
  fun leave() {
    synchronized(Store.lock) {
      isLeft = true
      drop()
    }
  }

  private fun drop() {
    unsaved?.let(Unsaved::forget)
    unsaved = null
  }

  /** The empty one that takes a save's place, if one does, and a copy of it that's on the disk. */
  private data class Empty(val from: File?, val copy: File, val print: PdfFingerprint? = null)

  /** Gives the empty one it was, if all you wrote in this save is erased again. */
  private fun source(part: File): File? {
    if (isFresh || Store.written(part)) return null
    return (blank ?: file).takeIf { it.isFile && !Store.written(it) }
  }

  private fun empty(part: File): Empty {
    // Not right over it: a copy that fails halfway would leave neither
    val its = Empty(from = source(part), copy = File("${part.path}.tmp"))
    if (its.from == null) return its
    var isWhole = false
    try {
      its.from.copyTo(its.copy, overwrite = true)
      Store.settle(its.copy)
      return its.copy(print = told(its.copy)).also { isWhole = true }
    } finally {
      if (!isWhole) its.copy.delete()
    }
  }

  /**
   * Sees whether all you wrote is erased again.
   *
   * Then the wksht is what it was, to the letter, and not one that only looks the same.
   */
  private fun erased(part: File, empty: Empty) {
    if (Store.written(part) && blank == null && !Store.written(file)) {
      blank = file.copyTo(File.createTempFile("blank", ".pdf", context.cacheDir), overwrite = true)
    }
    val from = source(part) ?: return
    val its = if (empty.from == from) empty else empty(part)
    Store.put(from = its.copy, to = part)
    going = its.print
  }

  /**
   * Gives it its place, with its first save.
   *
   * Only once it's there does that count. Until then it's as new as it was, so after one that fails
   * the next save begins here again, and what you wrote never goes into a file that's thrown away.
   */
  private fun begin(part: File): String? {
    if (!Store.written(part)) {
      part.delete()
      drop()
      going?.let {
        journal?.placed(path = path.orEmpty(), file = it, now = null, by = this)
      }
      return null
    }
    val place = File(Store.root(context), path.orEmpty())
    val to = if (place.exists()) Store.beside(place) else place
    to.makeFolder()
    return into(to, part)
  }

  /**
   * Moves it there, and goes on in that one.
   *
   * When an older one is kept, it takes that one's place first. So wherever the app is ended, there
   * never is an older one that would come after this.
   */
  private fun into(to: File, part: File): String? {
    val isSame = to.name == file.name
    val old = unsaved
    if (old != null) {
      Store.put(from = part, to = old.file)
      held = going
    }
    Store.put(from = old?.file ?: part, to = to)
    drop()
    goesOn(to, going)
    return if (isSame) null else to.name
  }

  /** Goes on in the file that it's in now: the one that was held, unless it's said which. */
  fun goesOn(to: File, print: PdfFingerprint? = held) {
    if (isFresh) {
      blank = file
      isFresh = false
    }
    if (to.name != file.name) path = path?.let { "${it.substringBeforeLast('/')}/${to.name}" }
    unsaved = null
    file = to
    size = to.length()
    changed = to.lastModified()
    if (print == null) return
    journal?.placed(path.orEmpty(), print, by = this) {
      to.parentFile?.let(Store::settleNames)
    }
  }

  /** Lets go of it. */
  fun close() {
    blank?.delete()
  }

  private companion object {
    /** How often the empty one is copied again when the wksht changed meanwhile. */
    const val TRIES = 3
  }
}

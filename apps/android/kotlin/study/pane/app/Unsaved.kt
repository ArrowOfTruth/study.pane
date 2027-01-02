package study.pane.app

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.util.Log
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

/**
 * What you wrote whose save isn't in its place, or couldn't get there.
 *
 * It stays here, whole, until it can: Android may end the app before you're back. That's tried when
 * that wksht is opened again and with each sync, and until then it counts as waiting (Asks). It
 * never goes over something newer, but beside it. It's outside the synced folder, and outside the
 * cache, which Android can clear.
 *
 * Each save is written here from the start, so that none is lost when the app is ended before it's
 * in its place. A file's name has all there is to know about it, and how far it got:
 * - "<when>.<size>.<time>.<path>.<pages>.tmp" is still being written. When the app is ended it may
 *   be cut off, so that one goes.
 * - "<when>.<size>.<time>.<path>.<pages>" is written to its end. It's taken up once it has that
 *   many pages.
 * - "<when>.<size>.<time>.<path>" was checked, and couldn't get into its place.
 *
 * So each step is a single one: wherever the app is ended, one is here whole, or it isn't. All that
 * changes something here holds Store.lock, but for a save that's under way (writing).
 */
internal object Unsaved {
  private const val ASIDE = "aside"
  private const val TMP = ".tmp"
  private val NAME = Regex("""(\d+)\.(\d+)\.(\d+)\.(.+\.pdf)(?:\.(\d+))?""")

  /** The longest name a file can have. */
  private const val LONGEST = 255

  /** The saves that are under way. Nothing else touches them. After the app was ended: none. */
  private val writing = ConcurrentHashMap.newKeySet<File>()

  /** The open wkshts they're from. After the app was ended there are none. */
  private val papers = mutableMapOf<File, Paper>()

  /**
   * One of them, and its place in the synced folder.
   *
   * With the size and the time of the file there that it goes over. Both are 0 when there was none.
   * pages: how many it has to have. There's none once it was checked.
   */
  class One(
    val file: File,
    val path: String,
    private val size: Long,
    private val time: Long,
    val pages: Int? = null,
  ) {
    /** Whether there was no file of it yet. */
    val isFirst: Boolean = size == 0L && time == 0L

    /** Says whether that's what is there still. */
    fun goesOver(place: File): Boolean = place.length() == size && place.lastModified() == time
  }

  private fun dir(context: Context) = File(context.filesDir, "unsaved")

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("unsaved", Context.MODE_PRIVATE)

  /** Gives all of them, oldest first, but for those under way. */
  private fun all(context: Context): List<One> =
    dir(context)
      .listFiles()
      .orEmpty()
      .asSequence()
      .filter { it !in writing }
      .sortedBy(File::getName)
      .mapNotNull(::one)
      .toList()

  private fun one(file: File): One? {
    val (_, size, time, path, pages) = NAME.matchEntire(file.name)?.destructured ?: return null
    return One(
      file = file,
      path = Uri.decode(path),
      size = size.toLong(),
      time = time.toLong(),
      pages = pages.toIntOrNull(),
    )
  }

  /** Gives the places they belong to. */
  fun paths(context: Context): Set<String> = all(context).mapTo(sortedSetOf(), One::path)

  /**
   * Gives where a save is written, or nothing when it can't be here: its name would be too long.
   *
   * The size and time are of the file it's to go over. old: the one of the same screen that's kept,
   * whose place it takes.
   */
  fun begin(context: Context, path: String, over: Pair<Long, Long>, pages: Int, old: One?): File? {
    val (size, time) = over
    val folder = dir(context)
    folder.mkdirs()
    val whole =
      if (old != null) {
        File("${old.file.path}.$pages").also(writing::add)
      } else {
        generateSequence(System.currentTimeMillis()) { it + 1 }
          .map { File(folder, "$it.$size.$time.${Uri.encode(path)}.$pages") }
          .first { !it.exists() && writing.add(it) }
      }
    if (folder.isDirectory && whole.name.length + TMP.length <= LONGEST) {
      return File(whole.path + TMP)
    }
    writing.remove(whole)
    return null
  }

  /**
   * Hears that it's written to its end, and gives it.
   *
   * From now on it's never lost when the app is ended, and once the disk has its name too
   * (Store.settleNames), not when the tablet crashes either.
   */
  fun written(part: File): File {
    val whole = File(part.path.removeSuffix(TMP))
    if (whole !in writing) return part
    Store.put(from = part, to = whole)
    return whole
  }

  /**
   * Hears that a save is in its place, or kept, or that it's no good, written to its end or not.
   */
  fun end(save: File) {
    val whole = File(save.path.removeSuffix(TMP))
    if (whole !in writing) return
    whole.delete()
    writing.remove(whole)
  }

  /** Keeps this save of a wksht. The size and time are of the file it was to go over. */
  fun keep(context: Context, part: File, paper: Paper, path: String, over: Pair<Long, Long>): One {
    val (size, time) = over
    val folder = dir(context)
    folder.mkdirs()
    val to =
      generateSequence(System.currentTimeMillis()) { it + 1 }
        .map { File(folder, "$it.$size.$time.${Uri.encode(path)}") }
        .first { !it.exists() }
    Store.put(from = part, to = to)
    papers[to] = paper
    return One(file = to, path = path, size = size, time = time)
  }

  /** Hears that one is in its place now, or that you let go of it. */
  fun forget(one: One) {
    papers.remove(one.file)
    one.file.delete()
  }

  /**
   * Puts them in their places, or only those of one wksht, and gives those places.
   *
   * One that can't be stays. The wksht that's open is left alone, unless it's from that very
   * screen: then it goes on in that file.
   */
  fun settle(
    context: Context,
    path: String? = null,
    failed: (IOException) -> Unit = { Log.w("pane", "still not saved", it) },
  ): Set<String> {
    val places = sortedSetOf<String>()
    synchronized(Store.lock) {
      val root = Store.root(context) ?: return places
      cutOff(context).forEach(File::delete)
      val its = all(context).filter { path == null || path == it.path }
      for (one in its.filter { it.pages != null }) {
        try {
          check(one)
        } catch (e: IOException) {
          failed(e)
        }
      }
      for (one in all(context).filter { it.pages == null }) {
        val isOpen = one.path == WkshtActivity.open() && papers[one.file] !== WkshtActivity.paper()
        if (isOpen || path != null && path != one.path) continue
        try {
          places += put(context, root, one)
        } catch (e: IOException) {
          failed(e)
        }
      }
    }
    return places
  }

  /** Gives what was still being written as the app was ended. */
  private fun cutOff(context: Context): List<File> =
    dir(context).listFiles().orEmpty().filter {
      it.name.endsWith(TMP) && File(it.path.removeSuffix(TMP)) !in writing
    }

  /**
   * Checks one that was written to its end as the app was ended, as every save is.
   *
   * Then it takes the place of the one before it from that screen. Without all its pages it goes,
   * and so do new notes with nothing written on them. One that can't be read stays.
   */
  private fun check(one: One) {
    val isWhole = WkshtActivity.count(one.file) == one.pages
    if (isWhole && (!one.isFirst || Store.written(one.file))) {
      Store.put(from = one.file, to = File(one.file.path.substringBeforeLast('.')))
    } else {
      one.file.delete()
    }
  }

  /** Puts one in its place, or beside what's there now, and gives where it is. */
  private fun put(context: Context, root: File, one: One): String {
    val place = File(root, one.path)
    val to = if (one.goesOver(place)) place else Store.beside(place)
    val at = to.relativeTo(root).invariantSeparatorsPath
    to.makeFolder()
    // Both before it's there: the app can be ended right after
    if (to != place) aside(context, at, on = true)
    Asks.waits(context, at, on = true)
    try {
      Store.put(from = one.file, to = to)
    } catch (e: IOException) {
      if (to != place) {
        aside(context, at, on = false)
        Asks.waits(context, at, on = false)
      }
      throw e
    }
    papers.remove(one.file)?.goesOn(to)
    return at
  }

  private fun asides(context: Context): Set<String> =
    saved(context).getStringSet(ASIDE, null).orEmpty().toSortedSet()

  @Synchronized
  private fun aside(context: Context, path: String, on: Boolean) {
    val all = asides(context)
    asides(context, if (on) all + path else all - path)
  }

  private fun asides(context: Context, all: Set<String>) {
    saved(context).edit(commit = true) {
      putStringSet(ASIDE, all)
    }
  }

  /** Gives the places of those that went beside a newer one, to be said once. */
  @Synchronized
  fun aside(context: Context): Set<String> {
    val all = asides(context)
    // One that's just being put there is said the next time
    val now = all.filterTo(sortedSetOf()) { Store.file(context, it) != null }
    if (now.isNotEmpty()) asides(context, all - now)
    return now
  }
}

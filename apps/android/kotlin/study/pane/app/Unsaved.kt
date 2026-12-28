package study.pane.app

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.util.Log
import androidx.core.content.edit
import java.io.File
import java.io.IOException

/**
 * What you wrote whose save couldn't get into its place.
 *
 * It stays here, whole, until it can: Android may end the app before you're back. That's tried when
 * that wksht is opened again and with each sync, and until then it counts as waiting (Asks). It
 * never goes over something newer, but beside it. It's outside the synced folder, and outside the
 * cache, which Android can clear.
 *
 * A file's name has all there is to know about it. So keeping one is a single step: wherever the
 * app is ended, it's here whole, or it isn't. All that changes something here holds Store.lock.
 */
internal object Unsaved {
  private const val ASIDE = "aside"
  private val NAME = Regex("""(\d+)\.(\d+)\.(\d+)\.(.+)""")

  /** The open wkshts they're from. After the app was ended there are none. */
  private val papers = mutableMapOf<File, Paper>()

  /**
   * One of them, and its place in the synced folder.
   *
   * With the size and the time of the file there that it goes over. Both are 0 when there was none.
   */
  class One(val file: File, val path: String, private val size: Long, private val time: Long) {
    /** Says whether that's what is there still. */
    fun goesOver(place: File): Boolean = place.length() == size && place.lastModified() == time
  }

  private fun dir(context: Context) = File(context.filesDir, "unsaved")

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("unsaved", Context.MODE_PRIVATE)

  /** Gives all of them, oldest first. */
  private fun all(context: Context): List<One> =
    dir(context)
      .listFiles()
      .orEmpty()
      .asSequence()
      .sortedBy(File::getName)
      .mapNotNull(::one)
      .toList()

  private fun one(file: File): One? {
    val (_, size, time, path) = NAME.matchEntire(file.name)?.destructured ?: return null
    return One(file = file, path = Uri.decode(path), size = size.toLong(), time = time.toLong())
  }

  /** Gives the places they belong to. */
  fun paths(context: Context): Set<String> = all(context).mapTo(sortedSetOf(), One::path)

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
      for (one in all(context)) {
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

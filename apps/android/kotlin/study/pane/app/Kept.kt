package study.pane.app

import android.content.Context
import android.net.Uri
import java.io.File
import java.io.IOException
import java.text.DateFormat
import java.util.Date
import kotlin.math.max

/**
 * Wkshts with writing on them that gave way to another version, whichever way that came about.
 *
 * You chose the other one, or a newer one came from OneDrive, or it's gone there. Each stays here
 * for 30 days, and Settings can put it back. They're outside the synced folder, so they never go to
 * OneDrive.
 */
internal object Kept {
  /** How long one stays. */
  const val DAYS: Int = 30
  private const val DAY = 86_400_000L
  private val NAME = Regex("""(\d+)\.([ot])\.(.+)""")

  /** Held while one is put there, or old ones go. */
  private val writing = Any()

  /** What each one is called by now that was kept again. A list on the screen has its old name. */
  private val renamed = mutableMapOf<String, String>()

  /** One of them, and when it was kept. Theirs: it was OneDrive's, and not this device's. */
  data class One(val file: File, val path: String, val since: Long, val isTheirs: Boolean) {
    /** Gives its name. */
    val name: String
      get() = path.substringAfterLast('/')

    /** Gives its place for Store.file, so the reader can open it. */
    val place: String
      get() = "kept/${file.name}"

    /** Gives when it was kept, in words. */
    val time: String
      get() = time(since)
  }

  /** Gives a time in words. */
  fun time(at: Long): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(at))

  /** Gives the folder they're in. */
  fun dir(context: Context): File = File(context.filesDir, "kept")

  /**
   * Keeps a copy. It fails when it can't, and then the wksht mustn't be replaced.
   *
   * The very same one is kept once, and its 30 days begin anew. One kept later always has a later
   * time than all the others, also within the same moment, or when the clock was set back. It gives
   * where it's kept.
   */
  fun put(context: Context, path: String, from: File, theirs: Boolean): File {
    synchronized(writing) {
      val hash = Hash.of(from)
      val all = all(context)
      val old = all.find {
        it.path == path && it.file.length() == from.length() && Hash.of(it.file) == hash
      }
      val folder = dir(context)
      folder.mkdirs()
      val newest = all.firstOrNull()?.since ?: 0
      val since = max(System.currentTimeMillis(), newest + 1)
      val to = File(folder, "$since.${if (theirs) "o" else "t"}.${Uri.encode(path)}")
      if (old != null) {
        Store.put(old.file, to)
        renamed -= to.name // it's the last name now, also when it was one before
        renamed[old.file.name] = to.name
        return to
      }
      val part = File(folder, "new.tmp")
      from.copyTo(part, overwrite = true)
      if (Hash.of(part) != hash) throw IOException("a copy of what you wrote couldn't be kept")
      Store.put(part, to)
      renamed -= to.name
      return to
    }
  }

  /** Gives all of them, newest first. */
  fun all(context: Context): List<One> =
    dir(context)
      .list()
      .orEmpty()
      .asSequence()
      .mapNotNull { one(context, it) }
      .sortedByDescending { it.since }
      .toList()

  private fun one(context: Context, name: String): One? {
    val (since, side, path) = NAME.matchEntire(name)?.destructured ?: return null
    return One(
      file = File(dir(context), name),
      path = Uri.decode(path),
      since = since.toLong(),
      isTheirs = side == "o",
    )
  }

  /** Finds one by its file's name, or by one it had before it was kept again. */
  fun find(context: Context, name: String): One? =
    synchronized(writing) {
      val now = generateSequence(name) { renamed[it] }.last()
      all(context).find { it.file.name == now }
    }

  /**
   * Puts one back in its place, and so in OneDrive with the next sync.
   *
   * What's there now is kept in turn, if there's writing on it. When that's the very same one,
   * nothing has to change, and it stays kept. It says no when that wksht is open.
   */
  fun back(context: Context, one: One): Boolean {
    synchronized(Store.lock) { // so a sync isn't just putting a newer one in its place
      if (one.path == WkshtActivity.open()) return false
      val to = File(Store.here(context), one.path)
      val isWritten = to.isFile && Store.written(to)
      val turn =
        if (isWritten) put(context = context, path = one.path, from = to, theirs = false) else null
      val file = find(context, one.file.name)?.file ?: one.file
      if (file == turn) return true
      to.makeFolder()
      Store.put(file, to)
      to.setLastModified(System.currentTimeMillis())
    }
    Sync.changed(context, one.path)
    return true
  }

  /** Lets go of the ones that are over 30 days old. */
  fun tidy(context: Context) {
    synchronized(writing) {
      val oldest = System.currentTimeMillis() - DAYS * DAY
      for (one in all(context)) {
        if (one.since < oldest) one.file.delete()
      }
    }
  }
}

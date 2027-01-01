package study.pane.app

import android.content.Context
import android.net.Uri
import androidx.annotation.WorkerThread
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
  private const val HOUR = 3_600_000L

  /** How often a copy is made again when the wksht was saved meanwhile. */
  private const val TRIES = 3
  private val NAME = Regex("""(\d+)\.([ot])\.(.+)""")

  /** Held while one is put there, or old ones go. */
  private val writing = Any()

  /** What each one is called by now that was kept again. A list on the screen has its old name. */
  private val renamed = mutableMapOf<String, String>()

  /** What was put back since the app began, by the name it was kept under. */
  private val returned = mutableSetOf<String>()

  /** A copy that's on the disk already, and its check value. */
  data class Copy(val file: File, val hash: String)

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
   * Copies a wksht ahead, to keep it once it's replaced (put), and does this with it.
   *
   * With a lock held there's no time for that: the disk is waited for. Without a wksht there's no
   * copy. It goes afterwards if it wasn't used.
   */
  @WorkerThread
  fun <T> ahead(context: Context, from: File?, then: (Copy?) -> T): T {
    if (from == null) return then(null)
    val folder = dir(context)
    folder.mkdirs()
    val part = File.createTempFile("new", ".tmp", folder)
    try {
      from.copyTo(part, overwrite = true)
      Store.settle(part)
      return then(Copy(file = part, hash = Hash.of(part)))
    } finally {
      part.delete()
    }
  }

  /**
   * Keeps a copy. It fails when it can't, and then the wksht mustn't be replaced.
   *
   * copy: one that was made ahead. It counts only if that's still what the wksht has. If you wrote
   * on it since, a new one is made right here, however long that takes: what's kept never lacks the
   * last strokes.
   *
   * The very same one is kept once, and its 30 days begin anew. One kept later always has a later
   * time than all the others, also within the same moment, or when the clock was set back. It gives
   * where it's kept.
   */
  fun put(
    context: Context,
    path: String,
    from: File,
    theirs: Boolean,
    copy: Copy? = null,
  ): File {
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
      if (copy?.hash == hash) {
        Store.put(copy.file, to)
      } else {
        ahead(context, from) { new ->
          if (new?.hash != hash) throw IOException("a copy of what you wrote couldn't be kept")
          Store.put(new.file, to)
        }
      }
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
   * nothing has to change, and it stays kept. It says no when that wksht is open. Wherever the app
   * is ended, one of the two is in its place, whole. Never on the main thread.
   */
  @WorkerThread
  fun back(context: Context, one: One): Boolean {
    val to = File(Store.here(context), one.path)
    var tries = TRIES
    var isBack: Boolean? = null
    while (isBack == null) {
      isBack =
        ahead(context, to.takeIf(::isWritten)) { copy ->
          synchronized(Store.lock) { // so a sync isn't just putting a newer one in its place
            // or it was written on right then: once more, and in the end with the lock held
            val isOf = !isWritten(to) || copy?.hash == Hash.of(to)
            if (isOf || --tries == 0) {
              back(context = context, one = one, to = to, copy = copy)
            } else {
              null
            }
          }
        }
    }
    if (isBack) {
      Sync.changed(context, one.path)
      to.parentFile?.let(Store::settleNames) // or it's back only until the tablet crashes
    }
    return isBack
  }

  private fun isWritten(file: File) = file.isFile && Store.written(file)

  private fun back(context: Context, one: One, to: File, copy: Copy?): Boolean {
    if (one.path == WkshtActivity.open()) return false
    val file = find(context, one.file.name)?.file ?: one.file
    if (!file.isFile && one.file.name in returned) return true // pressed twice
    val turn =
      if (isWritten(to)) {
        put(context = context, path = one.path, from = to, theirs = false, copy = copy)
      } else {
        null
      }
    // it has another name now if it's the very same one
    val its = find(context, one.file.name)?.file ?: file
    if (its == turn) return true
    to.makeFolder()
    Store.put(its, to)
    returned += one.file.name
    to.setLastModified(System.currentTimeMillis())
    return true
  }

  /** Lets go of the ones that are over 30 days old, and of copies the app was ended in. */
  fun tidy(context: Context) {
    synchronized(writing) {
      val oldest = System.currentTimeMillis() - DAYS * DAY
      for (one in all(context)) {
        if (one.since < oldest) one.file.delete()
      }
      val now = System.currentTimeMillis()
      dir(context)
        .listFiles { file -> file.name.startsWith("new") && file.name.endsWith(".tmp") }
        .orEmpty()
        .filter { now - it.lastModified() > HOUR }
        .forEach(File::delete)
    }
  }
}

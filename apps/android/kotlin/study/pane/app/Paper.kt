package study.pane.app

import android.content.Context
import java.io.File
import java.io.IOException

/**
 * The file of the wksht that's open, and how a save gets into its place.
 *
 * It's written beside it first, checked, and then moved over it whole. Nothing of the screen is in
 * here, so tests/integration/syncing/ tries it with three devices at once.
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
  var file: File = file
    private set

  /** Its place in the synced folder, or nothing for the pen test's copy. */
  @Volatile
  var path: String? = path
    private set

  /** Whether there is no file of it yet: then it's empty pages outside the synced folder. */
  var isFresh: Boolean = isFresh
    private set

  /** How many pages it has. */
  val pages: Int

  /** A copy of the wksht from when nothing was written on it, if it was so when it was opened. */
  private var blank: File? = null

  // The file as last read or written here, to see a change from outside
  private var size = file.length()
  private var changed = file.lastModified()

  init {
    pages = count.of(file)
  }

  /** Gives where a save is written first: on the same disk, but not in a synced folder. */
  fun beside(copy: Boolean): File {
    val folder = if (copy) file.parentFile else File(Store.root(context), "study.pane")
    return File(folder, "${file.name}.tmp")
  }

  /**
   * Moves a finished save over the wksht, once it's sure to be whole.
   *
   * If the wksht changed from outside meanwhile (a sync), that one stays, and this one goes beside
   * it. It gives its name then, and nothing when the wksht itself was saved.
   */
  fun keep(part: File): String? {
    if (count.of(part) != pages) throw IOException("the saved copy has the wrong number of pages")
    return synchronized(Store.lock) {
      when {
        isFresh -> begin(part)
        file.lastModified() == changed && file.length() == size -> {
          erased(part)
          into(file, part)
        }
        else -> into(Store.beside(file), part)
      }
    }
  }

  /**
   * Sees whether all you wrote is erased again.
   *
   * Then the wksht is what it was, to the letter, and not one that only looks the same.
   */
  private fun erased(part: File) {
    val isWritten = Store.written(part)
    if (isWritten && blank == null && !Store.written(file)) {
      blank = file.copyTo(File.createTempFile("blank", ".pdf", context.cacheDir), overwrite = true)
    }
    val was = blank ?: file
    if (!isWritten && was.isFile && !Store.written(was)) was.copyTo(part, overwrite = true)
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
      return null
    }
    val place = File(Store.root(context), path.orEmpty())
    val to = if (place.exists()) Store.beside(place) else place
    to.makeFolder()
    val empty = file
    val name = into(to, part)
    blank = empty
    isFresh = false
    return name
  }

  /** Goes on in that one. */
  private fun into(to: File, part: File): String? {
    val isSame = to.name == file.name
    Store.put(part, to)
    if (!isSame) path = path?.let { "${it.substringBeforeLast('/')}/${to.name}" }
    file = to
    size = to.length()
    changed = to.lastModified()
    return if (isSame) null else to.name
  }

  /** Lets go of it. */
  fun close() {
    blank?.delete()
  }
}

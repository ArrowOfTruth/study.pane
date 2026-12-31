package study.pane.app

import android.os.Looper
import java.io.File

/** Stands in for the wksht screen: only which wksht is open, and whether the pen is at work. */
@Suppress("UtilityClassWithPublicConstructor") // the real one is a screen
internal class WkshtActivity {
  companion object {
    /** The file of the open one. */
    @Volatile var paper: Paper? = null

    /** Whether you're still at it: from the first stroke until you've stopped for a while. */
    @Volatile var isBusy: Boolean = false

    /** Opens it once more, from the file. */
    @Volatile var again: () -> Unit = {}

    /** Counts a file's pages: each has one here. */
    fun count(file: File): Int {
      check(file.isFile) { "$file isn't there" }
      return 1
    }

    /** Gives the open one. */
    fun paper(): Paper? = paper

    /** Gives the open one's place. */
    fun open(): String? = paper?.path

    /** Says whether the open one may go up. */
    fun goes(): Boolean = paper == null || !isBusy

    /** Says whether a newer one may take its place. */
    fun rests(): Boolean = !isBusy

    /** Hears that it went up. */
    fun went(path: String) {
      check(path.isNotEmpty()) { "something without a name went up" }
    }

    /** Puts a newer one in its place. The main thread has all of it for itself, and so has this. */
    fun take(path: String, swap: () -> Boolean): Boolean =
      synchronized(Store.lock) {
        val its = paper
        val isTaken =
          !isBusy && its != null && path == its.path && !its.isFresh && Looper.asMain(swap)
        if (isTaken) again()
        isTaken
      }
  }
}

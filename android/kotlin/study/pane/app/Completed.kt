package study.pane.app

import android.app.Activity
import org.json.JSONObject

/**
 * Whether what the wksht goes with is marked completed.
 *
 * That's its vid, or the book's section that the page belongs to: a book's wksht has no mark of its
 * own.
 */
internal class Completed(
  private val screen: Activity,
  private val key: String?,
  private val isVid: Boolean,
) {
  /** The book's sections, each with the page of the wksht it starts on. */
  private val sections: List<JSONObject>? =
    if (isVid || key == null) {
      null
    } else {
      Store.vid(screen, key)?.optJSONArray("sections")?.run {
        objects().filter { it.optInt(TURN) > 0 }
      }
    }

  /** The one that the page showing belongs to. */
  private var section: JSONObject? = null

  /** Whether it's completed. */
  var isDone: Boolean = screen.intent.getBooleanExtra(DONE, false)
    private set

  /** Says whether there's something to mark on this page. */
  fun isThere(): Boolean = sections == null || section != null

  /**
   * Hears which page shows, from 1, and says whether that's in another section.
   *
   * It's the last one to start by this page, or the first one, from the pages before it.
   */
  fun at(page: Int): Boolean {
    val all = sections ?: return false
    val was = section
    val now = all.filter { it.optInt(TURN) <= page }.maxByOrNull { it.optInt(TURN) }
    section = now ?: all.firstOrNull()
    isDone = section?.optBoolean(DONE) == true
    return section !== was
  }

  /**
   * Marks it completed, or not.
   *
   * The main screen's page writes it down, by the same rules as everywhere.
   */
  fun mark() {
    val section = section
    val name = if (sections == null) key else section?.optString("key")
    if (name == null) return
    isDone = !isDone
    section?.put(DONE, isDone)
    Store.mark(screen, name, isDone)
    MainActivity.poke()
    val what =
      when {
        section != null -> "This section is"
        isVid -> "The vid is"
        else -> "This wksht is"
      }
    Opener.say(screen, "$what ${if (isDone) "marked completed" else "not marked completed now"}.")
  }

  companion object {
    /** What the screen's intent says it by. */
    const val DONE: String = "done"
    private const val TURN = "turn"
  }
}

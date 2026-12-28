package study.pane.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Where you are in a book: the section, and the page of it.
 *
 * A section is what the main screen said about it: its first and last page, title, key, and whether
 * it's completed. A book by itself (ReadActivity) and one beside its wksht (Book) both go by it.
 */
internal class Place(sections: JSONArray?) {
  private val sections =
    (0 until (sections?.length() ?: 0)).mapNotNull { sections?.optJSONObject(it) }

  /** The section you're in, or nothing. */
  var section: JSONObject? = null
    private set

  /** Whether the section you're in is completed. */
  val isDone: Boolean
    get() = section?.optBoolean(DONE) == true

  /** The page your place was kept at last, or the one it opened at. */
  private var kept = 0

  /** Begins in the section with this key. */
  fun begin(key: String) {
    section = sections.lastOrNull { it.optString(KEY) == key }
  }

  /**
   * Goes to a page, from 1. It says whether that's in another section.
   *
   * It's the one you're in, as long as it goes on there.
   */
  fun go(page: Int): Boolean {
    if (isIn(page)) return false
    val its = sections.firstOrNull { page in it.optInt(FIRST)..it.optInt("last") } ?: return false
    section = its
    return true
  }

  private fun isIn(page: Int) = section?.let { page in it.optInt(FIRST)..it.optInt("last") } == true

  /**
   * Keeps this page as your place in the section, for the main screen to write down.
   *
   * The book opens there again. It's only kept once you've turned to it: the first turn may come
   * before anything says where it opened, which is `first`, or 0.
   */
  fun keep(context: Context, page: Int, first: Int) {
    val key = section?.optString(KEY)
    if (key == null || !isIn(page)) return
    if (kept == 0) kept = if (first > 0) first else page
    if (page == kept) return
    kept = page
    val spot = JSONObject().put("at", page).put("when", System.currentTimeMillis())
    Store.spot(context, key, spot.toString())
    MainActivity.poke()
  }

  /** Marks the section completed, or not. The main screen writes it down. */
  fun mark(context: Context, isDone: Boolean) {
    val its = section ?: return
    its.put(DONE, isDone)
    Store.mark(context, its.optString(KEY), isDone)
    MainActivity.poke()
  }

  private companion object {
    const val KEY = "key"
    const val FIRST = "first"
    const val DONE = "done"
  }
}

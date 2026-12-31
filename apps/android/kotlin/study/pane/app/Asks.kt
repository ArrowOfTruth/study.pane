package study.pane.app

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import org.json.JSONException
import org.json.JSONObject

/**
 * What you wrote that isn't in OneDrive yet, and what you have to choose about.
 *
 * Each question is {"<path>": {here, there, mine, theirs, pick}}: the check values of the two
 * versions (there may be none in OneDrive), their times, and what you chose, once you did.
 */
internal object Asks {
  private const val QUESTIONS = "asks"
  private const val WAITING = "waiting"
  private const val HERE = "here"
  private const val THERE = "there"
  private const val PICK = "pick"

  private fun saved(context: Context): SharedPreferences =
    context.getSharedPreferences("sync", Context.MODE_PRIVATE)

  /**
   * Gives the places of what was written here, and isn't in OneDrive yet.
   *
   * Also of what couldn't be saved in its place yet (Unsaved).
   */
  @Synchronized fun waiting(context: Context): Set<String> = noted(context) + Unsaved.paths(context)

  /** Gives the places of what waits for your choice: changed both here and in OneDrive. */
  @Synchronized
  fun open(context: Context): Set<String> {
    val all = all(context)
    return all.keys().asSequence().filter { all.optJSONObject(it)?.has(PICK) == false }.toSet()
  }

  /**
   * Gives the places of what goes to OneDrive by itself, as soon as it can.
   *
   * That's all that waits but for what waits for your choice.
   */
  @Synchronized fun going(context: Context): Set<String> = waiting(context) - open(context)

  private fun noted(context: Context): Set<String> =
    saved(context).getStringSet(WAITING, null).orEmpty().toSortedSet()

  /** Hears that something waits, or that it doesn't anymore. */
  @Synchronized
  fun waits(context: Context, path: String, on: Boolean) {
    val all = noted(context)
    if (path in all == on) return
    val now = if (on) all + path else all - path
    saved(context).edit(commit = true) {
      putStringSet(WAITING, now)
    }
  }

  /** Gives the questions. */
  @Synchronized
  fun all(context: Context): JSONObject =
    try {
      JSONObject(saved(context).getString(QUESTIONS, null) ?: "{}")
    } catch (_: JSONException) {
      JSONObject()
    }

  private fun keep(context: Context, all: JSONObject) {
    saved(context).edit(commit = true) {
      putString(QUESTIONS, all.toString())
    }
  }

  /** Says whether a question is about these two versions. */
  fun isOf(question: JSONObject?, here: String, there: String): Boolean =
    question?.optString(HERE) == here && question.optString(THERE) == there

  /** Asks about these two versions. */
  fun question(here: String, there: String): JSONObject =
    JSONObject().put(HERE, here).put(THERE, there)

  /**
   * Keeps your choice: mine, theirs, or both.
   *
   * It counts only for the two versions you were asked about. It says no when one has changed
   * since.
   */
  @Synchronized
  fun answer(context: Context, path: String, pick: String, here: String, there: String): Boolean {
    val all = all(context)
    val question = all.optJSONObject(path)
    if (question == null || !isOf(question, here, there)) return false
    question.put(PICK, pick)
    keep(context, all)
    return true
  }

  /** Asks one more. */
  @Synchronized
  fun add(context: Context, path: String, question: JSONObject) {
    keep(context, all(context).put(path, question))
  }

  /**
   * Takes these questions in place of the ones there were, with what you chose meanwhile.
   *
   * It gives the places of the ones you chose for.
   */
  @Synchronized
  fun take(context: Context, questions: Map<String, JSONObject>): List<String> {
    val before = all(context)
    val now = JSONObject()
    val chosen = mutableListOf<String>()
    for ((path, question) in questions) {
      val newer = before.optJSONObject(path)
      val isChosen =
        newer?.has(PICK) == true &&
          isOf(question = newer, here = question.optString(HERE), there = question.optString(THERE))
      if (isChosen) chosen.add(path)
      now.put(path, if (isChosen) newer else question)
    }
    keep(context, now)
    return chosen
  }

  /** Hears that nothing of a file waits anymore, and that there's nothing to ask about it. */
  @Synchronized
  fun settled(context: Context, path: String) {
    waits(context, path, on = false)
    val all = all(context)
    if (all.remove(path) != null) keep(context, all)
  }
}

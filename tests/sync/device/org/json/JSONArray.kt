package org.json

/** A list (JSONObject). */
class JSONArray {
  internal val all = mutableListOf<Any>()

  /** Gives how many there are. */
  fun length(): Int = all.size

  /** Adds one. */
  fun put(value: Any): JSONArray {
    all += value
    return this
  }

  /** Gives one that's an object, or nothing. */
  fun optJSONObject(at: Int): JSONObject? = all.getOrNull(at) as? JSONObject

  /** Gives one as text. */
  fun optString(at: Int): String = all.getOrNull(at)?.toString().orEmpty()

  override fun toString(): String = JsonText.of(this)
}

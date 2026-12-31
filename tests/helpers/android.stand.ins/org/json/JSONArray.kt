package org.json

/** A list (JSONObject). */
class JSONArray() {
  internal val all = mutableListOf<Any>()

  /** Reads one. */
  constructor(text: String) : this() {
    val its = JsonText(text).value() as? JSONArray ?: throw JSONException("not a list")
    for (one in its.all) put(one)
  }

  /** Makes one of these. */
  constructor(from: Collection<*>) : this() {
    for (one in from) all += checkNotNull(one)
  }

  /** Gives how many there are. */
  fun length(): Int = all.size

  /** Adds one. */
  fun put(value: Any): JSONArray {
    all += value
    return this
  }

  /** Adds a number. */
  fun put(value: Double): JSONArray = put(value as Any)

  /** Gives one. */
  fun get(at: Int): Any = all.getOrNull(at) ?: throw JSONException("no $at")

  /** Gives one that's a list, or nothing. */
  fun optJSONArray(at: Int): JSONArray? = all.getOrNull(at) as? JSONArray

  /** Gives one that's a number, or none. */
  fun optDouble(at: Int): Double = (all.getOrNull(at) as? Number)?.toDouble() ?: Double.NaN

  /** Gives one that's an object, or nothing. */
  fun optJSONObject(at: Int): JSONObject? = all.getOrNull(at) as? JSONObject

  /** Gives one as text. */
  fun optString(at: Int): String = all.getOrNull(at)?.toString().orEmpty()

  override fun toString(): String = JsonText.of(this)
}

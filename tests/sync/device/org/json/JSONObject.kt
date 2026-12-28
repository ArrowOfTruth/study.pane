package org.json

/**
 * Android has this one built in.
 *
 * This is as much of it as the app's syncing uses, and it answers the same way.
 */
class JSONObject() {
  internal val all = linkedMapOf<String, Any>()

  /** Reads one. */
  constructor(text: String) : this() {
    val its = JsonText(text).value() as? JSONObject ?: throw JSONException("not an object")
    all += its.all
  }

  /** Says whether it has this. */
  fun has(name: String): Boolean = name in all

  /** Puts something in it, or takes it out. */
  fun put(name: String, value: Any?): JSONObject {
    if (value == null) all.remove(name) else all[name] = value
    return this
  }

  /** Puts a number in it. */
  fun put(name: String, value: Int): JSONObject = put(name, value as Any)

  /** Puts a number in it. */
  fun put(name: String, value: Long): JSONObject = put(name, value as Any)

  /** Puts yes or no in it. */
  fun put(name: String, value: Boolean): JSONObject = put(name, value as Any)

  /** Takes something out. */
  fun remove(name: String): Any? = all.remove(name)

  /** Gives every name. */
  fun keys(): Iterator<String> = all.keys.iterator()

  /** Gives every name, or nothing when there is none. */
  fun names(): JSONArray? =
    if (all.isEmpty()) null else JSONArray().also { names -> all.keys.forEach(names::put) }

  /** Gives it as text, or none. */
  fun optString(name: String): String = all[name]?.toString().orEmpty()

  /** Gives a number, or 0. */
  fun optLong(name: String): Long = (all[name] as? Number)?.toLong() ?: 0

  /** Gives an object, or nothing. */
  fun optJSONObject(name: String): JSONObject? = all[name] as? JSONObject

  /** Gives a list, or nothing. */
  fun optJSONArray(name: String): JSONArray? = all[name] as? JSONArray

  /** Gives it as text. */
  fun getString(name: String): String = "${all[name] ?: throw JSONException("no $name")}"

  override fun toString(): String = JsonText.of(this)
}

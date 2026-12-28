package study.pane.app

import android.content.SharedPreferences

/** Settings that are kept in memory, and not in Android. A change is there at once. */
internal class Settings(vararg from: Pair<String, Any>) :
  SharedPreferences, SharedPreferences.Editor {
  private val all = mutableMapOf(*from)

  override fun getAll(): Map<String, *> = all

  override fun getString(key: String, defValue: String?): String? = all[key] as? String ?: defValue

  override fun getStringSet(key: String, defValues: Set<String>?): Set<String>? = defValues

  override fun getInt(key: String, defValue: Int): Int = all[key] as? Int ?: defValue

  override fun getLong(key: String, defValue: Long): Long = all[key] as? Long ?: defValue

  override fun getFloat(key: String, defValue: Float): Float = all[key] as? Float ?: defValue

  override fun getBoolean(key: String, defValue: Boolean): Boolean =
    all[key] as? Boolean ?: defValue

  override fun contains(key: String): Boolean = key in all

  override fun edit(): SharedPreferences.Editor = this

  override fun registerOnSharedPreferenceChangeListener(
    listener: SharedPreferences.OnSharedPreferenceChangeListener,
  ) {
    // nothing here listens
  }

  override fun unregisterOnSharedPreferenceChangeListener(
    listener: SharedPreferences.OnSharedPreferenceChangeListener,
  ) {
    // the same
  }

  private fun put(key: String, value: Any?): SharedPreferences.Editor {
    if (value == null) all.remove(key) else all[key] = value
    return this
  }

  override fun putString(key: String, value: String?): SharedPreferences.Editor = put(key, value)

  override fun putStringSet(key: String, values: Set<String>?): SharedPreferences.Editor =
    put(key, values)

  override fun putInt(key: String, value: Int): SharedPreferences.Editor = put(key, value)

  override fun putLong(key: String, value: Long): SharedPreferences.Editor = put(key, value)

  override fun putFloat(key: String, value: Float): SharedPreferences.Editor = put(key, value)

  override fun putBoolean(key: String, value: Boolean): SharedPreferences.Editor = put(key, value)

  override fun remove(key: String): SharedPreferences.Editor = put(key, null)

  override fun clear(): SharedPreferences.Editor {
    all.clear()
    return this
  }

  override fun commit(): Boolean = true

  override fun apply() {
    // it's there already
  }
}

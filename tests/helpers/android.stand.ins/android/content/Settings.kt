package android.content

import android.content.SharedPreferences.OnSharedPreferenceChangeListener

/** Settings of the app, in memory. */
internal class Settings(private val all: MutableMap<String, Any>) : SharedPreferences {
  private inline fun <reified T> get(key: String): T? = synchronized(all) { all[key] as? T }

  override fun getAll(): Map<String, *> = synchronized(all) { all.toMap() }

  override fun getString(key: String, or: String?): String? = get(key) ?: or

  override fun getStringSet(key: String, or: Set<String>?): Set<String>? = get(key) ?: or

  override fun getInt(key: String, or: Int): Int = get(key) ?: or

  override fun getLong(key: String, or: Long): Long = get(key) ?: or

  override fun getFloat(key: String, or: Float): Float = get(key) ?: or

  override fun getBoolean(key: String, or: Boolean): Boolean = get(key) ?: or

  override fun contains(key: String): Boolean = synchronized(all) { key in all }

  override fun edit(): SharedPreferences.Editor = Edit()

  override fun registerOnSharedPreferenceChangeListener(its: OnSharedPreferenceChangeListener) {
    error("nothing listens to settings")
  }

  override fun unregisterOnSharedPreferenceChangeListener(its: OnSharedPreferenceChangeListener) {
    error("nothing listens to settings")
  }

  private inner class Edit : SharedPreferences.Editor {
    private val now = mutableMapOf<String, Any?>()

    private fun put(key: String, value: Any?): Edit {
      now[key] = value
      return this
    }

    override fun putString(key: String, value: String?) = put(key, value)

    override fun putStringSet(key: String, value: Set<String>?) = put(key, value?.toSet())

    override fun putInt(key: String, value: Int) = put(key, value)

    override fun putLong(key: String, value: Long) = put(key, value)

    override fun putFloat(key: String, value: Float) = put(key, value)

    override fun putBoolean(key: String, value: Boolean) = put(key, value)

    override fun remove(key: String) = put(key, null)

    override fun clear(): SharedPreferences.Editor = error("nothing clears settings")

    override fun commit(): Boolean {
      synchronized(all) {
        for ((key, value) in now) if (value == null) all.remove(key) else all[key] = value
      }
      return true
    }

    override fun apply() {
      check(commit())
    }
  }
}

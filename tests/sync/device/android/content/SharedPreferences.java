package android.content;

import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

public class SharedPreferences {
    private final Map<String, Object> all;
    SharedPreferences(Map<String, Object> all) { this.all = all; }
    @SuppressWarnings("unchecked") private <T> T get(String k, T or) { synchronized (all) { Object v = all.get(k); return v == null ? or : (T) v; } }
    public String getString(String k, String or) { return get(k, or); }
    public boolean getBoolean(String k, boolean or) { return get(k, or); }
    public int getInt(String k, int or) { return get(k, or); }
    public long getLong(String k, long or) { return get(k, or); }
    public Set<String> getStringSet(String k, Set<String> or) { return get(k, or); }
    public boolean contains(String k) { synchronized (all) { return all.containsKey(k); } }
    public Map<String, ?> getAll() { synchronized (all) { return new HashMap<>(all); } }
    public Editor edit() { return new Editor(); }

    public class Editor {
        private final Map<String, Object> now = new HashMap<>();
        private Editor put(String k, Object v) { now.put(k, v); return this; }
        public Editor putString(String k, String v) { return put(k, v); }
        public Editor putBoolean(String k, boolean v) { return put(k, v); }
        public Editor putInt(String k, int v) { return put(k, v); }
        public Editor putLong(String k, long v) { return put(k, v); }
        public Editor putStringSet(String k, Set<String> v) { return put(k, new HashSet<>(v)); }
        public Editor remove(String k) { return put(k, null); }
        public boolean commit() { synchronized (all) { now.forEach((k, v) -> { if (v == null) all.remove(k); else all.put(k, v); }); } return true; }
    }
}

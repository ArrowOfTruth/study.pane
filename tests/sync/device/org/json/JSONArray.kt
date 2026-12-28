package org.json;

import java.util.ArrayList;
import java.util.List;

public class JSONArray {
    final List<Object> all = new ArrayList<>();
    public int length() { return all.size(); }
    public JSONArray put(Object v) { all.add(v); return this; }
    public JSONObject optJSONObject(int i) { return i < all.size() && all.get(i) instanceof JSONObject o ? o : null; }
    public JSONObject getJSONObject(int i) throws JSONException { JSONObject o = optJSONObject(i); if (o == null) throw new JSONException("no object at " + i); return o; }
    public String optString(int i) { return i < all.size() ? String.valueOf(all.get(i)) : ""; }
    @Override public String toString() { StringBuilder b = new StringBuilder(); JSONObject.write(b, this); return b.toString(); }
}

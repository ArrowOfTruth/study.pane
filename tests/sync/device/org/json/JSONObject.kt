package org.json;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/** Android has this one built in. As much of it as the app's syncing uses, and it answers the same way. */
public class JSONObject {
    private final Map<String, Object> all = new LinkedHashMap<>();
    public JSONObject() { }
    public JSONObject(Map<?, ?> from) { from.forEach((k, v) -> all.put((String) k, v)); }
    public JSONObject(String s) throws JSONException { Reader r = new Reader(s); if (!(r.value() instanceof JSONObject o)) throw new JSONException("not an object"); all.putAll(o.all); }

    public boolean has(String k) { return all.containsKey(k); }
    public JSONObject put(String k, Object v) throws JSONException { if (k == null) throw new JSONException("no name"); if (v == null) all.remove(k); else all.put(k, v); return this; }
    public Object remove(String k) { return all.remove(k); }
    public Iterator<String> keys() { return all.keySet().iterator(); }
    public JSONArray names() { if (all.isEmpty()) return null; JSONArray a = new JSONArray(); all.keySet().forEach(a::put); return a; }
    public String optString(String k) { return optString(k, ""); }
    public String optString(String k, String or) { Object v = all.get(k); return v == null ? or : String.valueOf(v); }
    public long optLong(String k) { return all.get(k) instanceof Number n ? n.longValue() : 0; }
    public JSONObject optJSONObject(String k) { return all.get(k) instanceof JSONObject o ? o : null; }
    public JSONArray optJSONArray(String k) { return all.get(k) instanceof JSONArray a ? a : null; }
    public String getString(String k) throws JSONException { return String.valueOf(there(all.get(k), k)); }
    public JSONObject getJSONObject(String k) throws JSONException { return there(optJSONObject(k), k); }
    public JSONArray getJSONArray(String k) throws JSONException { return there(optJSONArray(k), k); }
    private static <T> T there(T v, String k) throws JSONException { if (v == null) throw new JSONException("no " + k); return v; }

    @Override public String toString() { StringBuilder b = new StringBuilder(); write(b, this); return b.toString(); }
    static void write(StringBuilder b, Object v) {
        if (v instanceof JSONObject o) { String c = "{"; for (Map.Entry<String, Object> e : o.all.entrySet()) { b.append(c).append(quote(e.getKey())).append(':'); write(b, e.getValue()); c = ","; } b.append(o.all.isEmpty() ? "{}" : "}"); }
        else if (v instanceof JSONArray a) { String c = "["; for (Object x : a.all) { b.append(c); write(b, x); c = ","; } b.append(a.all.isEmpty() ? "[]" : "]"); }
        else b.append(v instanceof Number || v instanceof Boolean ? v.toString() : quote(String.valueOf(v)));
    }
    public static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < 32) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
        return b.append('"').toString();
    }

    private static final class Reader {
        private final String s;
        private int at;
        Reader(String s) { this.s = s; }
        private char next() throws JSONException { while (at < s.length() && s.charAt(at) <= ' ') at++; if (at == s.length()) throw new JSONException("it ends too soon"); return s.charAt(at); }
        private void skip(char c) throws JSONException { if (next() != c) throw new JSONException("no " + c + " at " + at); at++; }
        Object value() throws JSONException {
            char c = next();
            if (c == '{') {
                JSONObject o = new JSONObject();
                for (at++; next() != '}'; ) { if (!o.all.isEmpty()) skip(','); String k = text(); skip(':'); o.all.put(k, value()); }
                at++;
                return o;
            }
            if (c == '[') {
                JSONArray a = new JSONArray();
                for (at++; next() != ']'; ) { if (a.length() > 0) skip(','); a.put(value()); }
                at++;
                return a;
            }
            if (c == '"') return text();
            int from = at;
            while (at < s.length() && ",]} \n".indexOf(s.charAt(at)) < 0) at++;
            String w = s.substring(from, at);
            return switch (w) { case "true" -> true; case "false" -> false; default -> { try { yield Long.parseLong(w); } catch (NumberFormatException e) { throw new JSONException("what is " + w); } } };
        }
        private String text() throws JSONException {
            skip('"');
            StringBuilder b = new StringBuilder();
            for (char c; ; b.append(c)) {
                if (at == s.length()) throw new JSONException("it ends too soon");
                c = s.charAt(at++);
                if (c == '"') return b.toString();
                if (c == '\\' && (c = s.charAt(at++)) == 'u') { c = (char) Integer.parseInt(s.substring(at, at + 4), 16); at += 4; }
            }
        }
    }
}

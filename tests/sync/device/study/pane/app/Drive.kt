package study.pane.app;

import android.content.Context;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Stands in for the app's own Drive: the same questions, answered by the Cloud in memory. The real one is tested on the virtual tablet (syncs, troubles). */
final class Drive {
    static final class Trouble extends IOException { final int wait = -1; Trouble(String s) { super(s); } }
    static final class Missing extends IOException { Missing() { super("missing"); } }
    static final class Changed extends IOException { Changed() { super("changed"); } }
    static final class Over extends IOException { }
    interface Stop { boolean now(); }

    static final class Item {
        final String name, id, hash, tag;
        final boolean folder, file;
        final long size, time;
        Item(JSONObject x) {
            name = x.optString("name"); id = x.optString("id"); size = x.optLong("size"); tag = x.optString("tag"); hash = x.optString("hash"); time = x.optLong("time");
            folder = x.has("folder"); file = !folder;
        }
    }

    static Cloud cloud;
    static String me; // which device this is
    static volatile boolean out;
    static boolean signedIn(Context c) { return !out; }

    private interface Ask<T> { T ask() throws Cloud.No, IOException; }
    /** Ask, with whatever may go wrong before the question arrives, and before the answer does. */
    private static <T> T ask(String what, Ask<T> a) throws IOException {
        try {
            cloud.meanwhile.now(me, what, false);
            T t = a.ask();
            cloud.meanwhile.now(me, what, true);
            return t;
        } catch (Cloud.No e) { throw e.changed ? new Changed() : new Missing(); }
    }
    private static JSONObject json(Cloud.File f) throws IOException {
        try {
            JSONObject o = new JSONObject().put("id", f.id).put("name", f.name).put("tag", f.tag).put("time", f.time);
            return f.in == null ? o.put("folder", true) : o.put("size", (long) f.in.length).put("hash", Cloud.hash(f.in));
        } catch (JSONException e) { throw new IOException(e); }
    }

    static JSONArray list(Context c, String id) throws IOException { return ask("list", () -> { JSONArray a = new JSONArray(); for (Cloud.File f : cloud.list(id)) a.put(json(f)); return a; }); }
    static Item item(Context c, String id) throws IOException { return ask("item", () -> new Item(json(cloud.item(id)))); }
    static Item at(Context c, String path) throws IOException { return ask("at", () -> new Item(json(cloud.at(path)))); }
    static java.util.List<String> named(Context c, String name) throws IOException { return ask("named", () -> cloud.named(name)); }
    static String since(Context c, String mark, java.util.Set<String> changed) throws IOException { return ask("since", () -> cloud.since(mark, changed)); }
    static void download(Context c, String id, File to, boolean large, Stop stop) throws IOException { ask("download " + cloud.path(id), () -> Files.write(to.toPath(), cloud.item(id).in)); }
    static Item upload(Context c, String path, Item was, File from, Stop stop) throws IOException {
        byte[] b = Files.readAllBytes(from.toPath());
        return ask("upload " + path.substring(Cloud.TOP.length()), () -> new Item(json(was == null ? cloud.add(path, b) : cloud.replace(was.id, was.tag, b))));
    }
}

package study.pane.app;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/** OneDrive, in memory, for all the devices at once. Like the real one it gives every version its own tag, and refuses a file that's meant to replace another version than the one it has. */
public final class Cloud {
    public static final String TOP = "My files/courses/";

    /** A file or a folder as it is at one moment. In: what's in it, or null for a folder. */
    public static final class File {
        public final String id, name, path, tag;
        public final byte[] in;
        public final long time;
        File(String id, String path, byte[] in, String tag) { this.id = id; this.path = path; name = path.substring(path.lastIndexOf('/') + 1); this.in = in; this.tag = tag; time = System.currentTimeMillis(); }
    }
    /** It said no: it changed meanwhile, or it isn't there. */
    public static final class No extends Exception { public final boolean changed; No(boolean changed) { super(null, null, false, false); this.changed = changed; } }
    /** Told of every question, before it's asked and after it's answered. */
    public interface Meanwhile { void now(String who, String what, boolean after) throws IOException; }
    /** Android ends the app, in the middle of anything. */
    public static final class Ended extends Error { public Ended() { super(null, null, false, false); } }

    /** A newer copy took the place of the wksht that's open on a device, and it was opened again with this in it. */
    public interface Took { void now(String who, String text); }
    public volatile Took took = (w, t) -> { };
    public static volatile String PAGES; // a class's notes, with nothing on them: the app's own (Devices)

    public volatile Meanwhile meanwhile = (w, q, a) -> { };
    private final Set<String> dead = java.util.concurrent.ConcurrentHashMap.newKeySet();
    public boolean dead(String who) { return dead.contains(who); }
    public void end(String who) { dead.add(who); throw new Ended(); }
    public void start(String who) { dead.remove(who); }

    private final Map<String, File> all = new TreeMap<>(); // by path
    private final List<String> log = new ArrayList<>(); // the ids that changed, in order
    private int n;
    public final Set<String> ever = java.util.concurrent.ConcurrentHashMap.newKeySet(); // every stroke that was ever here

    public Cloud() { folder("My files/courses"); }

    private String folder(String path) {
        File f = all.get(path);
        if (f != null) return f.id;
        int cut = path.lastIndexOf('/');
        if (cut > 0) folder(path.substring(0, cut));
        return keep(new File("d" + ++n, path, null, "t" + ++n)).id;
    }
    private File keep(File f) {
        all.put(f.path, f);
        if (f.in != null) ever.addAll(Devices.ink(text(f.in)));
        log.add(f.id);
        int cut = f.path.lastIndexOf('/');
        if (cut > 0) log.add(all.get(f.path.substring(0, cut)).id);
        return f;
    }

    public synchronized List<File> list(String id) throws No {
        String p = item(id).path + "/";
        List<File> out = new ArrayList<>();
        for (File f : all.values()) if (f.path.startsWith(p) && f.path.indexOf('/', p.length()) < 0) out.add(f);
        return out;
    }
    public synchronized File item(String id) throws No { for (File f : all.values()) if (f.id.equals(id)) return f; throw new No(false); }
    public synchronized File at(String path) throws No { File f = all.get(path); if (f == null) throw new No(false); return f; }
    public List<String> named(String name) { return List.of(TOP + "study.pane/cloud.sync/tablet/" + name); } // the pane's own list for the app, which it finds the folder by
    public synchronized String since(String mark, Set<String> changed) { if (!mark.isEmpty()) changed.addAll(log.subList(Integer.parseInt(mark), log.size())); return String.valueOf(log.size()); }
    public synchronized File add(String path, byte[] b) throws No {
        if (all.containsKey(path)) throw new No(true);
        folder(path.substring(0, path.lastIndexOf('/')));
        return keep(new File("f" + ++n, path, b, "t" + ++n));
    }
    public synchronized File replace(String id, String tag, byte[] b) throws No {
        File f = item(id);
        if (!f.tag.equals(tag)) throw new No(true);
        return keep(new File(id, f.path, b, "t" + ++n));
    }

    public synchronized String path(String id) { for (File f : all.values()) if (f.id.equals(id)) return f.path.substring(TOP.length()); return ""; }

    // ---- the computer: whatever it saves in its own folder is there at once

    public synchronized void put(String path, String text) { File f = all.get(TOP + path); try { if (f == null) add(TOP + path, bytes(text)); else replace(f.id, f.tag, bytes(text)); } catch (No e) { throw new AssertionError(e); } }
    public synchronized void remove(String path) { File f = all.remove(TOP + path); if (f != null) { log.add(f.id); log.add(all.get(f.path.substring(0, f.path.lastIndexOf('/'))).id); } }
    public synchronized String text(String path) { File f = all.get(TOP + path); return f == null ? null : text(f.in); }
    public synchronized Map<String, String> files() { Map<String, String> m = new TreeMap<>(); for (File f : all.values()) if (f.in != null) m.put(f.path.substring(TOP.length()), text(f.in)); return m; }
    static byte[] bytes(String s) { return s.getBytes(java.nio.charset.StandardCharsets.ISO_8859_1); }
    static String text(byte[] b) { return new String(b, java.nio.charset.StandardCharsets.ISO_8859_1); }

    /** OneDrive's check value, worked out the plain way: bit by bit, as Microsoft describes it. The app's own is quicker, and has to give the same. */
    public static String hash(byte[] in) {
        byte[] out = new byte[20];
        for (int i = 0; i < in.length; i++) for (int b = 0; b < 8; b++) if ((in[i] >> b & 1) != 0) { int at = (int) ((i * 11L + b) % 160); out[at / 8] ^= (byte) (1 << at % 8); }
        for (int i = 0; i < 8; i++) out[12 + i] ^= (byte) ((long) in.length >> 8 * i);
        return Base64.getEncoder().encodeToString(out);
    }
}

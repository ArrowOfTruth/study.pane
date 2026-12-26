package study.pane.app;

import android.content.Context;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;
import org.json.JSONException;
import org.json.JSONObject;

/** The app on one device, as the test reaches it. */
public final class Phone implements Device {
    private final Context c;

    public Phone(String name, File dir, Map<String, Map<String, Object>> disk, Cloud cloud) {
        android.os.Build.MODEL = name;
        c = new Context(dir, disk);
        Drive.cloud = cloud;
        Drive.me = name;
    }

    public String sync() throws InterruptedException {
        CountDownLatch over = new CountDownLatch(1);
        Sync.job(c, over::countDown);
        for (int i = 0; !over.await(20, TimeUnit.MILLISECONDS); i++) {
            if (Drive.cloud.dead(Drive.me)) return "it was ended"; // by Android, in the middle
            if (i > 3000) throw new AssertionError(Drive.me + " never ended a sync");
        }
        if (android.util.Log.wrong != null) throw new AssertionError("a fault in the app", android.util.Log.wrong);
        return Sync.trouble(c);
    }

    /** Opened, written on, saved, and closed again if it wasn't open, the same way the wksht screen does it. */
    public String write(String path, String more) throws IOException {
        boolean was;
        synchronized (Store.class) { was = path.equals(WkshtActivity.open()); WkshtActivity.busy = true; }
        if (!was) open(path);
        Paper p = WkshtActivity.open;
        File tmp = p.beside(false);
        Files.createDirectories(tmp.getParentFile().toPath());
        Files.writeString(tmp.toPath(), Store.text(p.file()) + more, StandardCharsets.ISO_8859_1);
        p.keep(tmp);
        quietly(() -> Sync.changed(c, p.path()));
        if (!was) { open(null); rest(); }
        return p.path();
    }
    public void rest() { busy(false); }
    public void busy(boolean on) { WkshtActivity.busy = on; }
    public void progress(String course, String text) throws IOException {
        Store.keep(c, course, text);
        quietly(() -> Sync.changed(c, Store.MINE + Store.device() + "/" + course + ".json"));
    }
    /** Without a sync that starts by itself. */
    private static void quietly(Runnable r) { Drive.out = true; try { r.run(); } finally { Drive.out = false; } }

    public void open(String path) throws IOException {
        WkshtActivity.again = () -> { try { String p = WkshtActivity.open(); open(p); Drive.cloud.took.now(Drive.me, Store.text(new File(Store.here(c), p))); } catch (IOException e) { throw new java.io.UncheckedIOException(e); } };
        synchronized (Store.class) {
            Paper was = WkshtActivity.open;
            File f = path == null ? null : Store.file(c, path);
            boolean fresh = path != null && f == null;
            if (fresh) Files.writeString((f = new File(c.getCacheDir(), path.substring(path.lastIndexOf('/') + 1))).toPath(), Cloud.PAGES); // notes that aren't there yet
            WkshtActivity.open = path == null ? null : new Paper(c, f, path, fresh, x -> 1);
            if (was != null) was.close();
        }
    }
    public String open() { return WkshtActivity.open(); }

    public Map<String, String> asks() {
        Map<String, String> all = new TreeMap<>();
        JSONObject a = Sync.asks(c);
        for (java.util.Iterator<String> i = a.keys(); i.hasNext(); ) { String p = i.next(); JSONObject q = a.optJSONObject(p); if (!q.has("pick")) all.put(p, q.optString("here") + " " + q.optString("there")); }
        return all;
    }
    public boolean answer(String path, String which, String of) {
        String[] v = of.split(" ", -1);
        boolean[] ok = new boolean[1];
        quietly(() -> ok[0] = Sync.answer(c, path, which, v[0], v[1]));
        return ok[0];
    }

    public int waiting() { return Sync.waiting(c).size(); }
    public Map<String, String> files() throws IOException { return in(Store.here(c)); }
    public Map<String, String> kept() throws IOException { return in(Kept.dir(c)); }
    private static Map<String, String> in(File dir) throws IOException {
        for (int left = 5; ; left--) {
            Map<String, String> all = new TreeMap<>();
            if (!dir.isDirectory()) return all;
            try (Stream<Path> s = Files.walk(dir.toPath())) {
                for (Path p : s.filter(p -> !p.toString().endsWith(".tmp") && Files.isRegularFile(p)).toList()) // not a save that's under way
                    all.put(dir.toPath().relativize(p).toString().replace('\\', '/'), Files.readString(p, StandardCharsets.ISO_8859_1));
                return all;
            } catch (java.io.UncheckedIOException | java.nio.file.NoSuchFileException e) { if (left == 0) throw e; } // that save ended while they were listed: look again
        }
    }
    public byte[] blank(String head) throws IOException { return Note.blank(head); }
    public boolean empty(File f) throws IOException { return Note.empty(f); }
    public String hash(File f) throws IOException { return Sync.hash(f); }
    public String decide(String here, String base, String there, boolean yours, boolean own) { return Sync.decide(here, base, there, yours, own).name(); }
    public String kind(String path) { return Sync.kind(path); }
    public boolean yours(String path) { return Sync.yours(path); }
}

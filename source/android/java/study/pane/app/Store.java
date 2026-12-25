package study.pane.app;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/** The folder with everything the app shows, which Sync keeps the same as OneDrive: finding a file in it, and never reaching outside it. */
final class Store {
    // only cloud.sync: study.pane/tablet/ and study.pane/progress/ are from before 2026.12.22, and what they show can be out of date
    static final String SNAPSHOT = "study.pane/cloud.sync/tablet/snapshot.json", APK = "study.pane/cloud.sync/tablet/study.pane.apk", MINE = "study.pane/cloud.sync/progress/devices/";

    /** The app's own folder, where no other app can reach. */
    static File here(android.content.Context c) {
        File f = new File(c.getFilesDir(), "onedrive");
        f.mkdirs();
        try { return f.getCanonicalFile(); } catch (IOException e) { return f; }
    }
    /** Whether the app's folder has had everything once. Until then nothing is shown from it or written in it, so nothing half there counts as yours. */
    static boolean ready(android.content.Context c) { return c.getSharedPreferences("sync", android.content.Context.MODE_PRIVATE).getBoolean("moved", false); }
    static void begin(android.content.Context c) { c.getSharedPreferences("sync", android.content.Context.MODE_PRIVATE).edit().putBoolean("moved", true).commit(); }

    static File root(android.content.Context c) { return ready(c) ? here(c) : null; }

    /** Whether something is written on a wksht. The builder's PDFs and the app's own saves name what's in them in plain letters. An erased stroke can stay behind in a
     *  file with nothing pointing to it, and that doesn't count. Whatever can't be told counts as written on. */
    static boolean written(File f) throws IOException {
        String s = new String(Files.readAllBytes(f.toPath()), StandardCharsets.ISO_8859_1);
        if (s.contains("/ObjStm")) return true;
        java.util.Set<String> used = null; // the parts of the file something points to: "30 0 R"
        for (String n : new String[] { "/Stamp", "/Highlight", "/Ink", "/FreeText" }) for (int i = s.indexOf(n); i >= 0; i = s.indexOf(n, i + 1)) {
            if (used == null) { used = new java.util.HashSet<>(); for (int r = s.indexOf(" 0 R"); r >= 0; r = s.indexOf(" 0 R", r + 1)) used.add(number(s, r)); }
            int its = s.lastIndexOf(" 0 obj", i);
            if (its < 0 || used.contains(number(s, its))) return true;
        }
        return false;
    }
    /** The number that ends here. */
    private static String number(String s, int end) { int i = end; while (i > 0 && Character.isDigit(s.charAt(i - 1))) i--; return s.substring(i, end); }

    /** A file in the synced folder, or null when it isn't there or the path leads out of it. */
    static File file(android.content.Context c, String path) {
        boolean lent = path != null && path.startsWith("lent/"), kept = path != null && path.startsWith("kept/"), app = Update.OURS.equals(path); // fetched just to open it (Sync.lend), replaced and kept a while (Kept), or a newer version of this app
        File r = lent ? new File(c.getCacheDir(), "lent") : kept ? Kept.dir(c) : app ? c.getFilesDir() : root(c);
        if (r == null || path == null || path.isEmpty()) return null;
        if (lent || kept) path = path.substring(5);
        try {
            File f = new File(r, path).getCanonicalFile();
            return f.isFile() && f.getPath().startsWith(r.getCanonicalPath() + File.separator) ? f : null;
        } catch (IOException e) {
            return null;
        }
    }

    // ---- this device's own progress: the only files the app writes

    /** This device's folder there, after its model: SM-X910 -> sm.x910. The computers name theirs the same way. */
    static String device() {
        String n = android.os.Build.MODEL.toLowerCase(java.util.Locale.ROOT).replaceAll("[^a-z0-9]+", ".").replaceAll("^\\.|\\.$", "");
        return n.isEmpty() ? "android" : n;
    }

    private static File base(android.content.Context c, String course) throws IOException {
        File r = root(c);
        if (r == null || !course.matches("[a-z0-9]+(\\.[a-z0-9]+)*")) throw new IOException("no place for " + course);
        return r;
    }

    private static File mineFile(android.content.Context c, String course) throws IOException {
        File r = base(c, course);
        File dir = new File(r, MINE + device());
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("can't make " + dir);
        return new File(dir, course + ".json");
    }

    static String mine(android.content.Context c, String course) throws IOException {
        File f = mineFile(c, course);
        return f.exists() ? text(f) : "";
    }

    /** Written beside it first, then moved in whole, so there is never half a file. */
    static synchronized void keep(android.content.Context c, String course, String text) throws IOException {
        File f = mineFile(c, course), tmp = new File(base(c, course), "study.pane/" + course + ".tmp");
        Files.write(tmp.toPath(), text.getBytes(StandardCharsets.UTF_8));
        Files.move(tmp.toPath(), f.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
    }
    /** The same, and it goes to OneDrive. */
    static void save(android.content.Context c, String course, String text) throws IOException {
        keep(c, course, text);
        Sync.changed(c, MINE + device() + "/" + course + ".json");
    }

    // ---- what's yours, from every device (page/yours.js)

    static final String CARDS = "study.pane/cloud.sync/tablet/cards/";
    /** Every device's files that end in this: ".cards.json". */
    private static java.util.List<File> all(android.content.Context c, String end) {
        java.util.List<File> out = new java.util.ArrayList<>();
        File[] devices = root(c) == null ? null : new File(root(c), MINE).listFiles(File::isDirectory);
        if (devices != null) for (File d : devices) { File[] in = d.listFiles((x, n) -> n.endsWith(end)); if (in != null) out.addAll(java.util.Arrays.asList(in)); }
        java.util.Collections.sort(out);
        return out;
    }
    /** One kind of what's yours in a course, from every device: [{ device, text }]. One that can't be read has no text. */
    static String files(android.content.Context c, String course, String ext) {
        org.json.JSONArray out = new org.json.JSONArray();
        for (File f : all(c, ext + ".json")) if (f.getName().equals(course + ext + ".json")) try {
            org.json.JSONObject x = new org.json.JSONObject().put("device", f.getParentFile().getName());
            try { x.put("text", text(f)); } catch (IOException e) { x.put("text", ""); }
            out.put(x);
        } catch (org.json.JSONException e) { throw new IllegalStateException(e); }
        return out.toString();
    }
    /** Changes when any of those does. */
    static String stampOf(android.content.Context c, String ext) {
        StringBuilder s = new StringBuilder();
        for (File f : all(c, ext + ".json")) s.append(f.getParentFile().getName()).append(f.getName()).append(f.lastModified()).append(',').append(f.length()).append(' ');
        return s.toString();
    }
    /** Changes when the list of flashcards does. */
    static String cardStamp(android.content.Context c) {
        File list = file(c, CARDS + "cards.json");
        return list == null ? "" : list.lastModified() + "," + list.length();
    }

    /** A name beside a wksht for another copy of it: with this device's name and the time, so it never takes the place of one. */
    static File beside(File f) {
        String t = new java.text.SimpleDateFormat("yyyy.MM.dd.HH.mm", java.util.Locale.ROOT).format(new java.util.Date()), end = f.getName().endsWith(".notes.pdf") ? ".notes.pdf" : ".wksht.pdf", n = f.getName().substring(0, f.getName().length() - (f.getName().endsWith(end) ? end.length() : 0)) + "." + device() + "." + t;
        File to = new File(f.getParentFile(), n + end);
        for (int i = 2; to.exists(); i++) to = new File(f.getParentFile(), n + "." + (i < 10 ? "0" : "") + i + end);
        return to;
    }

    static String text(File f) throws IOException {
        return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
    }

    /** The first wksht there is, for the pen test. */
    static File anyWksht(android.content.Context c) {
        File r = root(c);
        File[] courses = r == null ? null : r.listFiles();
        if (courses == null) return null;
        java.util.Arrays.sort(courses);
        for (File course : courses) {
            File w = new File(course, "product/wkshts");
            if (!w.isDirectory()) continue;
            try (java.util.stream.Stream<java.nio.file.Path> all = Files.walk(w.toPath())) {
                java.nio.file.Path p = all.filter(x -> writable(x.toString())).sorted().findFirst().orElse(null);
                if (p != null) return p.toFile();
            } catch (IOException | java.io.UncheckedIOException e) { /* try the next course */ }
        }
        return null;
    }

    /** The answers of a wksht: product/wkshts/lec/ch.18/x.wksht.pdf -> product/wksht.answers/lec/ch.18/x.wksht.answers.pdf */
    static String answersOf(String wksht) { return wksht.replace("/product/wkshts/", "/product/wksht.answers/").replaceFirst("\\.pdf$", ".answers.pdf"); }

    // ---- what was marked done on the wksht screen, until the main screen's page has written it down (page/tablet.js)

    private static android.content.SharedPreferences marks(android.content.Context c) { return c.getSharedPreferences("marks", android.content.Context.MODE_PRIVATE); }
    static void mark(android.content.Context c, String key, boolean done) { marks(c).edit().putString(key, (done ? "1 " : "0 ") + System.currentTimeMillis()).commit(); }
    static String waiting(android.content.Context c) { return new org.json.JSONObject(marks(c).getAll()).toString(); }
    static void marked(android.content.Context c, String key, String was) { if (was.equals(marks(c).getString(key, null))) marks(c).edit().remove(key).commit(); }

    // ---- how far you got in a vid here, the same way: how much was played, and where it stopped

    private static android.content.SharedPreferences spots(android.content.Context c) { return c.getSharedPreferences("spots", android.content.Context.MODE_PRIVATE); }
    static void spot(android.content.Context c, String key, String what) { spots(c).edit().putString(key, what).commit(); }
    static String spot(android.content.Context c, String key) { return spots(c).getString(key, ""); }
    static String spotted(android.content.Context c) { return new org.json.JSONObject(spots(c).getAll()).toString(); }
    static void spotted(android.content.Context c, String key, String was) { if (was.equals(spots(c).getString(key, null))) spots(c).edit().remove(key).commit(); }

    /** The vids of the main screen's list, for the wksht screen: {"<key>": {file, title, at}}, by the page's own rules. */
    static void vids(android.content.Context c, String all) { c.getSharedPreferences("vids", android.content.Context.MODE_PRIVATE).edit().putString("all", all).commit(); }
    static org.json.JSONObject vid(android.content.Context c, String key) {
        try { return new org.json.JSONObject(c.getSharedPreferences("vids", android.content.Context.MODE_PRIVATE).getString("all", "{}")).optJSONObject(key); } catch (org.json.JSONException e) { return null; }
    }

    /** The only files here you write on. */
    static boolean writable(String path) {
        return path.endsWith(".wksht.pdf") || Note.is(path);
    }

    static String type(String path) {
        String n = path.toLowerCase(java.util.Locale.ROOT);
        if (n.endsWith(".pdf")) return "application/pdf";
        if (n.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (n.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        if (n.endsWith(".apk")) return "application/vnd.android.package-archive";
        String t = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(n.substring(n.lastIndexOf('.') + 1));
        return t == null ? "application/octet-stream" : t;
    }
}

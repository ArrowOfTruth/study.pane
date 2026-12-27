package study.pane.app;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Keeps the app's own folder (Store.here) and OneDrive the same. It brings down what the app shows, and takes up only what you make here: writing on
 *  wkshts, and this device's own progress. For each file it knows what both sides had the last time they were the same, so it can tell who changed it:
 *  only here, it goes up; only there, it comes down; both, you choose, and neither is touched until you have. It never deletes anything in OneDrive. */
final class Sync {
    private static final String PANE = "study.pane", SYNC = PANE + "/cloud.sync";
    static final String BOOKS = "books", VIDS = "vids"; // what comes down only if you want it: the source files, and the saved vids
    private static final int AT_ONCE = 4, TRIES = 3, LONGEST = 60; // seconds to wait when OneDrive says so
    static final long ROOM = 200_000_000L; // left free on the device
    private static final long ALL = 6 * 3_600_000L; // how often every folder is read, changed or not
    private static final int SOON = 1, HOURLY = 2, BIG = 3, LARGE = 4; // its jobs

    // ---- what to do with a file

    enum Act { SAME, DOWN, UP, DROP, ASK, FORGET }

    /** What to do, from the check values of the file here, in OneDrive, and the last time both were the same (null: not there). Yours: something you
     *  make here. Own: only this device ever writes it. */
    static Act decide(String here, String base, String there, boolean yours, boolean own) {
        if (here == null) return there == null ? Act.FORGET : Act.DOWN;
        if (here.equals(there)) return Act.SAME;
        if (!yours) return there == null ? Act.DROP : Act.DOWN;
        if (own) return Act.UP;
        if (there == null) return base == null ? Act.UP : here.equals(base) ? Act.DROP : Act.ASK;
        if (base == null) return Act.ASK;
        return here.equals(base) ? Act.DOWN : there.equals(base) ? Act.UP : Act.ASK;
    }

    /** This device's own progress. */
    static boolean own(String path) { return path.startsWith(Store.MINE + Store.device() + "/") && path.endsWith(".json"); }
    /** This device's address, for the vid on the computer to reach it (Follow). */
    private static boolean address(String path) { return path.equals(Follow.LINK + "/at." + Store.device() + ".json"); }
    /** What another app shared with this one (ShareActivity). It leaves here once the computer has given it its place. */
    static final String ADDED = "study.pane/cloud.sync/added/files/";
    static boolean added(String path) { return path.startsWith(ADDED + Store.device() + ".") && !path.contains("/../"); }
    /** The only files that ever go up. */
    static boolean yours(String path) { return own(path) || address(path) || added(path) || path.matches("[^/]+/product/wkshts/.+\\.wksht\\.pdf") && !path.contains("/../") || Note.is(path); }

    // ---- where in your OneDrive

    /** The folder with your courses and study.pane in it, from the top of your OneDrive. Empty until it's known. */
    static String where(Context c) {
        return saved(c).getString("where", "");
    }
    static void where(Context c, String at) { saved(c).edit().putString("where", at.trim().replace('\\', '/').replaceAll("^/+|/+$", "")).commit(); }

    /** The same, looked for the first time: the folder where the pane on your computer keeps its list for this app. Never on the main thread. */
    static String place(Context c) throws IOException {
        String at = where(c);
        if (!at.isEmpty()) return at;
        String end = "/" + Store.SNAPSHOT;
        List<String> all = new ArrayList<>();
        for (String p : Drive.named(c, end.substring(end.lastIndexOf('/') + 1))) if (p.endsWith(end)) all.add(p.substring(0, p.length() - end.length()));
        if (all.isEmpty()) throw new IOException("Your courses' folder wasn't found in your OneDrive. Open Study Pane on your computer, let OneDrive finish there, and sync again, or type the folder in Settings.");
        if (all.size() > 1) throw new IOException("There's more than one folder with study.pane in your OneDrive: " + String.join(", ", all) + ". Type the right one in Settings.");
        where(c, all.get(0));
        return all.get(0);
    }

    // ---- when

    private static final ExecutorService line = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean queued = new AtomicBoolean();
    private static volatile boolean stop, running;
    private static volatile String doing = "";
    private static volatile long ran;
    static volatile String newer; // OneDrive has a newer copy of the wksht that's open. It asks for it again once you've stopped writing
    static final java.util.Set<Runnable> watch = java.util.concurrent.ConcurrentHashMap.newKeySet(); // told on any thread, when there's something new to show

    private static SharedPreferences saved(Context c) { return c.getSharedPreferences("sync", Context.MODE_PRIVATE); }

    /** Something was written here. It goes up right away, or as soon as there's a connection to use, even with the app closed. */
    static void changed(Context c, String path) {
        if (!Store.ready(c) || path == null || !yours(path)) return;
        waiting(c, path, true);
        schedule(c);
        if (!path.equals(WkshtActivity.open())) kick(c, false); // the one you write on goes 10 seconds after the pen rests, and every two minutes while it doesn't (WkshtActivity)
    }

    /** The app is in front: look for news, at most once a minute. */
    static void look(Context c) { if (android.os.SystemClock.elapsedRealtime() - ran > 60_000 || ran == 0) kick(c, false); }

    static void kick(Context c, boolean all) {
        Context a = c.getApplicationContext();
        if (!Drive.signedIn(a) || !all && !queued.compareAndSet(false, true)) return;
        line.execute(() -> { queued.set(false); run(a, all, false); });
    }

    /** Have Android start it when there's a connection to sync over, and once an hour. */
    private static void schedule(Context c) {
        JobScheduler s = c.getSystemService(JobScheduler.class);
        ComponentName job = new ComponentName(c, SyncJob.class);
        JobInfo h = s.getPendingJob(HOURLY), n = s.getPendingJob(SOON);
        if (h == null || h.getNetworkType() != Net.job(c)) s.schedule(new JobInfo.Builder(HOURLY, job).setRequiredNetworkType(Net.job(c)).setPeriodic(3_600_000).setPersisted(true).build());
        if (waits(c) && (n == null || n.getNetworkType() != Net.job(c))) s.schedule(new JobInfo.Builder(SOON, job).setRequiredNetworkType(Net.job(c)).setMinimumLatency(5_000).setPersisted(true).build());
        if (left(c) && s.getPendingJob(LARGE) == null) s.schedule(new JobInfo.Builder(LARGE, job).setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED).setMinimumLatency(5_000).setPersisted(true).build());
    }
    /** You chose what it syncs over. */
    static void over(Context c) { if (Drive.signedIn(c)) schedule(c); Live.again(); if (Net.may(c, false)) kick(c, false); }
    static void job(Context c, Runnable then) { line.execute(() -> { run(c, false, true); then.run(); }); }
    static void stop() { stop = true; }
    /** Whether there's something left to do that only needs a connection: what you wrote, or something large, which needs Wi-Fi. */
    private static boolean waits(Context c) { return Drive.signedIn(c) && waiting(c).stream().anyMatch(p -> !asks(c).has(p)); }
    private static boolean left(Context c) { return Drive.signedIn(c) && saved(c).getInt("left", 0) > 0; }
    /** Whether Android should start this one again. */
    static boolean more(Context c, int job) { return job == HOURLY ? false : job == SOON ? waits(c) : left(c); }
    static void forget(Context c) { JobScheduler s = c.getSystemService(JobScheduler.class); s.cancel(SOON); s.cancel(HOURLY); s.cancel(BIG); s.cancel(LARGE); }

    // ---- what comes down only if you want it

    static boolean wants(Context c, String kind) { return saved(c).getBoolean("want." + kind, false); }
    static void want(Context c, String kind, boolean on) { 
        saved(c).edit().putBoolean("want." + kind, on).commit();
        stop = true;
        if (on && android.os.Build.VERSION.SDK_INT >= 34) c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(BIG, new ComponentName(c, SyncJob.class)).setUserInitiated(true) // Android's own way for a
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED).setEstimatedNetworkBytes(Math.max(1, size(c, kind)), 1_000_000).build()); // long download you asked for: it goes on with the app closed
        kick(c, false);
    }
    /** How big it is in OneDrive, how many files, and how much of it is here already. -1 when it isn't known yet. */
    static long size(Context c, String kind) { return saved(c).getLong("size." + kind, -1); }
    static int count(Context c, String kind) { return saved(c).getInt("count." + kind, 0); }
    static long have(Context c, String kind) { return saved(c).getLong("have." + kind, 0); }
    static long free(Context c) { return c.getFilesDir().getUsableSpace(); }

    // ---- what to show

    private static void tell(String s) { doing = s; for (Runnable w : watch) w.run(); }
    static boolean running() { return running; }
    static String doing() { return doing; }
    static long last(Context c) { return saved(c).getLong("last", 0); }
    static String via(Context c) { return saved(c).getString("via", ""); }
    static String trouble(Context c) { return saved(c).getString("trouble", ""); }

    /** Written here, and not in OneDrive yet. */
    static synchronized Set<String> waiting(Context c) { return new TreeSet<>(saved(c).getStringSet("waiting", new HashSet<>())); }
    private static synchronized void waiting(Context c, String path, boolean on) {
        Set<String> all = waiting(c);
        if (on ? all.add(path) : all.remove(path)) saved(c).edit().putStringSet("waiting", all).commit();
    }

    /** What you have to choose about: {"<path>": {here, there (check values, there may be none), mine, theirs (times)}}. */
    static JSONObject asks(Context c) { try { return new JSONObject(saved(c).getString("asks", "{}")); } catch (JSONException e) { return new JSONObject(); } }

    /** Your choice: mine, theirs, or both. It counts only for the two versions you were asked about (their check values): false when one has changed since. */
    static boolean answer(Context c, String path, String which, String here, String there) {
        synchronized (Sync.class) {
            JSONObject a = asks(c), q = a.optJSONObject(path);
            if (q == null || !q.optString("here").equals(here) || !q.optString("there").equals(there)) return false;
            try { q.put("pick", which); } catch (JSONException e) { return false; }
            saved(c).edit().putString("asks", a.toString()).commit();
        }
        kick(c, false);
        return true;
    }

    /** For the main screen's page (android/page/tablet.js). */
    static String status(Context c) {
        try {
            JSONObject q = asks(c), o = new JSONObject();
            int open = 0;
            for (java.util.Iterator<String> i = q.keys(); i.hasNext(); ) if (!q.getJSONObject(i.next()).has("pick")) open++;
            return o.put("on", Drive.signedIn(c)).put("ready", Store.ready(c)).put("running", running).put("doing", doing).put("last", last(c)).put("trouble", trouble(c))
                .put("waiting", waiting(c).size()).put("asks", open).toString();
        } catch (JSONException e) { return "{}"; }
    }

    // ---- one run

    /** Make both sides the same, as far as it can. Only ever one at a time (line). */
    private static void run(Context c, boolean all, boolean job) {
        if (!Drive.signedIn(c)) { tell(""); return; }
        String wrong = "";
        running = true;
        stop = false;
        newer = null;
        ran = android.os.SystemClock.elapsedRealtime();
        try {
            android.net.ConnectivityManager net = c.getSystemService(android.net.ConnectivityManager.class);
            if (net.getActiveNetwork() == null) throw new IOException("This device is offline.");
            Net.use(c, false);
            Update.quietly(c);
            tell("Looking through your OneDrive.");
            int n = 0;
            while (n < 4 && new Sync(c).pass(all && n == 0)) n++; // again after the first time, or when a file changed meanwhile
            if (n == 4) throw new IOException("Your OneDrive kept changing meanwhile. It's tried again soon.");
            saved(c).edit().putLong("last", System.currentTimeMillis()).putString("via", Net.name(c)).commit();
            Kept.tidy(c);
        } catch (IOException e) { wrong = plain(e); }
        catch (JSONException | RuntimeException e) { android.util.Log.e("pane", "sync", e); wrong = "Syncing stopped: " + e; }
        if (!stop) saved(c).edit().putString("trouble", wrong).commit();
        if (!job && !waits(c)) c.getSystemService(JobScheduler.class).cancel(SOON);
        if (!job && !left(c)) c.getSystemService(JobScheduler.class).cancel(LARGE);
        if (!job) schedule(c);
        running = false;
        ran = android.os.SystemClock.elapsedRealtime();
        tell("");
        MainActivity.poke();
    }

    static String plain(IOException e) { return e instanceof Drive.Trouble || e instanceof Drive.Missing || e.getClass() == IOException.class ? e.getMessage() : "That didn't work: " + e; }

    private final Context c;
    private final File root;
    private final boolean ready;
    private JSONObject state, files, folders; // files: b (the check value both had), and h, s, t (the file's own here, with the size and time it's for)
    private final TreeSet<String> failed = new TreeSet<>(), chosen = new TreeSet<>(); // chosen: where this device's takes the place of a changed one in OneDrive, because you said so
    private int done;
    private boolean again;
    private volatile boolean over; // it's ending, maybe because one file went wrong: whatever else is still on its way stops too

    private Sync(Context c) throws JSONException { this.c = c; root = Store.here(c); ready = Store.ready(c); read(); }

    /** One time through. Whether it should go again right away. */
    private boolean pass(boolean all) throws IOException, JSONException {
        ExecutorService pool = Executors.newFixedThreadPool(AT_ONCE);
        try {
            long now = System.currentTimeMillis();
            boolean every = all || Math.abs(now - state.optLong("full")) > ALL;
            TreeMap<String, Drive.Item> there = find(pool, every);
            if (there.isEmpty()) throw new IOException("There was nothing in " + where(c) + " in your OneDrive, so nothing was changed.");
            if (every) state.put("full", now);
            write();
            tellFar(there);

            TreeMap<String, File> here = files(root);
            TreeSet<String> paths = new TreeSet<>();
            long[] sizes = new long[2], have = new long[2];
            int[] counts = new int[2];
            for (Map.Entry<String, Drive.Item> e : there.entrySet()) {
                String k = kind(e.getKey());
                if (!k.isEmpty()) { int n = k.equals(BOOKS) ? 0 : 1; sizes[n] += e.getValue().size; counts[n]++; if (!wants(c, k)) continue; }
                paths.add(e.getKey());
            }
            TreeMap<String, String> down = new TreeMap<>(), extra = new TreeMap<>(); // and what's here now, which is all it may replace. Extra: what only comes if you want it
            for (String p : here.keySet()) {
                String k = kind(p);
                if (k == null) continue;
                if (!k.isEmpty() && !wants(c, k)) { new File(root, p).delete(); files.remove(p); continue; } // not wanted anymore. It's still in OneDrive
                paths.add(p);
            }
            List<String> up = new ArrayList<>();
            JSONObject before = asks(c), asks = new JSONObject();
            long size = 0, more = 0;
            for (String p : paths) {
                if (stop) throw stopped();
                Drive.Item i = there.get(p);
                if (i != null && i.hash.isEmpty()) { failed.add(p + " (OneDrive gave no check value)"); continue; }
                File f = new File(root, p);
                boolean yours = ready && yours(p);
                if (yours) waiting(c, p, false); // before it's looked at: written again after this, it waits again
                String h, b = base(p), t = i == null ? null : i.hash;
                try { h = f.isFile() ? hash(p, f) : null; } catch (IOException e) { if (yours) waiting(c, p, true); throw e; }
                Act a = decide(h, b, t, yours, own(p) || address(p));
                boolean open = ready && p.equals(WkshtActivity.open());
                if (a == Act.ASK) waiting(c, p, true); // from here on the network can go away, or the app can end, at any moment
                if (a == Act.ASK && b == null && i != null && Note.is(p) && empty(p, i)) a = Act.UP; // the computer made the pages meanwhile, and there's nothing on them
                if (a == Act.ASK) {
                    JSONObject q = before.optJSONObject(p);
                    if (q == null || !h.equals(q.optString("here")) || !(t == null ? "" : t).equals(q.optString("there"))) q = new JSONObject().put("here", h).put("there", t == null ? "" : t);
                    q.put("mine", f.lastModified()).put("theirs", i == null ? 0 : i.time);
                    String pick = q.optString("pick");
                    if (pick.equals("mine") || pick.equals("both") && t == null) { a = Act.UP; chosen.add(p); } // both, and there's none there now: the one here is all there is
                    else if (pick.isEmpty() || open) { asks.put(p, q); waiting(c, p, true); continue; } // nothing is touched
                    else if (pick.equals("both")) { if (!aside(p, h)) { again = true; continue; } h = null; a = Act.DOWN; again = true; }
                    else { a = t == null ? Act.DROP : Act.DOWN; asks.put(p, q); waiting(c, p, true); } // until it's done (settled): you may open it first, or the network may go
                }
                switch (a) {
                    case SAME: base(p, h); break;
                    case FORGET: files.remove(p); break;
                    case DROP: drop(p, h); break;
                    case UP: if (!open || WkshtActivity.goes()) up.add(p); waiting(c, p, true); break;
                    case DOWN:
                        if (open && !WkshtActivity.rests()) { newer = p; break; }
                        if (kind(p).isEmpty()) { down.put(p, h == null ? "" : h); size += i.size; } else { extra.put(p, h == null ? "" : h); more += i.size; }
                        break;
                    default:
                }
            }
            write();
            synchronized (Sync.class) {
                JSONObject newer = asks(c); // a choice made while this ran
                for (java.util.Iterator<String> k = asks.keys(); k.hasNext(); ) { String p = k.next(); JSONObject n = newer.optJSONObject(p); if (n != null && n.has("pick") && n.optString("here").equals(asks.getJSONObject(p).optString("here")) && n.optString("there").equals(asks.getJSONObject(p).optString("there"))) { asks.put(p, n); if (!p.equals(WkshtActivity.open())) again = true; } }
                saved(c).edit().putString("asks", asks.toString()).commit();
            }

            for (int n = 0; n < up.size(); n++) { // what you wrote goes first
                tell("Uploading: " + (n + 1) + " of " + up.size() + ".");
                send(up.get(n), there.get(up.get(n)));
                write();
            }
            if (free(c) < size + ROOM) throw new IOException("There isn't enough free space on this device for " + mb(size) + " from OneDrive.");
            fetch(pool, down, there, mb(size), false);
            if (ready) {
                long room = free(c);
                if (more > 0 && room < more + ROOM) failed.add("the books or vids you chose (" + mb(more) + ", and this device has " + mb(room) + " free)");
                else if (more > 0) { saved(c).edit().putInt("left", extra.size()).commit(); if (Net.may(c, true)) fetch(pool, extra, there, mb(more), true); }
                int left = 0;
                for (String p : extra.keySet()) if (!new File(root, p).isFile()) left++;
                saved(c).edit().putInt("left", room < more + ROOM ? 0 : left).commit();
            }
            empty(root);
            for (Map.Entry<String, File> e : files(root).entrySet()) { String k = kind(e.getKey()); if (k != null && !k.isEmpty()) have[k.equals(BOOKS) ? 0 : 1] += e.getValue().length(); }
            saved(c).edit().putLong("size." + BOOKS, sizes[0]).putLong("size." + VIDS, sizes[1]).putInt("count." + BOOKS, counts[0]).putInt("count." + VIDS, counts[1])
                .putLong("have." + BOOKS, have[0]).putLong("have." + VIDS, have[1]).commit();
            if (!failed.isEmpty()) throw new IOException(failed.size() + (failed.size() == 1 ? " file" : " files") + " couldn't be synced: " + String.join(", ", failed));
            if (!ready) { Store.begin(c); return true; } // everything is here, so what you make here counts from now on
            return again;
        } finally {
            over = true;
            pool.shutdownNow();
            try { pool.awaitTermination(LONGEST, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException e) { /* the app is ending */ } // or it would still be putting files here while the next one runs
        }
    }

    /** Download these files, a few at once. Big ones you only wanted make way when there's something newer to do, and carry on after it. */
    private void fetch(ExecutorService pool, TreeMap<String, String> down, TreeMap<String, Drive.Item> there, String total, boolean extra) throws IOException {
        done = 0;
        List<Callable<Void>> jobs = new ArrayList<>();
        for (Map.Entry<String, String> e : down.entrySet()) jobs.add(() -> {
            if (extra && queued.get()) return null;
            String wrong = fetch(e.getKey(), there.get(e.getKey()), e.getValue());
            synchronized (this) {
                if (wrong != null) failed.add(wrong);
                tell("Downloading: " + ++done + " of " + down.size() + " files (" + total + " in all).");
                write();
            }
            return null;
        });
        if (!jobs.isEmpty()) tell("Downloading: 0 of " + down.size() + " files (" + total + " in all).");
        each(pool, jobs);
    }

    // ---- one file

    /** Download one file beside its place, check it, and only then put it there, as long as nothing was written here since. Gives its name if it couldn't. */
    private String fetch(String path, Drive.Item i, String was) throws IOException, JSONException {
        File part = part(i.id);
        String why = "";
        try {
            for (int n = 0; n < TRIES; n++) {
                if (over) throw stopped();
                try {
                    Drive.Item now = n == 0 ? i : patient(() -> Drive.item(c, i.id)); // it may have been saved again since
                    patient(() -> { Drive.download(c, now.id, part, !kind(path).isEmpty(), () -> stop || over); return null; });
                    if (part.length() != now.size || !hash(part).equals(now.hash)) { why = "came through damaged"; continue; }
                    if (ready && path.equals(WkshtActivity.open())) { if (!WkshtActivity.take(path, () -> swap(path, was, part, now.hash))) newer = path; }
                    else synchronized (Store.class) { if (free(path, was)) swap(path, was, part, now.hash); }
                    return null;
                } catch (Drive.Trouble e) { throw e; }
                catch (Drive.Missing e) { again = true; return null; } // gone from OneDrive meanwhile
                catch (IOException e) { if (stop || over) throw e; why = String.valueOf(e.getMessage()); }
            }
            return path + " (" + why + ")";
        } finally { part.delete(); }
    }

    /** Whether a file here may be replaced: it isn't open, and it's still what it was. */
    private boolean free(String path, String was) throws IOException {
        if (ready && path.equals(WkshtActivity.open())) return false;
        File f = new File(root, path);
        return was.isEmpty() ? !f.exists() : f.isFile() && hash(f).equals(was);
    }

    interface Swap { boolean done() throws IOException, JSONException; }
    /** Put the one that came in its place, if what's there is still what it was. */
    private boolean swap(String path, String was, File part, String h) throws IOException, JSONException {
        synchronized (Store.class) {
            File f = new File(root, path);
            if (was.isEmpty() ? f.exists() : !f.isFile() || !hash(f).equals(was)) return false;
            keep(path);
            place(part, path);
            known(path, h);
            settled(path);
            return true;
        }
    }

    /** Whether the notes pages in OneDrive have nothing on them. */
    private boolean empty(String path, Drive.Item i) throws IOException {
        if (i.size > 50_000) return false;
        File part = part("empty " + path);
        try {
            patient(() -> { Drive.download(c, i.id, part, false, () -> stop); return null; });
            return hash(part).equals(i.hash) && Note.empty(part);
        } catch (Drive.Missing e) { return false; }
        finally { part.delete(); }
    }

    private void drop(String path, String was) throws IOException { synchronized (Store.class) { if (free(path, was)) { if (!added(path)) keep(path); new File(root, path).delete(); synchronized (this) { files.remove(path); } settled(path); } } }

    /** OneDrive's took the place of the one here, or it's gone from both: nothing of this one is waiting anymore. */
    private void settled(String path) {
        if (!yours(path)) return;
        waiting(c, path, false);
        synchronized (Sync.class) {
            JSONObject a = asks(c);
            if (a.remove(path) != null) saved(c).edit().putString("asks", a.toString()).commit();
        }
    }

    /** A wksht here is about to be replaced or taken away: if there's writing on it, a copy stays for a while (Kept). */
    private void keep(String path) throws IOException {
        File f = new File(root, path);
        if (ready && yours(path) && path.endsWith(".pdf") && f.isFile() && Store.written(f)) Kept.put(c, path, f, false);
    }

    /** The same for OneDrive's, when you chose this device's. */
    private void keepTheirs(String path, Drive.Item i) throws IOException {
        File part = part("theirs " + path);
        try {
            patient(() -> { Drive.download(c, i.id, part, false, () -> stop); return null; });
            if (!hash(part).equals(i.hash)) throw new Drive.Changed();
            if (Store.written(part)) Kept.put(c, path, part, true);
        } finally { part.delete(); }
    }

    /** Keep both: the one from here gets a name of its own beside it. */
    private boolean aside(String path, String was) throws IOException {
        synchronized (Store.class) {
            if (!free(path, was)) return false;
            File f = new File(root, path), to = Store.beside(f);
            Files.move(f.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE);
            waiting(c, place(root, to.toPath()), true);
            waiting(c, path, false); // it goes by its new name now
            return true;
        }
    }

    /** Take one file up. OneDrive refuses it if its own changed since it was looked at, and then the next time through sorts it out. */
    private void send(String path, Drive.Item i) throws IOException, JSONException {
        File part = part(path);
        try {
            Files.copy(new File(root, path).toPath(), part.toPath(), StandardCopyOption.REPLACE_EXISTING); // you may go on writing meanwhile
            if (part.length() == 0) { failed.add(path + " (it's empty)"); return; }
            String h = hash(part);
            if (i != null && chosen.contains(path)) keepTheirs(path, i);
            Drive.Item now = patient(() -> Drive.upload(c, where(c) + "/" + path, i, part, () -> stop));
            if (!now.hash.equals(h)) { failed.add(path + " (came through damaged)"); return; } // what's here isn't touched
            base(path, h);
            WkshtActivity.went(path);
            reread(path); // what was seen there is the version before this one
            if (h.equals(hash(new File(root, path)))) waiting(c, path, false);
        } catch (Drive.Changed | Drive.Missing e) { again = true; reread(path); }
        finally { part.delete(); }
    }

    /** Have the folder of a file read again the next time. */
    private void reread(String path) throws IOException { folders.remove(path.substring(0, path.lastIndexOf('/'))); write(); }

    private File part(String name) { return new File(c.getCacheDir(), "onedrive." + Integer.toHexString(name.hashCode()) + "." + name.replaceAll("[^A-Za-z0-9]", "").replaceFirst("^.*(.{20})$", "$1") + ".part"); }

    private void place(File part, String path) throws IOException {
        File to = new File(root, path);
        Files.createDirectories(to.toPath().getParent());
        Files.move(part.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    // ---- what's in OneDrive

    /** What a file is: "" for what always comes, BOOKS, VIDS, or null for what never does. */
    static String kind(String path) {
        if (path.startsWith(SYNC + "/added/")) return added(path) ? "" : null; // another device's are for the computer only
        if (path.startsWith(SYNC + "/")) return path.endsWith(".apk") ? null : ""; // the app comes from GitHub (Update)
        String[] p = path.split("/", 4);
        if (p.length < 3 || p[0].equals(PANE)) return null;
        String n = path.substring(path.lastIndexOf('/') + 1);
        if (p[1].equals("product")) return n.endsWith(".notes.md") ? null : ""; // those are what you typed, made into a page by the computer
        if (p[1].equals("source")) return n.equals("original.pdf") || n.endsWith(".md") || n.endsWith(".url") ? null : BOOKS; // the whole book has the same pages as its chapters
        return path.startsWith(p[0] + "/_untracked/source/vids/") ? VIDS : null;
    }

    /** Which folders to go into. */
    private static boolean into(String at, String name) {
        String p = at.isEmpty() ? name : at + "/" + name;
        return !name.startsWith(".") && (at.isEmpty() || p.equals(SYNC) || p.startsWith(SYNC + "/") || !p.startsWith(PANE + "/")
            && p.matches("[^/]+/(product(/.*)?|source(/.*)?|_untracked(/source(/vids(/.*)?)?)?)"));
    }

    /** Every file there is to have, by its place in "current". OneDrive says which folders something changed in since the last time, and only those are read again. */
    private TreeMap<String, Drive.Item> find(ExecutorService pool, boolean every) throws IOException, JSONException {
        TreeMap<String, Drive.Item> all = new TreeMap<>();
        Set<String> changed = new HashSet<>();
        String mark = state.optString("mark"), next = null;
        if (!every && !mark.isEmpty() && folders.has("")) try { next = patient(() -> Drive.since(c, mark, changed)); } catch (Drive.Over e) { /* everything, then */ }
        JSONObject old = next == null ? new JSONObject() : folders, seen = new JSONObject();
        if (next == null) next = patient(() -> Drive.since(c, "", new HashSet<>())); // before looking, so what changes meanwhile is seen the next time
        String top = old.has("") ? old.getJSONObject("").getString("id") : top();
        List<String> look = new ArrayList<>(), ids = new ArrayList<>();
        look.add("");
        ids.add(top);
        while (!look.isEmpty()) {
            List<Callable<JSONArray>> jobs = new ArrayList<>();
            for (int i = 0; i < look.size(); i++) {
                String at = look.get(i), id = ids.get(i);
                JSONObject had = old.optJSONObject(at);
                JSONArray in = had != null && id.equals(had.optString("id")) && !changed.contains(id) ? had.getJSONArray("in") : null;
                for (int k = 0; in != null && k < in.length(); k++) if (changed.contains(in.getJSONObject(k).optString("id"))) in = null;
                JSONArray same = in;
                jobs.add(() -> {
                    if (same != null) return same;
                    try { return patient(() -> Drive.list(c, id)); }
                    catch (Drive.Missing e) { throw new IOException("A folder in your OneDrive went away meanwhile, so nothing was changed: " + at); }
                });
            }
            List<JSONArray> found = each(pool, jobs);
            List<String> deeper = new ArrayList<>(), its = new ArrayList<>();
            for (int n = 0; n < found.size(); n++) {
                String at = look.get(n);
                seen.put(at, new JSONObject().put("id", ids.get(n)).put("in", found.get(n)));
                for (int k = 0; k < found.get(n).length(); k++) {
                    Drive.Item x = new Drive.Item(found.get(n).getJSONObject(k));
                    if (x.name.isEmpty() || x.name.equals(".") || x.name.equals("..") || x.name.contains("/")) throw new IOException("OneDrive has a file with a name this device can't use, so nothing was changed.");
                    String p = at.isEmpty() ? x.name : at + "/" + x.name;
                    if (x.folder) { if (into(at, x.name)) { deeper.add(p); its.add(x.id); } }
                    else if (x.file && kind(p) != null) all.put(p, x);
                }
            }
            look = deeper;
            ids = its;
        }
        folders = seen;
        state.put("folders", folders).put("mark", next);
        return all;
    }

    private String top() throws IOException {
        try { return patient(() -> Drive.at(c, place(c))).id; }
        catch (Drive.Missing e) { throw new IOException("There's no folder " + where(c) + " in your OneDrive, so nothing was changed. If you moved it, type its new place in Settings."); }
    }

    // ---- what isn't here, but can be had: the books and the vids

    private static File far(Context c) { return new File(c.getFilesDir(), "onedrive.far.json"); }
    private void tellFar(TreeMap<String, Drive.Item> there) throws JSONException, IOException {
        JSONObject all = new JSONObject();
        for (Map.Entry<String, Drive.Item> e : there.entrySet()) if (!kind(e.getKey()).isEmpty()) { Drive.Item i = e.getValue(); all.put(e.getKey(), new JSONObject().put("id", i.id).put("name", i.name).put("size", i.size).put("hash", i.hash)); }
        whole(far(c), all.toString());
    }
    /** Their places, for the main screen's page. */
    static String far(Context c, boolean on) {
        if (on) try { JSONArray n = new JSONObject(Store.text(far(c))).names(); if (n != null) return n.toString(); } catch (IOException | JSONException e) { /* no sync yet */ }
        return "[]";
    }
    /** One of them, or null: id, name, size, and hash. */
    static JSONObject seen(Context c, String path) { try { return new JSONObject(Store.text(far(c))).optJSONObject(path); } catch (IOException | JSONException e) { return null; } }

    /** Fetch one to open it now. Kept where Android clears up when it needs the room. Never on the main thread. */
    static File lend(Context c, String path) throws IOException {
        JSONObject i = seen(c, path);
        if (i == null) throw new IOException("That file isn't on this device yet.");
        return lend(c, i, VIDS.equals(kind(path))); // a book's chapter that you open comes over whatever you chose to sync over
    }

    /** OneDrive's version of a wksht that changed in both places, to look at. Only the one you're asked about, by its check value. Never on the main thread. */
    static File theirs(Context c, String path, String hash) throws IOException {
        if (!Net.may(c, false) && c.getSystemService(android.net.ConnectivityManager.class).isActiveNetworkMetered()) throw new IOException("OneDrive's version isn't on this device, and it can't come over this connection. You can compare them on Wi-Fi.");
        Drive.Item i;
        try { i = Drive.at(c, where(c) + "/" + path); } catch (Drive.Missing e) { i = null; }
        if (i == null || !i.hash.equals(hash)) { kick(c, false); throw new IOException("It changed in OneDrive again. You're asked again in a moment."); }
        return lend(c, i);
    }
    static File lend(Context c, Drive.Item i) throws IOException {
        try { return lend(c, new JSONObject().put("id", i.id).put("name", i.name).put("size", i.size).put("hash", i.hash), false); } catch (JSONException e) { throw new IOException(e); }
    }

    private static File lend(Context c, JSONObject i, boolean large) throws IOException {
        if (!Drive.signedIn(c)) throw new IOException("Sign in to OneDrive first, in Settings.");
        File to = new File(c.getCacheDir(), "lent/" + i.optString("hash").replaceAll("[^A-Za-z0-9]", "_") + "/" + i.optString("name"));
        if (to.isFile()) return to;
        if (c.getSystemService(android.net.ConnectivityManager.class).isActiveNetworkMetered() && !Net.may(c, large)) throw new IOException("That file isn't on this device, and this connection may charge for data. It opens on Wi-Fi.");
        to.getParentFile().mkdirs();
        File part = File.createTempFile("lent", ".part", c.getCacheDir());
        try {
            Drive.download(c, i.optString("id"), part, large, () -> false);
            if (part.length() != i.optLong("size") || !hash(part).equals(i.optString("hash"))) { kick(c, false); throw new IOException("That file changed in OneDrive, or came through damaged. Try again in a moment."); }
            Files.move(part.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            return to;
        } finally { part.delete(); }
    }

    /** Do them all, a few at once. The first real trouble ends it. */
    private static <T> List<T> each(ExecutorService pool, List<Callable<T>> jobs) throws IOException {
        List<Future<T>> f = new ArrayList<>();
        for (Callable<T> j : jobs) f.add(pool.submit(() -> { if (stop) throw stopped(); return j.call(); }));
        List<T> all = new ArrayList<>();
        try {
            for (Future<T> x : f) all.add(x.get());
        } catch (ExecutionException e) {
            pool.shutdownNow();
            if (e.getCause() instanceof IOException) throw (IOException) e.getCause();
            throw new IOException(String.valueOf(e.getCause()), e);
        } catch (InterruptedException e) { throw stopped(); }
        return all;
    }

    private static IOException stopped() { return new IOException("Syncing was stopped, and carries on the next time."); }

    private interface Ask<T> { T ask() throws IOException; }

    /** Ask OneDrive, and wait when it says to: as long as it says, or longer each time. */
    private static <T> T patient(Ask<T> a) throws IOException {
        for (int n = 1; ; n++) {
            if (stop) throw stopped();
            try { return a.ask(); }
            catch (Drive.Trouble e) {
                if (e.wait < 0 || e.wait > LONGEST || n == TRIES) throw e;
                try { for (int i = 0; i < (e.wait > 0 ? e.wait : 2 << n) * 4 && !stop; i++) Thread.sleep(250); } catch (InterruptedException x) { throw stopped(); }
            }
        }
    }

    // ---- what's kept from one time to the next. Losing it loses nothing: a file that's the same on both sides is simply known again

    private File kept() { return new File(c.getFilesDir(), "onedrive.json"); }
    private void read() throws JSONException {
        try { state = new JSONObject(Store.text(kept())); } catch (IOException | JSONException e) { state = new JSONObject(); }
        files = state.optJSONObject("files");
        folders = state.optJSONObject("folders");
        if (files == null) state.put("files", files = new JSONObject());
        if (folders == null) state.put("folders", folders = new JSONObject());
    }
    private synchronized void write() throws IOException {
        whole(kept(), state.toString());
    }
    private static void whole(File f, String text) throws IOException {
        File tmp = new File(f.getPath() + ".tmp");
        Files.write(tmp.toPath(), text.getBytes(StandardCharsets.UTF_8));
        Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }
    private synchronized JSONObject entry(String path) throws JSONException { JSONObject o = files.optJSONObject(path); if (o == null) files.put(path, o = new JSONObject()); return o; }
    private synchronized String base(String path) { JSONObject o = files.optJSONObject(path); return o == null || !o.has("b") ? null : o.optString("b"); }
    private synchronized void base(String path, String h) throws JSONException { entry(path).put("b", h); }

    /** A file that just came is what OneDrive has: no need to read it all again. */
    private synchronized void known(String path, String h) throws JSONException { File f = new File(root, path); entry(path).put("b", h).put("h", h).put("s", f.length()).put("t", f.lastModified()); }

    /** A file's check value, worked out again only when its size or time changed. */
    private String hash(String path, File f) throws IOException, JSONException {
        long s = f.length(), t = f.lastModified();
        synchronized (this) { JSONObject o = files.optJSONObject(path); if (o != null && o.has("h") && o.optLong("s") == s && o.optLong("t") == t) return o.optString("h"); }
        String h = hash(f);
        synchronized (this) { entry(path).put("h", h).put("s", s).put("t", t); }
        return h;
    }

    /** OneDrive's own check value of a file (quickXorHash): each byte is mixed in 11 bits further round a ring of 160, then the length at the end. */
    static String hash(File f) throws IOException {
        byte[] ring = new byte[160], part = new byte[1 << 16], out = new byte[20];
        long size = 0;
        try (InputStream in = Files.newInputStream(f.toPath())) {
            for (int n; (n = in.read(part)) > 0; ) for (int i = 0; i < n; i++) ring[(int) (size++ % 160)] ^= part[i]; // it comes round every 160 bytes
        }
        for (int i = 0; i < 160; i++) {
            int bit = i * 11 % 160, v = (ring[i] & 255) << bit % 8;
            out[bit / 8] ^= (byte) v;
            out[(bit / 8 + 1) % 20] ^= (byte) (v >> 8);
        }
        for (int i = 0; i < 8; i++) out[12 + i] ^= (byte) (size >> 8 * i);
        return Base64.getEncoder().encodeToString(out);
    }

    /** Where a file is in a folder: "kite.101/product/...". */
    private static String place(File dir, Path p) { return dir.toPath().relativize(p).toString().replace(File.separatorChar, '/'); } // the tests run it on Windows too

    /** Every file in a folder, by its place there. A wksht that's saved meanwhile moves a file into place, and then they're listed again: never a list with something missing. */
    private static TreeMap<String, File> files(File dir) throws IOException {
        for (int left = 5; ; left--) {
            TreeMap<String, File> all = new TreeMap<>();
            if (dir == null || !dir.isDirectory()) return all;
            try (Stream<Path> in = Files.walk(dir.toPath())) {
                for (Path p : in.filter(Files::isRegularFile).collect(Collectors.toList())) all.put(place(dir, p), p.toFile());
                return all;
            } catch (UncheckedIOException e) { if (left == 0 || !(e.getCause() instanceof java.nio.file.NoSuchFileException)) throw e.getCause(); }
        }
    }

    /** Take away empty folders here. */
    private static void empty(File dir) {
        File[] in = dir.listFiles(File::isDirectory);
        if (in != null) for (File f : in) { empty(f); f.delete(); } // one with something in it stays
    }

    /** 1500000 -> "1.5 MB", as Android's own settings count. */
    static String mb(long n) { return n < 1_000_000 ? Math.max(1, n / 1000) + " KB" : n < 10_000_000 ? String.format(java.util.Locale.ROOT, "%.1f MB", n / 1e6) : n < 1_000_000_000 ? n / 1_000_000 + " MB" : String.format(java.util.Locale.ROOT, "%.1f GB", n / 1e9); }
}

package study.pane.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import org.json.JSONException;
import org.json.JSONObject;

/** Newer versions of this app. Each sync brings the one in OneDrive down with everything else, also with the app closed (SyncJob), and Settings can look for it right away.
 *  GitHub has the newest one for everyone, without a sign-in, and it's looked at then too. Only Android installs it, once you say so, and only when it's signed with the same key as this one. */
final class Update {
    private static final String LATEST = "https://github.com/ArrowOfTruth/study.pane/releases/latest/download"; // version.json says what's there: its version, size, and SHA-256
    static final String OURS = "update/study.pane.apk"; // where the one from GitHub is kept: not in what syncs, or a sync would put OneDrive's in its place
    private static final long OFTEN = 3_600_000, MOST = 300_000_000;

    /** A newer version that's here: its file, for Opener, and what it is. */
    static final class Newer { final String path, versionName; final long code; Newer(String path, PackageInfo p) { this.path = path; versionName = p.versionName; code = p.getLongVersionCode(); } }

    private static final java.util.Map<String, Object[]> read = new java.util.HashMap<>(); // what's in each file: reading it takes a moment, and Settings asks often

    /** The newest version that's here, if it's newer than this one, or null. */
    static synchronized Newer newer(Context c) {
        Newer best = null;
        for (String path : new String[] { Store.APK, OURS }) {
            File f = Store.file(c, path);
            if (f == null) continue;
            String now = f.lastModified() + "," + f.length();
            Object[] had = read.get(path);
            if (had == null || !had[0].equals(now)) read.put(path, had = new Object[] { now, c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0) });
            PackageInfo p = (PackageInfo) had[1];
            if (p != null && p.packageName.equals(c.getPackageName()) && p.getLongVersionCode() > (best == null ? code(c) : best.code)) best = new Newer(path, p);
        }
        return best;
    }
    private static PackageInfo mine(Context c) { try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0); } catch (PackageManager.NameNotFoundException e) { return null; } }
    static long code(Context c) { PackageInfo p = mine(c); return p == null ? 0 : p.getLongVersionCode(); }
    static String version(Context c) { PackageInfo p = mine(c); return p == null ? "?" : p.versionName; }

    /** When it was last looked for: by a sync, or from Settings. 0 when it never was. */
    static long looked(Context c) { return Math.max(Sync.last(c), c.getSharedPreferences("sync", Context.MODE_PRIVATE).getLong("looked", 0)); }

    /** Look now, on GitHub and in OneDrive, for this one file only, so it doesn't wait for a sync that's going on. It's enough when one of them answers. Never on the main thread. */
    static void look(Context c) throws IOException {
        android.net.ConnectivityManager net = c.getSystemService(android.net.ConnectivityManager.class);
        if (net.getActiveNetwork() == null) throw new IOException("This device is offline.");
        if (net.isActiveNetworkMetered()) throw new IOException("This connection may charge for data, so checking waits for Wi-Fi.");
        IOException wrong = null;
        try { github(c); } catch (IOException e) { wrong = e; }
        if (Drive.signedIn(c)) {
            try { onedrive(c); wrong = null; } catch (IOException e) { if (wrong != null) wrong = e; }
        }
        if (wrong != null) throw wrong;
        c.getSharedPreferences("sync", Context.MODE_PRIVATE).edit().putLong("looked", System.currentTimeMillis()).commit();
    }

    private static void onedrive(Context c) throws IOException {
        Drive.Item i;
        try { i = Drive.at(c, Sync.place(c) + "/" + Store.APK); } catch (Drive.Missing e) { throw new IOException("There's no copy of this app in your OneDrive."); }
        File here = Store.file(c, Store.APK);
        if (here != null && Sync.hash(here).equals(i.hash)) return;
        File from = Sync.lend(c, i), to = new File(Store.here(c), Store.APK);
        synchronized (Store.class) {
            Files.createDirectories(to.toPath().getParent());
            Files.move(from.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        }
    }

    /** With a sync: once an hour, and nothing is said when it doesn't work, since OneDrive brings updates too. */
    static void quietly(Context c) {
        android.content.SharedPreferences s = c.getSharedPreferences("sync", Context.MODE_PRIVATE);
        if (Math.abs(System.currentTimeMillis() - s.getLong("github", 0)) < OFTEN) return;
        try { github(c); s.edit().putLong("github", System.currentTimeMillis()).commit(); } catch (IOException e) { android.util.Log.i("pane", "GitHub: " + e.getMessage()); }
    }

    /** Get the version that's on GitHub, if it's newer than this one and any that's here. What came has to be exactly what version.json says. */
    private static synchronized void github(Context c) throws IOException {
        File to = new File(c.getFilesDir(), OURS), part = new File(c.getCacheDir(), "update.part");
        long newest = code(c);
        Newer have = newer(c);
        if (have != null) newest = have.code; else to.delete(); // it was installed
        String at = Drive.server(c, LATEST);
        try {
            get(at + "/version.json", part, 10_000);
            JSONObject o = new JSONObject(new String(Files.readAllBytes(part.toPath()), java.nio.charset.StandardCharsets.UTF_8));
            if (o.getLong("version") <= newest) return;
            get(at + "/study.pane.apk", part, MOST);
            if (part.length() != o.getLong("size") || !sha(part).equals(o.getString("sha256"))) throw new IOException("The new version came through damaged. Try again in a moment.");
            Files.createDirectories(to.toPath().getParent());
            Files.move(part.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (JSONException e) { throw new IOException("GitHub's answer couldn't be read."); }
        finally { part.delete(); }
    }

    private static void get(String from, File to, long most) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(from).openConnection(); // it goes on where GitHub points, only ever encrypted
        try (java.io.OutputStream out = new java.io.FileOutputStream(to)) {
            h.setConnectTimeout(15_000);
            h.setReadTimeout(30_000);
            h.setUseCaches(false);
            if (h.getResponseCode() != 200) throw new IOException("GitHub has no newer version to give now (" + h.getResponseCode() + ").");
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[1 << 16];
                long all = 0;
                for (int n; (n = in.read(b)) > 0; ) { if ((all += n) > most) throw new IOException("GitHub's answer is too big."); out.write(b, 0, n); }
            }
        } catch (java.net.UnknownHostException | java.net.SocketException | java.net.SocketTimeoutException e) { throw new IOException("GitHub can't be reached now. Try again later."); }
        finally { h.disconnect(); }
    }

    private static String sha(File f) throws IOException {
        try (InputStream in = new java.io.FileInputStream(f)) {
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) d.update(b, 0, n);
            StringBuilder s = new StringBuilder();
            for (byte x : d.digest()) s.append(String.format("%02x", x));
            return s.toString();
        } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    /** Ask whether to install the newer version. */
    static void ask(Activity a) {
        Newer p = newer(a);
        if (p == null || a.isFinishing() || a.isDestroyed()) return;
        Opener.still(new AlertDialog.Builder(a).setTitle("Update Study Pane?")
            .setMessage("A newer version is here: " + p.versionName + "\nYou have: " + version(a) + "\n\nAndroid will ask you to confirm. Your progress stays.")
            .setPositiveButton("Install", (d, i) -> Opener.open(a, p.path)).setNegativeButton("Later", null).create());
    }
}

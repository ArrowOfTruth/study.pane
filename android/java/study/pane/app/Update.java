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

/** Newer versions of this app. They come from GitHub, where the newest one is for everyone, without a sign-in: a sync looks for one, also with the app closed (SyncJob), and Settings can
 *  look right away. Only Android installs it, once you say so, and only when it's signed with the same key as this one. */
final class Update {
    static final String REPO = "https://github.com/ArrowOfTruth/study.pane";
    private static final String LATEST = REPO + "/releases/latest/download"; // version.json says what's there: its version, size, and SHA-256
    static final String OURS = "update/study.pane.apk"; // where it's kept until it's installed: not in what syncs
    private static final long OFTEN = 1_800_000, MOST = 300_000_000;

    /** A newer version that's here. */
    static final class Newer { final String versionName; final long code; Newer(PackageInfo p) { versionName = p.versionName; code = p.getLongVersionCode(); } }

    private static String of = ""; // which file it was read from: reading it takes a moment, and Settings asks often
    private static PackageInfo in;

    /** The version that's here, if it's newer than this one, or null. */
    static synchronized Newer newer(Context c) {
        File f = Store.file(c, OURS);
        if (f == null) return null;
        String now = f.lastModified() + "," + f.length();
        if (!of.equals(now)) { in = c.getPackageManager().getPackageArchiveInfo(f.getPath(), 0); of = now; }
        return in != null && in.packageName.equals(c.getPackageName()) && in.getLongVersionCode() > code(c) ? new Newer(in) : null;
    }
    private static PackageInfo mine(Context c) { try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0); } catch (PackageManager.NameNotFoundException e) { return null; } }
    static long code(Context c) { PackageInfo p = mine(c); return p == null ? 0 : p.getLongVersionCode(); }
    static String version(Context c) { PackageInfo p = mine(c); return p == null ? "?" : p.versionName; }

    /** When it was last looked for: by a sync, or from Settings. 0 when it never was. */
    static long looked(Context c) { return c.getSharedPreferences("sync", Context.MODE_PRIVATE).getLong("github", 0); }

    /** Look now. Never on the main thread. */
    static void look(Context c) throws IOException {
        android.net.ConnectivityManager net = c.getSystemService(android.net.ConnectivityManager.class);
        if (net.getActiveNetwork() == null) throw new IOException("This device is offline.");
        if (net.isActiveNetworkMetered()) throw new IOException("This connection may charge for data, so checking waits for Wi-Fi.");
        github(c);
    }

    /** With a sync, before anything else, so a version that puts syncing right arrives even when syncing doesn't work. When this doesn't work, nothing is said: the next sync tries again. */
    static void quietly(Context c) {
        if (Math.abs(System.currentTimeMillis() - looked(c)) < OFTEN) return;
        try { github(c); } catch (IOException e) { android.util.Log.i("pane", "GitHub: " + e.getMessage()); }
    }

    /** Get the version that's on GitHub, if it's newer than this one and the one that's here. What came has to be exactly what version.json says. */
    private static synchronized void github(Context c) throws IOException {
        File to = new File(c.getFilesDir(), OURS), part = new File(c.getCacheDir(), "update.part");
        long newest = code(c);
        Newer have = newer(c);
        if (have != null) newest = have.code; else to.delete(); // it was installed
        String at = Drive.server(c, LATEST);
        try {
            get(c, at + "/version.json", part, 10_000);
            JSONObject o = new JSONObject(new String(Files.readAllBytes(part.toPath()), java.nio.charset.StandardCharsets.UTF_8));
            if (o.getLong("version") > newest) {
                get(c, at + "/study.pane.apk", part, MOST);
                if (part.length() != o.getLong("size") || !sha(part).equals(o.getString("sha256"))) throw new IOException("The new version came through damaged. Try again in a moment.");
                Files.createDirectories(to.toPath().getParent());
                Files.move(part.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            }
            c.getSharedPreferences("sync", Context.MODE_PRIVATE).edit().putLong("github", System.currentTimeMillis()).commit();
        } catch (JSONException e) { throw new IOException("GitHub's answer couldn't be read."); }
        finally { part.delete(); }
    }

    private static void get(Context c, String from, File to, long most) throws IOException {
        android.net.Network on = Drive.free(c);
        HttpURLConnection h = (HttpURLConnection) on.openConnection(new URL(from)); // it goes on where GitHub points, only ever encrypted
        try (java.io.OutputStream out = new java.io.FileOutputStream(to)) {
            h.setConnectTimeout(15_000);
            h.setReadTimeout(30_000);
            h.setUseCaches(false);
            if (h.getResponseCode() != 200) throw new IOException("GitHub has no newer version to give now (" + h.getResponseCode() + ").");
            try (InputStream in = h.getInputStream()) {
                byte[] b = new byte[1 << 16];
                long all = 0;
                for (int n; (n = in.read(b)) > 0; ) { if ((all += n) > most) throw new IOException("GitHub's answer is too big."); Drive.stay(c, on); out.write(b, 0, n); }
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
            .setPositiveButton("Install", (d, i) -> Opener.open(a, OURS)).setNegativeButton("Later", null).create());
    }
}

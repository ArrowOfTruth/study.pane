package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.File;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.Collections;
import java.util.TreeSet;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The vid or book that's open on your computer, straight from it over your own Wi-Fi. The pane there (follow.js) sends a small packet each second while
 *  one is open. This listens while the app is in front, and never answers. The packets are encrypted with a key that only the synced folder
 *  has, so nothing else on the network can read one or make one up. */
final class Follow {
    /** The vid: its key in the pane, its wksht, and the page that goes with where the vid is (0 if it has none). A book goes by its wksht's key. */
    static final class Vid {
        final String key, path;
        final int page;
        final boolean done;
        Vid(JSONObject o) throws JSONException {
            key = o.getString("key");
            path = o.getString("path");
            page = o.optInt("page");
            done = o.optBoolean("done");
        }
        boolean same(Vid v) { return v != null && key.equals(v.key) && path.equals(v.path) && page == v.page && done == v.done; }
    }

    static final String LINK = "study.pane/cloud.sync/tablet/link";
    private static final int PORT = 47402, SILENT = 8_000; // ms without a word before the vid counts as gone
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static Ear ear;
    private static Runnable heard;
    private static Vid now;
    static String acted; // the vid whose wksht was last opened for you, so leaving it doesn't bring it back

    static Vid vid() { return now; }
    private static volatile long word; // when the computer was last heard, by this device's clock
    private static volatile boolean keyed;
    /** How it's going, in plain words, for Settings. */
    static String going(Context c) {
        return now != null ? (now.key.contains("|vid:") ? "a vid" : "a book") + " is open there now." : word != 0 ? "last heard from it at " + android.text.format.DateFormat.getTimeFormat(c).format(new java.util.Date(word)) + "."
            : !keyed ? "not ready yet. Open a vid or book on the computer once, then sync." : "nothing heard yet. Both need to be on the same Wi-Fi, with a vid or book open on the computer. Some school networks don't let devices reach each other.";
    }

    static boolean wanted(Context c) { return c.getSharedPreferences("settings", Context.MODE_PRIVATE).getBoolean("follow", true); }
    static void want(Context c, boolean on) { c.getSharedPreferences("settings", Context.MODE_PRIVATE).edit().putBoolean("follow", on).apply(); }

    /** A screen is in front: tell it whenever something changes. */
    static void start(Activity a, Runnable then) {
        main.removeCallbacks(stop);
        heard = then;
        if (ear == null) { ear = new Ear(a.getApplicationContext()); ear.start(); }
        then.run();
    }

    /** A screen went away. If no other one comes, stop listening. */
    static void stop(Runnable then) {
        if (heard == then) heard = null;
        main.removeCallbacks(stop);
        main.postDelayed(stop, 3000);
    }

    private static final Runnable stop = () -> {
        if (heard != null || ear == null) return;
        ear.end();
        ear = null;
        now = null;
    };

    private static final class Ear extends Thread {
        private final Context c;
        private volatile boolean over;
        private volatile DatagramSocket socket;
        private byte[] key;
        private long keyAt, latest; // latest: when the newest message was sent. An older one is late, or was sent again by someone else

        Ear(Context c) { super("follow"); this.c = c; setDaemon(true); }
        private File dir() { File r = Store.root(c); return r == null ? null : new File(r, LINK); } // not before the first sync

        void end() { over = true; interrupt(); DatagramSocket s = socket; if (s != null) s.close(); }

        private void tell(Vid v, boolean closed) {
            main.post(() -> {
                if (over) return;
                if (closed) acted = null; // closed there, so opening it again counts as new
                if (v == null ? now == null : v.same(now)) return;
                now = v;
                if (heard != null) heard.run();
            });
        }

        @Override public void run() {
            WifiManager.MulticastLock all = c.getSystemService(WifiManager.class).createMulticastLock("study.pane"); // or Wi-Fi drops what's sent to everyone
            all.setReferenceCounted(false);
            try { all.acquire(); } catch (RuntimeException e) { /* what's sent to this device alone still comes */ }
            byte[] b = new byte[4096];
            while (!over) {
                try (DatagramSocket s = new DatagramSocket(null)) {
                    socket = s;
                    s.setReuseAddress(true);
                    s.bind(new InetSocketAddress(PORT));
                    s.setSoTimeout(2_000);
                    long at = SystemClock.elapsedRealtime(), said = 0;
                    while (!over) {
                        long t = SystemClock.elapsedRealtime();
                        if (said == 0 || t - said > 30_000) { said = t; here(); key(); }
                        try {
                            DatagramPacket p = new DatagramPacket(b, b.length);
                            s.receive(p);
                            JSONObject o = open(p);
                            if (o == null) continue;
                            at = SystemClock.elapsedRealtime();
                            tell(o.has("key") ? new Vid(o) : null, !o.has("key"));
                        } catch (SocketTimeoutException e) { /* nothing now */
                        } catch (JSONException | GeneralSecurityException | RuntimeException e) { /* not ours */ }
                        if (SystemClock.elapsedRealtime() - at > SILENT) tell(null, false);
                    }
                } catch (IOException e) { /* no network yet */ }
                if (!over) try { Thread.sleep(3_000); } catch (InterruptedException e) { /* over */ }
            }
            try { all.release(); } catch (RuntimeException e) { /* never had it */ }
        }

        /** 12 random bytes, then the text encrypted with AES-256-GCM: a changed or made-up one fails. Null if it's an old one, or there's no key yet. */
        private JSONObject open(DatagramPacket p) throws GeneralSecurityException, JSONException {
            if (p.getLength() < 29 || key() == null) return null;
            Cipher k = Cipher.getInstance("AES/GCM/NoPadding");
            k.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, Arrays.copyOf(p.getData(), 12)));
            JSONObject o = new JSONObject(new String(k.doFinal(p.getData(), 12, p.getLength() - 12), StandardCharsets.UTF_8));
            long t = o.getLong("at");
            if (t <= latest) return null;
            latest = t;
            word = System.currentTimeMillis();
            return o;
        }

        private byte[] key() {
            File f = new File(dir(), "key.json");
            long t = f.lastModified();
            if (t == keyAt) return key;
            try {
                String s = new JSONObject(Store.text(f)).getString("key");
                byte[] b = new byte[32];
                for (int i = 0; i < 32; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
                key = b;
                keyAt = t;
                keyed = true;
            } catch (IOException | JSONException | RuntimeException e) { /* half synced */ }
            return key;
        }

        /** Leave this device's address for the computer, once the folder is there, whenever it changes. */
        private void here() {
            File dir = dir();
            if (dir == null || !dir.isDirectory()) return;
            try {
                TreeSet<String> at = new TreeSet<>();
                for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) if (n.isUp() && !n.isLoopback() && !n.isPointToPoint())
                    for (InetAddress a : Collections.list(n.getInetAddresses())) if (a instanceof Inet4Address && a.isSiteLocalAddress()) at.add(a.getHostAddress());
                File f = new File(dir, "at." + Store.device() + ".json");
                String text = new JSONObject().put("at", new JSONArray(at)).toString();
                if (at.isEmpty() || f.isFile() && Store.text(f).equals(text)) return;
                java.nio.file.Files.write(f.toPath(), text.getBytes(StandardCharsets.UTF_8));
                Sync.changed(c, LINK + "/" + f.getName());
            } catch (IOException | JSONException | RuntimeException e) { /* what's sent to everyone still comes */ }
        }
    }
}

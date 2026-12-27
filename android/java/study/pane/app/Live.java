package study.pane.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Network;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import org.json.JSONException;
import org.json.JSONObject;

/** What goes on by itself while any screen of the app is in front (App). It looks for news once a minute. And it keeps a line open to OneDrive, which says on it that something changed, as soon as it did.
 *  It doesn't say what, so the same look as always follows. The line is only a quicker sign: nothing depends on it, and one that breaks is opened again. Only on a connection it may use (Net).
 *  It's Microsoft's own offer for this (/me/drive/root/subscriptions/socketIo), and speaks Socket.IO 4 over a WebSocket, of which this is the little that's needed. */
final class Live {
    private static final int LOOK = 15_000, LEAVING = 3_000, GATHER = 1_000; // ms: how often it's seen whether the minute is over; between two screens of the app; for several messages at once
    private static final int FIRST = 5_000, MOST = 120_000, LATER = 600_000; // ms before it's tried again: at first, at most, and after OneDrive said no
    private static final long ANEW = 3_600_000, EARLY = 120_000; // ms: how long an address is used when OneDrive doesn't say, and how long before its end there's a new one

    private static final Handler main = new Handler(Looper.getMainLooper());
    private static Line line; // while a screen is in front
    private static Context c;

    private Live() { }

    /** A screen came to the front, or left it. On the main thread. */
    static void front(Context app, boolean on) {
        c = app;
        main.removeCallbacks(away);
        if (!on) { main.postDelayed(away, LEAVING); return; }
        if (line != null) return;
        line = new Line(app);
        line.start();
        main.post(look);
    }
    /** You chose what it syncs over: the line ends if it may not go on, and one that waited tries again. */
    static void again() { main.post(() -> { if (line == null) return; line.stay(); line.interrupt(); }); }
    private static final Runnable away = () -> { main.removeCallbacks(Live.look); if (line != null) line.end(); line = null; };
    private static final Runnable look = new Runnable() {
        @Override public void run() {
            Sync.look(c);
            if (line != null) line.stay();
            main.removeCallbacks(this);
            main.postDelayed(this, LOOK);
        }
    };
    private static final Runnable news = () -> Sync.kick(c, false);

    private static SharedPreferences saved(Context c) { return c.getSharedPreferences("sync", Context.MODE_PRIVATE); }

    /** For Settings. */
    static String going(Context c) {
        Line l = line;
        long told = saved(c).getLong("told", 0);
        return l == null || !l.on ? "" : " OneDrive tells this device when something changes" + (told == 0 ? "." : ", the last time on " + Kept.One.time(told) + ".");
    }

    /** The line, on a thread of its own. */
    private static final class Line extends Thread {
        private final Context c;
        private volatile boolean over, on;
        private volatile Socket socket;
        private volatile Network net;

        Line(Context c) { super("live"); this.c = c; setDaemon(true); }

        void end() { over = true; close(); interrupt(); }
        private void close() { on = false; Socket s = socket; socket = null; if (s != null) new Thread(() -> { try { s.close(); } catch (IOException e) { /* it's gone */ } }, "live ends").start(); } // it can wait for the network
        /** It ends when its connection may cost something by now. */
        void stay() { Network n = net; if (n != null && socket != null) try { Net.stay(c, n, false); } catch (IOException e) { close(); } }

        @Override public void run() {
            int wait = FIRST;
            while (!over) {
                long began = SystemClock.elapsedRealtime();
                boolean no = false;
                if (Drive.signedIn(c) && Store.ready(c)) try { listen(); }
                catch (Drive.Trouble | Drive.Missing e) { no = !(e instanceof Drive.Trouble) || ((Drive.Trouble) e).wait < 0 && Drive.signedIn(c) && online(); }
                catch (IOException | JSONException | RuntimeException e) { if (!over) android.util.Log.i("pane", "the line to OneDrive ended: " + e); }
                close();
                if (SystemClock.elapsedRealtime() - began > MOST) wait = FIRST; // it worked for a while
                try { if (!over) Thread.sleep(no ? LATER : wait); } catch (InterruptedException e) { if (over) return; wait = FIRST; continue; }
                wait = Math.min(MOST, 2 * wait);
            }
        }
        private boolean online() { return Net.may(c, false); }

        /** Open it, and hear what comes, until its address is about to end or something breaks. */
        private void listen() throws IOException, JSONException {
            JSONObject its = Drive.live(c);
            URI at = URI.create(its.optString("notificationUrl"));
            long now = SystemClock.elapsedRealtime(), left = ANEW;
            try { left = Math.min(left, java.time.Instant.parse(its.optString("expirationDateTime")).toEpochMilli() - System.currentTimeMillis() - EARLY); } catch (java.time.DateTimeException e) { /* it didn't say */ }
            long end = now + Math.max(left, EARLY);
            net = Net.use(c, false);
            Wire w = new Wire(net, at, s -> { socket = s; if (over) close(); });
            String space = at.getRawPath() == null || at.getRawPath().isEmpty() ? "/" : at.getRawPath();
            while (!over && SystemClock.elapsedRealtime() < end) {
                String s = w.read();
                if (s.isEmpty()) continue;
                char k = s.charAt(0);
                if (k == '0') { // open: how often it asks whether we're there. After that long without a word, it's gone
                    JSONObject o = new JSONObject(s.substring(1));
                    w.patience(o.optInt("pingInterval", 25_000) + o.optInt("pingTimeout", 60_000));
                    w.write("40");
                    if (!space.equals("/")) w.write("40" + space + ",");
                } else if (k == '2') { w.write("3" + s.substring(1)); Net.count(c, net, 200); } // still here
                else if (k == '1' || s.startsWith("41") || s.startsWith("44" + space)) throw new IOException("OneDrive closed it: " + s);
                else if (s.startsWith("40" + (space.equals("/") ? "" : space))) { on = true; main.post(news); tell(); } // what came meanwhile is looked for now
                else if (s.startsWith("42")) {
                    saved(c).edit().putLong("told", System.currentTimeMillis()).apply();
                    android.util.Log.i("pane", "OneDrive says that something changed");
                    if (!main.hasCallbacks(news)) main.postDelayed(news, GATHER);
                }
            }
        }
        private static void tell() { for (Runnable r : Sync.watch) r.run(); }
    }

    private interface Opened { void now(Socket s); }

    /** A WebSocket: the words that come on it, and the ones that go. */
    private static final class Wire {
        private final DataInputStream in;
        private final Socket socket;

        Wire(Network net, URI at, Opened opened) throws IOException {
            boolean safe = "https".equals(at.getScheme());
            String host = at.getHost();
            int port = at.getPort() > 0 ? at.getPort() : safe ? 443 : 80;
            if (host == null) throw new IOException("OneDrive gave no address for it.");
            Socket s = net.getSocketFactory().createSocket(); // it stays on that connection, and ends with it
            opened.now(s);
            s.connect(new InetSocketAddress(net.getByName(host), port), 15_000);
            s.setSoTimeout(20_000);
            if (safe) {
                SSLSocket t = (SSLSocket) ((SSLSocketFactory) SSLSocketFactory.getDefault()).createSocket(s, host, port, true);
                SSLParameters p = t.getSSLParameters();
                p.setEndpointIdentificationAlgorithm("HTTPS"); // that it's really that host
                t.setSSLParameters(p);
                t.startHandshake();
                opened.now(s = t);
            }
            socket = s;
            in = new DataInputStream(new BufferedInputStream(s.getInputStream()));
            byte[] b = new byte[16];
            new SecureRandom().nextBytes(b);
            String key = Base64.getEncoder().encodeToString(b), q = at.getRawQuery();
            s.getOutputStream().write(("GET /socket.io/?" + (q == null ? "" : q + "&") + "EIO=4&transport=websocket HTTP/1.1\r\nHost: " + host + (at.getPort() > 0 ? ":" + port : "")
                + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            String first = head(), same = "";
            for (String l; !(l = head()).isEmpty(); ) if (l.regionMatches(true, 0, "Sec-WebSocket-Accept:", 0, 21)) same = l.substring(21).trim();
            if (!first.matches("HTTP/1\\.1 101\\b.*")) throw new IOException("OneDrive's answer was " + first);
            try {
                byte[] h = MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII));
                if (!same.equals(Base64.getEncoder().encodeToString(h))) throw new IOException("something else answered for OneDrive");
            } catch (GeneralSecurityException e) { throw new IOException(e); }
        }
        void patience(int ms) throws IOException { socket.setSoTimeout(Math.max(10_000, Math.min(ms, 300_000))); }

        private String head() throws IOException {
            StringBuilder s = new StringBuilder();
            for (int c; (c = in.read()) != '\n'; ) { if (c < 0 || s.length() > 8192) throw new EOFException("no answer"); if (c != '\r') s.append((char) c); }
            return s.toString();
        }

        /** The next words, or none when it was only a sign that it's there. */
        String read() throws IOException {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            while (true) {
                int a = in.readUnsignedByte(), b = in.readUnsignedByte(), kind = a & 15;
                long n = b & 127;
                if (n == 126) n = in.readUnsignedShort(); else if (n == 127) n = in.readLong();
                if (n < 0 || n + all.size() > 1 << 20) throw new IOException("too long");
                byte[] mask = new byte[4], part = new byte[(int) n];
                if ((b & 128) != 0) in.readFully(mask);
                in.readFully(part);
                for (int i = 0; i < part.length; i++) part[i] ^= mask[i & 3];
                if (kind == 8) throw new EOFException("closed");
                if (kind == 9) { write(10, part); return ""; }
                if (kind == 10) return "";
                all.write(part);
                if ((a & 128) != 0) return new String(all.toByteArray(), StandardCharsets.UTF_8);
            }
        }
        void write(String s) throws IOException { write(1, s.getBytes(StandardCharsets.UTF_8)); }
        private void write(int kind, byte[] b) throws IOException {
            byte[] mask = new byte[4], out = new byte[b.length + (b.length < 126 ? 6 : 8)];
            if (b.length > 65_535) throw new IOException("too long");
            new SecureRandom().nextBytes(mask);
            int i = 0;
            out[i++] = (byte) (128 | kind);
            if (b.length < 126) out[i++] = (byte) (128 | b.length); else { out[i++] = (byte) (128 | 126); out[i++] = (byte) (b.length >> 8); out[i++] = (byte) b.length; }
            for (byte m : mask) out[i++] = m;
            for (int k = 0; k < b.length; k++) out[i++] = (byte) (b[k] ^ mask[k & 3]);
            socket.getOutputStream().write(out);
        }
    }
}

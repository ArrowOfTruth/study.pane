package study.pane.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Your OneDrive: signing in on Microsoft's own page, reading what's there, and uploading a file. There is nothing here that deletes, moves, or renames.
 *  Everything here but signIn() and the questions about the state waits for the network, so never call it on the main thread. */
final class Drive {
    /** The app's name at Microsoft, where it's registered for free. Not a secret: every app that signs in shows its own. */
    private static final String ID = "4207a0e2-a0a3-4e2b-8bf5-628398b72dfc", BACK = "msal" + ID + "://auth", MAY = "Files.ReadWrite offline_access";
    private static final String LOGIN = "https://login.microsoftonline.com/consumers/oauth2/v2.0", FILES = "https://graph.microsoft.com/v1.0";
    private static final String KEY = "onedrive", TOKEN = "token", GAVE = "gave", STATE = "state", PROOF = "proof";

    /** Something went wrong, said in plain words. */
    static final class Trouble extends IOException {
        final int wait; // seconds to wait before trying again, 0 if OneDrive didn't say how many, or -1 when trying again won't help
        Trouble(String s) { this(s, -1); }
        Trouble(String s, int wait) { super(s); this.wait = wait; }
    }
    /** The folder isn't there. */
    static final class Missing extends IOException { Missing() { super("That folder isn't in your OneDrive."); } }

    /** The file there isn't the one that was looked at anymore, so nothing was uploaded over it. */
    static final class Changed extends IOException { Changed() { super("It changed in OneDrive meanwhile."); } }
    /** OneDrive can't say what changed since that time: look at everything. */
    static final class Over extends IOException { Over() { super("OneDrive's list of what changed is out of date. It's looked through again soon."); } }

    static final class Item {
        final String name, id, hash, tag; // hash: OneDrive's check value of what's in the file (Sync.hash). tag: its version, other after any change
        final boolean folder, file;
        final long size, time; // time: when it was last changed
        Item(JSONObject x) {
            name = x.optString("name"); id = x.optString("id"); size = x.optLong("size"); tag = x.optString("eTag");
            folder = x.has("folder"); file = x.has("file");
            long t = 0;
            try { t = java.time.Instant.parse(x.optString("lastModifiedDateTime")).toEpochMilli(); } catch (java.time.DateTimeException e) { /* it didn't say */ }
            time = t;
            JSONObject f = x.optJSONObject("file"), h = f == null ? null : f.optJSONObject("hashes");
            hash = h == null ? "" : h.optString("quickXorHash");
        }
    }

    private static String pass; // lets the app in for about an hour. Kept in memory only
    private static long until;

    private static SharedPreferences saved(Context c) { return c.getSharedPreferences("onedrive", Context.MODE_PRIVATE); }

    /** The tests' stand-in for Microsoft, and for GitHub, only ever on the device itself. Only this app can write where it's kept, and nothing in it does. */
    static String server(Context c, String real) {
        String t = saved(c).getString("test.server", "");
        return t.matches("http://127\\.0\\.0\\.1:\\d+") ? t : real;
    }

    /** Signed in, and to all the app asks for now: until 2026.12.23 it was only reading. */
    static boolean signedIn(Context c) { return saved(c).contains(TOKEN) && MAY.equals(saved(c).getString(GAVE, "")); }

    // ---- signing in: Microsoft's page opens in the browser, and comes back to the app with a code that only this app can use

    /** Microsoft's page to sign in on. */
    static Uri signIn(Context c) {
        String state = random(), proof = random();
        saved(c).edit().putString(STATE, state).putString(PROOF, proof).commit(); // the app may be closed while the browser is in front
        try {
            String hash = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(proof.getBytes(StandardCharsets.US_ASCII)), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            return Uri.parse(server(c, LOGIN) + "/authorize").buildUpon().appendQueryParameter("client_id", ID).appendQueryParameter("response_type", "code")
                .appendQueryParameter("redirect_uri", BACK).appendQueryParameter("response_mode", "query").appendQueryParameter("scope", MAY)
                .appendQueryParameter("state", state).appendQueryParameter("code_challenge", hash).appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("prompt", "select_account").build();
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }

    /** Whether this is the answer to the last signIn(). Any app can send one, so one that wasn't asked for is ignored. */
    static boolean answers(Context c, Uri u) {
        String s = saved(c).getString(STATE, null);
        return u != null && u.isHierarchical() && u.toString().startsWith(BACK) && s != null && s.equals(u.getQueryParameter("state"));
    }

    /** Finish signing in with the answer. */
    static synchronized void finish(Context c, Uri u) throws IOException {
        if (!answers(c, u)) return;
        String proof = saved(c).getString(PROOF, ""), code = u.getQueryParameter("code"), no = u.getQueryParameter("error");
        saved(c).edit().remove(STATE).remove(PROOF).commit(); // it's good once
        if (code == null) throw new Trouble("access_denied".equals(no) ? "You didn't let the app in, so nothing changed." : "Microsoft didn't sign you in: " + first(u.getQueryParameter("error_description"), no));
        token(c, "grant_type", "authorization_code", "code", code, "redirect_uri", BACK, "code_verifier", proof);
    }

    /** Forget the sign-in on this device. */
    static synchronized void signOut(Context c) {
        pass = null;
        saved(c).edit().remove(TOKEN).remove(GAVE).remove(STATE).remove(PROOF).commit();
        try { KeyStore k = KeyStore.getInstance("AndroidKeyStore"); k.load(null); k.deleteEntry(KEY); } catch (GeneralSecurityException | IOException e) { /* nothing is locked with it anymore */ }
    }

    static final String AGAIN = "Microsoft needs you to sign in again";

    /** Trade a code, or the token from last time, for a new pass. */
    private static void token(Context c, String... with) throws IOException {
        StringBuilder b = new StringBuilder("client_id=" + ID + "&scope=" + Uri.encode(MAY));
        for (int i = 0; i < with.length; i += 2) b.append('&').append(with[i]).append('=').append(Uri.encode(with[i + 1]));
        Answer a = call(null, "POST", server(c, LOGIN) + "/token", null, "application/x-www-form-urlencoded", b.toString().getBytes(StandardCharsets.US_ASCII), null, null);
        if (a.status != 200) {
            String e = a.body.optString("error");
            if (a.status == 429 || a.status >= 500) throw new Trouble("Microsoft's sign-in is busy. Try again in a few minutes.");
            boolean over = e.equals("invalid_grant") || e.equals("interaction_required") || e.equals("consent_required");
            if (over) signOut(c);
            throw new Trouble((over ? AGAIN + ": " : "Microsoft didn't sign you in: ") + first(a.body.optString("error_description"), e));
        }
        String again = a.body.optString("refresh_token");
        try { if (!again.isEmpty()) saved(c).edit().putString(TOKEN, lock(again)).putString(GAVE, MAY).commit(); }
        catch (GeneralSecurityException e) { throw new IOException("This device couldn't keep the sign-in safe, so it wasn't kept (" + e.getMessage() + ").", e); }
        pass = a.body.optString("access_token");
        until = System.currentTimeMillis() + (a.body.optLong("expires_in", 3600) - 300) * 1000;
        if (pass.isEmpty() || !signedIn(c)) throw new Trouble("Microsoft's answer had no sign-in in it.");
    }

    /** The pass to send. Give the one that was refused, to get another. */
    private static synchronized String pass(Context c, String refused) throws IOException {
        if (pass != null && !pass.equals(refused) && System.currentTimeMillis() < until) return pass;
        String t = saved(c).getString(TOKEN, null);
        if (t == null) throw new Trouble("Sign in first.");
        try { t = unlock(t); } catch (GeneralSecurityException | RuntimeException e) { signOut(c); throw new Trouble(AGAIN + ": the sign-in kept on this device can't be read anymore."); }
        token(c, "grant_type", "refresh_token", "refresh_token", t);
        return pass;
    }

    // ---- reading

    private static final String WHAT = "$select=id,name,size,file,folder,eTag,lastModifiedDateTime";

    /** What's in a folder: as OneDrive gives it, for Item. */
    static JSONArray list(Context c, String id) throws IOException {
        JSONArray all = new JSONArray();
        String at = server(c, FILES), next = at + "/me/drive/items/" + Uri.encode(id) + "/children?" + WHAT + "&$top=200";
        while (!next.isEmpty()) {
            if (!next.startsWith(at + "/")) throw elsewhere(); // the pass goes to Microsoft only
            JSONObject o = get(c, next);
            JSONArray in = o.optJSONArray("value");
            if (in == null) throw new IOException("OneDrive's answer had no list in it, so nothing was changed."); // or it would look like an empty folder
            for (int i = 0; i < in.length(); i++) all.put(in.optJSONObject(i));
            next = o.optString("@odata.nextLink");
        }
        return all;
    }
    private static IOException elsewhere() { return new IOException("OneDrive's answer pointed somewhere else, so the app stopped."); }

    /** One file or folder as it is now, by its id, or by its place from the top of OneDrive. */
    static Item item(Context c, String id) throws IOException { return new Item(get(c, server(c, FILES) + "/me/drive/items/" + Uri.encode(id) + "?" + WHAT)); }
    static Item at(Context c, String path) throws IOException { return new Item(get(c, server(c, FILES) + "/me/drive/root:/" + Uri.encode(path, "/") + "?" + WHAT)); }

    /** The places, from the top of OneDrive, of every file with exactly this name. */
    static java.util.List<String> named(Context c, String name) throws IOException {
        java.util.List<String> all = new java.util.ArrayList<>();
        String at = server(c, FILES), next = at + "/me/drive/root/search(q='" + Uri.encode(name) + "')?$select=id,name,file&$top=200";
        while (!next.isEmpty()) {
            if (!next.startsWith(at + "/")) throw elsewhere();
            JSONObject o = get(c, next);
            JSONArray in = o.optJSONArray("value");
            for (int i = 0; in != null && i < in.length(); i++) {
                JSONObject x = in.optJSONObject(i);
                if (!name.equals(x.optString("name"))) continue; // it finds words in files too
                JSONObject up;
                try { up = get(c, at + "/me/drive/items/" + Uri.encode(x.optString("id")) + "?$select=id,name,parentReference").optJSONObject("parentReference"); } catch (Missing e) { continue; } // gone since
                String p = up == null ? "" : Uri.decode(up.optString("path"));
                int top = p.indexOf("root:/");
                if (top >= 0) all.add(p.substring(top + 6) + "/" + name);
            }
            next = o.optString("@odata.nextLink");
        }
        return all;
    }

    /** What changed anywhere in OneDrive since the mark it gave last time, as the ids of those items and the folders they're in. Gives the mark for the next
     *  time. Without a mark, only that. */
    static String since(Context c, String mark, java.util.Set<String> changed) throws IOException {
        String at = server(c, FILES), next = mark.isEmpty() ? at + "/me/drive/root/delta?token=latest" : mark;
        for (int n = 0; n < 20; n++) {
            if (!next.startsWith(at + "/")) throw elsewhere();
            JSONObject o = get(c, next);
            JSONArray in = o.optJSONArray("value");
            for (int i = 0; in != null && i < in.length(); i++) {
                JSONObject x = in.optJSONObject(i), up = x.optJSONObject("parentReference");
                changed.add(x.optString("id"));
                if (up != null) changed.add(up.optString("id"));
            }
            String end = o.optString("@odata.deltaLink");
            if (!end.isEmpty()) return end;
            next = o.optString("@odata.nextLink");
        }
        throw new Over(); // so much changed that looking at everything is quicker
    }

    /** Where OneDrive says that something changed, as soon as it did (Live): { notificationUrl, and until when it's good }. It only uses the pass a sync got: when Microsoft wants you to sign in again, it's the sync that hears it, and says so. */
    static JSONObject live(Context c) throws IOException {
        if (hold > android.os.SystemClock.elapsedRealtime()) throw new IOException("OneDrive wants to be left alone for a while");
        String p;
        synchronized (Drive.class) { p = System.currentTimeMillis() < until ? pass : null; }
        if (p == null) throw new IOException("no sync has signed in yet");
        Answer a = call(free(c), "GET", server(c, FILES) + "/me/drive/root/subscriptions/socketIo", p, null, null, null, null);
        if (a.status == 401) throw new IOException("the sign-in is over, which the next sync finds");
        if (a.status != 200) throw no(a);
        own(c, a.body.optString("notificationUrl", null));
        return a.body;
    }

    interface Stop { boolean now(); }

    /** Where what's in a file can be read, for a while, by anyone who has the address. */
    static String address(Context c, String id) throws IOException { return own(c, ask(c, server(c, FILES) + "/me/drive/items/" + Uri.encode(id) + "/content").to); }
    private static String own(Context c, String at) throws IOException {
        if (at == null || !(at.startsWith("https://") || at.startsWith(server(c, "https://") + "/"))) throw new IOException("OneDrive didn't say where the file goes.");
        return at;
    }

    /** Write what's in a file to a place on this device. OneDrive answers with an address that's good for a few minutes, and gets no pass. */
    static void download(Context c, String id, java.io.File to, Stop stop) throws IOException {
        android.net.Network on = free(c);
        HttpURLConnection h = (HttpURLConnection) on.openConnection(new URL(address(c, id)));
        try (java.io.OutputStream out = new java.io.FileOutputStream(to)) {
            h.setConnectTimeout(15_000);
            h.setReadTimeout(30_000);
            h.setUseCaches(false);
            h.setRequestProperty("Accept-Encoding", "identity");
            if (h.getResponseCode() != 200) { Answer a = new Answer(); a.status = h.getResponseCode(); a.wait = h.getHeaderField("Retry-After"); a.body = new JSONObject(); throw no(a); }
            try (InputStream in = h.getInputStream()) {
                byte[] part = new byte[1 << 16];
                for (int n; (n = in.read(part)) > 0 && !stop.now(); ) { out.write(part, 0, n); stay(c, on); }
            }
        } catch (java.net.UnknownHostException | java.net.SocketException e) { throw offline(); }
        finally { h.disconnect(); }
    }

    // ---- uploading

    private static final int PIECE = 32 * 327_680; // 10 MB: OneDrive wants every piece but the last to be a multiple of 320 KB, and under 60 MB

    /** Upload a file to its place, given from the top of OneDrive. Was: the file that's there now, which it replaces only if it's still that very version,
     *  or null for a new one, which never replaces anything. Gives the file as it is there now. */
    static Item upload(Context c, String path, Item was, java.io.File from, Stop stop) throws IOException {
        int cut = path.lastIndexOf('/');
        String at = server(c, FILES) + "/me/drive/items/" + (was != null ? Uri.encode(was.id) : Uri.encode(folder(c, path.substring(0, cut))) + ":/" + Uri.encode(path.substring(cut + 1)) + ":") + "/createUploadSession";
        if (was != null && was.tag.isEmpty()) throw new IOException("OneDrive didn't say which version is there, so nothing was uploaded.");
        Answer a = ask(c, at, "{\"item\":{\"@microsoft.graph.conflictBehavior\":\"" + (was == null ? "fail" : "replace") + "\"}}", was == null ? null : was.tag);
        String to = own(c, a.body.optString("uploadUrl", null));
        long all = from.length(), done = 0;
        try (java.io.RandomAccessFile in = new java.io.RandomAccessFile(from, "r")) {
            while (done < all) {
                byte[] b = new byte[(int) Math.min(PIECE, all - done)];
                in.readFully(b);
                if (stop.now()) { cancel(c, to); throw new IOException("Stopped."); }
                Answer x = call(free(c), "PUT", to, null, null, b, "bytes " + done + "-" + (done + b.length - 1) + "/" + all, null); // this address gets no pass
                done += b.length;
                if (done < all && x.status == 202) continue;
                if (done == all && (x.status == 200 || x.status == 201)) { Item i = new Item(x.body); return i.hash.isEmpty() ? item(c, i.id) : i; }
                if (x.status == 409 || x.status == 412) throw new Changed();
                cancel(c, to);
                throw no(x);
            }
        }
        throw new IOException("the file is empty");
    }
    private static void cancel(Context c, String to) { try { call(free(c), "DELETE", to, null, null, null, null, null); } catch (IOException e) { /* OneDrive clears it away by itself later */ } }

    /** The id of a folder, made if it isn't there. */
    private static String folder(Context c, String path) throws IOException {
        try { return at(c, path).id; } catch (Missing e) { /* made below */ }
        int cut = path.lastIndexOf('/');
        if (cut < 0) throw new Missing(); // never at the top of your OneDrive
        String in = folder(c, path.substring(0, cut));
        try { ask(c, server(c, FILES) + "/me/drive/items/" + Uri.encode(in) + "/children", "{\"name\":" + JSONObject.quote(path.substring(cut + 1)) + ",\"folder\":{},\"@microsoft.graph.conflictBehavior\":\"fail\"}", null); }
        catch (Changed e) { /* another device made it just now */ }
        return at(c, path).id;
    }

    // ---- asking

    private static JSONObject get(Context c, String url) throws IOException { return ask(c, url).body; }
    private static Answer ask(Context c, String url) throws IOException { return ask(c, url, null, null); }

    private static Answer ask(Context c, String url, String json, String only) throws IOException {
        long left = hold - android.os.SystemClock.elapsedRealtime();
        if (left > 0) throw busy((int) (left / 1000) + 1);
        String p = pass(c, null), how = json == null ? "GET" : "POST", type = json == null ? null : "application/json";
        byte[] b = json == null ? null : json.getBytes(StandardCharsets.UTF_8);
        Answer a = call(free(c), how, url, p, type, b, null, only);
        if (a.status == 401) a = call(free(c), how, url, pass(c, p), type, b, null, only);
        if (a.status == 200 || a.status == 201 || a.status == 302) return a;
        if (a.status == 409 || a.status == 412) throw new Changed();
        if (a.status == 410) throw new Over();
        throw no(a);
    }

    private static IOException no(Answer a) {
        if (a.status == 404) return new Missing();
        if (a.status == 429 || a.status == 503) {
            int s = a.wait != null && a.wait.matches("\\d{1,6}") ? Integer.parseInt(a.wait) : 0;
            hold = Math.max(hold, android.os.SystemClock.elapsedRealtime() + 1000L * s);
            return busy(s);
        }
        if (a.status >= 500 && a.status != 507) return new Trouble("OneDrive has a problem of its own just now (" + a.status + "). It's tried again later.", 0);
        JSONObject e = a.body.optJSONObject("error");
        if (a.status == 507) return new Trouble("Your OneDrive is full, so nothing more can be uploaded.");
        return new Trouble("OneDrive said no (" + a.status + (e == null ? "" : ", " + first(e.optString("message"), e.optString("code"))) + ").");
    }

    private static volatile long hold; // until when OneDrive wants to be left alone. It holds for every question, not just the one it was the answer to
    private static Trouble busy(int s) { return new Trouble("OneDrive asked the app to wait" + (s == 0 ? "" : " " + s + " seconds") + ". It's tried again after that.", s); }

    private static final class Answer { int status; JSONObject body; String wait, to; }

    private static Trouble offline() { return new Trouble("Microsoft can't be reached. Check that this device is online."); }

    // ---- never over a connection that can cost money. Everything the app fetches or sends asks here first, each time, since the Wi-Fi can go in the middle of a sync

    /** The connection to use now, if it's free. What's opened on it stays on it: it ends with it, and never goes on over the phone's data. */
    static android.net.Network free(Context c) throws IOException {
        android.net.Network n = c.getSystemService(android.net.ConnectivityManager.class).getActiveNetwork();
        if (n == null) throw offline();
        stay(c, n);
        return n;
    }
    /** In the middle of something long: it ends here when that connection is gone, or may cost something by now. */
    static void stay(Context c, android.net.Network n) throws IOException {
        android.net.NetworkCapabilities can = c.getSystemService(android.net.ConnectivityManager.class).getNetworkCapabilities(n);
        if (can == null) throw offline();
        if (!free(can)) throw costs();
    }
    static boolean free(android.net.NetworkCapabilities can) {
        return can.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED) || can.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED);
    }
    private static Trouble costs() { return new Trouble("This connection may charge for data, so syncing waits for Wi-Fi."); }

    /** Ask Microsoft. On: the connection to use, or null for signing in, which is a few KB and only when you ask for it. Only: the version it's for, or OneDrive refuses. Range: which part of a file this is. */
    private static Answer call(android.net.Network on, String how, String url, String pass, String type, byte[] body, String range, String only) throws IOException {
        HttpURLConnection h = (HttpURLConnection) (on == null ? new URL(url).openConnection() : on.openConnection(new URL(url)));
        try {
            h.setConnectTimeout(15_000);
            h.setReadTimeout(30_000);
            h.setUseCaches(false);
            h.setInstanceFollowRedirects(false);
            h.setRequestProperty("Accept", "application/json");
            if (pass != null) h.setRequestProperty("Authorization", "Bearer " + pass);
            if (only != null) h.setRequestProperty("If-Match", only);
            if (range != null) h.setRequestProperty("Content-Range", range);
            h.setRequestMethod(how);
            if (body != null) {
                h.setDoOutput(true);
                h.setFixedLengthStreamingMode(body.length); // and never sent a second time by itself
                if (type != null) h.setRequestProperty("Content-Type", type);
                h.getOutputStream().write(body);
            }
            Answer a = new Answer();
            a.status = h.getResponseCode();
            a.wait = h.getHeaderField("Retry-After");
            a.to = h.getHeaderField("Location");
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            try (InputStream in = a.status < 400 ? h.getInputStream() : h.getErrorStream()) {
                byte[] part = new byte[16384];
                for (int n; in != null && (n = in.read(part)) > 0; ) b.write(part, 0, n);
            }
            try { a.body = new JSONObject(b.toString("UTF-8")); }
            catch (JSONException e) { if (a.status == 200) throw new IOException("This Wi-Fi may need you to sign in to it first: something else answered for Microsoft."); a.body = new JSONObject(); }
            return a;
        } catch (java.net.UnknownHostException | java.net.SocketException | java.net.SocketTimeoutException e) {
            throw offline();
        } finally { h.disconnect(); }
    }

    /** The first line of what Microsoft says: the rest is only numbers for its own people. */
    private static String first(String a, String b) {
        String s = a == null || a.isEmpty() ? b == null ? "" : b : a;
        return s.split("[\r\n]| Trace ID:", 2)[0].trim();
    }

    // ---- the token is kept locked with a key that never leaves this device's own secure storage

    private static String random() {
        byte[] b = new byte[32];
        new SecureRandom().nextBytes(b);
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static SecretKey key() throws GeneralSecurityException, IOException {
        KeyStore k = KeyStore.getInstance("AndroidKeyStore");
        k.load(null);
        SecretKey s = (SecretKey) k.getKey(KEY, null);
        if (s != null) return s;
        KeyGenerator g = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    private static String lock(String s) throws GeneralSecurityException, IOException {
        Cipher k = Cipher.getInstance("AES/GCM/NoPadding");
        k.init(Cipher.ENCRYPT_MODE, key());
        return Base64.encodeToString(k.getIV(), Base64.NO_WRAP) + " " + Base64.encodeToString(k.doFinal(s.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
    }

    private static String unlock(String s) throws GeneralSecurityException, IOException {
        String[] p = s.split(" ");
        Cipher k = Cipher.getInstance("AES/GCM/NoPadding");
        k.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(p[0], 0)));
        return new String(k.doFinal(Base64.decode(p[1], 0)), StandardCharsets.UTF_8);
    }
}

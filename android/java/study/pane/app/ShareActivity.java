package study.pane.app;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/** Files another app shares with the study pane (Android's Share), or a link to a vid. They go to OneDrive, and wait in "Add files" on the computer (windows/adding.js), where you see what each one is
 *  before it goes anywhere. Nothing shows but a line that says so: it's over what you were in, and ends as soon as it has them. */
public final class ShareActivity extends Activity {
    @Override protected void onCreate(Bundle was) {
        super.onCreate(was);
        if (!Store.ready(this) || !Drive.signedIn(this)) { Opener.say(this, "Open the study pane and sign in to OneDrive first."); finish(); return; }
        Intent i = getIntent();
        new Thread(() -> { // it stays until they're here: what may be read ends with it
            String says;
            try { int n = take(i); says = n == 0 ? "There was nothing in it to add." : (n == 1 ? "Added. It waits" : n + " files added. They wait") + " in Add files, in the study pane on your computer."; }
            catch (IOException | RuntimeException e) { android.util.Log.w("pane", "what was shared", e); says = "It couldn't be added: " + e.getMessage(); }
            Opener.say(this, says);
            runOnUiThread(this::finish);
        }).start();
    }

    @SuppressWarnings("deprecation") private static List<Uri> all(Intent i) { // what replaces it needs a newer Android than this app does
        List<Uri> out = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) { ArrayList<Uri> u = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (u != null) out.addAll(u); }
        else if (i.getParcelableExtra(Intent.EXTRA_STREAM) instanceof Uri u) out.add(u);
        return out;
    }

    private int take(Intent i) throws IOException {
        String at = Sync.ADDED + Store.device() + "." + new java.text.SimpleDateFormat("yyyyMMdd.HHmmss", java.util.Locale.ROOT).format(new java.util.Date()) + "/";
        File root = Store.root(this);
        int n = 0;
        for (Uri u : all(i)) {
            if (!"content".equals(u.getScheme()) || (getPackageName() + ".files").equals(u.getAuthority())) continue; // only what the other app lets this one read, and nothing of this app's own
            String path = free(root, at, name(u));
            try (InputStream in = getContentResolver().openInputStream(u)) { if (in == null) continue; put(root, path, in); }
            n++;
        }
        String text = n == 0 && i.getCharSequenceExtra(Intent.EXTRA_TEXT) != null ? i.getCharSequenceExtra(Intent.EXTRA_TEXT).toString() : "";
        java.util.regex.Matcher link = java.util.regex.Pattern.compile("https://[^\\s\"<>]+").matcher(text);
        if (link.find()) { // a vid on YouTube: a link, as Windows keeps one
            String title = i.getStringExtra(Intent.EXTRA_SUBJECT);
            put(root, free(root, at, clean(title == null || title.isEmpty() ? "Link" : title) + ".url"), new java.io.ByteArrayInputStream(("[InternetShortcut]\r\nURL=" + link.group() + "\r\n").getBytes(StandardCharsets.UTF_8)));
            n++;
        }
        return n;
    }

    /** All of it or nothing: it's written beside the synced folder, and moved there once it's whole. */
    private void put(File root, String path, InputStream in) throws IOException {
        File part = File.createTempFile("shared", ".part", getCacheDir()), to = new File(root, path);
        try {
            try (OutputStream out = Files.newOutputStream(part.toPath())) {
                byte[] b = new byte[1 << 16];
                for (int k; (k = in.read(b)) > 0; ) out.write(b, 0, k);
            }
            if (part.length() == 0) throw new IOException("the file is empty.");
            Files.createDirectories(to.toPath().getParent());
            Files.move(part.toPath(), to.toPath());
        } finally { part.delete(); }
        Sync.changed(this, path);
    }

    private String name(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst() && c.getString(0) != null) return clean(c.getString(0)); }
        String type = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(getContentResolver().getType(u));
        return "shared" + (type == null ? "" : "." + type);
    }
    /** A name OneDrive and Windows can have, and never a way to another folder. */
    private static String clean(String s) {
        s = s.replaceAll("\\s*[\\\\/:*?\"<>|\\p{Cntrl}#%]+\\s*", " ").replaceAll("^[ .~]+|[ .]+$", "").trim();
        int dot = s.lastIndexOf('.');
        if (s.length() > 100) s = dot > s.length() - 8 ? s.substring(0, 90) + s.substring(dot) : s.substring(0, 100).trim();
        return s.isEmpty() ? "shared" : s;
    }
    private static String free(File root, String at, String name) {
        int dot = name.lastIndexOf('.');
        String first = dot > 0 ? name.substring(0, dot) : name, type = dot > 0 ? name.substring(dot) : "", path = at + name;
        for (int n = 2; new File(root, path).exists(); n++) path = at + first + " " + n + type;
        return path;
    }
}

package study.pane.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.widget.Toast;

/** Opens a file where it should open. */
final class Opener {
    static void open(Activity a, String path) { open(a, path, new Intent()); }

    /** Open a file: a PDF or a map right here, and any other kind in the app Android uses for it. More, for a PDF: its title, the page to
     *  start on, and the item its Mark completed button marks, with whether that's done now. */
    static void open(Activity a, String path, Intent more) {
        if (Store.file(a, path) == null) { lend(a, path, more); return; }
        if (path.endsWith(".html")) here(a, MapActivity.class, path);
        else if (Store.writable(path)) wksht(a, path, null, false, false);
        else if (path.endsWith(".pdf") && ReadActivity.can()) read(a, path, more);
        else other(a, path);
    }

    /** Hand a file to the app Android uses for its kind. */
    private static void other(Activity a, String path) {
        start(a, new Intent(Intent.ACTION_VIEW).setDataAndType(Files.uri(path), Store.type(path)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }

    /** Fetch a file that isn't kept here from OneDrive, and open it. */
    private static void lend(Activity a, String path, Intent more) {
        if (Sync.kind(path) == null || Sync.kind(path).isEmpty() || !Drive.signedIn(a)) { say(a, "That file isn't on this device yet."); return; }
        say(a, "Getting it from OneDrive.");
        new Thread(() -> {
            try {
                java.io.File f = Sync.lend(a, path);
                String at = "lent/" + f.getParentFile().getName() + "/" + f.getName();
                a.runOnUiThread(() -> {
                    if (a.isDestroyed() || !a.hasWindowFocus()) return; // you went on to something else
                    if (path.endsWith(".pdf") && ReadActivity.can()) read(a, at, more);
                    else other(a, at);
                });
            } catch (java.io.IOException e) { say(a, Sync.plain(e)); }
        }).start();
    }

    private static void read(Activity a, String path, Intent more) {
        int own = more.getBooleanExtra("apart", false) ? Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NEW_DOCUMENT | Intent.FLAG_ACTIVITY_MULTIPLE_TASK | Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT : 0; // beside this one
        a.startActivity(new Intent(a, ReadActivity.class).putExtras(more).putExtra("path", path).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION | own));
    }
    private static void here(Activity a, Class<?> screen, String path) { a.startActivity(new Intent(a, screen).putExtra("path", path).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); }

    /** Open a wksht to write on: the item its Mark completed button marks, whether that's done now, and whether it's the vid it goes with. */
    static void wksht(Activity a, String path, String key, boolean done, boolean vid) { wksht(a, path, key, done, vid, new Intent()); }
    /** The wksht of a vid, or of a book's wksht's own key, if it's on this device. */
    static String wkshtOf(Activity a, String key) {
        org.json.JSONObject v = Store.vid(a, key);
        String p = v == null ? "" : v.optString("wksht");
        return p.isEmpty() || !Store.writable(p) || Store.file(a, p) == null ? null : p;
    }
    /** From a vid or book by itself to its wksht, with it beside that. For a book: the wksht's page, or 0 to go by the book's, and the book's page. */
    static void beside(Activity a, String key, int page, int book) {
        String p = wkshtOf(a, key);
        if (p == null) { say(a, "That wksht isn't on this device yet."); return; }
        wksht(a, p, key, Store.vid(a, key).optBoolean("done"), key.contains("|vid:"), new Intent().putExtra("beside", true).putExtra("page", page).putExtra("book", book));
        if (WkshtActivity.can()) a.finish();
    }
    static void beside(Activity a, String key, int page) { beside(a, key, page, 0); }

    /** More: the page to start on. */
    static void wksht(Activity a, String path, String key, boolean done, boolean vid, Intent more) {
        if (Store.file(a, path) == null) { say(a, "That wksht isn't on this device yet."); return; }
        if (!WkshtActivity.can()) { old(a); return; }
        a.startActivity(new Intent(a, WkshtActivity.class).putExtras(more).putExtra("path", path).putExtra("key", key).putExtra("done", done).putExtra("vid", vid).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }

    /** Play a vid by itself, on the whole screen. */
    static void vid(Activity a, String key) { vid(a, key, -1); }
    /** at: a flashcard's place in it, to look at, or -1: where you were. */
    static void vid(Activity a, String key, double at) { a.startActivity(new Intent(a, VidActivity.class).putExtra("key", key).putExtra("look", at).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); }

    /** The wksht of the vid or book that was opened on the computer. */
    static boolean follow(Activity a, Follow.Vid v) {
        if (v == null || v.key.equals(Follow.acted) || !Follow.wanted(a) || !WkshtActivity.can() || Store.file(a, v.path) == null || !Store.writable(v.path)) return false;
        Follow.acted = v.key;
        wksht(a, v.path, v.key, v.done, v.key.contains("|vid:"), new Intent().putExtra("followed", true));
        return true;
    }

    static void web(Activity a, String url) {
        if (url.matches("(?i)https?://.*")) start(a, new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }

    private static void start(Activity a, Intent i) {
        try {
            a.startActivity(i);
        } catch (ActivityNotFoundException | SecurityException e) {
            say(a, "No app on this device opens that kind of file.");
        }
    }

    static void old(Activity a) {
        still(new AlertDialog.Builder(a).setTitle("Not on this device yet").setMessage("Writing on wkshts here needs version " + WkshtActivity.NEEDS
            + " of Android's PDF part, and this device has " + WkshtActivity.has() + ". It comes with Google Play system updates (Settings > Security and privacy > Updates).")
            .setPositiveButton("OK", null).create());
    }

    /** Try the pen on a copy of a wksht, kept in this app and never synced. */
    static void penTest(Activity a) {
        if (!WkshtActivity.can()) { old(a); return; }
        java.io.File copy = new java.io.File(a.getFilesDir(), "pen.test/pen.test.wksht.pdf");
        try {
            if (!copy.isFile()) {
                java.io.File from = Store.anyWksht(a);
                if (from == null) { say(a, "No wksht has synced to this device yet."); return; }
                copy.getParentFile().mkdirs();
                java.nio.file.Files.copy(from.toPath(), copy.toPath());
            }
        } catch (java.io.IOException e) { say(a, "The copy couldn't be made: " + e.getMessage()); return; }
        say(a, "This is a copy, for trying the pen. Nothing you write here reaches your wkshts.");
        a.startActivity(new Intent(a, WkshtActivity.class).putExtra("copy", copy.getPath()).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }

    /** Ask about a wksht that changed here and in OneDrive. Nothing happens to either one until you choose. */
    static void choose(Activity a, String path) {
        org.json.JSONObject q = Sync.asks(a).optJSONObject(path);
        if (q == null || q.has("pick")) return;
        String name = path.substring(path.lastIndexOf('/') + 1), here = q.optString("here"), there = q.optString("there");
        String mine = q.optLong("mine") > 0 ? " (" + Kept.One.time(q.optLong("mine")) + ")" : "", theirs = q.optLong("theirs") > 0 ? " (" + Kept.One.time(q.optLong("theirs")) + ")" : "";
        AlertDialog.Builder b = new AlertDialog.Builder(a);
        if (there.isEmpty()) b.setTitle("This " + Note.word(path) + " is gone from OneDrive").setMessage(name + "\n\nThe one on this device" + mine + " may have writing that's nowhere else. Keeping it puts it back in OneDrive. If you delete it, a copy with writing on it stays in Settings for " + Kept.DAYS + " days.")
            .setPositiveButton("Keep it", (d, i) -> Sync.answer(a, path, "mine", here, there)).setNeutralButton("Delete it here", (d, i) -> Sync.answer(a, path, "theirs", here, there));
        else b.setTitle("This " + Note.word(path) + " changed in two places").setMessage(name + "\n\nIt changed on this device" + mine + " and in OneDrive" + theirs + ". Nothing happens to either one until you choose.\n\nCompare shows them side by side, and there you can keep one. Keep both puts this device's beside the other, under a name of its own.")
            .setPositiveButton("Compare", (d, i) -> CompareActivity.ask(a, path)).setNegativeButton("Later", null).setNeutralButton("Keep both", (d, i) -> Sync.answer(a, path, "both", here, there));
        still(b.create()); // going back leaves it for later
    }

    /** Ask about a wksht that was replaced and is still kept (Kept). */
    static void kept(Activity a, Kept.One k) {
        boolean now = Store.file(a, k.path) != null;
        still(new AlertDialog.Builder(a).setTitle("Put this " + Note.word(k.path) + " back?").setMessage(k.name() + "\n\n" + (k.theirs ? "This was OneDrive's version" : "This was on this device") + " until " + k.time() + ". "
                + (now ? "Putting it back replaces the one there now, here and in OneDrive. That one is kept in turn, if there's writing on it." : "That wksht isn't here anymore. Putting it back puts it in OneDrive again too."))
            .setPositiveButton("Put it back", (d, i) -> back(a, k)).setNegativeButton("Cancel", null)
            .setNeutralButton(now ? "Compare" : "Look at it", (d, i) -> { if (now) CompareActivity.look(a, k); else read(a, k.place(), new Intent().putExtra("title", k.name())); }).create());
    }
    static void back(Activity a, Kept.One k) {
        try { say(a, Kept.back(a, k) ? "It's back." : "That wksht is open. Close it first."); }
        catch (java.io.IOException e) { say(a, "It couldn't be put back: " + e.getMessage()); }
    }

    /** Show a dialog with no animation. */
    static void still(AlertDialog d) { still(d, Look.color(d.getContext(), R.color.card), Look.color(d.getContext(), R.color.line)); }
    static void still(AlertDialog d, int fill, int edge) {
        if (d.getWindow() != null) {
            d.getWindow().setWindowAnimations(0);
            Look.glass(d.getWindow(), fill, edge);
        }
        d.show();
    }

    static void say(Activity a, String text) { a.runOnUiThread(() -> Toast.makeText(a, text, Toast.LENGTH_LONG).show()); }
}

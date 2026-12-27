package study.pane.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.IOException;

/** The study pane's main screen, drawn by the pane's own page from the snapshot the computer writes. Progress made here
 *  go in this device's own progress file. */
public class MainActivity extends Activity {
    private static final String PAGE = "file:///android_asset/page/app.html";
    private WebView web;
    private volatile String edges = "[0,0]"; // how high Android's own bars are above the page and under it, where the light goes on
    private volatile boolean whole; // whether what's open has the whole screen
    private volatile boolean ended; // Android had closed it, and opens it again where it was. Not you: then it opens on the calendar
    private long offered; // the version last asked about, so saying Later is enough until the app is opened anew

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        ended = state != null;
        web = page();
        Look.behind(this, web);
        web.loadUrl(url());
        fresh = true;
        all.add(this);
    }

    // ---- a part of the panel on a screen of its own (PartActivity): what's different there

    private static final java.util.Set<MainActivity> all = java.util.concurrent.ConcurrentHashMap.newKeySet(); // every one there is, the parts' too
    /** The part this screen is for, or nothing: then it's the main one. */
    String part() { return ""; }
    private String url() { return part().isEmpty() ? PAGE : PAGE + "?part=" + part(); }
    boolean on() { return on; }
    static MainActivity main() { return last.get(); }
    void run(String js) { runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript(js, null); }); }
    void began() { }
    String mine() { return "null"; }
    void where(String at) { }
    void left(String at) { }
    void away() { finish(); }
    /** Whether the whole screen is a tablet's, however little of it this one has now. */
    private boolean tablet() {
        Rect r = getWindowManager().getMaximumWindowMetrics().getBounds();
        return Math.min(r.width(), r.height()) >= Look.px(this, Look.SMALL);
    }
    /** Something was kept from here: the others show it too. */
    private final Runnable others = () -> { for (MainActivity a : all) if (a != this && !a.isDestroyed()) a.refresh(); };

    /** What shows the page. A new one each time it starts over (again). */
    private WebView page() {
        WebView web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true); // the chapter shown last
        web.getSettings().setBlockNetworkLoads(true);
        web.getSettings().setSupportZoom(false); // only a PDF's pages zoom
        web.addJavascriptInterface(new Bridge(), "device");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; } // only ever this page
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { if (v == MainActivity.this.web) again("Android ended what draws it"); return true; } // or the whole app would end with it
        });
        web.setBackgroundColor(getColor(R.color.bg)); // not see-through: that is slow to draw, and stops a virtual tablet
        web.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            float d = getResources().getDisplayMetrics().density;
            String now = "[" + t / d + "," + (((View) v.getParent()).getHeight() - b) / d + "]";
            if (now.equals(edges)) return;
            edges = now;
            web.evaluateJavascript("window.edges && edges()", null);
        });
        return web;
    }

    // Now and then nothing of the page was on the screen after a long time in the background, only the light behind it, until the app was closed for good (the user, 2026.12.26). Android can take away
    // what draws it, or what it drew, without saying so. So each time you come back, what's really on the screen is looked at, and when that's nothing, the page starts over.
    private final Handler later = new Handler(Looper.getMainLooper());
    private final Runnable look = this::look;
    private boolean on, fresh; // on: it's in front. fresh: the page only began to load, so it may take a while
    private int tries; // how often it started over since it could last be seen

    private void soon() { later.removeCallbacks(look); later.postDelayed(look, fresh ? 12_000 : 2_500); fresh = false; }

    /** Start the page over, where you were. The second time from the start, in case the place itself is what's wrong. */
    private void again(String why) {
        Log.w("pane", "the page starts over: " + why);
        ended = ++tries < 2;
        ViewGroup all = (ViewGroup) web.getParent();
        WebView old = web;
        web = page();
        all.removeView(old);
        old.destroy();
        all.addView(web, new ViewGroup.LayoutParams(-1, -1));
        fresh = true;
        if (on) { web.loadUrl(url()); soon(); } else unread = true; // in the background Android would only end it again
    }
    private boolean unread;

    private void look() {
        int[] at = new int[2];
        web.getLocationInWindow(at);
        Rect r = new Rect(at[0], at[1], at[0] + web.getWidth(), at[1] + web.getHeight());
        if (!on || r.width() < 9 || r.height() < 9) return;
        Bitmap b = Bitmap.createBitmap(r.width() / 2, r.height() / 2, Bitmap.Config.ARGB_8888);
        PixelCopy.request(getWindow(), r, b, code -> {
            boolean there = code != PixelCopy.SUCCESS || drawn(b);
            b.recycle();
            if (there) tries = 0; else if (on && tries < 2) again("nothing of it was on the screen");
        }, later);
    }
    /** Whether there are words or buttons on it. The light behind them has nothing dark in it. */
    private static boolean drawn(Bitmap b) {
        int[] row = new int[b.getWidth()];
        int dark = 0;
        for (int y = 0; y < b.getHeight(); y += 2) {
            b.getPixels(row, 0, row.length, 0, y, row.length, 1);
            for (int c : row) if (Color.red(c) + Color.green(c) + Color.blue(c) < 400 && ++dark > 40) return true;
        }
        return false;
    }

    private static java.lang.ref.WeakReference<MainActivity> last = new java.lang.ref.WeakReference<>(null);

    @Override protected void onResume() {
        super.onResume();
        if (part().isEmpty()) last = new java.lang.ref.WeakReference<>(this);
        Look.bars(this, !whole);
        on = true;
        if (unread) { unread = false; web.loadUrl(url()); } else refresh();
        soon();
        Sync.watch.add(synced);
        Sync.look(this);
        if (part().isEmpty()) Follow.start(this, vid);
    }
    private final Runnable vid = () -> Opener.follow(this, Follow.vid()); // a vid was opened on the computer: bring up its wksht
    @Override protected void onPause() { on = false; later.removeCallbacks(look); web.evaluateJavascript("window.leaving && leaving()", null); if (part().isEmpty()) Follow.stop(vid); Sync.watch.remove(synced); super.onPause(); }
    private final Runnable synced = () -> run("window.synced && synced()");
    @Override protected void onDestroy() {
        all.remove(this);
        later.removeCallbacks(others);
        if (last.get() == this) last.clear();
        web.destroy();
        super.onDestroy();
    }

    private void refresh() { web.evaluateJavascript("window.refresh && refresh(true)", null); }

    /** Have the page write down what was just marked on the wksht screen. If it isn't there, it does when it next opens. */
    static void poke() { for (MainActivity a : all) a.runOnUiThread(() -> { if (!a.isDestroyed()) a.refresh(); }); }

    @Override public void onBackPressed() { // on a phone, from a chapter to the list first
        web.evaluateJavascript("!!(window.goBack && goBack())", did -> { if (!"true".equals(did)) away(); });
    }

    /** Ask whether to install the newer version that's here. The page's Update button stays for later. */
    private void offer() {
        Update.Newer p = Update.newer(this);
        if (p == null || p.code == offered || isFinishing()) return;
        offered = p.code;
        Update.ask(this);
    }

    private void drive() { startActivity(new Intent(this, DriveActivity.class).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); }

    private final java.util.Set<String> put = new java.util.HashSet<>(); // what was asked already, so Back leaves it until the app is opened anew
    /** Ask about the first wksht that changed in two places. */
    private void choose(boolean again) {
        org.json.JSONObject q = Sync.asks(this);
        for (java.util.Iterator<String> i = q.keys(); i.hasNext(); ) {
            String p = i.next();
            org.json.JSONObject x = q.optJSONObject(p);
            if (x == null || x.has("pick") || !put.add(p + x.optString("here") + x.optString("there")) && !again) continue;
            Opener.choose(this, p);
            return;
        }
    }

    /** What the page can ask for (android/page/tablet.js). */
    private final class Bridge {
        @JavascriptInterface public String edges() { return edges; }
        /** How syncing with OneDrive is going (Sync.status). */
        @JavascriptInterface public String sync() { return Sync.status(MainActivity.this); }
        /** What isn't here but can be had from OneDrive. */
        @JavascriptInterface public String far() { return Sync.far(MainActivity.this, Drive.signedIn(MainActivity.this)); }
        /** Sync now, whenever the last time was: whatever changed, as OneDrive says it. */
        @JavascriptInterface public void syncNow() { Sync.kick(MainActivity.this, false); }
        /** Android's own bars go away, for something on the whole screen, or come back. */
        @JavascriptInterface public void whole(boolean on) { if (on != whole) { whole = on; runOnUiThread(() -> Look.bars(MainActivity.this, !on)); } }
        // a part of the panel on a screen of its own
        @JavascriptInterface public boolean tablet() { return MainActivity.this.tablet(); }
        @JavascriptInterface public String parts() { return PartActivity.parts(); }
        @JavascriptInterface public void pop(String id, String where) { runOnUiThread(() -> PartActivity.show(MainActivity.this, id, where)); }
        @JavascriptInterface public void shut(String id) { PartActivity.shut(id); }
        @JavascriptInterface public void tell(String id, String what) {
            runOnUiThread(() -> {
                if (!id.isEmpty()) { PartActivity.call(MainActivity.this, id, what); return; }
                MainActivity m = main();
                if (m == null || !m.on) startActivity(new Intent(MainActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT | Intent.FLAG_ACTIVITY_NO_ANIMATION));
                if (m != null) m.run("window.called && called(" + what + ")");
            });
        }
        /** The main page went to another chapter. */
        @JavascriptInterface public void at(String at) { if (part().isEmpty()) PartActivity.all("window.atNow && atNow(" + at + ")"); }
        @JavascriptInterface public String place() { return MainActivity.this.mine(); }
        @JavascriptInterface public void began() { runOnUiThread(MainActivity.this::began); }
        @JavascriptInterface public void where(String at) { MainActivity.this.where(at); }
        @JavascriptInterface public void left(String at) { runOnUiThread(() -> MainActivity.this.left(at)); }
        /** Open a file on a screen of its own, beside this one. */
        @JavascriptInterface public void openBeside(String path) { runOnUiThread(() -> Opener.open(MainActivity.this, path, new Intent().putExtra("apart", true))); }

        @JavascriptInterface public void drive() { runOnUiThread(MainActivity.this::drive); }
        @JavascriptInterface public void choose(boolean again) { runOnUiThread(() -> MainActivity.this.choose(again)); }

        /** The snapshot, or nothing when it isn't there. */
        @JavascriptInterface public String snapshot() {
            File f = Store.file(MainActivity.this, Store.SNAPSHOT);
            try { return f == null ? "" : Store.text(f); } catch (IOException e) { return ""; }
        }

        /** Changes when the snapshot does, or a newer version of the app is here. */
        @JavascriptInterface public String stamp() {
            File s = Store.file(MainActivity.this, Store.SNAPSHOT), a = Store.file(MainActivity.this, Update.OURS);
            return (s == null ? 0 : s.lastModified()) + "," + (s == null ? 0 : s.length()) + "," + (a == null ? 0 : a.lastModified()) + "," + (a == null ? 0 : a.length());
        }

        /** The text of a map or a study guide, for the page to show beside a chapter, or of the list of flashcards. Of nothing else. */
        @JavascriptInterface public String text(String path) {
            File f = path.endsWith(".concept.map.html") || path.endsWith(".course.map.html") || path.endsWith(".study.guide.html") || path.equals(Store.CARDS + "cards.json") ? Store.file(MainActivity.this, path) : null;
            try { return f == null ? "" : Store.text(f); } catch (IOException e) { return ""; }
        }

        /** A flashcard's picture, as an address that has all of it. */
        @JavascriptInterface public String picture(String path) {
            File f = path.startsWith(Store.CARDS) && path.endsWith(".jpg") ? Store.file(MainActivity.this, path) : null;
            try { return f == null ? "" : "data:image/jpeg;base64," + java.util.Base64.getEncoder().encodeToString(java.nio.file.Files.readAllBytes(f.toPath())); } catch (IOException e) { return ""; }
        }
        /** One kind of what's yours in a course, from every device (Store.files), and what changes when it does. ext: ".cards", ".notes", or nothing for your progress. */
        @JavascriptInterface public String files(String course, String ext) { return Store.files(MainActivity.this, course, ext); }
        @JavascriptInterface public String stampOf(String ext) { return Store.stampOf(MainActivity.this, ext); }
        /** Changes when the list of flashcards does. */
        @JavascriptInterface public String cardStamp() { return Store.cardStamp(MainActivity.this); }
        /** Which classes have something written with the pen (Note). */
        @JavascriptInterface public String written(String folder) { return Note.written(MainActivity.this, folder); }
        /** Write in one, with this at the top of its pages. */
        @JavascriptInterface public void pen(String path, String head) { runOnUiThread(() -> Note.open(MainActivity.this, path, head)); }
        /** A small picture of the first page of one, as an address that has all of it, or nothing. */
        @JavascriptInterface public String note(String path) { return Sheets.picture(MainActivity.this, path); }
        @JavascriptInterface public String name() { return Store.device(); }
        /** Save one of this device's own files, without telling OneDrive yet, and then tell it. */
        @JavascriptInterface public boolean keep(String course, String text) {
            try { Store.keep(MainActivity.this, course, text); later.removeCallbacks(others); later.postDelayed(others, 250); return true; } catch (IOException e) { return false; }
        }
        @JavascriptInterface public void send(String course) { Sync.changed(MainActivity.this, Store.MINE + Store.device() + "/" + course + ".json"); }

        @JavascriptInterface public boolean has(String path) { return Store.file(MainActivity.this, path) != null; }
        @JavascriptInterface public void open(String path) { runOnUiThread(() -> Opener.open(MainActivity.this, path)); }
        @JavascriptInterface public void read(String path, int page, String key, String title, boolean done, String marks) {
            runOnUiThread(() -> Opener.open(MainActivity.this, path, new Intent().putExtra("page", page).putExtra("key", key).putExtra("title", title).putExtra("done", done).putExtra("marks", marks)));
        }
        @JavascriptInterface public void vids(String all) { Store.vids(MainActivity.this, all); }
        @JavascriptInterface public void vid(String key, double at) { runOnUiThread(() -> Opener.vid(MainActivity.this, key, at)); }
        /** How far you got in the vids played here, and isn't written down yet: {"<key>": "{at, length, pieces, when}"}. */
        @JavascriptInterface public String spots() { return Store.spotted(MainActivity.this); }
        @JavascriptInterface public void spotted(String key, String was) { Store.spotted(MainActivity.this, key, was); }
        @JavascriptInterface public void wksht(String path, String key, boolean done, boolean vid, int page) { runOnUiThread(() -> Opener.wksht(MainActivity.this, path, key, done, vid, new Intent().putExtra("page", page))); }
        /** Where a wksht's answers are, or would be. */
        @JavascriptInterface public String answers(String wksht) { return Store.answersOf(wksht); }
        @JavascriptInterface public void web(String url) { runOnUiThread(() -> Opener.web(MainActivity.this, url)); }
        @JavascriptInterface public void settings() { runOnUiThread(MainActivity.this::drive); }

        /** This device's own progress in a course: its text, empty when there is none yet, or null when it can't be read. */
        @JavascriptInterface public String mine(String course) {
            try { return Store.mine(MainActivity.this, course); } catch (IOException e) { return null; }
        }

        /** What was marked done on the wksht screen and isn't written down yet: {"<key>": "1 <ms>"}, or 0 for not done. */
        @JavascriptInterface public String marks() { return Store.waiting(MainActivity.this); }
        @JavascriptInterface public void marked(String key, String was) { Store.marked(MainActivity.this, key, was); }

        @JavascriptInterface public void say(String text) { Opener.say(MainActivity.this, text); }

        /** The version waiting to be installed, or nothing. */
        /** Where you are in it (whereabouts() in main.js), each time you leave. An update closes the app, and Android may at any time. */
        @JavascriptInterface public void here(String at) { spot().edit().putString("at", at).putLong("version", Update.code(MainActivity.this)).putLong("when", System.currentTimeMillis()).commit(); }
        /** Where you were, if the app was updated since, or Android closed it less than half an hour ago. Asked once, as it opens. */
        @JavascriptInterface public String was() {
            boolean back = ended && System.currentTimeMillis() - spot().getLong("when", 0) < 1_800_000 || Update.code(MainActivity.this) != spot().getLong("version", 0);
            ended = false;
            return back ? spot().getString("at", "") : "";
        }
        private android.content.SharedPreferences spot() { return getSharedPreferences("here", MODE_PRIVATE); }
        @JavascriptInterface public String update() { Update.Newer p = Update.newer(MainActivity.this); return p == null ? "" : p.versionName; }
        @JavascriptInterface public void offer() { runOnUiThread(MainActivity.this::offer); }
        @JavascriptInterface public void install() { runOnUiThread(() -> Opener.open(MainActivity.this, Update.OURS)); }
    }
}

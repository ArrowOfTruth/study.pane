package study.pane.app;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A vid by itself: the pane's own page for it (shared/page/vid.html), so it looks and works as on the computer (the user's rule, 2026.12.26). android/page/in.vid.js stands between them. */
public final class VidActivity extends Activity {
    private String key;
    private WebView web;
    private ConnectivityManager.NetworkCallback costs;
    private final BroadcastReceiver unplugged = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { run("pauseAndReport()"); } }; // the headphones

    @Override protected void onCreate(Bundle old) {
        super.onCreate(old);
        key = getIntent().getStringExtra("key");
        if (key == null) { finish(); return; }
        web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(true); // the vid's own file. The page can ask for nothing else (its Content-Security-Policy)
        web.getSettings().setMediaPlaybackRequiresUserGesture(false); // a headset's button starts it too
        web.getSettings().setSupportZoom(false); // only a PDF's pages zoom
        web.addJavascriptInterface(new Bridge(), "device");
        web.setWebChromeClient(new WebChromeClient() { @Override public Bitmap getDefaultVideoPoster() { return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888); } }); // not Android's own large arrow
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; } // only ever this page
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { if (!isFinishing()) recreate(); return true; } // Android ended what draws it: it starts over, where you were
        });
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setKeepScreenOn(true);
        setContentView(web);
        costs = Playing.costs(this, () -> run("window.halt && halt(" + JSONObject.quote(Playing.COSTS) + ")"));
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        web.loadUrl("file:///android_asset/page/vid.html?key=" + Uri.encode(key) + (getIntent().getDoubleExtra("look", -1) > 0 ? "&look=" + getIntent().getDoubleExtra("look", -1) : ""));
        web.requestFocus();
    }
    private void run(String s) { if (web != null) web.evaluateJavascript(s, null); }

    @Override protected void onResume() { super.onResume(); Look.whole(this); run("window.again && again()"); }
    @Override protected void onPause() { run("window.leaving && leaving()"); super.onPause(); }
    @Override protected void onDestroy() {
        if (web != null) {
            unregisterReceiver(unplugged);
            getSystemService(ConnectivityManager.class).unregisterNetworkCallback(costs);
            ((android.view.ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
    /** Back: out of full screen, and then to where you came from. How far you got is kept first. */
    @Override public void onBackPressed() { web.evaluateJavascript("!!(window.goBack && goBack())", did -> { if (!"true".equals(did)) finish(); }); }
    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }

    /** A headset's button. */
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        String does = k == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || k == KeyEvent.KEYCODE_HEADSETHOOK ? "act('play')" : k == KeyEvent.KEYCODE_MEDIA_PLAY ? "v.paused && act('play')" : k == KeyEvent.KEYCODE_MEDIA_PAUSE ? "v.pause()" : null;
        if (does == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) run(does);
        return true;
    }

    private SharedPreferences captions() { return getSharedPreferences("captions", MODE_PRIVATE); }
    private SharedPreferences window() { return getSharedPreferences("vid.window", MODE_PRIVATE); }

    /** What the page can ask for (android/page/in.vid.js). */
    private final class Bridge {
        private final Activity a = VidActivity.this;

        /** What the main screen's page said about it (tellVids in tablet.js), and what only this device knows. */
        @JavascriptInterface public String vid() {
            JSONObject v = Store.vid(a, key);
            if (v == null) return "";
            try {
                File here = Playing.here(a, key), said = Store.file(a, v.optString("captions"));
                String wksht = Opener.wkshtOf(a, key), answers = wksht == null ? "" : Store.answersOf(wksht), mark = new JSONObject(Store.waiting(a)).optString(key);
                v.put("src", here == null ? "" : Uri.fromFile(here).toString()).put("spot", Store.spot(a, key)).put("wksht", wksht != null);
                v.put("answers", !answers.isEmpty() && (Store.file(a, answers) != null || Sync.seen(a, answers) != null) ? answers : "");
                if (!mark.isEmpty()) v.put("done", mark.startsWith("1")); // marked here, and not written down yet
                v.put("said", said == null ? new JSONArray() : new JSONObject(Store.text(said)).optJSONArray("captions"));
            } catch (IOException | JSONException e) { /* it plays without them */ }
            return v.toString();
        }
        /** The address in OneDrive, or what's wrong: far(address, wrong) in the page gets it. */
        @JavascriptInterface public void far() {
            runOnUiThread(() -> Playing.far(a, key, (at, wrong) -> run("far(" + (at == null ? null : JSONObject.quote(at)) + ", " + (wrong == null ? null : JSONObject.quote(wrong)) + ")")));
        }
        @JavascriptInterface public void told(double at, double length, String pieces) { try { Playing.told(a, key, at, length, new JSONArray(pieces)); } catch (JSONException e) { /* it can't be */ } }
        @JavascriptInterface public void mark(boolean done) { Store.mark(a, key, done); MainActivity.poke(); }

        /** How large the captions are, how fast it plays, and whether the transcript is open: the same as in the small window with a wksht (Vid, Said). */
        @JavascriptInterface public String kept() {
            try {
                return new JSONObject().put("size", captions().getInt("size", 2)).put("on", captions().getInt("on", 2)).put("speed", window().getFloat("speed", 1)).put("words", window().getBoolean("words", false)).toString();
            } catch (JSONException e) { return "{}"; }
        }
        @JavascriptInterface public void keep(int size, int on, float speed, boolean words) {
            captions().edit().putInt("size", size).putInt("on", on).apply();
            window().edit().putFloat("speed", speed).putBoolean("words", words).apply();
        }

        /** Its wksht, with the vid beside it, or another file that goes with it, over this. */
        @JavascriptInterface public void wksht() { runOnUiThread(() -> Opener.beside(a, key, 0)); }
        @JavascriptInterface public void open(String path, int page, String of, String title, boolean done) {
            runOnUiThread(() -> Opener.open(a, path, new Intent().putExtra("page", page).putExtra("key", of.isEmpty() ? null : of).putExtra("title", title).putExtra("done", done).putExtra("marks", "")));
        }
        @JavascriptInterface public void leave() { runOnUiThread(VidActivity.this::finish); }
    }
}

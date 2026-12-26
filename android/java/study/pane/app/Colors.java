package study.pane.app;

import android.app.Activity;
import android.graphics.Color;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.File;
import java.io.IOException;

/** The calendar's colors in Settings: the pane's own page for them (shared/page/colors.js), as tall as what's in it, so Settings scrolls as one. */
final class Colors extends FrameLayout {
    private final Activity a;
    private WebView web;
    private boolean closed;

    Colors(Activity a) { super(a); this.a = a; setMinimumHeight(room().getInt(wide(), 0)); open(); }

    /** How tall it was the last time, for each width of the screen: it has that room from the start, so what's under it in Settings doesn't jump away once it's drawn. */
    private android.content.SharedPreferences room() { return a.getSharedPreferences("colors", Activity.MODE_PRIVATE); }
    private String wide() { return "tall." + a.getResources().getConfiguration().screenWidthDp; }

    private void open() {
        web = new WebView(a);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setBlockNetworkLoads(true);
        web.getSettings().setSupportZoom(false); // only a PDF's pages zoom
        web.addJavascriptInterface(new Page(a), "device");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { // Android ended what draws it: it starts over, with what was chosen
                if (v == web && !closed) { removeView(v); v.destroy(); open(); }
                return true;
            }
        });
        web.setBackgroundColor(Color.TRANSPARENT);
        addView(web, new LayoutParams(-1, 1));
        web.loadUrl("file:///android_asset/page/colors.html");
    }

    /** Show what's newest, when that changed. */
    void again() { if (!closed) web.evaluateJavascript("window.again && again()", null); }
    void close() { if (closed) return; closed = true; removeView(web); web.destroy(); }

    private final class Page extends Yours {
        Page(Activity a) { super(a); }
        private File list() { return Store.file(a, Store.SNAPSHOT); }
        /** The list from the computer has the courses. Changes when it does. */
        @JavascriptInterface public String snapshot() { File f = list(); try { return f == null ? "" : Store.text(f); } catch (IOException e) { return ""; } }
        @JavascriptInterface public String stamp() { File f = list(); return f == null ? "none" : f.lastModified() + "," + f.length(); }
        /** How tall it is, in the page's own pixels. */
        @JavascriptInterface public void tall(int h) {
            a.runOnUiThread(() -> {
                int px = Math.max(1, Math.round(h * getResources().getDisplayMetrics().density));
                if (h > 100 && !closed) { setMinimumHeight(0); if (room().getInt(wide(), 0) != px) room().edit().putInt(wide(), px).apply(); } // less is only its frame, before what's in it
                if (!closed && web.getLayoutParams().height != px) { web.getLayoutParams().height = px; web.requestLayout(); }
            });
        }
    }
}

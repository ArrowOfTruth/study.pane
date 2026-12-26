package study.pane.app;

import android.app.Activity;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** What you type in a class, beside what you write: the pane's own page for it (shared/page/notes.js), with only its tools. */
final class Typed extends Beside {
    private final LinearLayout all;
    private final String of;
    private WebView web;
    private boolean closed;

    /** Of: the course and the class, "kite.101|lec/2027-01-19". */
    Typed(Activity a, String of, Room home) {
        super(a, home, "typed notes", 1, RIGHT, 0.4f);
        this.of = of;
        all = Look.column(a);
        LinearLayout head = row();
        TextView title = Look.title(a, "Typed");
        head.addView(title, new LinearLayout.LayoutParams(0, -1, 1));
        places(head, title);
        all.addView(head, new LinearLayout.LayoutParams(-1, px(ROW)));
        show();
        addView(all, new FrameLayout.LayoutParams(-1, -1));
        grips();
    }

    private void show() {
        web = new WebView(a);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setBlockNetworkLoads(true);
        web.getSettings().setSupportZoom(false); // only a PDF's pages zoom
        web.addJavascriptInterface(new Kept(), "device");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { // Android ended what draws it: it starts over, with all you typed, which is kept as you type
                if (v == web && !closed) { all.removeView(v); v.destroy(); show(); }
                return true;
            }
        });
        web.setBackgroundColor(Look.color(a, R.color.card));
        all.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        web.loadUrl("file:///android_asset/page/typed.html#" + android.net.Uri.encode(of));
    }

    @Override float shape() { return 0.8f; }
    @Override boolean turns() { return false; }
    /** While you type, every key is a letter, and Esc goes back to the pen's page. */
    @Override boolean key(KeyEvent e) { return false; }
    boolean typing() { return web.hasFocus(); }

    @Override void pause() { web.evaluateJavascript("window.leaving && leaving()", null); }
    @Override void close() {
        if (closed) return;
        closed = true;
        web.evaluateJavascript("window.leaving && leaving()", x -> web.destroy());
    }

    private final class Kept {
        @JavascriptInterface public String files(String course, String ext) { return Store.files(a, course, ext); }
        @JavascriptInterface public String name() { return Store.device(); }
        @JavascriptInterface public String mine(String course) { try { return Store.mine(a, course); } catch (java.io.IOException e) { return null; } }
        @JavascriptInterface public boolean keep(String course, String text) { try { Store.keep(a, course, text); return true; } catch (java.io.IOException e) { return false; } }
        @JavascriptInterface public void send(String course) { Sync.changed(a, Store.MINE + Store.device() + "/" + course + ".json"); }
        @JavascriptInterface public void say(String text) { Opener.say(a, text); }
    }
}

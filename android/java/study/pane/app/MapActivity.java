package study.pane.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.IOException;

/** A concept map or course map, as a page of its own. Its links to other synced files open those. */
public final class MapActivity extends Activity {
    private WebView web;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        File f = Store.file(this, getIntent().getStringExtra("path"));
        if (f == null) { finish(); return; }
        web = new WebView(this);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(true);
        web.getSettings().setBlockNetworkLoads(true); // the maps need nothing from the web
        web.getSettings().setSupportZoom(false); // only a PDF's pages zoom
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return follow(r.getUrl()); }
            @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { recreate(); return true; } // Android ended what draws it: the map is opened again, and the app stays
            @Override public void onPageFinished(WebView v, String url) { v.evaluateJavascript("(()=>{document.documentElement.style.touchAction='pan-x pan-y';const h=document.querySelector('header');if(h)h.style.paddingRight='68px';scrollTo(0,0)})()", null); } // or the X would cover it. And it starts at its top: now and then one opened partway down
        });
        android.widget.FrameLayout all = new android.widget.FrameLayout(this);
        all.addView(web);
        android.widget.TextView leave = Look.button(this, "\u2715", false, v -> finish()); // over the page's own upper right corner
        leave.setContentDescription("Close");
        leave.setPadding(0, 0, 0, 0);
        android.widget.FrameLayout.LayoutParams p = new android.widget.FrameLayout.LayoutParams(Look.px(this, Look.HIGH), Look.px(this, Look.HIGH), android.view.Gravity.TOP | android.view.Gravity.END);
        p.setMargins(0, Look.px(this, 10), Look.px(this, 10), 0);
        all.addView(leave, p);
        setContentView(all);
        web.loadUrl(Uri.fromFile(f).toString());
    }

    private boolean follow(Uri to) {
        if (!"file".equals(to.getScheme())) { Opener.web(this, to.toString()); return true; }
        try {
            String root = Store.root(this).getCanonicalPath() + File.separator, path = new File(to.getPath()).getCanonicalPath();
            if (path.endsWith(".md")) Opener.say(this, "Readmes open on the computer only.");
            else if (path.startsWith(root)) Opener.open(this, path.substring(root.length()));
        } catch (IOException | NullPointerException e) {
            Opener.say(this, "That file isn't on this device.");
        }
        return true;
    }

    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }
    @Override protected void onDestroy() { if (web != null) web.destroy(); super.onDestroy(); }
}

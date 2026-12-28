package study.pane.app;

import android.app.Activity;
import android.webkit.JavascriptInterface;
import java.io.IOException;

/** What a small page of the pane's own, inside one of the app's screens, can ask for: what's yours, from every device, and to keep it (android/page/kept.js). */
class Yours {
    final Activity a;
    Yours(Activity a) { this.a = a; }

    @JavascriptInterface public String files(String course, String ext) { return Store.files(a, course, ext); }
    @JavascriptInterface public String stampOf(String ext) { return Store.stampOf(a, ext); }
    @JavascriptInterface public String name() { return Store.device(); }
    @JavascriptInterface public String mine(String course) { try { return Store.mine(a, course); } catch (IOException e) { return null; } }
    @JavascriptInterface public boolean keep(String course, String text) { try { Store.keep(a, course, text); return true; } catch (IOException e) { return false; } }
    @JavascriptInterface public void send(String course) { Sync.changed(a, Store.MINE + Store.device() + "/" + course + ".json"); }
    @JavascriptInterface public void say(String text) { Opener.say(a, text); }
}

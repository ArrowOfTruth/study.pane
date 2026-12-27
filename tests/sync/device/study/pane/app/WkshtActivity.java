package study.pane.app;

/** Only which wksht is open. */
final class WkshtActivity extends android.app.Activity {
    static volatile Paper open;
    static String open() { Paper p = open; return p == null ? null : p.path(); }
    static boolean can() { return true; }

    /** Whether you're still at it: from the first stroke until you've stopped for a while. */
    static volatile boolean busy;
    static Runnable again; // open it once more, from the file
    static boolean goes() { return open == null || !busy; }
    static boolean rests() { return !busy; }
    static void went(String path) { }
    static boolean take(String path, Sync.Swap swap) throws java.io.IOException, org.json.JSONException {
        synchronized (Store.class) { // the main thread has all of it for itself, and so has this
            if (busy || open == null || !path.equals(open.path()) || open.fresh() || !swap.done()) return false;
            again.run();
            return true;
        }
    }
}

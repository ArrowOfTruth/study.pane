package study.pane.app;

/** Only which wksht is open. */
final class WkshtActivity extends android.app.Activity {
    static volatile Paper open;
    static String open() { Paper p = open; return p == null ? null : p.path(); }
    static boolean can() { return true; }
}

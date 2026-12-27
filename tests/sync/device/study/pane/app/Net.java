package study.pane.app;

/** Every connection here is a free one. What it does on others is tested on a virtual tablet (costs, mobile). */
final class Net {
    static android.net.Network use(android.content.Context c, boolean large) { return new android.net.Network(); }
    static boolean may(android.content.Context c, boolean large) { return true; }
    static int job(android.content.Context c) { return android.app.job.JobInfo.NETWORK_TYPE_NOT_ROAMING; }
    static String name(android.content.Context c) { return "Wi-Fi"; }
}

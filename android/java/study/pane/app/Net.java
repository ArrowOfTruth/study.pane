package study.pane.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import java.io.IOException;

/** Which connections this device syncs over. Yours to choose in Settings: mobile data too, or only what's free. The books and vids you chose to keep on this device, and a vid that plays from OneDrive, wait for Wi-Fi either way, and so does everything while roaming (the user's choice, 2026.12.27). Nothing else has an exception.
 *  Everything the app fetches or sends asks here first, each time, since the Wi-Fi can go in the middle of a sync. */
final class Net {
    private static SharedPreferences saved(Context c) { return c.getSharedPreferences("sync", Context.MODE_PRIVATE); }
    private static ConnectivityManager net(Context c) { return c.getSystemService(ConnectivityManager.class); }

    static boolean mobile(Context c) { return saved(c).getBoolean("mobile", true); }
    static void mobile(Context c, boolean on) { saved(c).edit().putBoolean("mobile", on).commit(); Sync.over(c); }

    /** Whether nobody charges for this one. */
    static boolean free(NetworkCapabilities can) { return can.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) || can.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED); }

    /** The connection to use now, if this may go over it. What's opened on it stays on it: it ends with it, and never goes on over another. */
    static Network use(Context c, boolean large) throws IOException {
        Network n = net(c).getActiveNetwork();
        if (n == null) throw Drive.offline();
        stay(c, n, large);
        return n;
    }
    /** In the middle of something long: it ends here when that connection is gone, or isn't one to use by now. */
    static void stay(Context c, Network n, boolean large) throws IOException {
        NetworkCapabilities can = net(c).getNetworkCapabilities(n);
        if (can == null) throw Drive.offline();
        if (free(can)) return;
        if (!mobile(c)) throw new Drive.Trouble("This connection may charge for data, so syncing waits for Wi-Fi.");
        if (!can.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)) throw new Drive.Trouble("This device is roaming, so syncing waits for Wi-Fi.");
        if (large) throw new Drive.Trouble("That's large, so it waits for Wi-Fi.");
    }
    static boolean may(Context c, boolean large) { try { use(c, large); return true; } catch (IOException e) { return false; } }

    /** For Android, which starts a sync by itself: the kind of connection it has to wait for. */
    static int job(Context c) { return mobile(c) ? android.app.job.JobInfo.NETWORK_TYPE_NOT_ROAMING : android.app.job.JobInfo.NETWORK_TYPE_UNMETERED; }

    /** What it is, in a word or two. */
    static String name(Context c) {
        NetworkCapabilities can = net(c).getNetworkCapabilities(net(c).getActiveNetwork());
        return can == null ? "" : can.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "mobile data" : can.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "Wi-Fi" : "a cable";
    }

    private static String month() { return java.time.YearMonth.now().toString(); }
    /** So much went over it, or came. It only counts where that may cost something. */
    static synchronized void count(Context c, Network n, long bytes) {
        NetworkCapabilities can = n == null || bytes <= 0 ? null : net(c).getNetworkCapabilities(n);
        if (can == null || free(can)) return;
        saved(c).edit().putLong("used", used(c) + bytes).putString("month", month()).apply();
    }
    /** What this app used of it this month, in bytes. */
    static synchronized long used(Context c) { return month().equals(saved(c).getString("month", "")) ? saved(c).getLong("used", 0) : 0; }
}

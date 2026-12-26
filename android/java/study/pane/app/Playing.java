package study.pane.app;

import android.app.Activity;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import java.io.File;
import java.io.IOException;
import java.util.function.BiConsumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What the two ways to play a vid have in common: by itself (VidActivity), and in a window with its wksht (Vid). Where it comes from, and how far you got. */
final class Playing {
    static final String COSTS = "This connection may charge for data, so the vid stopped. It goes on from here on Wi-Fi.";

    /** The copy on this device, or nothing. */
    static File here(Activity a, String key) { JSONObject v = Store.vid(a, key); return Store.file(a, v == null ? "" : v.optString("file")); }

    /** Where in OneDrive it can be played from, for a while, or what's wrong, in words. Only where that's free. */
    static void far(Activity a, String key, BiConsumer<String, String> then) {
        JSONObject v = Store.vid(a, key);
        String path = v == null ? "" : v.optString("file");
        ConnectivityManager net = a.getSystemService(ConnectivityManager.class);
        String wrong = path.isEmpty() ? "There's no saved copy of this vid."
            : !Drive.signedIn(a) ? "This vid isn't on this device. Sign in to OneDrive in Settings to play it from there, or to download it."
            : net.getActiveNetwork() == null ? "This vid isn't on this device, and there's no connection. Settings can download the vids while you have one."
            : net.isActiveNetworkMetered() ? "This vid isn't on this device, and this connection may charge for data. It plays on Wi-Fi." : null;
        if (wrong != null) { then.accept(null, wrong); return; }
        new Thread(() -> {
            String at = null, no = "";
            try {
                JSONObject i = Sync.seen(a, path);
                if (i == null) no = "This vid isn't in your OneDrive.";
                else at = Drive.address(a, i.optString("id"));
            } catch (IOException e) { no = Sync.plain(e); }
            String to = at, w = no;
            a.runOnUiThread(() -> { if (a.isDestroyed()) return; if (to != null && net.isActiveNetworkMetered()) far(a, key, then); else then.accept(to, to == null ? w : null); }); // it can have changed meanwhile
        }).start();
    }

    /** The Wi-Fi went in the middle of a vid that comes from OneDrive: the player would go on over the phone's data by itself. */
    static ConnectivityManager.NetworkCallback costs(Activity a, Runnable stop) {
        ConnectivityManager.NetworkCallback c = new ConnectivityManager.NetworkCallback() {
            @Override public void onCapabilitiesChanged(Network n, NetworkCapabilities can) { if (!Drive.free(can)) a.runOnUiThread(stop); }
        };
        a.getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(c);
        return c;
    }

    /** How far you got, for the main screen's page to write down. pieces: [[from, to], ...], in seconds, that were played since the last time. */
    static void told(Activity a, String key, double at, double length, JSONArray pieces) {
        try {
            JSONArray all = new JSONArray();
            try { all = new JSONObject(Store.spot(a, key)).getJSONArray("pieces"); } catch (JSONException e) { /* none waiting */ }
            for (int i = 0; i < pieces.length(); i++) all.put(pieces.get(i));
            Store.spot(a, key, new JSONObject().put("at", Math.round(at * 10) / 10.0).put("length", Math.round(length * 10) / 10.0).put("pieces", all).put("when", System.currentTimeMillis()).toString());
        } catch (JSONException e) { /* the next one */ }
        MainActivity.poke();
    }
}

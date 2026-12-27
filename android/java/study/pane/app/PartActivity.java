package study.pane.app;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** A part of the main screen's panel, such as the calendar, on a screen of its own (shared/page/apart.js): the same page, with only that part on it. On a tablet Android puts it beside the main one, and you move
 *  the line between them. Each part has one at most, and it's a task of its own, so Android's list of open apps has it too. */
public final class PartActivity extends MainActivity {
    private static final Map<String, PartActivity> open = new ConcurrentHashMap<>();
    private static final Map<String, String> was = new ConcurrentHashMap<>(); // where you were in it in the panel, until its page asks
    private final List<String> calls = new ArrayList<>(); // what was asked of it before it had everything
    private boolean began, told;
    private volatile String where = "null"; // where you are in it, each time you leave
    private String part;

    @Override String part() { return part; }

    @Override protected void onCreate(Bundle state) {
        Uri u = getIntent().getData();
        part = u == null ? "" : u.getSchemeSpecificPart();
        super.onCreate(state);
        if (!part.matches("[a-z.]+") || open.containsKey(part)) { told = true; finish(); return; }
        open.put(part, this);
        String name = part.equals("cards") ? "Flashcards" : part.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + part.substring(1).replace('.', ' ');
        setTaskDescription(new ActivityManager.TaskDescription(name));
        setTitle(name);
        tell("null");
    }
    /** The main page knows which parts have a screen, and where you were in the one that just closed. */
    private static void tell(String back) { MainActivity m = main(); if (m != null) m.run("window.apartNow && apartNow(" + parts() + "," + back + ")"); }
    static String parts() { return new org.json.JSONArray(open.keySet()).toString(); }

    /** Give a part its own screen, or go to the one it has. */
    static void show(Activity a, String id, String at) {
        PartActivity p = open.get(id);
        if (p != null && p.on()) return;
        if (p == null) was.put(id, at);
        a.startActivity(new Intent(a, PartActivity.class).setData(Uri.fromParts("pane", id, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT | Intent.FLAG_ACTIVITY_NO_ANIMATION));
    }
    static void shut(String id) { PartActivity p = open.get(id); if (p != null) p.runOnUiThread(p::away); }

    /** Ask something of a part's page: { what, args, where the main one is }. */
    static void call(Activity a, String id, String what) {
        PartActivity p = open.get(id);
        if (p == null) return;
        if (!p.on()) show(a, id, "null");
        if (p.began) p.run("window.called && called(" + what + ")"); else p.calls.add(what);
    }
    static void all(String js) { for (PartActivity p : open.values()) p.run(js); }

    @Override void began() { began = true; for (String c : calls) run("window.called && called(" + c + ")"); calls.clear(); }
    @Override String mine() { String w = was.remove(part); return w == null ? "null" : w; }
    @Override void where(String at) { where = at; }
    /** Its page has saved everything, and says where you are in it. */
    @Override void left(String at) { where = at; finish(); }

    /** Close it: its page saves first. If it can't, it closes all the same. */
    @Override void away() {
        run("pane.back('" + part + "')");
        getWindow().getDecorView().postDelayed(() -> { if (!isFinishing() && !isDestroyed()) finish(); }, 1500);
    }
    @Override public void finish() {
        if (!told && open.remove(part, this)) { told = true; tell("{\"id\":\"" + part + "\",\"where\":" + where + "}"); }
        finishAndRemoveTask();
    }
    @Override protected void onDestroy() {
        if (!told && open.remove(part, this)) tell("null"); // Android closed it
        super.onDestroy();
    }
}

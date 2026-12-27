package study.pane.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Settings: OneDrive (signing in, how syncing is going, and what else to keep on this device, with how much room it takes), following the vid or book, trying the pen, light or dark (T), and newer versions of the app (U). */
public final class DriveActivity extends Activity {
    private static final ExecutorService net = Executors.newSingleThreadExecutor();
    private TextView what, via, used, folder, room, in, now, every, out, wifi, version, update;
    private LinearLayout over, pick, card, place, keep, asks, kept;
    private String listed; // what the last two show
    private CheckBox books, vids, follow;
    private String note = ""; // what to say instead of how syncing is going
    private String old = ""; // why looking for an update didn't work
    private boolean busy, looking;
    private Colors colors;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout all = Look.column(this), top = new LinearLayout(this);
        int side = Math.max(Look.px(this, 16), (getResources().getDisplayMetrics().widthPixels - Look.px(this, 720)) / 2); // no line is too long to read
        all.setPadding(side, Look.px(this, 12), side, Look.px(this, 24));
        top.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView title = Look.text(this, "Settings", 34, R.color.text);
        title.setTypeface(android.graphics.Typeface.create("sans-serif-light", android.graphics.Typeface.NORMAL));
        title.setAccessibilityHeading(true);
        top.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        TextView github = Look.button(this, "GitHub", false, v -> Opener.web(this, Update.REPO)); // the pane's own page there, as on the computer
        github.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.github, 0, 0, 0);
        github.setCompoundDrawablePadding(Look.px(this, 8));
        LinearLayout.LayoutParams beside = new LinearLayout.LayoutParams(-2, -2);
        beside.rightMargin = Look.px(this, 8);
        top.addView(github, beside);
        top.addView(Look.button(this, "Done", false, v -> leave()));
        all.addView(top);

        over = Look.column(this);
        part(over, "Sync over");
        over.addView(pick = Look.pick(this, new String[] { "Mobile + Wi-Fi", "Wi-Fi only" }, i -> { Net.mobile(this, i == 0); note = ""; show(); }), under(4));
        over.addView(used = Look.soft(this, ""), under(6));
        over.addView(list(Look.row(this, Look.text(this, "Books and vids to keep on this device", 15, R.color.text), Look.soft(this, "Large, so these always wait for Wi-Fi")),
            Look.row(this, Look.text(this, "New versions of the app", 15, R.color.text), Look.soft(this, "About 9 MB, over either one"))), under(10));
        all.addView(over);
        card = Look.column(this);
        part(card, "Now");
        card.addView(list(Look.row(this, what = Look.text(this, "", 15, R.color.text), via = Look.soft(this, ""))));
        all.addView(card);

        part(all, "OneDrive");
        LinearLayout row = new LinearLayout(this);
        in = Look.button(this, "Sign in to OneDrive", true, v -> signIn());
        now = Look.button(this, "Sync now", true, v -> { note = ""; Sync.kick(this, false); show(); });
        out = Look.button(this, "Sign out", false, v -> signOut());
        for (TextView b : new TextView[] { in, now, out }) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2); p.rightMargin = Look.px(this, 8); row.addView(b, p); }
        all.addView(row, under(6));
        place = Look.column(this);
        place.addView(folder = Look.soft(this, ""));
        LinearLayout change = new LinearLayout(this);
        for (TextView b : new TextView[] { Look.button(this, "Change folder", false, v -> folder()), every = Look.button(this, "Read everything again", false, v -> { note = ""; Sync.kick(this, true); show(); }) }) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, -2);
            p.rightMargin = Look.px(this, 8);
            change.addView(b, p);
        }
        place.addView(change, under(6));
        all.addView(place, under(10));
        all.addView(asks = Look.column(this));
        all.addView(kept = Look.column(this));

        keep = Look.column(this);
        part(keep, "Keep on this device too");
        keep.addView(Look.soft(this, "Wkshts, answers, slides, study guides, and maps are always here. These are extra. Without them, a book chapter is fetched when you open it, and a vid plays straight from OneDrive, on Wi-Fi."));
        books = box(Sync.BOOKS);
        vids = box(Sync.VIDS);
        keep.addView(list(books, vids), under(8));
        keep.addView(room = Look.soft(this, ""), under(6));
        all.addView(keep);

        all.addView(colors = new Colors(this), under(10));

        part(all, "The vid or book on your computer");
        follow = Look.check(this, v -> { Follow.want(this, follow.isChecked()); show(); });
        follow.setText("Follow it over Wi-Fi: open its wksht, and turn to its page");
        all.addView(list(follow));
        all.addView(wifi = Look.soft(this, ""), under(6));

        part(all, "The pen");
        all.addView(Look.soft(this, "Try it on a copy of a wksht. Nothing you write there reaches your wkshts."));
        LinearLayout pen = new LinearLayout(this);
        pen.addView(Look.button(this, "Try the pen", false, v -> Opener.penTest(this)));
        all.addView(pen, under(6));

        part(all, "This app");
        all.addView(version = Look.text(this, "", 15, R.color.text));
        LinearLayout app = new LinearLayout(this);
        app.addView(update = Look.button(this, "Check for update", false, v -> update()));
        all.addView(app, under(6));

        ScrollView s = new ScrollView(this);
        s.setOverScrollMode(View.OVER_SCROLL_NEVER);
        s.setDefaultFocusHighlightEnabled(false); // or a key turns the whole screen gray
        s.addView(all);
        Look.behind(this, s);
        if (!back(getIntent())) show();
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); back(i); }
    @Override protected void onResume() { super.onResume(); Sync.watch.add(shows); Sync.look(this); show(); }
    @Override protected void onPause() { Sync.watch.remove(shows); super.onPause(); }
    private final Runnable shows = () -> runOnUiThread(this::show);
    @Override protected void onDestroy() { colors.close(); super.onDestroy(); }

    // ---- signing in and out

    /** The browser came back from Microsoft's page. */
    private boolean back(Intent i) {
        Uri u = i.getData();
        if (!Drive.answers(this, u) || busy) return false;
        busy = true;
        note = "Signing in.";
        show();
        net.execute(() -> {
            String wrong = "";
            try { Drive.finish(this, u); } catch (IOException e) { wrong = Sync.plain(e); }
            String w = wrong;
            runOnUiThread(() -> { busy = false; note = w; if (w.isEmpty()) Sync.kick(this, true); if (!isDestroyed()) show(); });
        });
        return true;
    }

    private void signIn() {
        Bundle inApp = new Bundle();
        inApp.putBinder("android.support.customtabs.extra.SESSION", null); // on top of the app, where the browser can do that, so no tab is left behind
        try { startActivity(new Intent(Intent.ACTION_VIEW, Drive.signIn(this)).putExtras(inApp).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); }
        catch (android.content.ActivityNotFoundException e) { note = "Signing in needs a web browser, and this device has none turned on."; show(); }
    }

    private void signOut() {
        int n = Sync.waiting(this).size();
        Opener.still(new AlertDialog.Builder(this).setTitle("Sign out of OneDrive?")
            .setMessage((n > 0 ? n + (n == 1 ? " file you wrote on isn't" : " files you wrote on aren't") + " in OneDrive yet. " : "") + "Nothing syncs until you sign in again. Everything on this device stays, and what you write is kept here.\n\nTo take back the app's access altogether, use account.microsoft.com, under Privacy.")
            .setPositiveButton("Sign out", (d, i) -> { Sync.stop(); Sync.forget(this); Drive.signOut(this); note = ""; show(); }).setNegativeButton("Cancel", null).create());
    }

    /** Which folder of your OneDrive the courses are in. It's found by itself; this is for when it isn't, or you moved it. */
    private void folder() {
        android.widget.EditText e = new android.widget.EditText(this);
        e.setText(Sync.where(this));
        e.setSingleLine();
        e.setContentDescription("Folder in OneDrive");
        LinearLayout l = Look.column(this);
        l.setPadding(Look.px(this, 20), Look.px(this, 8), Look.px(this, 20), 0);
        l.addView(e, new LinearLayout.LayoutParams(-1, -2));
        Opener.still(new AlertDialog.Builder(this).setTitle("Your courses' folder").setView(l)
            .setMessage("The folder in OneDrive that has your courses and study.pane in it, from the top, like school/courses. Leave it empty to have it looked for.")
            .setPositiveButton("Save", (d, i) -> { Sync.where(this, e.getText().toString()); note = ""; Sync.kick(this, true); show(); }).setNegativeButton("Cancel", null).create());
    }

    // ---- what to keep here

    private CheckBox box(String kind) {
        CheckBox[] b = new CheckBox[1];
        return b[0] = Look.check(this, v -> { b[0].setChecked(Sync.wants(this, kind)); ask(kind); }); // it changes once you say yes
    }
    private static String name(String kind) { return kind.equals(Sync.BOOKS) ? "books and other source files" : "vids"; }

    private void ask(String kind) {
        boolean on = Sync.wants(this, kind);
        long size = Sync.size(this, kind), have = Sync.have(this, kind), free = Sync.free(this), left = free - (size - have);
        AlertDialog.Builder b = new AlertDialog.Builder(this);
        if (on) b.setTitle("Take the " + name(kind) + " off this device?").setMessage("That frees " + Sync.mb(have) + ". They stay in OneDrive.").setPositiveButton("Take them off", (d, i) -> { Sync.want(this, kind, false); show(); });
        else if (size < 0) b.setTitle("Not yet").setMessage("How big they are isn't known until the first sync is done.");
        else if (left < Sync.ROOM) b.setTitle("There isn't enough room").setMessage("The " + name(kind) + " take " + Sync.mb(size) + ", and this device has " + Sync.mb(free) + " free.");
        else b.setTitle("Download the " + name(kind) + "?").setMessage("They take " + Sync.mb(size) + ". This device has " + Sync.mb(free) + " free now, and would have " + Sync.mb(left) + " left.\n\n"
            + "They download on Wi-Fi only. It goes fastest with this screen open, which keeps the device awake, and carries on by itself if it's interrupted.")
            .setPositiveButton("Download", (d, i) -> { Sync.want(this, kind, true); show(); });
        Opener.still(b.setNegativeButton(on || size >= 0 && left >= Sync.ROOM ? "Cancel" : "OK", null).create());
    }

    private void label(CheckBox b, String kind) {
        long size = Sync.size(this, kind), have = Sync.have(this, kind);
        boolean on = Sync.wants(this, kind);
        String n = name(kind);
        b.setChecked(on);
        b.setText(n.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + n.substring(1) + (size < 0 ? "" : ": " + Sync.mb(size) + ", " + Sync.count(this, kind) + (Sync.count(this, kind) == 1 ? " file" : " files")
            + (!on ? "" : have >= size ? ", all here" : ", " + Sync.mb(have) + " here so far")));
    }

    // ---- newer versions of the app

    /** Install the newer version that's here, or look for one. */
    private void update() {
        if (looking) return;
        if (Update.newer(this) != null) { Update.ask(this); return; }
        looking = true;
        old = "";
        show();
        net.execute(() -> {
            String wrong = "";
            try { Update.look(this); } catch (IOException e) { wrong = Sync.plain(e); }
            String w = wrong;
            runOnUiThread(() -> { looking = false; old = w; show(); if (hasWindowFocus()) Update.ask(this); });
        });
    }

    private void version() {
        Update.Newer p = Update.newer(this);
        long t = Update.looked(this);
        version.setText(p != null ? "Version " + p.versionName + " is ready to install. You have " + Update.version(this) + "."
            : "Version " + Update.version(this) + ". " + (looking ? "Checking for a newer one." : !old.isEmpty() ? "That check didn't work: " + old
            : (t == 0 ? "" : "None was newer on " + Kept.One.time(t) + ". ") + "Each sync checks too."));
        update.setText(p != null ? "Install update" : "Check for update");
        update.setEnabled(!looking);
        update.setAlpha(looking ? 0.5f : 1);
    }

    // ---- what to show

    /** How syncing is going, in plain words. */
    static String going(Context c) {
        int n = Sync.waiting(c).size();
        if (!Drive.signedIn(c)) return "not signed in, so nothing syncs.";
        if (Sync.running() && !Sync.doing().isEmpty()) return Sync.doing();
        String t = Sync.trouble(c);
        if (t.isEmpty() && n == 0) return Sync.last(c) == 0 ? "Nothing has synced yet" : "Everything is up to date";
        return (t.isEmpty() ? "" : t + " ") + (n == 0 ? "" : n + (n == 1 ? " file waits" : " files wait") + " to go to OneDrive.");
    }
    /** When it last did, and over what. */
    private static String via(Context c) {
        long t = Sync.last(c), min = (System.currentTimeMillis() - t) / 60_000;
        if (t == 0) return "";
        String v = Sync.via(c), when = min < 1 ? "just now" : min < 60 ? min + " min ago" : "last synced on " + Kept.One.time(t);
        return v.isEmpty() ? when.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + when.substring(1) : "Over " + v + ", " + when;
    }
    /** How new the list from the computer is: its first few words say so (snapshot.js). */
    private static String list(Context c) {
        java.io.File f = Store.file(c, Store.SNAPSHOT);
        if (f == null) return "";
        try (java.io.InputStream in = new java.io.FileInputStream(f)) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"saved\":\\s*(\\d+)").matcher(new String(in.readNBytes(200), java.nio.charset.StandardCharsets.UTF_8));
            return m.find() ? " The list from your computer is from " + java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT).format(new java.util.Date(Long.parseLong(m.group(1)))) + "." : "";
        } catch (IOException e) { return ""; }
    }

    private void show() {
        if (isDestroyed()) return;
        boolean on = Drive.signedIn(this);
        what.setText(!note.isEmpty() ? note : on ? going(this) : Sync.trouble(this).startsWith(Drive.AGAIN) ? Sync.trouble(this) : "Signing in opens Microsoft's own page. The app never sees your password. It asks to read and change your files, because it uploads the wkshts you write on and your progress. "
            + "It only ever looks in your courses' folder, uploads nothing else, and has no way to delete anything there.");
        over.setVisibility(on ? View.VISIBLE : View.GONE);
        Look.picked(pick, Net.mobile(this) ? 0 : 1);
        used.setText(Net.mobile(this) ? "Mobile data counts against your plan. Used this month: " + (Net.used(this) == 0 ? "none" : Sync.mb(Net.used(this))) + ". While roaming, it waits for Wi-Fi." : "Nothing goes over mobile data. What you write waits here until there's Wi-Fi.");
        String last = on && note.isEmpty() ? via(this) : "";
        via.setText(last);
        via.setVisibility(last.isEmpty() ? View.GONE : View.VISIBLE);
        in.setVisibility(on ? View.GONE : View.VISIBLE);
        in.setEnabled(!busy);
        now.setVisibility(on ? View.VISIBLE : View.GONE);
        for (TextView b : new TextView[] { now, every }) b.setEnabled(!Sync.running());
        for (TextView b : new TextView[] { in, now, every }) b.setAlpha(b.isEnabled() ? 1 : 0.5f);
        place.setVisibility(on ? View.VISIBLE : View.GONE);
        folder.setText(Sync.where(this).isEmpty() ? "Your courses' folder isn't known yet." : "Your courses are in " + Sync.where(this) + "." + list(this) + Live.going(this));
        follow.setChecked(Follow.wanted(this));
        String how = Follow.wanted(this) ? Follow.going(this) : "Off. While one is open, its wksht has a Follow button.";
        wifi.setText(how.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + how.substring(1));
        out.setVisibility(on ? View.VISIBLE : View.GONE);
        keep.setVisibility(on && Store.ready(this) ? View.VISIBLE : View.GONE);
        label(books, Sync.BOOKS);
        label(vids, Sync.VIDS);
        version();
        colors.again();
        room.setText("Free on this device: " + Sync.mb(Sync.free(this)));
        java.util.List<String> two = new java.util.ArrayList<>();
        org.json.JSONObject q = Sync.asks(this);
        for (java.util.Iterator<String> i = q.keys(); i.hasNext(); ) { String p = i.next(); if (!q.optJSONObject(p).has("pick")) two.add(p); }
        java.util.List<Kept.One> all = Kept.all(this);
        StringBuilder now = new StringBuilder(two.toString());
        for (Kept.One k : all) now.append('|').append(k.file.getPath());
        if (!now.toString().equals(listed)) { // this comes by at every step of a sync, and a button that's made again under your finger loses the tap
            listed = now.toString();
            asks.removeAllViews();
            for (String p : two) asks.addView(Look.button(this, "Choose: " + p.substring(p.lastIndexOf('/') + 1), false, v -> Opener.choose(this, p)), under(6));
            kept.removeAllViews();
            if (!all.isEmpty()) {
                part(kept, "Replaced wkshts");
                kept.addView(Look.soft(this, "Writing that gave way to another version. Each copy stays here for " + Kept.DAYS + " days, and you can put it back."));
                for (Kept.One k : all) kept.addView(Look.button(this, k.name() + ", " + k.time(), false, v -> Opener.kept(this, k)), under(6));
            }
        }
        if (Sync.running()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // the tablet drops the connection when it sleeps
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void leave() {
        if (isTaskRoot()) startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); // Android closed the app while the browser was in front
        finish();
    }
    @Override public void onBackPressed() { leave(); }
    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }

    private void part(LinearLayout to, String name) { TextView t = Look.heading(this, name, 20, R.color.text); LinearLayout.LayoutParams p = under(26); p.bottomMargin = Look.px(this, 4); to.addView(t, p); }
    private LinearLayout list(View... rows) {
        LinearLayout l = Look.list(this);
        for (View v : rows) l.addView(v, new LinearLayout.LayoutParams(-1, -2));
        return l;
    }
    private LinearLayout.LayoutParams under(int gap) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = Look.px(this, gap); return p; }
}

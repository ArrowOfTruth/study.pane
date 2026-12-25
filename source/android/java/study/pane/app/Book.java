package study.pane.app;

import android.net.Uri;
import android.view.KeyEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import java.io.File;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

/** The wksht's book beside it, or over it (Beside): the chapter's own PDF, to read and not to write on. Its title says which section you're in, which you can
 *  mark completed there. Which of its pages goes with which of the wksht's comes from the list ("turns": from this place in the book, this wksht page). */
final class Book extends Beside {
    private final AppCompatActivity in;
    private final TextView title, mark, say;
    private final JSONArray turns, sections;
    private final ReadActivity.Page page = new ReadActivity.Page();
    private JSONObject section;
    private boolean closed;

    /** At this page of the book, from 1. `moved` is told when another page shows. */
    Book(AppCompatActivity a, String key, int at, Room home, Runnable moved) {
        super(a, home, "book", 1, LEFT, 0.5f);
        in = a;
        JSONObject b = Store.vid(a, key);
        if (b == null) b = new JSONObject();
        turns = b.optJSONArray("turns");
        sections = b.optJSONArray("sections") == null ? new JSONArray() : b.optJSONArray("sections");
        LinearLayout all = Look.column(a), head = row();
        title = Look.title(a, b.optString("title", "Book"));
        head.addView(title, new LinearLayout.LayoutParams(0, -1, 1));
        mark = Look.word(a, "", x -> mark());
        head.addView(mark);
        places(head, title);
        FrameLayout box = new FrameLayout(a);
        box.setId(View.generateViewId());
        say = Look.text(a, "", 14, R.color.soft);
        say.setGravity(android.view.Gravity.CENTER);
        say.setPadding(px(16), 0, px(16), 0);
        FrameLayout stage = new FrameLayout(a);
        stage.addView(box, new LayoutParams(-1, -1));
        stage.addView(say, new LayoutParams(-1, -1));
        say.setVisibility(GONE);
        all.addView(head, new LinearLayout.LayoutParams(-1, px(ROW)));
        all.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));
        addView(all, new LayoutParams(-1, -1));
        grips();
        page.go(at - 1);
        page.turned = () -> { inside(); kept(); moved.run(); };
        String path = b.optString("file");
        // only once this is on the screen, where the viewer looks for its place
        main.post(() -> { if (closed || in.isDestroyed()) return; in.getSupportFragmentManager().beginTransaction().replace(box.getId(), page).commitNowAllowingStateLoss(); placed(box, path); });
        inside();
    }

    /** Open it once its window has its size. */
    private void placed(View box, String path) {
        if (closed || in.isDestroyed()) return;
        if (box.getWidth() > 0 && box.getHeight() > 0) open(path); else main.postDelayed(() -> placed(box, path), 16);
    }

    private void open(String path) {
        File here = Store.file(a, path);
        if (here != null) { page.setDocumentUri(Uri.fromFile(here)); return; }
        say("Getting it from OneDrive.");
        new Thread(() -> {
            File f = null;
            String wrong = "";
            try { f = Sync.lend(a, path); } catch (IOException e) { wrong = Sync.plain(e); }
            File got = f;
            String w = wrong;
            main.post(() -> { if (closed || in.isDestroyed()) return; say(got == null ? w : ""); if (got != null) page.setDocumentUri(Uri.fromFile(got)); });
        }).start();
    }
    private void say(String s) { say.setText(s); say.setVisibility(s.isEmpty() ? GONE : VISIBLE); }

    @Override float shape() { return 0.77f; } // about a book's page
    @Override boolean turns() { return turns != null && turns.length() > 0; }

    // ---- its pages and the wksht's

    boolean ready() { return !closed && page.pages() > 0; }
    /** The page that shows, from 1. */
    int now() { return page.now() + 1; }
    void go(int p) { page.go(p - 1); }

    private double from(int i) { return i < turns.length() ? turns.optJSONArray(i).optDouble(0) : 1e9; }
    private int to(int i) { return turns.optJSONArray(i).optInt(1); }
    /** The wksht's page for a page of the book, or 0 if it has none. */
    int wksht(int book) {
        int p = 0;
        for (int i = 0; turns() && i < turns.length() && from(i) <= book; i++) p = to(i);
        return p;
    }
    /** Where the wksht's page starts in the book, or 0 if it's nowhere, as the first page is. */
    int book(int wksht) {
        for (int i = 0; turns() && i < turns.length(); i++) if (to(i) == wksht) return Math.max(1, (int) from(i));
        return 0;
    }
    /** Whether they're about the same part: several of the wksht's pages often go with one of the book's, and the other way around. */
    boolean together(int book, int wksht) {
        for (int i = 0; turns() && i < turns.length(); i++) if (to(i) == wksht && from(i) < book + 1 && from(i + 1) > book) return true;
        return false;
    }

    // ---- its sections

    static boolean in(JSONObject s, int p) { return s != null && p >= s.optInt("first") && p <= s.optInt("last"); }
    /** The section a page is in: the one you're in, as long as it goes on there. */
    static JSONObject section(JSONArray all, JSONObject at, int p) {
        if (in(at, p)) return at;
        for (int i = 0; all != null && i < all.length(); i++) if (in(all.optJSONObject(i), p)) return all.optJSONObject(i);
        return at;
    }
    /** Your place in a section, for the main screen to write down: the book opens there again. */
    static void spot(android.content.Context c, JSONObject s, int p) {
        try { Store.spot(c, s.optString("key"), new JSONObject().put("at", p).put("when", System.currentTimeMillis()).toString()); } catch (org.json.JSONException e) { return; }
        MainActivity.poke();
    }
    private int spot;
    private void kept() {
        int p = now();
        if (section == null || !page.settled() || !in(section, p)) return;
        if (spot == 0) spot = page.first();
        if (spot != 0 && p != spot) spot(a, section, p);
        spot = p;
    }
    private void inside() {
        JSONObject s = section(sections, section, page.pages() > 0 ? now() : page.first());
        if (s == null) { mark.setVisibility(GONE); return; }
        section = s;
        mark.setVisibility(VISIBLE);
        if (!title.getText().toString().equals(s.optString("title"))) title.setText(s.optString("title"));
        boolean done = s.optBoolean("done");
        String says = done ? "\u2713 Completed" : "Mark completed";
        if (!mark.getText().toString().equals(says)) mark.setText(says);
        mark.setContentDescription(done ? "This section is completed" : "Mark this section completed");
        Look.press(mark, done, R.color.done);
    }
    /** Mark the section you're in completed, or not. The main screen writes it down. */
    private void mark() {
        if (section == null) return;
        boolean done = !section.optBoolean("done");
        try { section.put("done", done); } catch (org.json.JSONException e) { return; }
        Store.mark(a, section.optString("key"), done);
        MainActivity.poke();
        Opener.say(a, "This section is " + (done ? "marked completed." : "not marked completed now."));
        inside();
    }

    /** With Shift, the wksht's own keys are the book's: the arrows turn it, and D marks its section. */
    @Override boolean key(KeyEvent e) {
        if (!e.isShiftPressed()) return false;
        Runnable r;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_DPAD_RIGHT: case KeyEvent.KEYCODE_PAGE_DOWN: r = () -> page.by(1); break;
            case KeyEvent.KEYCODE_DPAD_LEFT: case KeyEvent.KEYCODE_PAGE_UP: r = () -> page.by(-1); break;
            case KeyEvent.KEYCODE_D: r = this::mark; break;
            default: return false;
        }
        if (e.getAction() == KeyEvent.ACTION_DOWN) r.run();
        return true;
    }

    @Override void close() {
        if (closed) return;
        closed = true;
        if (page.isAdded() && !in.isFinishing() && !in.isDestroyed() && !in.isChangingConfigurations()) in.getSupportFragmentManager().beginTransaction().remove(page).commitNowAllowingStateLoss();
    }
}

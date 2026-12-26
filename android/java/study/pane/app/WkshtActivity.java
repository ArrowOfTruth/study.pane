package study.pane.app;

import android.animation.ValueAnimator;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.os.ext.SdkExtensions;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.pdf.PdfWriteHandle;
import java.io.File;
import java.io.IOException;
import java.util.List;
import kotlin.Unit;
import kotlin.coroutines.Continuation;
import kotlin.coroutines.CoroutineContext;
import kotlin.coroutines.EmptyCoroutineContext;
import kotlin.coroutines.intrinsics.IntrinsicsKt;

/** A wksht to write on, with Google's PDF library. The pen writes and fingers move the page. What you write is saved into the
 *  wksht by itself: after a pause, and when you leave. Undo goes on working after that (History). Each save is written beside it, checked, then moved over it whole, so
 *  a crash can't leave half a file, and then Sync takes it to OneDrive. */
public final class WkshtActivity extends AppCompatActivity {
    static final int NEEDS = 18; // the version of Android's PDF part that can write ink
    private static final long REST = 3_000; // ms without the pen before the page may turn by itself
    private static final long PAUSE = 10_000, HOVER = 1_500, LONGEST = 60_000; // ms: nothing can be written for the moment a save starts, so it waits for a pause

    private final Handler main = new Handler(Looper.getMainLooper());
    private Sheet sheet;
    TextView state;
    Paper paper; // its file
    boolean down, writing, unsaved, asked; // unsaved: ink that is in the open PDF but not in the file yet
    long lastPen;
    private long lastHover, firstInk;
    private String key; // key: what Done marks, the vid's for a vid wksht
    private boolean done, ofVid, note; // note: it's what you write in a class (Note), not a wksht
    private Bar bar;
    private Beside film; // the window of its vid or book, while it's open
    Boolean fitted; // the last fit: by height or not
    private int[] room = new int[3]; // what a docked vid takes from the page: left, top, right
    private int bookAt, pageAt, sent; // the book's page and the wksht's when they last went together, and what was just sent somewhere: BOTH, or only one of them
    private static final int BOTH = 1, THE_BOOK = 2, THE_WKSHT = 3;
    private long sentAt;
    private boolean aside; // the touch under way is in that window, not on the wksht
    View keys; // has the focus, always: without one, Android takes the first arrow key after a touch to look for something to give it to
    private View[] tools;
    private View eye;
    private TextView more, bring;
    private Bar.Item follow, filmed, marks;
    private final List<Bar.Item> words = new java.util.ArrayList<>(); // the bar's words that can be on
    private org.json.JSONArray parts; // a book's sections: Mark completed is for the one this page goes with, as the wksht has no mark of its own
    private org.json.JSONObject part;
    private int turned; // the page the vid last turned to
    private final Runnable vid = this::vid;
    Lasso lasso;
    Rub rub;
    Over over;
    Pens pens;
    Sections sections;
    private int waits;
    private Runnable after;

    private static volatile WkshtActivity open; // the wksht that's open now, which Sync leaves alone. Not just its place: Android clears up a closed one late, after the same wksht was opened again
    static String open() { WkshtActivity w = open; return w == null || w.paper == null ? null : w.paper.path(); }

    /** Whether this device can write on PDFs here. */
    static boolean can() { return has() >= NEEDS; }
    static int has() { return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? SdkExtensions.getExtensionVersion(Build.VERSION_CODES.S) : 0; }

    @Override protected void onCreate(Bundle old) {
        still();
        super.onCreate(null); // always opened anew from the file, which has everything
        String copy = getIntent().getStringExtra("copy");
        String path = getIntent().getStringExtra("path");
        key = getIntent().getStringExtra("key");
        done = getIntent().getBooleanExtra("done", false);
        ofVid = getIntent().getBooleanExtra("vid", false);
        synchronized (Store.class) { // so a sync isn't just putting a newer one in its place
            File file = copy != null ? new File(copy) : Store.file(this, path);
            note = Note.is(path);
            boolean fresh = file == null && note && getIntent().hasExtra("fresh");
            if (fresh) file = new File(getIntent().getStringExtra("fresh"));
            if (!can() || file == null) { finish(); return; }
            try { paper = new Paper(this, file, path, fresh, WkshtActivity::count); } catch (IOException | RuntimeException e) { Opener.say(this, "That wksht can't be opened: " + e.getMessage()); finish(); return; }
            if (copy == null) open = this;
        }

        Pencil.ready();
        FrameLayout box = new FrameLayout(this);
        box.setId(View.generateViewId());
        state = new TextView(this);
        state.setTextSize(13);
        state.setTextColor(Look.color(this, R.color.text));
        state.setBackground(Look.pill(this, Look.color(this, R.color.card), 0));
        int d = Look.px(this, 6);
        state.setPadding(2 * d, d / 2, 2 * d, d / 2);
        state.setVisibility(View.GONE);
        FrameLayout all = new FrameLayout(this);
        all.addView(box, new FrameLayout.LayoutParams(-1, -1));
        keys = new View(this);
        keys.setFocusableInTouchMode(true);
        keys.setDefaultFocusHighlightEnabled(false);
        all.addView(keys, new FrameLayout.LayoutParams(1, 1));
        FrameLayout.LayoutParams low = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.START);
        low.setMargins(d, d, d, d);
        all.addView(state, low);
        setContentView(all);
        thin();
        sheet = new Sheet();
        getSupportFragmentManager().beginTransaction().replace(box.getId(), sheet).commitNow();
        sheet.setDocumentUri(Uri.fromFile(paper.file()));
    }

    // ---- the bar along the top

    void buttons() { // once the library's screen is there
        FrameLayout all = (FrameLayout) state.getParent();
        FrameLayout pages = sheet.part(androidx.pdf.viewer.fragment.R.id.pdfContentLayout);
        lasso = new Lasso(this, sheet);
        rub = new Rub(this, sheet, lasso);
        pages.addView(rub, new FrameLayout.LayoutParams(-1, -1));
        pages.addView(lasso, new FrameLayout.LayoutParams(-1, -1));
        pens = new Pens(this, sheet.annotationToolbar, () -> { if (bar == null) return; if (lasso.on() && pens.any()) lasso.on(false); look(); });
        Bar b = new Bar(this, pens.swap, pens.scroll, Look.back(this, "Done", v -> onBackPressed()), Look.place(this, v -> contents())); // going back saves and closes
        View undo = b.tool("Undo", getDrawable(androidx.pdf.R.drawable.undo_drawable), v -> sheet.step(false)), redo = b.tool("Redo", getDrawable(androidx.pdf.R.drawable.redo_drawable), v -> sheet.step(true));
        b.says(b.fit("Fit page height", Bar.fit(true), 4, v -> sheet.fit(true)), () -> "Fit page height");
        b.says(b.fit("Fit page width", Bar.fit(false), 4, v -> sheet.fit(false)), () -> "Fit page width");
        tools = new View[] { undo, redo, pens.rubber, b.tool("Lasso", Bar.loop(), v -> lasso()) }; // the pens are your favorites
        File its = paper.path() == null ? null : Store.file(this, Store.answersOf(paper.path()));
        if (its != null) {
            over = new Over(this, its);
            pages.addView(over, new FrameLayout.LayoutParams(-1, -1));
            words.add(b.word(() -> "Answers", 3, R.color.accent, over::on, this::answers));
        }
        if (note) words.add(filmed = b.word(() -> "Typed", 2, R.color.accent, () -> film != null, this::film));
        follow = b.menu(() -> "Follow the " + what(), R.color.accent, () -> Follow.wanted(this), this::follow);
        if (key != null && (ofVid || hasBook())) words.add(filmed = b.word(() -> ofVid ? "Vid" : "Book", 2, R.color.vid, () -> film != null, this::film));
        org.json.JSONObject its2 = ofVid || key == null ? null : Store.vid(this, key);
        parts = its2 == null ? null : its2.optJSONArray("sections");
        if (key != null) words.add(marks = b.word(() -> done ? "\u2713 Completed" : "Mark completed", 1, R.color.done, () -> done, this::mark));
        bring = b.bring(v -> bring(!bar.pens()));
        more = b.more(v -> more());
        more.setContentDescription("More");
        eye = b.eye("Hide what I wrote", getDrawable(androidx.pdf.R.drawable.hide_annotation_drawable), 0, v -> pens.hide());
        b.resized = this::rooms;
        b.hidden = () -> { if (lasso.on() || pens.on(Pens.ERASER)) pens.back(); }; // out of sight, neither may go on having the pen: it would erase with nothing to show it
        all.addOnLayoutChangeListener((v, l, t, r, e, l2, t2, r2, e2) -> { if (r - l != r2 - l2 || e - t != e2 - t2) main.post(this::rooms); });
        all.addView(b, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        bar = b;
        rooms();
        look();
    }

    /** The page starts under the bar, and beside a docked vid. */
    private void rooms() {
        FrameLayout all = (FrameLayout) state.getParent();
        View box = all.getChildAt(0);
        ((FrameLayout.LayoutParams) box.getLayoutParams()).setMargins(room[0], bar.high() + room[1], room[2], 0);
        box.requestLayout();
        if (film != null) film.lay(all.getWidth(), all.getHeight(), bar.high());
    }

    private String what() { return ofVid ? "vid" : "book"; }
    private boolean hasBook() { org.json.JSONObject b = Store.vid(this, key); return b != null && !b.optString("file").isEmpty() && ReadActivity.can(); }
    private SharedPreferences books() { return getSharedPreferences("book.window", MODE_PRIVATE); }

    /** Open the window of the vid and play it, or of the book at the wksht's page, or close it. The book is there again the next time, if you leave it open. */
    private void film() {
        if (note) getSharedPreferences("typed notes.window", MODE_PRIVATE).edit().putBoolean("open", film == null).apply();
        else if (!ofVid) books().edit().putBoolean("open", film == null).apply();
        film(0);
    }
    /** The wksht just opened, at this page: with its vid or book if you came from there, or with the book if that was open last time, and it isn't on the computer now. */
    void begin(int at) {
        android.content.Intent i = getIntent();
        if (note) { if (film == null && getSharedPreferences("typed notes.window", MODE_PRIVATE).getBoolean("open", false)) { held = at; film(0); } return; }
        if (filmed == null || film != null || !i.getBooleanExtra("beside", false) && (ofVid || i.getBooleanExtra("followed", false) || playing() || !books().getBoolean("open", false))) return;
        int book = i.getIntExtra("book", 0), page = i.getIntExtra("page", 0);
        held = at; // it may not be there yet
        film(book);
        if (book == 0 || !(film instanceof Book)) return;
        books().edit().putBoolean("open", true).apply();
        if (page == 0) page = ((Book) film).together(book, at + 1) ? 0 : ((Book) film).wksht(book);
        if (page > 0) sheet.go(page - 1);
    }
    private void film(int at) {
        FrameLayout all = (FrameLayout) state.getParent();
        if (film != null) {
            held = sheet.page();
            film.close();
            all.removeView(film);
            film = null;
            getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_UNSPECIFIED);
            boolean was = room[0] + room[1] + room[2] > 0;
            room = new int[3];
            rooms();
            if (was) refit();
            else held = -1;
        } else {
            Beside.Room place = new Beside.Room() {
                private int[] had = new int[3];
                @Override public void room(int l, int t, int r, boolean settled) {
                    if (held < 0) held = next >= 0 ? next : sheet.page();
                    room = new int[] { l, t, r };
                    View box = all.getChildAt(0);
                    ((FrameLayout.LayoutParams) box.getLayoutParams()).setMargins(l, bar.high() + t, r, 0);
                    box.requestLayout();
                    if (settled && !java.util.Arrays.equals(had, room)) { had = room; refit(); }
                    else if (settled) held = -1;
                }
                @Override public void close() { film(); }
            };
            if (note) {
                getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE); // only what's typed makes room for the keyboard: for the hex code of a pen's color, the page would turn
                film = new Typed(this, Note.of(paper.path()), place);
            }
            else if (ofVid) film = new Vid(this, key, place);
            else {
                film = new Book(this, key, at, place, this::soon);
                if (at == 0) { int b = ((Book) film).book(sheet.page() + 1); ((Book) film).go(b > 0 ? b : 1); }
                sent();
            }
            all.addView(film, all.indexOfChild(bar));
            rooms();
        }
        turned = 0;
        look();
    }

    /** The room for the page changed: fit it again the way it was fitted last, or by width. */
    private int held = -1; // the page you're on, while the room for it changes: it's still the one you're on after that
    int next = -1; // the page to show once the page fits its new room, unless another was asked for meanwhile
    private void refit() {
        if (film instanceof Book) sent();
        next = held;
        held = -1;
        main.removeCallbacks(place);
        main.postDelayed(place, 100);
    }
    private final Runnable place = new Runnable() { // not before the page has the size that goes with the new room: while a phone turns, it can have no height for a moment
        @Override public void run() {
            if (isDestroyed()) return;
            if (sheet.ready && !sheet.sized()) { main.postDelayed(this, 40); return; }
            int p = next;
            next = -1;
            if (sheet.ready) sheet.fit(fitted != null && fitted, p);
        }
    };

    /** In a small window: bring out the tools and the pens, or put them away. The pen writes either way. */
    private void bring(boolean on) {
        if (!bar.small()) return;
        bar.bring(on);
        look();
    }

    /** What isn't for writing, and what the bar had no room for. */
    private void more() { bar.drop(this, this::dispatchKeyEvent); }

    private void lasso() {
        if (lasso.on()) { lasso.on(false); pens.back(); } else { lasso.on(true); pens.none(); }
        look();
    }

    private void look() {
        boolean[] on = { false, false, pens.on(Pens.ERASER), lasso.on() };
        for (int i = 0; i < tools.length; i++) {
            Look.press(tools[i], on[i], R.color.accent);
            tools[i].setEnabled(i > 1 || pens.undo(i == 1));
            tools[i].invalidate();
        }
        inside();
        follow.there = playing() || film != null && film.turns();
        for (Bar.Item i : words) { ((TextView) i.v).setText(i.says.get()); Look.press(i.v, i.on.getAsBoolean(), i.color); }
        Look.press(eye, !pens.visible(), R.color.accent);
        eye.setContentDescription(pens.visible() ? "Hide what I wrote" : "Show what I wrote");
        pens.look();
        bar.arrange();
        boolean out = done && marks != null && marks.out(); // completed, seen without opening it
        more.setText(out ? "More \u2713" : "More");
        more.setTextColor(Look.color(this, out ? R.color.done : R.color.text));
        more.setStateDescription(out ? "Completed" : null);
        Look.press(bring, bar.pens(), R.color.accent);
    }

    /** Another page shows: say so, and go by the section it's in. */
    void paged() {
        if (bar == null || !sheet.ready) return;
        String s = "Page " + (sheet.page() + 1) + (note ? "" : " of " + paper.pages()); // of notes there are always more
        if (s.contentEquals(bar.place.getText())) return;
        bar.place.setText(s);
        if (parts != null) { org.json.JSONObject was = part; inside(); if (part != was) { look(); return; } }
        bar.arrange();
    }
    private void inside() {
        if (parts == null) return;
        org.json.JSONObject at = null;
        int here = sheet.ready ? sheet.page() + 1 : 1, from = 0;
        for (int i = 0; i < parts.length(); i++) { // the last one to start by this page, or the first one, from the pages before it
            org.json.JSONObject s = parts.optJSONObject(i);
            int turn = s.optInt("turn");
            if (turn > 0 && (at == null || turn <= here && turn > from)) { at = s; from = turn; }
        }
        part = at;
        done = at != null && at.optBoolean("done");
        if (marks != null) marks.there = at != null;
    }

    private void answers() { if (over != null) { over.show(!over.on()); look(); } }
    boolean covered() { return over != null && over.on(); }

    // ---- the vid on the computer

    private boolean playing() { return key != null && Follow.vid() != null && Follow.vid().key.equals(key); }

    /** Follow the vid or book, or stop: then the pages stay where you put them, and no wksht opens by itself. */
    private void follow() { Follow.want(this, !Follow.wanted(this)); turned = 0; lastPen = 0; look(); turn(); }

    /** The vid there got to another page, or another one was opened. */
    private void vid() {
        if (playing()) Follow.acted = key;
        look();
        turn();
    }

    /** Turn to the vid's page, or go to the new vid's wksht, but never while the pen is at work. A page you pick stays until the vid gets to another one. */
    private void turn() {
        Follow.Vid v = Follow.vid();
        long t = SystemClock.uptimeMillis();
        if (note) return; // a vid opened on the computer never takes you out of your notes
        if (film instanceof Book) { together(); return; }
        if (v == null && film == null || !Follow.wanted(this) || down || writing || after != null || !sheet.ready || t - lastPen < REST || t - lastHover < REST) return;
        if (film != null) { // the one here goes first
            Vid f = (Vid) film;
            int p = f.playing() ? f.page() : 0;
            if (p > 0 && p != turned) { turned = p; if (sheet.page() != p - 1) sheet.go(p - 1); }
            return;
        }
        if (!playing()) {
            if (!getIntent().hasExtra("copy") && !v.key.equals(Follow.acted) && Store.file(this, v.path) != null) save(() -> { if (Opener.follow(this, v)) finish(); });
        } else if (v.page > 0 && v.page != turned) {
            turned = v.page;
            if (sheet.page() != turned - 1) sheet.go(turned - 1);
        }
    }

    // ---- the book here

    private static final long SETTLE = 700; // ms for a page to be there after it was asked for
    private final Runnable soon = this::turn;
    /** The book's page or the wksht's changed, or may have: see to the other one once it stops. */
    void soon() { if (film instanceof Book) { main.removeCallbacks(soon); main.postDelayed(soon, 250); } }
    private void sent() { sent(BOTH); }
    private void sent(int what) { sent = what; sentAt = SystemClock.uptimeMillis(); }

    /** Whichever you turned, the book or the wksht, the other goes to the same part, if it isn't there. The wksht never moves while the pen is at work. */
    private void together() {
        Book b = (Book) film;
        if (!b.ready() || !sheet.ready || down) return;
        int book = b.now(), page = sheet.page() + 1;
        long t = SystemClock.uptimeMillis();
        if (sent > 0) { // on its way
            if (t - sentAt < SETTLE) { main.removeCallbacks(soon); main.postDelayed(soon, SETTLE); return; }
            if (sent != THE_WKSHT) bookAt = book;
            if (sent != THE_BOOK) pageAt = page;
            sent = 0; // the other one may have been turned again meanwhile, which is seen to now
        }
        if (!Follow.wanted(this)) { bookAt = book; pageAt = page; return; }
        if (page != pageAt) {
            int to = b.together(book, page) ? 0 : b.book(page);
            bookAt = book;
            pageAt = page;
            if (to > 0) { b.go(to); sent(THE_BOOK); }
        } else if (book != bookAt) {
            if (writing || after != null || t - lastPen < REST || t - lastHover < REST) return; // the next look sees to it
            int to = b.together(book, page) ? 0 : b.wksht(book);
            bookAt = book;
            if (to > 0) { sheet.go(to - 1); sent(THE_WKSHT); }
        }
    }

    private void contents() { if (sections != null && sheet.undo != null) sections.show(this, sheet.page(), sheet.undo, sheet::go); }

    /** Mark the vid it goes with completed, or the book's section. The main screen's page writes it down, by the same rules as everywhere. */
    private void mark() {
        inside();
        if (key == null || parts != null && part == null) return;
        done = !done;
        if (part != null) try { part.put("done", done); } catch (org.json.JSONException e) { return; }
        Store.mark(this, part != null ? part.optString("key") : key, done);
        MainActivity.poke();
        Opener.say(this, (part != null ? "This section is " : ofVid ? "The vid is " : "This wksht is ") + (done ? "marked completed." : "not marked completed now."));
        look();
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (film instanceof Typed && ((Typed) film).typing() && k != KeyEvent.KEYCODE_BACK) {
            if (k != KeyEvent.KEYCODE_ESCAPE) return super.dispatchKeyEvent(e);
            if (e.getAction() == KeyEvent.ACTION_UP) keys.requestFocus();
            return true;
        }
        if (hand != null && hand.key(k, e.getAction() == KeyEvent.ACTION_DOWN)) return true;
        if (film != null && !e.isCtrlPressed() && film.key(e)) return true;
        Runnable r = null;
        if (e.isCtrlPressed()) r = k == KeyEvent.KEYCODE_Z && !e.isShiftPressed() ? () -> sheet.step(false) : k == KeyEvent.KEYCODE_Y || k == KeyEvent.KEYCODE_Z ? () -> sheet.step(true) : null;
        else if (k >= KeyEvent.KEYCODE_0 && k <= KeyEvent.KEYCODE_9) r = () -> pens.use((k == KeyEvent.KEYCODE_0 ? 9 : k - KeyEvent.KEYCODE_1) + (e.isShiftPressed() ? 10 : 0));
        else if (k == KeyEvent.KEYCODE_E) r = pens::eraser;
        else if (k == KeyEvent.KEYCODE_T) r = () -> sheet.fit(true);
        else if (k == KeyEvent.KEYCODE_W) r = () -> sheet.fit(false);
        else if (k == KeyEvent.KEYCODE_L) r = this::lasso;
        else if (k == KeyEvent.KEYCODE_RIGHT_BRACKET) r = () -> pens.next(1);
        else if (k == KeyEvent.KEYCODE_LEFT_BRACKET) r = () -> pens.next(-1);
        else if (k == KeyEvent.KEYCODE_H) r = pens::hide;
        else if (k == KeyEvent.KEYCODE_C) r = pens::change;
        else if (k == KeyEvent.KEYCODE_B) r = e.isShiftPressed() ? pens::bars : pens::swap;
        else if (k == KeyEvent.KEYCODE_A) r = this::answers; // the same key as on the computer
        else if (k == KeyEvent.KEYCODE_G) r = this::contents;
        else if (k == KeyEvent.KEYCODE_V && follow != null && (playing() || film != null && film.turns())) r = this::follow;
        else if (k == KeyEvent.KEYCODE_P && filmed != null) r = this::film;
        else if (k == KeyEvent.KEYCODE_D) r = this::mark;
        else if (k == KeyEvent.KEYCODE_I && bar != null) r = () -> bring(!bar.pens());
        else if (k == KeyEvent.KEYCODE_M && bar != null) r = this::more;
        else if (k == KeyEvent.KEYCODE_ESCAPE) r = this::onBackPressed;
        else if (k == KeyEvent.KEYCODE_PAGE_DOWN || k == KeyEvent.KEYCODE_DPAD_RIGHT) r = () -> sheet.by(1);
        else if (k == KeyEvent.KEYCODE_PAGE_UP || k == KeyEvent.KEYCODE_DPAD_LEFT) r = () -> sheet.by(-1);
        if (r == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
            if (bar != null && !bar.pens() && !e.isCtrlPressed() && (k >= KeyEvent.KEYCODE_0 && k <= KeyEvent.KEYCODE_9 || TOOLS.contains(k))) bring(true); // a pen or a tool was asked for
            r.run();
        }
        return true;
    }
    private static final java.util.Set<Integer> TOOLS = java.util.Set.of(KeyEvent.KEYCODE_E, KeyEvent.KEYCODE_L, KeyEvent.KEYCODE_B, KeyEvent.KEYCODE_C, KeyEvent.KEYCODE_LEFT_BRACKET, KeyEvent.KEYCODE_RIGHT_BRACKET);

    /** The list Android shows for a keyboard's own help key (Search and /). */
    @Override public void onProvideKeyboardShortcuts(List<android.view.KeyboardShortcutGroup> data, android.view.Menu menu, int device) {
        super.onProvideKeyboardShortcuts(data, menu, device);
        android.view.KeyboardShortcutGroup g = new android.view.KeyboardShortcutGroup("On a wksht");
        Object[][] all = { { "Your favorite pens, in order (1 to 9, then 0)", KeyEvent.KEYCODE_1, 0 }, { "The ten after those", KeyEvent.KEYCODE_1, KeyEvent.META_SHIFT_ON }, { "Next favorite", KeyEvent.KEYCODE_RIGHT_BRACKET, 0 }, { "Favorite before", KeyEvent.KEYCODE_LEFT_BRACKET, 0 },
            { "Swap favorites bars", KeyEvent.KEYCODE_B, 0 }, { "Go to, add, or remove a bar", KeyEvent.KEYCODE_B, KeyEvent.META_SHIFT_ON }, { "Change the pen in use", KeyEvent.KEYCODE_C, 0 }, { "Eraser", KeyEvent.KEYCODE_E, 0 }, { "Lasso", KeyEvent.KEYCODE_L, 0 }, { "Undo", KeyEvent.KEYCODE_Z, KeyEvent.META_CTRL_ON }, { "Redo", KeyEvent.KEYCODE_Y, KeyEvent.META_CTRL_ON },
            { "Fit the page's height (tall)", KeyEvent.KEYCODE_T, 0 }, { "Fit the page's width", KeyEvent.KEYCODE_W, 0 },
            { "Answers", KeyEvent.KEYCODE_A, 0 }, { "Pages", KeyEvent.KEYCODE_G, 0 }, { "Next page", KeyEvent.KEYCODE_DPAD_RIGHT, 0 }, { "Page before", KeyEvent.KEYCODE_DPAD_LEFT, 0 }, { "Follow the vid or book", KeyEvent.KEYCODE_V, 0 },
            { "Open its vid or book here, or close it", KeyEvent.KEYCODE_P, 0 }, { "The book's next page", KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.META_SHIFT_ON }, { "The book's page before", KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.META_SHIFT_ON }, { "Mark the book's section completed", KeyEvent.KEYCODE_D, KeyEvent.META_SHIFT_ON }, { "Play or pause the vid", KeyEvent.KEYCODE_SPACE, 0 }, { "10 seconds back", KeyEvent.KEYCODE_J, 0 }, { "10 seconds ahead", KeyEvent.KEYCODE_L, KeyEvent.META_SHIFT_ON },
            { "Slower", KeyEvent.KEYCODE_COMMA, KeyEvent.META_SHIFT_ON }, { "Faster", KeyEvent.KEYCODE_PERIOD, KeyEvent.META_SHIFT_ON },
            { "Mark completed", KeyEvent.KEYCODE_D, 0 }, { "Hide what I wrote", KeyEvent.KEYCODE_H, 0 }, { "Bring out the pens, or put them away (in a small window)", KeyEvent.KEYCODE_I, 0 }, { "More", KeyEvent.KEYCODE_M, 0 }, { "Done: save and close", KeyEvent.KEYCODE_ESCAPE, 0 } };
        for (Object[] k : all) g.addItem(new android.view.KeyboardShortcutInfo((String) k[0], (int) k[1], (int) k[2]));
        data.add(g);
    }

    /** No animations: with a length of 0, each one is at its end at once. */
    static void still() {
        try { ValueAnimator.class.getMethod("setDurationScale", float.class).invoke(null, 0f); }
        catch (ReflectiveOperationException | RuntimeException e) { android.util.Log.w("pane", "animations stay on", e); }
    }

    /** Pen widths for handwriting, in points. The library's start at 3, and it begins with the second one. */
    private static void thin() {
        try {
            List<Integer> sizes = androidx.pdf.view.annotation.brush.model.BrushSizes.INSTANCE.getPenBrushSizes$pdf_viewer();
            int[] ours = { 1, 2, 3, 5, 8 };
            for (int i = 0; i < ours.length; i++) sizes.set(i, ours[i]);
        } catch (RuntimeException e) { android.util.Log.w("pane", "the pen keeps the library's widths", e); }
    }

    @Override protected void onResume() {
        super.onResume();
        still();
        Look.whole(this);
        main.post(tick);
        if (follow != null) Follow.start(this, vid);
    }

    @Override protected void onPause() {
        main.removeCallbacks(tick);
        Follow.stop(vid);
        if (film != null) film.pause();
        if (sheet != null) {
            place().edit().putInt(paper.file().getName(), sheet.page()).apply();
            rub.finish();
            save(null);
        }
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (sheet != null && sheet.lead != null) sheet.lead.close();
        if (over != null) over.close();
        if (film != null) film.close();
        if (open == this) { open = null; if (Store.ready(this)) Sync.kick(this, false); }
        if (paper != null) paper.close();
        super.onDestroy();
    }

    SharedPreferences place() { return getSharedPreferences("wksht.pages", MODE_PRIVATE); }

    @Override public void onBackPressed() {
        if (sheet == null) finish(); else { rub.finish(); save(this::finish); }
    }

    // ---- when to save

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            long now = SystemClock.uptimeMillis();
            if (sheet.changed() || sheet.drawing() || rub.busy() || unsaved) {
                if (firstInk == 0) firstInk = now;
                boolean near = down || now - lastHover < HOVER;
                if (!down && (now - lastPen > PAUSE && !near || now - firstInk > LONGEST && now - lastPen > 2_000)) save(null);
                else if (!writing) show(getString(R.string.not_saved));
            }
            turn();
            main.postDelayed(this, 1000);
        }
    };

    Hand hand;

    @Override public boolean dispatchTouchEvent(MotionEvent e) {
        int a = e.getActionMasked();
        if (a >= 211 && a <= 214 && Hand.pen(e)) { // some Samsung versions give a stroke numbers of its own while the pen's button is held, which no screen understands
            MotionEvent plain = MotionEvent.obtain(e);
            plain.setAction(a == 211 ? MotionEvent.ACTION_DOWN : a == 212 ? MotionEvent.ACTION_UP : a == 213 ? MotionEvent.ACTION_MOVE : MotionEvent.ACTION_CANCEL);
            if (hand != null) hand.samsung = true;
            try { return dispatchTouchEvent(plain); } finally { plain.recycle(); if (hand != null) hand.samsung = false; }
        }
        if (a == MotionEvent.ACTION_DOWN) { down = true; aside = film != null && inside(film, e); }
        if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) {
            down = false;
            if (keys != null && !(aside && film instanceof Typed)) keys.requestFocus();
        }
        if (!aside) lastPen = SystemClock.uptimeMillis(); // turning the book or moving the vid isn't writing: the wksht may follow at once
        if (!down) soon();
        return super.dispatchTouchEvent(e);
    }
    private static boolean inside(View v, MotionEvent e) {
        int[] at = new int[2];
        v.getLocationInWindow(at);
        return e.getX() >= at[0] && e.getX() < at[0] + v.getWidth() && e.getY() >= at[1] && e.getY() < at[1] + v.getHeight();
    }

    @Override public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if (Hand.pen(e)) {
            lastHover = SystemClock.uptimeMillis();
            if (hand != null) hand.hover(e);
        }
        return super.dispatchGenericMotionEvent(e);
    }

    // ---- saving

    private final Runnable again = () -> save(null);

    private void save(Runnable then) {
        if (then != null) after = then;
        if (writing || sheet.isApplyEditsInProgress()) return; // the one under way runs it
        main.removeCallbacks(again);
        if ((sheet.drawing() || rub.busy()) && waits++ < 200) { main.postDelayed(again, 50); return; } // at most 10 seconds, on a device that slow
        waits = 0;
        if (sheet.undo != null && (sheet.undo.busy() || sheet.stepping())) { main.postDelayed(again, 50); return; }
        if (!sheet.changed() && !unsaved) { done(); return; }
        writing = unsaved = true;
        show(getString(R.string.saving));
        Runnable go = () -> { try { sheet.apply(); } catch (RuntimeException e) { failed(e); } };
        if (sheet.undo == null) go.run(); else sheet.undo.before(go);
    }

    private void done() {
        Runnable r = after;
        after = null;
        if (r != null) r.run();
    }

    private void show(String s) { state.setText(s); state.setVisibility(View.VISIBLE); }

    void write(PdfWriteHandle h) {
        File tmp = paper.beside(getIntent().hasExtra("copy"));
        ParcelFileDescriptor out;
        try {
            out = ParcelFileDescriptor.open(tmp, ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE);
        } catch (IOException e) {
            close(h);
            failed(e);
            return;
        }
        Continuation<Unit> then = new Continuation<Unit>() {
            @Override public CoroutineContext getContext() { return EmptyCoroutineContext.INSTANCE; }
            @Override public void resumeWith(Object r) {
                new Thread(() -> {
                    Throwable wrong = null;
                    String kept = null;
                    try {
                        kotlin.ResultKt.throwOnFailure(r);
                        out.getFileDescriptor().sync();
                        out.close();
                        kept = paper.keep(tmp);
                    } catch (Throwable e) {
                        wrong = e;
                        try { out.close(); } catch (IOException x) { /* already closed */ }
                        tmp.delete();
                    }
                    close(h);
                    Throwable w = wrong;
                    String k = kept;
                    main.post(() -> { if (w != null) failed(w); else saved(k); });
                }).start();
            }
        };
        try {
            Object r = h.writeTo(out, then);
            if (r != IntrinsicsKt.getCOROUTINE_SUSPENDED()) then.resumeWith(r);
        } catch (Exception e) {
            then.resumeWith(kotlin.ResultKt.createFailure(e));
        }
    }

    private static int count(File f) throws IOException {
        try (PdfRenderer r = new PdfRenderer(ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY))) { return r.getPageCount(); }
    }

    private static void close(PdfWriteHandle h) { try { h.close(); } catch (IOException | RuntimeException e) { /* nothing left to do */ } }

    private void saved(String other) {
        writing = unsaved = false;
        firstInk = 0;
        if (!getIntent().hasExtra("copy") && !paper.fresh()) Sync.changed(this, paper.path());
        show(getString(R.string.saved, android.text.format.DateFormat.getTimeFormat(this).format(new java.util.Date())));
        if (other != null) Opener.say(this, "This " + Note.word(paper.path()) + " changed on another device while it was open. Your writing is in a copy beside it: " + other);
        if (after != null) save(null); // anything written since, then leave
    }

    void failed(Throwable e) {
        android.util.Log.e("pane", "not saved", e);
        writing = false;
        firstInk = SystemClock.uptimeMillis();
        lastPen = firstInk; // try again after a pause
        show("NOT SAVED: " + e.getMessage());
        boolean leaving = after != null;
        after = null;
        if (leaving && !asked && !isFinishing()) {
            asked = true;
            AlertDialog d = new AlertDialog.Builder(this).setTitle("Your last writing isn't saved")
                .setMessage(String.valueOf(e.getMessage()))
                .setPositiveButton("Try again", (x, i) -> { asked = false; save(this::finish); })
                .setNeutralButton("Stay", (x, i) -> asked = false)
                .setNegativeButton("Leave without it", (x, i) -> finish()).create();
            Opener.still(d);
        }
    }
}

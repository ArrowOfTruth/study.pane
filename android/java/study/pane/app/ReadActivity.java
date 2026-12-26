package study.pane.app;

import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.pdf.PdfDocument;
import androidx.pdf.view.PdfView;
import androidx.pdf.viewer.fragment.PdfViewerFragment;
import java.io.File;

/** A PDF to read: a book at its section, a wksht's answers or slides. It can't be changed here. Its bar is the same as on a wksht:
 *  the way back (Esc), then Search (Ctrl+F), Wksht, which opens a book's wksht with the book beside it (P), Highlight, which hides and shows the spot you came for (H), and Mark completed for a book's section (D), and which page it is. A book's title is the
 *  section you're in, and it opens again at the page you stopped at. */
public final class ReadActivity extends AppCompatActivity {
    private Page page;
    private TextView at, mark, name, light;
    private String key, wksht; // wksht: the key of the one that goes with this book
    private boolean done, small;
    private int spot; // the page your place was kept at last, or the one it opened at
    private org.json.JSONArray sections;
    private org.json.JSONObject section;

    static boolean can() { return WkshtActivity.has() >= 13; } // what Google's viewer needs

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent e) { if (page != null && page.grip != null) page.grip.touch(e); return super.dispatchTouchEvent(e); }

    @Override protected void onCreate(Bundle old) {
        WkshtActivity.still();
        super.onCreate(null);
        String path = getIntent().getStringExtra("path");
        File f = Store.file(this, path);
        if (f == null) { finish(); return; }
        key = getIntent().getStringExtra("key");
        done = getIntent().getBooleanExtra("done", false);
        String title = getIntent().getStringExtra("title");
        LinearLayout all = Look.column(this), bar = Look.bar(this);
        name = Look.title(this, title == null ? f.getName() : title);
        bar.addView(name, new LinearLayout.LayoutParams(0, -1, 1));
        at = Look.place(this, null);
        at.setClickable(false);
        bar.addView(Look.word(this, "Search", v -> page.setTextSearchActive(!page.isTextSearchActive())));
        page = new Page();
        if (page.marks(getIntent().getStringExtra("marks"), getIntent().getIntExtra("page", 0))) { bar.addView(light = Look.word(this, "Highlight", v -> light())); Look.press(light, true, R.color.accent); }
        org.json.JSONObject its = key == null ? null : Store.vid(this, key), book = its == null ? null : Store.vid(this, its.optString("of"));
        if (book != null) {
            sections = book.optJSONArray("sections");
            for (int i = 0; sections != null && i < sections.length(); i++) if (key.equals(sections.optJSONObject(i).optString("key"))) section = sections.optJSONObject(i);
            // on a phone there's no room for both this and Highlight
            if (Opener.wkshtOf(this, its.optString("of")) != null && !(light != null && Look.small(getResources().getConfiguration()))) { wksht = its.optString("of"); bar.addView(Look.word(this, "Wksht", v -> wksht())); }
        }
        if (key != null) bar.addView(mark = Look.word(this, "", v -> mark()));
        FrameLayout box = new FrameLayout(this);
        box.setId(View.generateViewId());
        LinearLayout line = Look.strip(this, Look.back(this, "Done", v -> finish()), bar);
        small = Look.small(getResources().getConfiguration());
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-2, Look.px(this, Look.HIGH));
        p.leftMargin = Look.px(this, small ? 4 : 8);
        if (small) at.setPadding(Look.px(this, 10), 0, Look.px(this, 10), 0);
        line.addView(at, p);
        all.addView(line, new LinearLayout.LayoutParams(-1, -2));
        all.addView(box, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(all);
        Look.keys(name);
        marked();
        page.first = getIntent().getIntExtra("page", 0);
        page.name = f.getName();
        page.turned = () -> { at.setText("P." + (page.now + 1) + "/" + page.pages); inside(); spot(); };
        getSupportFragmentManager().beginTransaction().replace(box.getId(), page).commitNow();
        page.setDocumentUri(Uri.fromFile(f));
    }

    @Override protected void onResume() { super.onResume(); Look.whole(this); }

    /** Keep your place in the section: the book opens there again. Only once you've turned to it. The main screen writes it down. */
    private void spot() {
        int p = page.now + 1;
        if (section == null || !page.settled() || !Book.in(section, p)) return;
        if (spot == 0) spot = page.first() > 0 ? page.first() : p; // the first turn may come before anything says where it opened
        if (p == spot) return;
        spot = p;
        Book.spot(this, section, p);
    }

    /** The title and Mark completed are for the section you're in. */
    private void inside() {
        org.json.JSONObject s = Book.section(sections, section, page.now + 1);
        if (s == section || s == null) return;
        section = s;
        key = s.optString("key");
        done = s.optBoolean("done");
        name.setText(s.optString("title"));
        marked();
    }

    /** Its wksht, with the book beside it, at the same place: where the section starts, if you're still there. */
    private void wksht() {
        int p = page.now + 1;
        Opener.beside(this, wksht, section != null && p == section.optInt("first") ? section.optInt("turn") : 0, p);
    }

    private void light() { page.light(!page.lit); Look.press(light, page.lit, R.color.accent); }

    /** Mark the book's section read, or not. The main screen writes it down. */
    private void mark() {
        done = !done;
        if (section != null) try { section.put("done", done); } catch (org.json.JSONException e) { /* it can't be */ }
        Store.mark(this, key, done);
        MainActivity.poke();
        Opener.say(this, "This section is " + (done ? "marked completed." : "not marked completed now."));
        marked();
    }
    private void marked() { if (mark != null) { mark.setText(small ? "\u2713" : done ? "\u2713 Completed" : "Completed"); mark.setContentDescription(done ? "Completed" : "Mark completed"); Look.press(mark, done, R.color.done); } }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        Runnable r = null;
        if (e.isCtrlPressed() && k == KeyEvent.KEYCODE_F) r = () -> page.setTextSearchActive(true);
        else if (k == KeyEvent.KEYCODE_ESCAPE) r = this::onBackPressed;
        else if (page.isTextSearchActive()) return super.dispatchKeyEvent(e); // the keys are for what you type
        else if (k == KeyEvent.KEYCODE_D && key != null) r = this::mark;
        else if (k == KeyEvent.KEYCODE_H && light != null) r = this::light;
        else if (k == KeyEvent.KEYCODE_P && wksht != null) r = this::wksht; // the same key closes the book there
        else if (k == KeyEvent.KEYCODE_PAGE_DOWN || k == KeyEvent.KEYCODE_DPAD_RIGHT) r = () -> page.by(1);
        else if (k == KeyEvent.KEYCODE_PAGE_UP || k == KeyEvent.KEYCODE_DPAD_LEFT) r = () -> page.by(-1);
        if (r == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN) r.run();
        return true;
    }

    @Override public void onBackPressed() { if (page != null && page.isTextSearchActive()) page.setTextSearchActive(false); else finish(); }
    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }
    @Override protected void onPause() { if (page != null) { page.keep(); spot(); } super.onPause(); }

    public static final class Page extends PdfViewerFragment {
        private PdfView pdf;
        Grip grip;
        private int first, pages, now, aim;
        private long aimed; // when a page was asked for last: it takes a moment to be there, and the next key press counts from it
        private String name; // to remember the page by, if it should
        Runnable turned; // told when another page shows
        int now() { return now; }
        int pages() { return pages; }
        /** Whether it's where it was sent. */
        boolean settled() { return pages > 0 && topOf < 0 && (first < 1 || begun); }
        private boolean begun;
        int first() { return first; } // the one it opens at, from 1
        /** Go to the very spot another one shows, as close up. */
        void at(Page other) {
            if (pages == 0 || other.pages == 0) return;
            pdf.setZoom(other.pdf.getZoom());
            pdf.scrollTo(other.pdf.getScrollX(), other.pdf.getScrollY());
        }
        void go(int p) { aim = p; if (pages > 0 && p != now) jump(Math.max(0, Math.min(pages - 1, p))); else first = p + 1; }

        private final java.util.List<android.graphics.RectF> spots = new java.util.ArrayList<>(); // what you came for, as parts of its page: it stands out there, and is only drawn over it
        private int spotOn = -1; // that page
        private boolean lit = true, there, searching; // there: the library has them
        /** [[left, top, right, bottom], ...], and the page they're on, from 1. False if there are none. */
        boolean marks(String its, int page) {
            try {
                org.json.JSONArray a = new org.json.JSONArray(its == null ? "[]" : its);
                for (int i = 0; i < a.length(); i++) { org.json.JSONArray b = a.getJSONArray(i); spots.add(new android.graphics.RectF((float) b.getDouble(0), (float) b.getDouble(1), (float) b.getDouble(2), (float) b.getDouble(3))); }
            } catch (org.json.JSONException e) { spots.clear(); }
            spotOn = spots.isEmpty() ? -1 : page - 1;
            return !spots.isEmpty();
        }
        /** Hide them, or show them again: then it goes back to them too. */
        void light(boolean on) { lit = on; there = false; light(); if (on && now != spotOn) { aim = spotOn; jump(spotOn); } }
        /** Give them to the library, in the page's own measure, once the page shows: only then its size is known. */
        private void light() {
            android.graphics.RectF r = shown == null || spotOn < 0 || there || searching ? null : shown.get(spotOn);
            if (r == null) return;
            there = true;
            float w = r.width() / pdf.getZoom(), h = r.height() / pdf.getZoom(), e = 0.8f;
            int fill = Look.color(requireContext(), R.color.mark), edge = Look.color(requireContext(), R.color.soft);
            java.util.List<androidx.pdf.Highlight> all = new java.util.ArrayList<>();
            for (android.graphics.RectF s : lit ? spots : new java.util.ArrayList<android.graphics.RectF>()) {
                float a = s.left * w - 1.5f, b = s.top * h - 1, c = s.right * w + 1.5f, d = s.bottom * h + 1;
                float[][] boxes = {{a, b, c, d}, {a, b, c, b + e}, {a, d - e, c, d}, {a, b, a + e, d}, {c - e, b, c, d}}; // and its edge
                for (int i = 0; i < boxes.length; i++) all.add(new androidx.pdf.Highlight(new androidx.pdf.PdfRect(spotOn, boxes[i][0], boxes[i][1], boxes[i][2], boxes[i][3]), i == 0 ? fill : edge));
            }
            pdf.setHighlights(all);
        }

        private int topOf = -1; // the page being gone to, and where its top is. The library puts a page's middle in the middle, which hides the top of one that's taller than the screen
        private void jump(int p) {
            topOf = p;
            Guard.sized(pdf, () -> {
                if (topOf != p) return; // sent to another one since
                pdf.scrollToPage(p);
                pdf.postDelayed(this::top, 100); // if it was there already, nothing says so
            });
        }
        private void top() {
            if (topOf < 0 || pdf == null) return;
            android.graphics.RectF r = shown == null ? null : shown.get(topOf);
            if (r == null) return; // not there yet
            boolean its = topOf == spotOn && lit;
            topOf = -1;
            if (turned != null) pdf.post(turned); // it's there now: a page that fits doesn't move again, so nothing else would say so
            if (r.height() <= pdf.getHeight()) return;
            topped = its ? -1 : aim;
            pdf.scrollTo(pdf.getScrollX(), Math.round(shownY + r.top + (its ? Math.max(0, spots.get(0).top * r.height() - pdf.getHeight() / 4f) : 0))); // the spot, with what's before it above
        }
        private int topped = -1, wide, tall; // the page whose top is at the top, until you move it, and the size of the view then: it's at the top in another size too
        private void sized(int w, int h) {
            if (w == wide && h == tall) return;
            wide = w;
            tall = h;
            int p = topOf >= 0 ? topOf : topped; // one it's on its way to counts too
            if (p >= 0 && pages > 0) pdf.post(() -> { aim = p; jump(p); });
        }
        private void moved() {
            android.graphics.RectF r = topped < 0 || topOf >= 0 || pdf.getWidth() != wide || pdf.getHeight() != tall ? null : shown.get(topped);
            if (topped >= 0 && topOf < 0 && r != null && Math.abs(r.top) > 8) topped = -1;
        }
        private android.util.SparseArray<android.graphics.RectF> shown; // where the pages were, and how far down the book, when that last changed
        private int shownY;

        @Override public void onPdfViewCreated(PdfView v) { super.onPdfViewCreated(v); pdf = v; grip = new Grip(v); Guard.watch(v);
            v.addOnLayoutChangeListener((x, l, t, r, b, ol, ot, or, ob) -> sized(r - l, b - t));
            v.addOnViewportChangedListener((first, count, at, zoom) -> { now = most(at, first, v.getHeight(), aim); shown = at.clone(); shownY = v.getScrollY(); light(); if (topOf >= 0) v.post(this::top); else moved(); if (pages > 0 && turned != null) turned.run(); });
        }
        /** The page that shows the most. When some show as much, as when a phone's screen has room for several, it's the one that was gone to last, or else the first of them. */
        static int most(android.util.SparseArray<android.graphics.RectF> at, int first, int high, int aim) {
            android.graphics.RectF a = at.get(aim);
            float most = a == null ? 0 : Math.max(0, Math.min(a.bottom, high) - Math.max(a.top, 0));
            int best = most > 0 ? aim : first;
            for (int i = 0; i < at.size(); i++) {
                android.graphics.RectF r = at.valueAt(i);
                float shows = Math.min(r.bottom, high) - Math.max(r.top, 0);
                if (shows > most + 1) { most = shows; best = at.keyAt(i); }
            }
            return best;
        }
        @Override public void onViewCreated(View v, Bundle old) {
            super.onViewCreated(v, old);
            ProgressBar b = v.findViewById(androidx.pdf.viewer.fragment.R.id.pdfLoadingProgressBar);
            if (b != null) b.setIndeterminateDrawable(null); // a spinner
            Sheet.plain(v);
            if (spotOn >= 0) v.getViewTreeObserver().addOnGlobalLayoutListener(() -> { // the search marks what it finds the same way, and takes all of it away when it closes
                if (isTextSearchActive() == searching) return;
                searching = !searching;
                there = false;
                if (!searching) pdf.postDelayed(this::light, 300);
            });
        }
        private android.content.SharedPreferences place() { return requireContext().getSharedPreferences("read.pages", android.content.Context.MODE_PRIVATE); }
        void keep() { if (pages > 0 && name != null) place().edit().putInt(name, now).apply(); }
        void by(int n) {
            if (pages == 0) return;
            long t = android.os.SystemClock.uptimeMillis();
            aim = Math.max(0, Math.min(pages - 1, (t - aimed < 1_000 ? aim : now) + n));
            aimed = t;
            jump(aim);
        }
        @Override public void onLoadDocumentSuccess(PdfDocument d) {
            super.onLoadDocumentSuccess(d);
            pages = d.getPageCount();
            setToolboxVisible(false); // its button would open another app
            int p = first > 0 ? first - 1 : name == null ? 0 : place().getInt(name, 0);
            if ((p > 0 || p == spotOn) && p < pages) { aim = p; pdf.post(() -> jump(p)); }
            pdf.postDelayed(() -> begun = true, 700);
        }
        @Override public void onLoadDocumentError(Throwable e) {
            super.onLoadDocumentError(e);
            Opener.say(requireActivity(), "That file can't be opened: " + e.getMessage());
        }
    }
}

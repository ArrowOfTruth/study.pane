package study.pane.app;

import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.pdf.PdfRenderer;
import android.graphics.pdf.PdfRendererPreV;
import android.graphics.pdf.RenderParams;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/** Two versions of a wksht beside each other, at the first page where they differ: this device's and OneDrive's, to choose between (Sync), or the one here and
 *  one that was replaced, to put back (Kept). Both turn together. In a window as narrow as a phone's, one shows at a time, and the other takes its place at the
 *  same spot. Keys: arrows turn the page, [ and ] go to the page before and after that differs, S shows the other one, 1 and 2 choose, B keeps both, and Esc
 *  leaves it for later. */
public final class CompareActivity extends AppCompatActivity {
    private static final int WIDE = 816, SAME = 24, FEW = 4; // how big each page is drawn to compare, and how much of it may be a little different
    private final ReadActivity.Page[] sides = new ReadActivity.Page[2];
    private final View[] boxes = new View[2];
    private final List<Integer> differ = new ArrayList<>();
    private Pair pair;
    private LinearLayout tabs;
    private final TextView[] tab = new TextView[2];
    private TextView where, name, both;
    private View before, next;
    private int shown; // the side that shows, while there's only room for one
    private String path;
    private org.json.JSONObject ask;
    private Kept.One kept;
    private int touched, at = -1; // the side that was moved last, which the other one follows, and which of the differing pages was gone to
    private boolean looked;

    /** To choose between the two versions of a wksht that changed in both places. */
    static void ask(Context c, String path) { c.startActivity(new Intent(c, CompareActivity.class).putExtra("path", path).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); }
    /** To look at one that was replaced, beside the one there now. */
    static void look(Context c, Kept.One k) { c.startActivity(new Intent(c, CompareActivity.class).putExtra("path", k.path).putExtra("kept", k.file.getName()).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); }

    @Override protected void onCreate(Bundle old) {
        WkshtActivity.still();
        super.onCreate(null);
        path = getIntent().getStringExtra("path");
        String k = getIntent().getStringExtra("kept");
        kept = k == null ? null : Kept.find(this, k);
        ask = k == null ? Sync.asks(this).optJSONObject(path) : null;
        File here = Store.file(this, path);
        if (here == null || kept == null && (ask == null || ask.has("pick"))) { finish(); return; }

        LinearLayout all = Look.column(this), bar = Look.bar(this);
        name = Look.title(this, path.substring(path.lastIndexOf('/') + 1));
        bar.addView(name, new LinearLayout.LayoutParams(0, -1, 1));
        bar.addView(before = Look.word(this, "Previous", v -> step(-1)));
        where = Look.word(this, "", null);
        where.setTextColor(Look.color(this, R.color.soft));
        where.setClickable(false);
        where.setSingleLine();
        where.setEllipsize(android.text.TextUtils.TruncateAt.END);
        bar.addView(where);
        bar.addView(next = Look.word(this, "Next", v -> step(1)));
        if (ask != null) bar.addView(both = Look.word(this, "Keep both", v -> pick("both")));
        all.addView(Look.strip(this, Look.back(this, ask != null ? "Later" : "Done", v -> finish()), bar), new LinearLayout.LayoutParams(-1, -2));
        tabs = Look.bar(this);
        String[] names = { "This device's", ask != null ? "OneDrive's" : "Replaced" };
        for (int i = 0; i < 2; i++) { int me = i; tabs.addView(tab[i] = Look.word(this, names[i], v -> flip(me)), new LinearLayout.LayoutParams(0, -1, 1)); }
        if (ask != null) tabs.addView(Look.word(this, "Keep both", v -> pick("both")));
        all.addView(tabs, new LinearLayout.LayoutParams(-1, Look.px(this, Look.HIGH)));
        pair = new Pair(this);
        side(0, ask != null ? "This device's, " + Kept.One.time(ask.optLong("mine")) : "On this device now", ask != null ? "Keep this one" : null, v -> pick("mine"));
        side(1, ask != null ? "OneDrive's, " + Kept.One.time(ask.optLong("theirs")) : "Replaced " + kept.time(), ask != null ? "Keep this one" : "Put it back", v -> { if (ask != null) pick("theirs"); else back(); });
        all.addView(pair, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(all);
        turned(getResources().getConfiguration());
        Look.keys(pair);
        tell();
        if (kept != null) { open(here, kept.file); return; }
        where.setText("Getting OneDrive's");
        new Thread(() -> {
            try {
                File theirs = Sync.theirs(this, path, ask.optString("there"));
                runOnUiThread(() -> open(here, theirs));
            } catch (IOException e) { Opener.say(this, Sync.plain(e)); runOnUiThread(this::finish); }
        }).start();
    }

    /** One of the two: what it is, its button, and the room for its pages. */
    private void side(int n, String what, String button, View.OnClickListener f) {
        LinearLayout one = Look.column(this), bar = Look.bar(this);
        bar.addView(Look.title(this, what), new LinearLayout.LayoutParams(0, -1, 1));
        if (button != null) {
            TextView b = Look.word(this, button, f);
            b.setContentDescription(button + (n == 0 ? ": this device's" : ask != null ? ": OneDrive's" : ""));
            bar.addView(b);
            Look.press(b, true, R.color.accent);
        }
        FrameLayout box = new FrameLayout(this);
        box.setId(View.generateViewId());
        boxes[n] = box;
        one.addView(bar, new LinearLayout.LayoutParams(-1, Look.px(this, Look.HIGH)));
        one.addView(box, new LinearLayout.LayoutParams(-1, 0, 1));
        pair.addView(one);
    }

    /** The two of them: beside each other, one above the other, or in the same place, where only one shows. That one is still laid out, so it can follow. */
    private static final class Pair extends android.view.ViewGroup {
        static final int BESIDE = 0, STACKED = 1, ONE = 2;
        int how;
        Pair(Context c) { super(c); }
        private int gap() { return how == ONE ? 0 : Look.px(getContext(), 2); }
        @Override protected void onMeasure(int w, int h) {
            int x = MeasureSpec.getSize(w), y = MeasureSpec.getSize(h);
            for (int i = 0; i < getChildCount(); i++) getChildAt(i).measure(MeasureSpec.makeMeasureSpec(how == BESIDE ? (x - gap()) / 2 : x, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(how == STACKED ? (y - gap()) / 2 : y, MeasureSpec.EXACTLY));
            setMeasuredDimension(x, y);
        }
        @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
            for (int i = 0; i < getChildCount(); i++) {
                View v = getChildAt(i);
                int x = how == BESIDE ? i * (v.getMeasuredWidth() + gap()) : 0, y = how == STACKED ? i * (v.getMeasuredHeight() + gap()) : 0;
                v.layout(x, y, x + v.getMeasuredWidth(), y + v.getMeasuredHeight());
            }
        }
    }

    /** Beside each other, one above the other on an upright screen, or one at a time on a phone's. */
    private void turned(Configuration c) {
        pair.how = c.screenWidthDp >= c.screenHeightDp ? Pair.BESIDE : c.screenWidthDp >= Look.SMALL ? Pair.STACKED : Pair.ONE;
        boolean one = pair.how == Pair.ONE;
        tabs.setVisibility(one ? View.VISIBLE : View.GONE);
        name.setVisibility(one ? View.GONE : View.VISIBLE);
        if (both != null) both.setVisibility(one ? View.GONE : View.VISIBLE);
        LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) where.getLayoutParams();
        p.width = one ? 0 : -2;
        p.weight = one ? 1 : 0;
        where.setLayoutParams(p);
        pair.requestLayout();
        flip(shown);
    }

    /** Show this one of the two, at the spot the other one was at. */
    private void flip(int to) {
        if (pair.how == Pair.ONE && to != shown && sides[0] != null) sides[to].at(sides[shown]);
        shown = to;
        for (int i = 0; i < 2; i++) {
            pair.getChildAt(i).setVisibility(pair.how != Pair.ONE || i == to ? View.VISIBLE : View.INVISIBLE);
            Look.press(tab[i], i == to, R.color.accent);
        }
        if (pair.how == Pair.ONE) touched = to;
    }
    @Override public void onConfigurationChanged(Configuration c) { super.onConfigurationChanged(c); if (pair != null) turned(c); }
    @Override protected void onResume() { super.onResume(); Look.whole(this); }

    private void open(File a, File b) {
        if (isDestroyed() || isFinishing()) return;
        File[] f = { a, b };
        for (int i = 0; i < 2; i++) {
            int me = i;
            sides[i] = new ReadActivity.Page();
            sides[i].turned = () -> { if (touched == me) sides[1 - me].go(sides[me].now()); };
            getSupportFragmentManager().beginTransaction().replace(boxes[i].getId(), sides[i]).commitNowAllowingStateLoss();
            sides[i].setDocumentUri(Uri.fromFile(f[i]));
        }
        where.setText("Looking for what differs");
        new Thread(() -> look(a, b)).start();
    }

    @Override public boolean dispatchTouchEvent(MotionEvent e) {
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN && pair != null && pair.how != Pair.ONE) for (int i = 0; i < 2; i++) {
            android.graphics.Rect r = new android.graphics.Rect();
            if (boxes[i] != null && boxes[i].getGlobalVisibleRect(r) && r.contains((int) e.getX(), (int) e.getY())) touched = i;
        }
        return super.dispatchTouchEvent(e);
    }

    // ---- which pages differ

    /** A PDF whose pages can be drawn with what's written on them. Android 15 changed the name of what does it. */
    private interface Sheets extends AutoCloseable { int pages(); void draw(int page, Bitmap on); int[] size(int page); void close(); }
    private static Sheets sheets(File f) throws IOException {
        ParcelFileDescriptor d = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        RenderParams all = new RenderParams.Builder(RenderParams.RENDER_MODE_FOR_DISPLAY)
            .setRenderFlags(RenderParams.FLAG_RENDER_STAMP_ANNOTATIONS | RenderParams.FLAG_RENDER_HIGHLIGHT_ANNOTATIONS | RenderParams.FLAG_RENDER_TEXT_ANNOTATIONS | RenderParams.FLAG_RENDER_FREETEXT_ANNOTATIONS).build();
        if (Build.VERSION.SDK_INT >= 35) {
            PdfRenderer r = new PdfRenderer(d);
            return new Sheets() {
                public int pages() { return r.getPageCount(); }
                public int[] size(int p) { try (PdfRenderer.Page x = r.openPage(p)) { return new int[] { x.getWidth(), x.getHeight() }; } }
                public void draw(int p, Bitmap b) { try (PdfRenderer.Page x = r.openPage(p)) { x.render(b, null, null, all); } }
                public void close() { r.close(); }
            };
        }
        PdfRendererPreV r = new PdfRendererPreV(d);
        return new Sheets() {
            public int pages() { return r.getPageCount(); }
            public int[] size(int p) { try (PdfRendererPreV.Page x = r.openPage(p)) { return new int[] { x.getWidth(), x.getHeight() }; } }
            public void draw(int p, Bitmap b) { try (PdfRendererPreV.Page x = r.openPage(p)) { x.render(b, null, null, all); } }
            public void close() { r.close(); }
        };
    }

    /** Go through both, page by page, and say which look different. Not on the main thread. */
    private void look(File a, File b) {
        String wrong = null;
        try (Sheets x = sheets(a); Sheets y = sheets(b)) {
            int both = Math.min(x.pages(), y.pages()), most = Math.max(x.pages(), y.pages());
            Bitmap one = null, two = null;
            for (int p = 0; p < most && !isDestroyed(); p++) {
                boolean other = p >= both;
                if (!other) {
                    int[] s = x.size(p), t = y.size(p);
                    int high = Math.max(1, Math.round((float) WIDE * s[1] / s[0]));
                    if (one == null || one.getHeight() != high) { one = Bitmap.createBitmap(WIDE, high, Bitmap.Config.ARGB_8888); two = one.copy(Bitmap.Config.ARGB_8888, true); }
                    one.eraseColor(-1);
                    two.eraseColor(-1);
                    x.draw(p, one);
                    y.draw(p, two);
                    other = s[0] != t[0] || s[1] != t[1] || !same(one, two);
                }
                int page = p;
                if (other) runOnUiThread(() -> { differ.add(page); if (at < 0) step(1); else tell(); });
            }
        } catch (IOException | RuntimeException | OutOfMemoryError e) { android.util.Log.w("pane", "compare", e); wrong = "What differs can't be found"; }
        String w = wrong;
        runOnUiThread(() -> { looked = true; if (w == null) tell(); else where.setText(w); });
    }

    private static boolean same(Bitmap a, Bitmap b) {
        if (a.sameAs(b)) return true;
        int n = a.getWidth() * a.getHeight(), far = 0;
        int[] x = new int[n], y = new int[n];
        a.getPixels(x, 0, a.getWidth(), 0, 0, a.getWidth(), a.getHeight());
        b.getPixels(y, 0, b.getWidth(), 0, 0, b.getWidth(), b.getHeight());
        for (int i = 0; i < n; i++) if (x[i] != y[i])
            for (int s = 0; s < 24; s += 8) if (Math.abs((x[i] >> s & 255) - (y[i] >> s & 255)) > SAME) { if (++far > FEW) return false; break; }
        return true;
    }

    /** Go to the page before or after that differs. */
    private void step(int by) {
        int to = Math.max(0, Math.min(differ.size() - 1, at + by));
        if (differ.isEmpty()) return;
        at = to;
        for (ReadActivity.Page s : sides) if (s != null) s.go(differ.get(at));
        tell();
    }

    private void tell() {
        where.setText(!differ.isEmpty() ? "Page " + (differ.get(Math.max(0, at)) + 1) + " differs (" + (Math.max(0, at) + 1) + " of " + differ.size() + (looked ? ")" : " so far)") : looked ? "No page looks different" : "");
        before.setAlpha(at > 0 ? 1 : 0.4f);
        next.setAlpha(at < differ.size() - 1 ? 1 : 0.4f);
    }

    // ---- choosing

    private void pick(String which) {
        if (ask == null) return;
        if (!Sync.answer(this, path, which, ask.optString("here"), ask.optString("there"))) Opener.say(this, "It changed again meanwhile, so nothing was chosen. You're asked again about the new versions.");
        else Opener.say(this, which.equals("both") ? "Both are kept." : "The other one stays in Settings for " + Kept.DAYS + " days, if there's writing on it.");
        finish();
    }

    private void back() { if (kept != null) { Opener.back(this, kept); finish(); } }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        Runnable r = null;
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_ESCAPE: r = this::finish; break;
            case KeyEvent.KEYCODE_LEFT_BRACKET: r = () -> step(-1); break;
            case KeyEvent.KEYCODE_RIGHT_BRACKET: r = () -> step(1); break;
            case KeyEvent.KEYCODE_DPAD_LEFT: case KeyEvent.KEYCODE_PAGE_UP: r = () -> by(-1); break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: case KeyEvent.KEYCODE_PAGE_DOWN: r = () -> by(1); break;
            case KeyEvent.KEYCODE_1: r = () -> pick("mine"); break;
            case KeyEvent.KEYCODE_2: r = () -> { if (ask != null) pick("theirs"); else back(); }; break;
            case KeyEvent.KEYCODE_S: r = () -> { if (pair != null && pair.how == Pair.ONE) flip(1 - shown); }; break;
            case KeyEvent.KEYCODE_B: r = () -> pick("both"); break;
            default:
        }
        if (r == null) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) r.run();
        return true;
    }
    private void by(int n) { for (ReadActivity.Page s : sides) if (s != null) s.by(n); }

    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }
}

package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.text.Layout;
import android.text.Spannable;
import android.text.SpannableString;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.style.BackgroundColorSpan;
import android.text.style.ForegroundColorSpan;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What is said in a vid: its captions, white with a black edge, straight on the picture; and its transcript (Words), a list of it all by time. The pane on the computer
 *  makes them (windows/captions.js), and its own vid window has the same two (windows/page/captions.js). How large the captions are, or that they're off, is kept for every vid on this device. */
final class Said extends View {
    static final String[] NAMES = { "Captions off", "Small", "Medium", "Large", "Largest" }; // CAPTIONS in shared/page/rules.js
    private static final float[] SIZES = { 0, 0.75f, 1, 1.35f, 1.75f };

    private final List<float[]> times = new ArrayList<>(); // from, to, and 1 where a paragraph starts
    private final List<String> lines = new ArrayList<>();
    private final TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final SharedPreferences kept;
    private int now = -1, size;
    private Words words;

    Said(Activity a, String path) {
        super(a);
        kept = a.getSharedPreferences("captions", Context.MODE_PRIVATE);
        size = Math.max(0, Math.min(SIZES.length - 1, kept.getInt("size", 2)));
        paint.setTypeface(android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL));
        paint.setStrokeJoin(Paint.Join.ROUND);
        File f = Store.file(a, path);
        if (f == null) return;
        try {
            JSONArray all = new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8)).getJSONArray("captions");
            for (int i = 0; i < all.length(); i++) {
                JSONArray x = all.getJSONArray(i);
                times.add(new float[] { (float) x.getDouble(0), (float) x.getDouble(1), x.optInt(3) });
                lines.add(x.getString(2));
            }
        } catch (IOException | JSONException e) { times.clear(); lines.clear(); } // it plays without them
    }
    boolean any() { return !lines.isEmpty(); }

    // ---- the captions

    int size() { return size; }
    void size(int n) {
        size = Math.max(0, Math.min(SIZES.length - 1, n));
        SharedPreferences.Editor e = kept.edit().putInt("size", size);
        if (size > 0) e.putInt("on", size);
        e.apply();
        show();
    }
    void flip() { size(size > 0 ? 0 : kept.getInt("on", 2)); }

    /** The vid is here now, in ms. */
    void at(int ms) {
        float t = ms / 1000f;
        int low = 0, high = times.size() - 1, n = -1;
        while (low <= high) { int mid = (low + high) / 2; if (times.get(mid)[0] <= t + 0.005f) { n = mid; low = mid + 1; } else high = mid - 1; }
        if (n >= 0 && times.get(n)[1] <= t) n = -1;
        if (n == now) return;
        now = n;
        show();
        if (words != null) words.follow(false);
    }
    /** How long until the next one, or the end of this one, in ms of the vid. */
    int next(int ms) {
        float t = ms / 1000f;
        if (now >= 0) return Math.max(0, Math.round(1000 * (times.get(now)[1] - t)));
        for (float[] x : times) if (x[0] > t) return Math.round(1000 * (x[0] - t));
        return Integer.MAX_VALUE;
    }
    private void show() {
        setImportantForAccessibility(size > 0 && now >= 0 ? IMPORTANT_FOR_ACCESSIBILITY_YES : IMPORTANT_FOR_ACCESSIBILITY_NO);
        invalidate();
    }
    @Override public void onInitializeAccessibilityNodeInfo(android.view.accessibility.AccessibilityNodeInfo i) {
        super.onInitializeAccessibilityNodeInfo(i);
        if (size > 0 && now >= 0) i.setText(lines.get(now));
    }

    @Override protected void onDraw(Canvas c) { // it's as large as the picture
        if (size == 0 || now < 0 || getWidth() == 0) return;
        String s = lines.get(now);
        float dp = getResources().getDisplayMetrics().density;
        paint.setTextSize(Math.max(11 * dp, getWidth() * 0.034f * SIZES[size]));
        StaticLayout l = StaticLayout.Builder.obtain(s, 0, s.length(), paint, Math.round(getWidth() * 0.94f)).setAlignment(Layout.Alignment.ALIGN_CENTER)
            .setBreakStrategy(Layout.BREAK_STRATEGY_BALANCED).setIncludePad(false).build();
        c.save();
        c.translate(getWidth() * 0.03f, getHeight() - l.getHeight() - getWidth() * 0.02f);
        paint.setStyle(Paint.Style.STROKE); // the edge first, and the letters over its inner half
        paint.setStrokeWidth(paint.getTextSize() * 0.16f);
        paint.setColor(Look.color(getContext(), R.color.said_edge));
        l.draw(c);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(Look.color(getContext(), R.color.said));
        l.draw(c);
        c.restore();
    }

    // ---- the transcript

    /** The list beside the vid. `go` takes the place in it that was tapped, in ms. */
    Words words(java.util.function.IntConsumer go, Runnable shut) { return words = new Words(go, shut); }

    final class Words extends LinearLayout {
        private final List<int[]> parts = new ArrayList<>(); // its paragraphs: the first line of each, and the one after its last
        private final List<int[]> shown = new ArrayList<>(); // the ones the search leaves
        private final ListView list;
        private final TextView many;
        private final EditText find;
        private final android.widget.BaseAdapter all;
        private final java.util.function.IntConsumer go;
        private String q = "";
        private long touched;

        Words(java.util.function.IntConsumer go, Runnable shut) {
            super(Said.this.getContext());
            this.go = go;
            Context c = getContext();
            setOrientation(VERTICAL);
            setContentDescription("Transcript");
            for (int i = 0; i < lines.size(); i++) { if (i == 0 || times.get(i)[2] == 1) parts.add(new int[] { i, i }); parts.get(parts.size() - 1)[1] = i + 1; }
            shown.addAll(parts);
            int in = Look.px(c, 12);
            LinearLayout head = new LinearLayout(c);
            head.setGravity(android.view.Gravity.CENTER_VERTICAL);
            head.setPadding(in, 0, 0, 0);
            head.addView(Look.heading(c, "Transcript", 16, R.color.text), new LayoutParams(0, -2, 1));
            head.addView(many = Look.soft(c, ""));
            TextView x = Look.word(c, "\u2715", v -> shut.run());
            x.setContentDescription("Close the transcript");
            head.addView(x, new LayoutParams(Look.px(c, 48), Look.px(c, 48)));
            addView(head);
            find = new EditText(c);
            find.setHint("Search what is said");
            find.setContentDescription("Search what is said");
            find.setSingleLine();
            find.setTextSize(15);
            find.setTextColor(Look.color(c, R.color.text));
            find.setHintTextColor(Look.color(c, R.color.soft));
            find.setBackground(Look.pill(c, Look.color(c, R.color.card), 0));
            find.setPadding(in, 0, in, 0);
            find.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH | android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI);
            find.addTextChangedListener(new android.text.TextWatcher() {
                @Override public void beforeTextChanged(CharSequence s, int a, int b, int n) { }
                @Override public void onTextChanged(CharSequence s, int a, int b, int n) { }
                @Override public void afterTextChanged(android.text.Editable s) { look(); }
            });
            LayoutParams p = new LayoutParams(-1, Look.px(c, 44));
            p.setMargins(in / 2, 0, in / 2, in / 2);
            addView(find, p);
            list = new ListView(c);
            list.setDivider(null);
            list.setSelector(android.R.color.transparent);
            list.setAdapter(all = new android.widget.BaseAdapter() {
                @Override public int getCount() { return shown.size(); }
                @Override public Object getItem(int i) { return shown.get(i); }
                @Override public long getItemId(int i) { return shown.get(i)[0]; }
                @Override public View getView(int i, View old, ViewGroup of) { return row(shown.get(i), old); }
            });
            list.setOnTouchListener((v, e) -> { touched = System.currentTimeMillis(); return false; });
            addView(list, new LayoutParams(-1, 0, 1));
        }
        private View row(int[] part, View old) {
            Context c = getContext();
            LinearLayout r = (LinearLayout) old;
            if (r == null) {
                r = new LinearLayout(c);
                r.setPadding(Look.px(c, 12), Look.px(c, 5), Look.px(c, 12), Look.px(c, 7));
                TextView time = Look.soft(c, ""), text = Look.text(c, "", 15, R.color.text);
                time.setTextSize(13);
                time.setMinWidth(Look.px(c, 52));
                time.setPadding(0, Look.px(c, 3), 0, 0);
                text.setLineSpacing(0, 1.25f);
                r.addView(time);
                r.addView(text, new LayoutParams(0, -2, 1));
                float[] at = new float[2];
                text.setOnTouchListener((v, e) -> { at[0] = e.getX(); at[1] = e.getY(); return false; });
                text.setOnClickListener(v -> { // the very line that was tapped
                    int n = text.getOffsetForPosition(at[0], at[1]);
                    int[] of = (int[]) v.getTag();
                    int i = of[0];
                    for (int from = 0; i < of[1] - 1 && from + lines.get(i).length() < n; i++) from += lines.get(i).length() + 1;
                    to(i);
                });
                time.setOnClickListener(v -> to(((int[]) text.getTag())[0]));
            }
            TextView time = (TextView) r.getChildAt(0), text = (TextView) r.getChildAt(1);
            int s = (int) times.get(part[0])[0];
            time.setText(s >= 3600 ? String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60));
            SpannableString all = new SpannableString(String.join(" ", lines.subList(part[0], part[1])));
            int from = 0;
            for (int i = part[0]; i < part[1]; i++) {
                int to = from + lines.get(i).length();
                if (i == now) {
                    all.setSpan(new BackgroundColorSpan(Look.color(c, R.color.accent)), from, to, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE);
                    all.setSpan(new ForegroundColorSpan(Look.color(c, R.color.card)), from, to, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE);
                } else if (hit(i)) all.setSpan(new BackgroundColorSpan(Look.color(c, R.color.mark)), from, to, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE);
                from = to + 1;
            }
            text.setText(all);
            text.setTag(part);
            return r;
        }
        private void to(int line) { touched = 0; go.accept(Math.round(1000 * times.get(line)[0]) + 10); }
        private boolean hit(int i) { return !q.isEmpty() && lines.get(i).toLowerCase(Locale.ROOT).contains(q); }

        private void look() {
            q = find.getText().toString().trim().toLowerCase(Locale.ROOT);
            shown.clear();
            int n = 0;
            for (int[] p : parts) {
                boolean any = q.isEmpty() || String.join(" ", lines.subList(p[0], p[1])).toLowerCase(Locale.ROOT).contains(q);
                for (int i = p[0]; i < p[1]; i++) if (hit(i)) n++;
                if (any) shown.add(p);
            }
            many.setText(q.isEmpty() ? "" : n == 0 ? shown.isEmpty() ? "Not said" : "" : n + (n == 1 ? " line" : " lines"));
            all.notifyDataSetChanged();
            if (q.isEmpty()) follow(true); else list.setSelection(0);
        }
        /** Mark what's being said, and keep it in sight, unless you just moved the list yourself, or are searching it. */
        void follow(boolean anyway) {
            all.notifyDataSetChanged();
            if (now < 0 || !anyway && (!q.isEmpty() || System.currentTimeMillis() - touched < 5000)) return;
            for (int i = 0; i < shown.size(); i++) {
                int[] p = shown.get(i);
                if (now < p[0] || now >= p[1]) continue;
                View r = list.getChildAt(i - list.getFirstVisiblePosition());
                int line = 0;
                if (r != null) { // how far down its paragraph it is
                    TextView t = (TextView) ((LinearLayout) r).getChildAt(1);
                    int from = 0;
                    for (int k = p[0]; k < now; k++) from += lines.get(k).length() + 1;
                    if (t.getLayout() != null) line = t.getLayout().getLineTop(t.getLayout().getLineForOffset(Math.min(from, t.length())));
                    int y = r.getTop() + line, room = Look.px(getContext(), 60);
                    if (!anyway && y >= 0 && y < list.getHeight() - room) return;
                }
                list.setSelectionFromTop(i, list.getHeight() / 4 - line);
                return;
            }
        }
        boolean typing() { return find.hasFocus(); }
        /** Esc: first the search goes, then the transcript. */
        boolean back() {
            if (!typing()) return false;
            if (find.length() > 0) { find.setText(""); return true; }
            quiet();
            return true;
        }
        void quiet() {
            find.clearFocus();
            getContext().getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(getWindowToken(), 0);
        }
    }
}

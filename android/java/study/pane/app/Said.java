package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.view.View;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** What is said in a vid: its captions, white with a black edge, straight on the picture. The pane on the computer
 *  makes them (windows/captions.js), and a vid by itself has the same, with its transcript (shared/page/captions.js). How large the captions are, or that they're off, is kept for every vid on this device. */
final class Said extends View {
    static final String[] NAMES = { "Captions off", "Small", "Medium", "Large", "Largest" }; // CAPTIONS in shared/page/rules.js
    private static final float[] SIZES = { 0, 0.75f, 1, 1.35f, 1.75f };

    private final List<float[]> times = new ArrayList<>(); // from, to, and 1 where a paragraph starts
    private final List<String> lines = new ArrayList<>();
    private final TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final SharedPreferences kept;
    private int now = -1, size;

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
}

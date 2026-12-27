package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.InsetDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.TextView;

/** How every screen looks, by the same list as the pane's pages: R.color.* and R.dimen.round are made from shared/page/style.css when the app is built. A color
 *  has one meaning everywhere, and no screen has colors of its own. There is one theme, light, whatever the device is set to.
 *  Every screen is the pane's design: soft light behind, panels and buttons of glass on it, and round corners. */
final class Look {
    static final int HIGH = 48; // dp: a bar, and the least height of anything to tap

    private Look() { }

    static int color(Context c, int id) { return c.getColor(id); }
    static final int SMALL = 600; // dp: Google's own line between a phone's window and a tablet's
    /** Whether this window is as small as a phone's, whichever way it's held. */
    static boolean small(Configuration c) { return Math.min(c.screenWidthDp, c.screenHeightDp) < SMALL; }
    static int px(Context c, float dp) { return Math.round(dp * c.getResources().getDisplayMetrics().density); }

    /** A filled shape with the corners a box has, and an edge if there is one (0: none). */
    static GradientDrawable shape(Context c, int fill, int edge) { return shape(c, fill, edge, c.getResources().getDimension(R.dimen.round)); }
    /** The same with the ends of a button or a bar: half circles. */
    static GradientDrawable pill(Context c, int fill, int edge) { return shape(c, fill, edge, px(c, 99)); }
    private static GradientDrawable shape(Context c, int fill, int edge, float round) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(round);
        if (edge != 0) g.setStroke(Math.max(1, px(c, 1)), edge);
        return g;
    }

    /** A shape smaller than what it's behind. A plain InsetDrawable would also take the place of the button's own padding. */
    private static final class Inset extends InsetDrawable {
        Inset(Drawable d, int l, int t, int r, int b) { super(d, l, t, r, b); }
        @Override public boolean getPadding(android.graphics.Rect p) { p.setEmpty(); return false; }
    }

    /** So much of a color (0 to 1), as style.css mixes its own: glass, its edge, and a button. */
    private static int mix(int color, float much) { return color & 0xffffff | Math.round(255 * much) << 24; }
    private static final float GLASS = 0.38f, RIM = 0.45f, TINT = 0.62f;

    /** The soft light behind everything, still, as on the main screen (.home in style.css). Drawn small once, and stretched, so it costs nothing while a page moves under the pen. */
    static Drawable glow(Context c) {
        java.util.function.IntUnaryOperator of = id -> color(c, id);
        int[] all = { of.applyAsInt(R.color.glow4), of.applyAsInt(R.color.glow3), of.applyAsInt(R.color.glow2), of.applyAsInt(R.color.glow1) };
        float[][] at = { { .64f, -.02f, .42f, .42f }, { .52f, 1.05f, .52f, .48f }, { .89f, .42f, .45f, .62f }, { .13f, .29f, .46f, .60f } }; // the middle, and how far across and down
        int bg = of.applyAsInt(R.color.bg), n = 96;
        android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(n, n, android.graphics.Bitmap.Config.ARGB_8888);
        android.graphics.Canvas on = new android.graphics.Canvas(b);
        on.drawColor(bg);
        android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.DITHER_FLAG);
        for (int i = 0; i < 4; i++) {
            android.graphics.RadialGradient g = new android.graphics.RadialGradient(0, 0, 1, all[i], all[i] & 0xffffff, android.graphics.Shader.TileMode.CLAMP);
            android.graphics.Matrix m = new android.graphics.Matrix();
            m.setScale(at[i][2] * n, at[i][3] * n);
            m.postTranslate(at[i][0] * n, at[i][1] * n);
            g.setLocalMatrix(m);
            p.setShader(g);
            on.drawPaint(p);
        }
        android.graphics.drawable.BitmapDrawable d = new android.graphics.drawable.BitmapDrawable(c.getResources(), b);
        d.setFilterBitmap(true);
        d.setDither(true);
        return new InsetDrawable(d, 0) { @Override public int getIntrinsicWidth() { return -1; } @Override public int getIntrinsicHeight() { return -1; } };
    }

    /** A screen that isn't your work: the light goes behind Android's own bars too, and what's on it stays clear of them. */
    static void behind(Activity a, View v) {
        android.widget.FrameLayout all = new android.widget.FrameLayout(a);
        all.setBackground(glow(a));
        all.addView(v, new android.widget.FrameLayout.LayoutParams(-1, -1));
        android.view.Window w = a.getWindow();
        w.setDecorFitsSystemWindows(false);
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        w.setNavigationBarContrastEnforced(false);
        all.setOnApplyWindowInsetsListener((x, i) -> {
            android.graphics.Insets n = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()); // clear of the keyboard too, while there is one
            x.setPadding(n.left, n.top, n.right, n.bottom);
            return WindowInsets.CONSUMED;
        });
        a.setContentView(all);
    }

    /** Frosted glass, for a menu or a question: what's behind it shows through, blurred. Where the device can't blur (Android 11, or a battery saver), it's solid,
     *  so the words are as easy to read. */
    static void glass(android.view.Window w, int fill, int edge) {
        Context c = w.getContext();
        boolean blurs = android.os.Build.VERSION.SDK_INT >= 31 && w.getWindowManager().isCrossWindowBlurEnabled();
        w.getDecorView(); // before it has one, asking for a blur crashes
        if (blurs) w.setBackgroundBlurRadius(px(c, 28));
        w.setBackgroundDrawable(shape(c, blurs ? fill & 0xffffff | 0xd8000000 : fill, edge));
        w.setElevation(px(c, 6));
    }

    // ---- lists and settings

    static LinearLayout column(Context c) { LinearLayout l = new LinearLayout(c); l.setOrientation(LinearLayout.VERTICAL); return l; }
    static TextView text(Context c, String s, float size, int color) { TextView t = new TextView(c); t.setText(s); t.setTextSize(size); t.setTextColor(color(c, color)); return t; }
    static TextView soft(Context c, String s) { return text(c, s, 14, R.color.soft); }
    static TextView heading(Context c, String s, float size, int color) {
        TextView t = text(c, s, size, color);
        t.setTypeface(medium());
        t.setAccessibilityHeading(true);
        return t;
    }
    /** A list's own panel of glass. */
    static LinearLayout list(Context c) { LinearLayout l = column(c); l.setBackground(shape(c, mix(color(c, R.color.pill), GLASS), mix(color(c, R.color.shine), RIM), c.getResources().getDimension(R.dimen.big))); l.setPadding(px(c, 8), px(c, 2), px(c, 8), px(c, 2)); return l; }

    /** A button: a pill of glass, as on the computer. The main one of a screen is filled in. */
    static TextView button(Context c, String s, boolean main, View.OnClickListener f) {
        TextView b = text(c, s, 15, main ? R.color.card : R.color.text);
        b.setTypeface(medium());
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(px(c, HIGH));
        b.setMinWidth(px(c, HIGH));
        b.setPadding(px(c, 20), 0, px(c, 20), 0);
        int gap = px(c, 3), accent = color(c, R.color.accent), fill = main ? color(c, R.color.accent) : mix(color(c, R.color.pill), TINT);
        StateListDrawable all = new StateListDrawable(); // where the keyboard is, while pressed, and otherwise
        GradientDrawable here = pill(c, fill, 0);
        here.setStroke(px(c, 3), main ? color(c, R.color.text) : accent);
        all.addState(new int[] { android.R.attr.state_focused }, new Inset(here, 0, gap, 0, gap));
        all.addState(new int[] { android.R.attr.state_pressed }, new Inset(pill(c, main ? fill : color(c, R.color.accent_soft), accent), 0, gap, 0, gap));
        all.addState(new int[0], new Inset(pill(c, fill, 0), 0, gap, 0, gap));
        b.setBackground(all);
        b.setDefaultFocusHighlightEnabled(false);
        b.setFocusable(true);
        b.setOnClickListener(f);
        b.setAccessibilityDelegate(says("android.widget.Button"));
        return b;
    }

    /** One of a few, side by side: the one that's picked is filled in, as on the computer. */
    static LinearLayout pick(Context c, String[] names, java.util.function.IntConsumer f) {
        LinearLayout l = new LinearLayout(c);
        l.setBackground(pill(c, color(c, R.color.side), 0));
        l.setPadding(px(c, 4), px(c, 4), px(c, 4), px(c, 4));
        for (int i = 0; i < names.length; i++) { int n = i; l.addView(button(c, names[i], false, v -> f.accept(n)), new LinearLayout.LayoutParams(0, -2, 1)); }
        return l;
    }
    static void picked(LinearLayout l, int on) {
        for (int i = 0; i < l.getChildCount(); i++) {
            TextView b = (TextView) l.getChildAt(i);
            Context c = b.getContext();
            GradientDrawable here = pill(c, i == on ? color(c, R.color.accent) : 0, 0), at = pill(c, i == on ? color(c, R.color.accent) : 0, 0);
            at.setStroke(px(c, 3), color(c, i == on ? R.color.text : R.color.accent));
            StateListDrawable all = new StateListDrawable();
            all.addState(new int[] { android.R.attr.state_focused }, at);
            all.addState(new int[0], here);
            b.setBackground(all);
            b.setTextColor(color(c, i == on ? R.color.card : R.color.text));
            b.setSelected(i == on);
        }
    }
    /** A row of a list that says something: what, and more about it below. */
    static LinearLayout row(Context c, TextView what, TextView more) {
        LinearLayout l = column(c);
        l.setPadding(px(c, 8), px(c, 10), px(c, 8), px(c, 10));
        l.addView(what);
        l.addView(more);
        return l;
    }

    static CheckBox check(Context c, View.OnClickListener f) {
        CheckBox b = new CheckBox(c);
        b.setTextSize(15);
        b.setTextColor(color(c, R.color.text));
        b.setMinHeight(px(c, 52));
        b.setButtonTintList(new ColorStateList(new int[][] { { android.R.attr.state_checked }, { } }, new int[] { color(c, R.color.done), color(c, R.color.soft) }));
        b.setBackground(null); // no ripple
        b.setPadding(px(c, 6), 0, px(c, 12), 0);
        b.setOnClickListener(f);
        return b;
    }

    // ---- the bars around your work

    /** A bar of glass that floats on the light: its buttons go in it. */
    static LinearLayout bar(Context c) {
        LinearLayout l = new LinearLayout(c);
        l.setGravity(Gravity.CENTER_VERTICAL);
        l.setBackground(pane(c));
        l.setPadding(px(c, 5), 0, px(c, 5), 0);
        l.setClickable(true); // a touch between two buttons isn't for the page
        return l;
    }
    /** The same pill of glass around a row that is part of a window: a little smaller than the row, so nothing moves. */
    static void floats(View row) {
        Context c = row.getContext();
        row.setBackground(new Inset(pane(c), px(c, 4), px(c, 2), px(c, 4), px(c, 2)));
        row.setPadding(px(c, 7), 0, px(c, 10), 0);
    }
    /** A round button filled in: the main one of a screen, as on the computer. Its icon is an ImageView's. */
    static void main(android.widget.ImageView b) {
        Context c = b.getContext();
        b.setBackground(new Inset(pill(c, color(c, R.color.accent), 0), px(c, 1), px(c, 4), px(c, 1), px(c, 4)));
        b.getDrawable().setTint(color(c, R.color.card));
    }
    private static Drawable pane(Context c) { return pill(c, mix(color(c, R.color.pill), GLASS), mix(color(c, R.color.shine), RIM)); }
    private static Typeface medium() { return Typeface.create("sans-serif-medium", Typeface.NORMAL); }

    /** The gap around a bar, which is less on a phone. */
    static int gap(Context c) { return px(c, small(c.getResources().getConfiguration()) ? 4 : 8); }
    /** The line along the top of your work: the way back at the left, then the bar. */
    static LinearLayout strip(Context c, View back, View bar) {
        LinearLayout l = new LinearLayout(c);
        int g = gap(c);
        l.setPadding(g, 0, g, 0);
        l.setClickable(true);
        l.addView(back, new LinearLayout.LayoutParams(px(c, HIGH), px(c, HIGH)));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, px(c, HIGH), 1);
        p.leftMargin = px(c, 8);
        l.addView(bar, p);
        return l;
    }
    /** The round button that goes back. */
    static View back(Context c, String name, View.OnClickListener f) {
        View b = new Bar.Tool(c, Bar.back());
        b.setBackground(pane(c));
        b.setContentDescription(name);
        b.setOnClickListener(f);
        b.setAccessibilityDelegate(says("android.widget.Button"));
        return b;
    }
    /** What says where you are ("Page 3 of 6"): a pill of its own. */
    static TextView place(Context c, View.OnClickListener f) {
        TextView t = word(c, "", f);
        t.setBackground(pane(c));
        t.setPadding(px(c, 12), 0, px(c, 12), 0);
        t.setSingleLine();
        return t;
    }

    static TextView title(Context c, String s) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(15);
        t.setTypeface(medium());
        t.setTextColor(color(c, R.color.text));
        t.setGravity(Gravity.CENTER_VERTICAL);
        t.setSingleLine();
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setPadding(px(c, 12), 0, px(c, 4), 0);
        return t;
    }
    /** A bar's button that is a word: a small pill, but as high as the bar to tap. With nothing to do, it's only words. */
    static TextView word(Context c, String s, View.OnClickListener f) {
        TextView b = new TextView(c);
        b.setText(s);
        b.setTextSize(14);
        b.setTextColor(color(c, R.color.text));
        b.setGravity(Gravity.CENTER);
        b.setTypeface(medium());
        b.setBackground(f == null ? null : tint(c));
        int in = px(c, small(c.getResources().getConfiguration()) ? 11 : 15);
        b.setPadding(in, 0, in, 0);
        b.setMinWidth(px(c, 42));
        b.setOnClickListener(f);
        b.setLayoutParams(new LinearLayout.LayoutParams(-2, px(c, HIGH)));
        b.setAccessibilityDelegate(says("android.widget.Button"));
        return b;
    }
    private static Drawable tint(Context c) { return new Inset(pill(c, mix(color(c, R.color.pill), TINT), 0), px(c, 2), px(c, 5), px(c, 2), px(c, 5)); }
    /** Whether a bar's button is on: filled in with the color of what it's about (accent, vid, or done), as on the computer. */
    static void press(View v, boolean on, int color) {
        if (v == null) return;
        Context c = v.getContext();
        boolean word = v instanceof TextView;
        v.setBackground(on ? new Inset(pill(c, color(c, color), 0), px(c, word ? 2 : 1), px(c, 5), px(c, word ? 2 : 1), px(c, 5)) : word ? tint(c) : null);
        int ink = color(c, on ? R.color.card : R.color.text);
        if (word) ((TextView) v).setTextColor(ink);
        if (v instanceof android.widget.ImageView) { ((android.widget.ImageView) v).getDrawable().setTint(ink); v.invalidate(); }
        v.setSelected(on);
    }

    private static View.AccessibilityDelegate says(String what) {
        return new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo i) { super.onInitializeAccessibilityNodeInfo(v, i); i.setClassName(what); }
        };
    }

    /** Your work gets the whole screen. A swipe from the edge shows the clock and the battery. */
    static void whole(Activity a) {
        View all = a.findViewById(android.R.id.content);
        if (all.getBackground() == null) all.setBackground(glow(a)); // it shows between the pages too
        all.setOnApplyWindowInsetsListener((v, i) -> { // nothing goes under a phone's camera
            android.graphics.Insets n = i.getInsets(WindowInsets.Type.displayCutout());
            v.setPadding(n.left, n.top, n.right, n.bottom);
            return i;
        });
        all.requestApplyInsets();
        bars(a, false);
    }
    /** Android's own bars (the clock, and Back), there or away. */
    static void bars(Activity a, boolean there) {
        WindowInsetsController c = a.getWindow().getInsetsController();
        if (c == null) return;
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (there) c.show(WindowInsets.Type.systemBars()); else c.hide(WindowInsets.Type.systemBars());
    }
}

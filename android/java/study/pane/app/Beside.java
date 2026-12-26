package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.drawable.Drawable;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** A window over the wksht, or beside it, for what the wksht goes with: its vid (Vid) or its book (Book). It floats where you drag it, or docks to the left,
 *  the right, or the top, and the page makes room. In a small window, as on a phone, it's always docked: on top when that's upright, and beside the
 *  page when it lies on its side. */
abstract class Beside extends FrameLayout {
    static final int FLOAT = 0, LEFT = 1, RIGHT = 2, TOP = 3;
    static final int ROW = Look.HIGH;
    private static final int GRIP = 16, SMALL = 280; // dp

    interface Room { void room(int left, int top, int right, boolean settled); void close(); }

    final Activity a;
    final Room home; // null: by itself on the whole screen
    final Handler main = new Handler(Looper.getMainLooper());
    private final String what;
    private final int rows; // how many bars it has
    private final float d;
    private final View[] docks = new View[4];
    private View corner, edge;
    private int mode;
    private float left, top, width, side; // of the room there is: where it floats, how wide, and how much of it a docked one takes
    private int aw, ah, up; // the room, and how high the bar over it is

    Beside(Activity a, Room home, String what, int rows, int mode, float side) {
        super(a);
        this.a = a;
        this.home = home;
        this.what = what;
        this.rows = rows;
        d = a.getResources().getDisplayMetrics().density;
        SharedPreferences p = saved();
        this.mode = home == null ? FLOAT : p.getInt("mode", mode);
        left = p.getFloat("left", 0.58f); top = p.getFloat("top", 0.03f); width = p.getFloat("width", 0.4f); this.side = p.getFloat("side", side);
        if (home != null) { // by itself, it's on the light that's behind every screen (Look.whole)
            setBackground(Look.glow(a));
            float round = a.getResources().getDimension(R.dimen.round);
            setOutlineProvider(new android.view.ViewOutlineProvider() { @Override public void getOutline(View v, android.graphics.Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), round); } });
            setClipToOutline(true);
        }
        setClickable(true); // nothing here is for the page under it
        setContentDescription(what.substring(0, 1).toUpperCase(java.util.Locale.ROOT) + what.substring(1) + " window");
    }

    /** Its picture's or page's width, for a height of 1. */
    abstract float shape();
    /** Whether its pages and the wksht's can go together. */
    abstract boolean turns();
    abstract boolean key(KeyEvent e);
    abstract void close();
    void pause() { }

    SharedPreferences saved() { return a.getSharedPreferences(what + ".window", Context.MODE_PRIVATE); }
    int px(float n) { return Math.round(n * d); }
    LinearLayout row() { LinearLayout l = new LinearLayout(a); l.setGravity(Gravity.CENTER_VERTICAL); return l; }

    /** The places it can go, and closing it. Drag it by its title. */
    void places(LinearLayout head, TextView title) {
        String[] names = { "Float the " + what, "Dock the " + what + " left", "Dock the " + what + " right", "Dock the " + what + " on top" };
        for (int i : new int[] { LEFT, TOP, RIGHT, FLOAT }) head.addView(docks[i] = button(names[i], Bar.dock(i), x -> dock(i)));
        title.setOnTouchListener(this::drag);
        head.addView(button("Close the " + what, Bar.cross(), x -> home.close()));
    }
    /** What to resize it by, over the rest of it. */
    void grips() {
        corner = new Grip(a, true);
        edge = new Grip(a, false);
        for (View v : new View[] { corner, edge }) { v.setContentDescription("Resize the " + what); v.setOnTouchListener(this::resize); }
        addView(corner, new LayoutParams(px(30), px(30), Gravity.BOTTOM | Gravity.END));
        addView(edge);
    }

    ImageView button(String name, Drawable icon, OnClickListener f) {
        ImageView b = new ImageView(a);
        b.setPadding(px(10), px(13), px(10), px(13));
        icon.setTint(Look.color(a, R.color.text));
        b.setImageDrawable(icon);
        b.setContentDescription(name);
        b.setOnClickListener(f);
        b.setLayoutParams(new LinearLayout.LayoutParams(px(42), px(ROW)));
        return b;
    }

    /** What you take hold of to resize: lines in the corner, or a bar along the edge. */
    private static final class Grip extends View {
        private final boolean corner;
        private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        Grip(Context c, boolean corner) { super(c); this.corner = corner; p.setColor(Look.color(c, R.color.soft)); p.setStrokeWidth(2 * c.getResources().getDisplayMetrics().density); p.setStrokeCap(android.graphics.Paint.Cap.ROUND); if (!corner) setBackgroundColor(Look.color(c, R.color.line)); }
        @Override protected void onDraw(android.graphics.Canvas c) {
            float w = getWidth(), h = getHeight(), m = 4 * p.getStrokeWidth() / 2;
            if (corner) for (float k : new float[] { 0.35f, 0.6f }) c.drawLine(w - m, h * k + m, w * k + m, h - m, p);
            else if (w < h) c.drawLine(w / 2, h / 2 - 3 * w / 2, w / 2, h / 2 + 3 * w / 2, p);
            else c.drawLine(w / 2 - 3 * h / 2, h / 2, w / 2 + 3 * h / 2, h / 2, p);
        }
    }

    // ---- where it is

    /** The place it has now: yours, unless the window is too small for that one. */
    private int place() {
        android.content.res.Configuration c = getResources().getConfiguration();
        return !Look.small(c) ? mode : c.screenWidthDp <= c.screenHeightDp ? TOP : mode == LEFT ? LEFT : RIGHT;
    }

    /** Put it in its place: the room there is, with a bar this high over it. */
    void lay(int w, int h, int bar) { aw = w; ah = h - bar; up = bar; lay(true); }

    void lay(boolean settled) {
        if (home == null || aw <= 0 || ah <= 0) return;
        LayoutParams p = new LayoutParams(-1, -1), e = new LayoutParams(-1, -1);
        int mode = place();
        boolean small = Look.small(getResources().getConfiguration());
        for (int i = 0; i < 4; i++) docks[i].setVisibility(!small || mode != TOP && (i == LEFT || i == RIGHT) ? VISIBLE : GONE);
        int l = 0, t = 0, r = 0;
        if (mode == FLOAT) {
            float s = shape();
            int bars = px(rows * ROW), w = Math.round(Math.max(px(SMALL), Math.min(width * aw, Math.min(aw, (ah - bars) * s))));
            p.width = w;
            p.height = Math.min(ah, Math.round(w / s) + bars);
            p.leftMargin = Math.round(Math.max(0, Math.min(aw - p.width, left * aw)));
            p.topMargin = up + Math.round(Math.max(0, Math.min(ah - p.height, top * ah)));
        } else {
            boolean across = mode != TOP;
            int n = Math.round((across ? aw : ah) * Math.max(0.2f, Math.min(0.7f, side)));
            p.topMargin = up;
            if (across) p.width = n; else p.height = n;
            if (mode == RIGHT) p.gravity = Gravity.END | Gravity.TOP;
            if (across) e.width = px(GRIP); else e.height = px(GRIP);
            e.gravity = mode == LEFT ? Gravity.END : mode == RIGHT ? Gravity.START : Gravity.BOTTOM;
            if (mode == LEFT) l = n; else if (mode == RIGHT) r = n; else t = n;
        }
        View all = getChildAt(0);
        LayoutParams in = (LayoutParams) all.getLayoutParams();
        in.setMargins(mode == RIGHT ? px(GRIP) : 0, 0, mode == LEFT ? px(GRIP) : 0, mode == TOP ? px(GRIP) : 0);
        all.setLayoutParams(in);
        corner.setVisibility(mode == FLOAT ? VISIBLE : GONE);
        edge.setVisibility(mode == FLOAT ? GONE : VISIBLE);
        edge.setLayoutParams(e);
        setLayoutParams(p);
        for (int i = 0; i < 4; i++) { Look.press(docks[i], i == mode, R.color.accent); }
        home.room(l, t, r, settled);
    }

    void dock(int to) {
        mode = to;
        keep();
        lay(true);
    }
    private void keep() { saved().edit().putInt("mode", mode).putFloat("left", left).putFloat("top", top).putFloat("width", width).putFloat("side", side).apply(); }

    private float x0, y0, l0, t0, w0;

    /** Drag it by its title. A docked one comes loose. */
    private boolean drag(View v, MotionEvent e) {
        if (Look.small(getResources().getConfiguration())) return true; // it stays docked
        LayoutParams p = (LayoutParams) getLayoutParams();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: x0 = e.getRawX(); y0 = e.getRawY(); l0 = p.leftMargin; t0 = p.topMargin - up; return true;
            case MotionEvent.ACTION_MOVE:
                float dx = e.getRawX() - x0, dy = e.getRawY() - y0;
                if (mode != FLOAT) {
                    if (Math.hypot(dx, dy) < px(24)) return true;
                    int[] at = new int[2];
                    ((View) getParent()).getLocationOnScreen(at);
                    mode = FLOAT;
                    lay(true);
                    p = (LayoutParams) getLayoutParams();
                    l0 = x0 - at[0] - p.width / 2f; // under your finger, wherever it was
                    t0 = Math.max(0, y0 - at[1] - up - px(ROW) / 2f);
                }
                left = Math.max(0, Math.min(aw - p.width, l0 + dx)) / aw;
                top = Math.max(0, Math.min(ah - p.height, t0 + dy)) / ah;
                lay(false);
                return true;
            case MotionEvent.ACTION_UP: case MotionEvent.ACTION_CANCEL: keep(); return true;
            default: return true;
        }
    }

    /** Drag the corner of a floating one, or the edge between a docked one and the page. */
    private boolean resize(View v, MotionEvent e) {
        int mode = place();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: x0 = e.getRawX(); y0 = e.getRawY(); w0 = mode == FLOAT ? getWidth() : side * (mode == TOP ? ah : aw); return true;
            case MotionEvent.ACTION_MOVE:
                float dx = e.getRawX() - x0, dy = e.getRawY() - y0;
                if (mode == FLOAT) { float w = Math.max(w0 + dx, w0 + dy * shape()); width = Math.max(px(SMALL), Math.min(aw - left * aw, w)) / aw; }
                else side = Math.max(0.2f, Math.min(0.7f, mode == LEFT ? (w0 + dx) / aw : mode == RIGHT ? (w0 - dx) / aw : (w0 + dy) / ah));
                lay(false);
                return true;
            case MotionEvent.ACTION_UP: case MotionEvent.ACTION_CANCEL: keep(); lay(true); return true;
            default: return true;
        }
    }
}

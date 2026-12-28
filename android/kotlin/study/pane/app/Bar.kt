package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.drawable.Drawable;
import android.view.Gravity;
import android.view.View;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The line along the top: the way back, a floating bar, and which page it is. The bar has the tools, then the eraser and your favorite pens, which get
 *  slimmer to fit and then scroll, then the answers, the eye, and the menu: a drop-down with what isn't for writing, and what there's no room for. The bar is as high as it can be: any more would cover the page (the user, 2026.12.26). The page starts under it. In a small window, as on a phone, the tools and the pens are put away until Pens brings them
 *  out, on a second line of the same bar, and what doesn't fit goes to the menu too. The pen writes either way. */
final class Bar extends LinearLayout {
    static final int HIGH = Look.HIGH, WIDE = 36; // dp: each line, and each tool
    private final float d;
    private final LinearLayout line, top, pens; // the line: the way back, the bar (top), and the page. The pens have a bar of their own under it on a phone
    private final View home;
    final TextView place;
    private final LinearLayout tools, rest;
    private Boolean two, small;
    private boolean wanted; // the tools, in a small window
    Runnable resized, hidden; // hidden: the tools were just put away

    /** What the bar offers. `v`: its button, or null for what is only in the menu. `goes`: how soon it leaves for the menu when there's no room, 1 first, or 0 for never. */
    static final class Item {
        final View v;
        final int goes;
        final Runnable does;
        boolean there = true, tool;
        java.util.function.Supplier<String> says; // in the menu
        java.util.function.BooleanSupplier on = () -> false; // and whether it's filled in there, with this color
        int color = R.color.accent;
        Item(View v, int goes, Runnable does) { this.v = v; this.goes = goes; this.does = does; }
        boolean out() { return there && says != null && (v == null || v.getVisibility() == GONE); }
    }
    private final java.util.List<Item> items = new java.util.ArrayList<>();
    private Item bring;
    private View more;

    Bar(Activity a, View pens, View home, TextView place) {
        super(a);
        d = a.getResources().getDisplayMetrics().density;
        setOrientation(VERTICAL);
        setClickable(true); // a touch between two buttons isn't for the page
        this.home = home;
        this.place = place;
        place.setContentDescription("Pages");
        line = new LinearLayout(a);
        top = Look.bar(a);
        tools = new LinearLayout(a);
        rest = new LinearLayout(a);
        this.pens = new LinearLayout(a);
        for (LinearLayout l : new LinearLayout[] { line, top, tools, rest, this.pens }) l.setGravity(Gravity.CENTER_VERTICAL);
        this.pens.setPadding(px(2), 0, px(2), 0);
        this.pens.addView(pens, new LayoutParams(-2, -1, 1)); // as wide as its pens, or as there is room for
        tools.setPadding(px(2), 0, 0, 0);
        rest.setPadding(0, 0, px(2), 0);
        top.addView(tools, new LayoutParams(-2, -1));
        top.addView(this.pens, new LayoutParams(0, -1, 1));
        top.addView(rest, new LayoutParams(-2, -1));
        line.addView(home, new LayoutParams(px(HIGH), px(HIGH)));
        line.addView(new View(a), new LayoutParams(0, 1, 1));
        line.addView(top, new LayoutParams(-1, px(HIGH)));
        line.addView(new View(a), new LayoutParams(0, 1, 1));
        line.addView(place);
        placed = item(place, 0, v -> place.performClick());
        placed.says = () -> "Pages";
        addView(line, new LayoutParams(-1, px(HIGH)));
    }
    private final Item placed;

    private int px(float dp) { return Math.round(dp * d); }
    private int gap() { return Look.gap(getContext()); }
    int high() { return px(HIGH) * (two != null && two && pens() ? 2 : 1); } // nothing over it or under it: that room is the page's (the user, 2026.12.26)
    /** Whether the tools and the pens are out. It says nothing about the pen itself, which always writes. */
    boolean pens() { return small == null || !small || wanted; }
    boolean small() { return small != null && small; }
    void bring(boolean on) { wanted = on; arrange(); }

    @Override protected void onSizeChanged(int w, int h, int ow, int oh) {
        super.onSizeChanged(w, h, ow, oh);
        if (w != ow) post(this::arrange);
    }

    /** Put each part where there's room for it. */
    void arrange() {
        int w = getWidth();
        android.content.res.Configuration c = getResources().getConfiguration();
        int was = high();
        small = Look.small(c);
        if (w == 0) return;
        boolean low = small && c.screenWidthDp > c.screenHeightDp, t = small && !low; // lying on its side, one line is all it can spare
        java.util.List<Item> on = new java.util.ArrayList<>();
        for (Item i : items) if (i.there && i.v != null && (i != bring || small) && (i != placed || !small) && i.v != more && (pens() || !i.tool)) on.add(i);
        Item extra = null; // the menu, which is there only when it has something in it
        boolean always = small;
        for (Item i : items) { if (i.v == more) extra = i; if (i.there && i.v == null && i.says != null) always = true; }
        int g = gap(), full = 0;
        setPadding(g, 0, g, 0);
        for (Item i : items) if (i.v instanceof Tool) i.v.getLayoutParams().width = px(small || w >= px(900) ? WIDE : 32); // held upright, the pens need it more
        if (pens()) { this.pens.measure(0, 0); full = this.pens.getMeasuredWidth(); }
        int row = w - 2 * g - px(HIGH) - px(8), room = row - px(10) - (small ? 0 : px(16)) - (t || !pens() ? 0 : Math.min(full, px(low ? 260 : w < px(900) ? 230 : 18 * Scroll.LEAST + 100)));
        if (extra != null && (always || wide(on) > room)) on.add(extra);
        while (wide(on) > room) { // the first to go
            Item go = null;
            for (Item i : on) if (i.goes > 0 && (go == null || i.goes < go.goes)) go = i;
            if (go == null) break;
            int out = go.goes;
            on.removeIf(i -> i.goes == out); // the two ways to fit go together
        }
        for (Item i : items) if (i.v != null) { int v = on.contains(i) ? VISIBLE : GONE; if (i.v.getVisibility() != v) i.v.setVisibility(v); }
        if (two == null || two != t) {
            two = t;
            ((LinearLayout) pens.getParent()).removeView(pens);
            if (t) addView(pens, new LayoutParams(-1, px(HIGH))); else top.addView(pens, 1, new LayoutParams(0, -1, 1));
            pens.setBackground(t ? Look.bar(getContext()).getBackground() : null);
            top.setGravity(Gravity.CENTER_VERTICAL);
            rest.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
            was = -1;
        }
        boolean gone = pens.getVisibility() == VISIBLE && !pens();
        pens.setVisibility(pens() ? VISIBLE : GONE);
        LayoutParams p = (LayoutParams) rest.getLayoutParams();
        p.weight = t || !pens() ? 1 : 0;
        rest.setLayoutParams(p);
        LayoutParams all = (LayoutParams) top.getLayoutParams(); // the bar is as wide as what's in it, in the middle, and never wider than there's room for
        int page = small ? 0 : wide(java.util.Collections.singletonList(placed)) + px(8);
        all.width = small ? row : Math.min(row - page, wide(on) - page + px(8) + full + px(16));
        if (small) all.leftMargin = px(8);
        top.setLayoutParams(all);
        if (was != high() && resized != null) resized.run();
        if (gone && hidden != null) hidden.run();
    }
    private static int wide(java.util.List<Item> on) {
        int n = 0;
        for (Item i : on) {
            int w = i.v.getLayoutParams().width;
            if (w <= 0) { i.v.measure(0, MeasureSpec.makeMeasureSpec(Look.px(i.v.getContext(), HIGH), MeasureSpec.EXACTLY)); w = i.v.getMeasuredWidth(); }
            n += w;
        }
        return n;
    }

    private Item item(View v, int goes, OnClickListener then) { Item i = new Item(v, goes, () -> then.onClick(v)); items.add(i); return i; }
    /** What its line in the menu says. */
    void says(View v, java.util.function.Supplier<String> s) { for (Item i : items) if (i.v == v) i.says = s; }
    /** One that is always in the menu, filled in while it's on. */
    Item menu(java.util.function.Supplier<String> says, int color, java.util.function.BooleanSupplier on, Runnable does) {
        Item i = new Item(null, 0, does);
        i.says = says; i.color = color; i.on = on;
        items.add(i);
        return i;
    }
    /** One that is a word in the bar while there's room, and in the menu when there isn't, filled in while it's on. */
    Item word(java.util.function.Supplier<String> says, int goes, int color, java.util.function.BooleanSupplier on, Runnable does) {
        word(says.get(), goes, v -> does.run());
        Item i = items.get(items.size() - 1);
        i.says = says; i.color = color; i.on = on;
        return i;
    }
    /** What the menu has now: what had no room, and what is always there. */
    java.util.List<Item> out() { java.util.List<Item> l = new java.util.ArrayList<>(); for (Item i : items) if (i.out()) l.add(i); return l; }

    /** A tool for writing, which goes with the pens. */
    View tool(String name, Drawable icon, OnClickListener then) { View v = add(tools, new Tool(getContext(), icon), name, then); item(v, 0, then).tool = true; return v; }
    View fit(String name, Drawable icon, int goes, OnClickListener then) { View v = add(tools, new Tool(getContext(), icon), name, then); item(v, goes, then); return v; }
    View eye(String name, Drawable icon, int goes, OnClickListener then) { View v = add(rest, new Tool(getContext(), icon), name, then); item(v, goes, then); return v; }
    TextView bring(OnClickListener then) { TextView b = word("Pens", 0, then); bring = items.get(items.size() - 1); return b; }
    View more(OnClickListener then) { return more = eye("Menu", lines(), 0, then); }
    /** A picture that is on or off, and in the menu when there's no room. */
    Item eye(String name, Drawable icon, int goes, int color, java.util.function.BooleanSupplier on, Runnable does) {
        eye(name, icon, goes, v -> does.run());
        Item i = items.get(items.size() - 1);
        i.says = () -> name; i.color = color; i.on = on;
        return i;
    }

    /** The drop-down under it. */
    void drop(Activity a) {
        if (out().isEmpty()) return;
        android.app.Dialog d = new android.app.Dialog(a, R.style.Drop);
        LinearLayout all = Look.column(a);
        all.setPadding(px(4), px(4), px(4), px(4));
        for (Item i : out()) {
            TextView t = Look.word(a, i.says.get(), v -> { d.dismiss(); i.does.run(); });
            t.setSelected(false);
            t.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            t.setPadding(px(14), 0, px(18), 0);
            if (i.on.getAsBoolean()) Look.press(t, true, i.color); else t.setBackground(null);
            all.addView(t, new LayoutParams(-1, px(HIGH)));
        }
        android.widget.ScrollView s = new android.widget.ScrollView(a); // a phone on its side is lower than the list
        s.setOverScrollMode(OVER_SCROLL_NEVER);
        s.addView(all);
        all.setMinimumWidth(px(190));
        d.setContentView(s);
        int[] at = new int[2];
        more.getLocationInWindow(at);
        android.view.Window w = d.getWindow();
        android.view.WindowManager.LayoutParams p = w.getAttributes();
        p.gravity = Gravity.TOP | Gravity.END;
        p.x = Math.max(px(4), more.getRootView().getWidth() - at[0] - more.getWidth());
        p.y = at[1] + px(HIGH) + px(2);
        p.setFitInsetsTypes(0); // the same places as on the wksht under it
        w.setAttributes(p);
        w.setLayout(-2, -2);
        Look.glass(w, Look.color(a, R.color.card), Look.color(a, R.color.line));
        d.show();
        if (w.getInsetsController() != null) { w.getInsetsController().setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); w.getInsetsController().hide(android.view.WindowInsets.Type.systemBars()); }
    }

    private View add(LinearLayout to, View v, String name, OnClickListener then) {
        v.setContentDescription(name);
        v.setOnClickListener(then);
        to.addView(v, new LayoutParams(px(WIDE), px(HIGH)));
        return v;
    }

    TextView word(String text, int goes, OnClickListener then) {
        TextView b = Look.word(getContext(), text, then);
        rest.addView(b);
        item(b, goes, then);
        return b;
    }

    /** A tool's picture. */
    static final class Tool extends View {
        private final Drawable icon;
        int ink = R.color.text;
        private boolean off;
        /** Make it look off, and say so to a screen reader. It still takes a tap: Android throws one away on a button that's really off, also when what's pressed just before it is about to turn it on. */
        void off(boolean o) { if (off != o) { off = o; invalidate(); } }
        boolean off() { return off; }
        @Override public void onInitializeAccessibilityNodeInfo(android.view.accessibility.AccessibilityNodeInfo i) { super.onInitializeAccessibilityNodeInfo(i); i.setEnabled(!off); }
        Tool(Context c, Drawable icon) { super(c); this.icon = icon.mutate(); }
        private boolean held; // pressed, and the finger is still on it
        /** Every tap counts. When the tablet was busy for a moment, two taps come at once, and Android then ends the second press along with the first, so that tap would do nothing. */
        @android.annotation.SuppressLint("ClickableViewAccessibility") @Override public boolean onTouchEvent(android.view.MotionEvent e) {
            int a = e.getActionMasked(), far = android.view.ViewConfiguration.get(getContext()).getScaledTouchSlop();
            if (a == android.view.MotionEvent.ACTION_DOWN) held = true;
            if (a == android.view.MotionEvent.ACTION_CANCEL || e.getX() < -far || e.getY() < -far || e.getX() > getWidth() + far || e.getY() > getHeight() + far) held = false;
            if (a == android.view.MotionEvent.ACTION_UP && held) { held = false; if (!isPressed()) setPressed(true); }
            return super.onTouchEvent(e);
        }
        @Override protected void onDraw(Canvas c) {
            int s = Look.px(getContext(), 22), x = (getWidth() - s) / 2, y = (getHeight() - s) / 2;
            icon.setBounds(x, y, x + s, y + s);
            icon.setTint(Look.color(getContext(), isSelected() ? R.color.card : !off ? ink : R.color.soft));
            icon.setAlpha(off ? 120 : 255);
            icon.draw(c);
        }
    }

    private abstract static class Sketch extends Drawable {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        abstract void draw(Canvas c, Paint p, float x, float y, float w);
        @Override public void draw(Canvas c) { p.setStyle(Paint.Style.STROKE); p.setStrokeCap(Paint.Cap.ROUND); draw(c, p, getBounds().left, getBounds().top, getBounds().width()); }
        @Override public void setTint(int t) { p.setColor(t); }
        @Override public void setAlpha(int a) { p.setAlpha(a); }
        @Override public void setColorFilter(android.graphics.ColorFilter f) { }
        @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
    }

    /** The lasso's own picture: a dashed loop with its end hanging down. */
    static Drawable loop() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.085f);
                p.setPathEffect(new android.graphics.DashPathEffect(new float[] { w * 0.15f, w * 0.14f }, 0));
                c.drawOval(x + w * 0.08f, y + w * 0.1f, x + w * 0.92f, y + w * 0.68f, p);
                p.setPathEffect(null);
                Path s = new Path();
                s.moveTo(x + w * 0.3f, y + w * 0.66f);
                s.cubicTo(x + w * 0.16f, y + w * 0.8f, x + w * 0.42f, y + w * 0.82f, x + w * 0.28f, y + w * 0.96f);
                c.drawPath(s, p);
            }
        };
    }

    /** A page between two edges, with an arrow to each: top and bottom, or the sides. */
    static Drawable fit(boolean high) {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.085f);
                c.save();
                if (!high) c.rotate(90, x + w / 2, y + w / 2);
                float m = x + w / 2, a = w * 0.16f, top = y + w * 0.24f, end = y + w * 0.76f;
                c.drawLine(x + w * 0.14f, y + w * 0.06f, x + w * 0.86f, y + w * 0.06f, p);
                c.drawLine(x + w * 0.14f, y + w * 0.94f, x + w * 0.86f, y + w * 0.94f, p);
                c.drawLine(m, top, m, end, p);
                c.drawLine(m, top, m - a, top + a, p);
                c.drawLine(m, top, m + a, top + a, p);
                c.drawLine(m, end, m - a, end - a, p);
                c.drawLine(m, end, m + a, end - a, p);
                c.restore();
            }
        };
    }

    /** A window with the vid's side of it filled: floating (0), left, right, or on top (Vid). */
    static Drawable dock(int side) {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                float l = x + w * 0.04f, t = y + w * 0.14f, r = x + w * 0.96f, b = y + w * 0.86f;
                p.setStrokeWidth(w * 0.09f);
                c.drawRect(l, t, r, b, p);
                p.setStyle(Paint.Style.FILL);
                if (side == 0) c.drawRect(x + w * 0.46f, y + w * 0.44f, x + w * 0.82f, y + w * 0.72f, p);
                else c.drawRect(side == 2 ? x + w * 0.6f : l, t, side == 1 ? x + w * 0.4f : r, side == 3 ? y + w * 0.46f : b, p);
            }
        };
    }
    /** Three lines: the menu, as on the main screen. */
    static Drawable lines() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.085f);
                for (float at : new float[] { 0.24f, 0.5f, 0.76f }) c.drawLine(x + w * 0.12f, y + w * at, x + w * 0.88f, y + w * at, p);
            }
        };
    }
    /** A page with a check mark: the answers, as on the main screen. */
    static Drawable answers() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.08f);
                p.setStrokeJoin(Paint.Join.ROUND);
                Path s = new Path();
                s.moveTo(x + w * 0.2f, y + w * 0.06f); s.lineTo(x + w * 0.58f, y + w * 0.06f); s.lineTo(x + w * 0.8f, y + w * 0.28f); s.lineTo(x + w * 0.8f, y + w * 0.94f); s.lineTo(x + w * 0.2f, y + w * 0.94f);
                s.close();
                s.moveTo(x + w * 0.58f, y + w * 0.06f); s.lineTo(x + w * 0.58f, y + w * 0.28f); s.lineTo(x + w * 0.8f, y + w * 0.28f);
                s.moveTo(x + w * 0.36f, y + w * 0.62f); s.lineTo(x + w * 0.46f, y + w * 0.72f); s.lineTo(x + w * 0.65f, y + w * 0.5f);
                c.drawPath(s, p);
            }
        };
    }
    /** An arrow's head: the way back. */
    static Drawable back() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.1f);
                c.drawLine(x + w * 0.6f, y + w * 0.2f, x + w * 0.3f, y + w * 0.5f, p);
                c.drawLine(x + w * 0.3f, y + w * 0.5f, x + w * 0.6f, y + w * 0.8f, p);
            }
        };
    }
    /** Two arrows, one each way. */
    static Drawable swap() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.1f);
                float l = x + w * 0.08f, r = x + w * 0.92f, a = w * 0.2f, t = y + w * 0.3f, b = y + w * 0.7f;
                c.drawLine(l, t, r, t, p); c.drawLine(r, t, r - a, t - a, p); c.drawLine(r, t, r - a, t + a, p);
                c.drawLine(l, b, r, b, p); c.drawLine(l, b, l + a, b - a, p); c.drawLine(l, b, l + a, b + a, p);
            }
        };
    }
    static Drawable plus() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.085f);
                c.drawLine(x + w * 0.5f, y + w * 0.2f, x + w * 0.5f, y + w * 0.8f, p);
                c.drawLine(x + w * 0.2f, y + w * 0.5f, x + w * 0.8f, y + w * 0.5f, p);
            }
        };
    }
    static Drawable cross() {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStrokeWidth(w * 0.1f);
                c.drawLine(x + w * 0.16f, y + w * 0.16f, x + w * 0.84f, y + w * 0.84f, p);
                c.drawLine(x + w * 0.84f, y + w * 0.16f, x + w * 0.16f, y + w * 0.84f, p);
            }
        };
    }
    /** Play, or while it plays, pause. */
    static Drawable play(boolean on) {
        return new Sketch() {
            @Override void draw(Canvas c, Paint p, float x, float y, float w) {
                p.setStyle(Paint.Style.FILL);
                if (on) { c.drawRect(x + w * 0.16f, y + w * 0.08f, x + w * 0.4f, y + w * 0.92f, p); c.drawRect(x + w * 0.6f, y + w * 0.08f, x + w * 0.84f, y + w * 0.92f, p); return; }
                Path s = new Path();
                s.moveTo(x + w * 0.16f, y + w * 0.04f);
                s.lineTo(x + w * 0.96f, y + w * 0.5f);
                s.lineTo(x + w * 0.16f, y + w * 0.96f);
                s.close();
                c.drawPath(s, p);
            }
        };
    }

    /** The favorites' own scrolling: it goes where it's dragged and stops when let go, with nothing gliding on by itself. */
    static final class Scroll extends HorizontalScrollView {
        static final String PEN = "pen";
        static final float LEAST = 20, MOST = 29.5f; // dp: how far it is from one pen to the next. They're 10 wide, so that's 19.5 between them (the user's choice, 2026.12.26). Where that's too much for all of them to show, it's less
        @Override protected void onMeasure(int w, int h) {
            LinearLayout row = (LinearLayout) getChildAt(0);
            float d = getResources().getDisplayMetrics().density;
            int pens = 0, room = MeasureSpec.getSize(w);
            for (int i = 0; i < row.getChildCount(); i++) if (PEN.equals(row.getChildAt(i).getTag())) pens++; else room -= row.getChildAt(i).getLayoutParams().width;
            int each = MeasureSpec.getMode(w) == MeasureSpec.UNSPECIFIED || pens == 0 ? Math.round(MOST * d) : Math.max(Math.round(LEAST * d), Math.min(Math.round(MOST * d), room / pens));
            for (int i = 0; i < row.getChildCount(); i++) if (PEN.equals(row.getChildAt(i).getTag())) row.getChildAt(i).getLayoutParams().width = each;
            row.forceLayout();
            super.onMeasure(w, h);
        }
        Scroll(Context c) {
            super(c);
            setHorizontalScrollBarEnabled(false);
            setOverScrollMode(OVER_SCROLL_NEVER);
            setHorizontalFadingEdgeEnabled(true); // a pen fading out at the edge says there are more
            setFadingEdgeLength(Math.round(22 * c.getResources().getDisplayMetrics().density));
        }
        @Override public void fling(int v) { }
        @Override public boolean onGenericMotionEvent(android.view.MotionEvent e) { // a mouse's wheel, without Shift
            if (e.getActionMasked() != android.view.MotionEvent.ACTION_SCROLL) return super.onGenericMotionEvent(e);
            scrollBy(Math.round((e.getAxisValue(android.view.MotionEvent.AXIS_HSCROLL) - e.getAxisValue(android.view.MotionEvent.AXIS_VSCROLL)) * getWidth() / 4f), 0);
            return true;
        }
        void see(View v) {
            int edge = getHorizontalFadingEdgeLength();
            if (v.getLeft() - edge < getScrollX()) scrollTo(v.getLeft() - edge, 0);
            else if (v.getRight() + edge > getScrollX() + getWidth()) scrollTo(v.getRight() + edge - getWidth(), 0);
        }
    }
}

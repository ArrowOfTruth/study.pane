package study.pane.app;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import java.util.Locale;

/** A pen: what it is, its width in points, and its color. Kept as text: "PEN 1.5 #FF3636". */
final class Ink {
    static final String PEN = "PEN", LIGHT = "HIGHLIGHTER", LEAD = "PENCIL"; // the library has the first two; the pencil is Pencil's
    /** The widths there are: 0.5 to 10 by halves, and 8 to 80 by fours. */
    static final float PEN_STEP = 0.5f, LIGHT_STEP = 4;
    static final int PEN_STEPS = 20, LIGHT_STEPS = 19;

    static final String[] KINDS = { PEN, LEAD, LIGHT };

    final String kind;
    final boolean light;
    final float width;
    final int color;

    Ink(String kind, float width, int color) { this.kind = kind; light = kind.equals(LIGHT); this.width = width; this.color = color | 0xff000000; }

    static Ink of(String s) {
        try {
            String[] p = s.split(" ");
            return new Ink(p[0].equals(LIGHT) ? LIGHT : p[0].equals(LEAD) ? LEAD : PEN, Float.parseFloat(p[1]), Color.parseColor(p[2]));
        } catch (RuntimeException e) { return null; }
    }

    static String hex(int color) { return String.format(Locale.ROOT, "#%06X", color & 0xffffff); }
    static String size(float w) { return w == Math.round(w) ? String.valueOf(Math.round(w)) : String.valueOf(w); }

    static String name(String kind) { return kind.equals(LIGHT) ? "Highlighter" : kind.equals(LEAD) ? "Pencil" : "Pen"; }
    /** One of this kind to start with. */
    static Ink first(String kind) { return kind.equals(LIGHT) ? new Ink(kind, 24, 0xffffff00) : kind.equals(LEAD) ? new Ink(kind, 1.5f, 0xff2b2b2b) : new Ink(kind, 1, 0xff000000); }

    int step() { return light ? Math.round(width / LIGHT_STEP) - 2 : Math.round(width / PEN_STEP) - 1; }
    Ink step(int n) { return new Ink(kind, light ? (n + 2) * LIGHT_STEP : (n + 1) * PEN_STEP, color); }
    int steps() { return light ? LIGHT_STEPS : PEN_STEPS; }
    Ink color(int c) { return new Ink(kind, width, c); }

    @Override public String toString() { return kind + " " + size(width) + " " + hex(color); }
    @Override public boolean equals(Object o) { return o instanceof Ink && o.toString().equals(toString()); }
    @Override public int hashCode() { return toString().hashCode(); }

    /** The pen standing in a box, with a bit of its line at the top. The one in use stands higher. */
    void draw(Canvas c, float w, float h, float dp, boolean up) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float x = w * 0.42f, top = up ? h * 0.24f : h * 0.42f, half = Math.min(w * 0.21f, 8.5f * dp), tip = 11 * dp;
        Path s = new Path();
        s.moveTo(x, top);
        if (light) {
            p.setColor(color);
            p.setAlpha(150);
            c.drawRect(x, top - 7 * dp, x + Math.min(w * 0.5f, 19 * dp), top - 7 * dp + Math.min(8, 3 + width / 12) * dp, p);
        } else {
            s.cubicTo(x + 4 * dp, top - 15 * dp, x + 14 * dp, top - 11 * dp, x + 9 * dp, top - 5 * dp);
            s.cubicTo(x + 7 * dp, top - 1 * dp, x + 15 * dp, top - 1 * dp, x + 18 * dp, top - 5 * dp);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeWidth(Math.min(4, 0.9f + width * 0.5f) * dp);
            if (pale()) { // its edges, or it can't be told from the bar
                float wide = p.getStrokeWidth();
                p.setStrokeWidth(wide + 1.8f * dp);
                p.setColor(EDGE);
                c.drawPath(s, p);
                p.setStrokeWidth(wide);
            }
            p.setColor(color);
            if (kind.equals(LEAD)) p.setPathEffect(new android.graphics.DashPathEffect(new float[] { 1.6f * dp, 2.1f * dp }, 0)); // grainy
            c.drawPath(s, p);
            p.setPathEffect(null);
        }
        p.setStyle(Paint.Style.FILL);
        p.setColor(color);
        s.reset(); // the nib
        if (light) { s.moveTo(x - 4 * dp, top + 4 * dp); s.lineTo(x + 4 * dp, top); s.lineTo(x + 4 * dp, top + tip); s.lineTo(x - 4 * dp, top + tip); }
        else { s.moveTo(x, top); s.lineTo(x + 2.6f * dp, top + 6 * dp); s.lineTo(x - 2.6f * dp, top + 6 * dp); }
        s.close();
        c.drawPath(s, p);
        if (pale()) edge(c, s, p, dp);
        p.setColor(kind.equals(LEAD) ? 0xffe3b778 : 0xff8d9096); // a pencil has a wooden cone
        s.reset(); // the shoulder
        float neck = light ? top + tip - 1 : top + 5 * dp;
        s.moveTo(x - (light ? 5 : 2.6f) * dp, neck);
        s.lineTo(x + (light ? 5 : 2.6f) * dp, neck);
        s.lineTo(x + half, top + tip + 7 * dp);
        s.lineTo(x - half, top + tip + 7 * dp);
        s.close();
        c.drawPath(s, p);
        c.drawRect(x - half, top + tip + 7 * dp, x + half, h, p);
        p.setColor(color);
        s.reset();
        s.addRect(x - half, top + tip + (kind.equals(LEAD) ? 7 : 10) * dp, x + half, up || kind.equals(LEAD) ? h : Math.min(h, top + tip + 19 * dp), Path.Direction.CW);
        c.drawPath(s, p);
        if (pale()) edge(c, s, p, dp);
        p.setColor(0x33ffffff); // a shine, which also shows a black one
        c.drawRect(x - half * 0.55f, top + tip + 7 * dp, x - half * 0.1f, h, p);
    }

    private static final int EDGE = 0xff8d9096;
    /** Whether it's nearly as light as the bar it's on: white, or yellow. */
    private boolean pale() { return Color.luminance(color) > 0.5f; }
    private static void edge(Canvas c, Path s, Paint p, float dp) {
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(dp);
        p.setColor(EDGE);
        c.drawPath(s, p);
        p.setStyle(Paint.Style.FILL);
    }
}

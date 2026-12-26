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

    /** The pen standing in a box, as slim as the box can be (24 dp), with a bit of its line over it. Every kind has the same body, in its own color, and a tip of its own: a pen's fine point, a
     *  pencil's wooden cone, a highlighter's slanted felt. The one in use stands higher, on a light ground. */
    void draw(Canvas c, float w, float h, float dp, boolean up) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float x = w / 2, half = HALF * dp, top = stand(c, p, w, h, dp, up), body = top + 11 * dp, y = 7 * dp, wide = light ? Math.min(7, 3 + width / 16) * dp : Math.min(4, 0.9f + width * 0.5f) * dp;
        p.setStyle(Paint.Style.STROKE); // its line
        p.setStrokeCap(light ? Paint.Cap.BUTT : Paint.Cap.ROUND);
        float side = light ? 8 * dp : 6.5f * dp;
        if (pale()) { p.setStrokeWidth(wide + 1.6f * dp); p.setColor(EDGE); c.drawLine(x - side - (light ? 0.8f * dp : 0), y, x + side + (light ? 0.8f * dp : 0), y, p); }
        p.setStrokeWidth(wide);
        p.setColor(light ? soft(color) : color);
        if (kind.equals(LEAD)) { p.setStrokeCap(Paint.Cap.BUTT); p.setPathEffect(new android.graphics.DashPathEffect(new float[] { 1.6f * dp, 1.3f * dp }, 0)); } // grainy
        c.drawLine(x - side, y, x + side, y, p);
        p.setPathEffect(null);
        p.setStyle(Paint.Style.FILL);

        Path s = new Path();
        if (light) shape(c, p, s, color, dp, x - 2.8f * dp, top + 3.5f * dp, x + 2.8f * dp, top, x + 2.8f * dp, top + 7 * dp, x - 2.8f * dp, top + 7 * dp);
        shape(c, p, s, kind.equals(LEAD) ? WOOD : METAL, 0, light ? new float[] { x - 3.4f * dp, top + 6 * dp, x + 3.4f * dp, top + 6 * dp, x + half, body, x - half, body } : new float[] { x, top, x + half, body, x - half, body });
        if (!light) { float n = kind.equals(LEAD) ? 4.6f : 3.6f, k = half * n / 11; shape(c, p, s, color, dp, x, top, x + k, top + n * dp, x - k, top + n * dp); } // the point
        shape(c, p, s, color, dp, x - half, body, x + half, body, x + half, h, x - half, h);
        p.setColor(0x38ffffff); // a shine, which also shows a black one
        c.drawRect(x - half * 0.5f, body, x - half * 0.05f, h, p);
    }

    /** The eraser, drawn the same way: a rubber block in its sleeve. */
    static void rubber(Canvas c, float w, float h, float dp, boolean up) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float x = w / 2, half = HALF * dp, top = stand(c, p, w, h, dp, up);
        p.setColor(0xffe79aa6);
        c.drawRoundRect(x - half, top, x + half, top + 14 * dp, 2.5f * dp, 2.5f * dp, p);
        p.setColor(0xff5d6b7a);
        c.drawRect(x - half, top + 9 * dp, x + half, h, p);
        p.setColor(0x38ffffff);
        c.drawRect(x - half * 0.5f, top + 9 * dp, x - half * 0.05f, h, p);
    }

    private static final float HALF = 5; // dp: half of what each is wide
    private static final int WOOD = 0xffe3b778, METAL = 0xff9a9da3;
    /** Where its tip is, with the ground under the one in use. */
    private static float stand(Canvas c, Paint p, float w, float h, float dp, boolean up) {
        p.setColor(0x2427323d);
        if (up) c.drawRoundRect(w / 2 - Math.min(w / 2, 13 * dp), 1.5f * dp, w / 2 + Math.min(w / 2, 13 * dp), h - 1.5f * dp, 8 * dp, 8 * dp, p);
        return up ? 14 * dp : 23 * dp;
    }
    /** One part of it. `edge`: how thick the line around a pale one is, or 0 for none. */
    private void shape(Canvas c, Paint p, Path s, int fill, float edge, float... at) {
        s.reset();
        s.moveTo(at[0], at[1]);
        for (int i = 2; i < at.length; i += 2) s.lineTo(at[i], at[i + 1]);
        s.close();
        p.setColor(fill);
        c.drawPath(s, p);
        if (edge > 0 && pale()) edge(c, s, p, edge);
    }
    private static int soft(int c) { return Color.argb(170, Color.red(c), Color.green(c), Color.blue(c)); }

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

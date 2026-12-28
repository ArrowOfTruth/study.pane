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

    /** The pen standing in a box. Every kind has one shape, whatever its color and width (the user's rule, 2026.12.26): the same body, in its own color, and a tip of its own, which is a pen's fine
     *  point, a pencil's wooden cone, or a highlighter's slanted felt. The one in use stands higher, on a light ground. */
    void draw(Canvas c, float w, float h, float dp, boolean up) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float x = w / 2, half = HALF * dp, top = stand(c, p, w, h, dp, up), body = top + 11 * dp;
        Path s = new Path();
        if (light) shape(c, p, s, color, x - 2.8f * dp, top + 3.5f * dp, x + 2.8f * dp, top, x + 2.8f * dp, top + 7 * dp, x - 2.8f * dp, top + 7 * dp);
        shape(c, p, s, kind.equals(LEAD) ? WOOD : METAL, light ? new float[] { x - 3.4f * dp, top + 6 * dp, x + 3.4f * dp, top + 6 * dp, x + half, body, x - half, body } : new float[] { x, top, x + half, body, x - half, body });
        if (!light) { float n = kind.equals(LEAD) ? 4.6f : 3.6f, k = half * n / 11; shape(c, p, s, color, x, top, x + k, top + n * dp, x - k, top + n * dp); } // the point
        shape(c, p, s, color, x - half, body, x + half, body, x + half, h, x - half, h);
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
    /** Where its tip is, with the ground under the one in use, which goes from the bar's top edge to its bottom (the user's choice, 2026.12.26). */
    private static float stand(Canvas c, Paint p, float w, float h, float dp, boolean up) {
        p.setColor(0x2427323d);
        if (up) c.drawRoundRect(w / 2 - Math.min(w / 2, 13 * dp), 0, w / 2 + Math.min(w / 2, 13 * dp), h, 8 * dp, 8 * dp, p);
        return up ? 7 * dp : 15 * dp;
    }
    private static void shape(Canvas c, Paint p, Path s, int fill, float... at) {
        s.reset();
        s.moveTo(at[0], at[1]);
        for (int i = 2; i < at.length; i += 2) s.lineTo(at[i], at[i + 1]);
        s.close();
        p.setColor(fill);
        c.drawPath(s, p);
    }
}

package study.pane.app;

import android.content.SharedPreferences;
import androidx.ink.brush.Brush;
import androidx.ink.brush.BrushBehavior;
import androidx.ink.brush.BrushFamily;
import androidx.ink.brush.BrushPaint;
import androidx.ink.brush.BrushTip;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** How much pressing changes a line, from 0 (not at all) to 10: more means a wider range, reached with less force. Google's own pen
 *  only gets thicker over the last fifth of the force it can feel, so the pen here is ours. A pencil gets darker instead (Pencil). */
final class Press {
    static final int MOST = 10;
    private static final float TOUCH = 0.06f; // the lightest writing
    private static int level = 5;
    private static final BrushFamily[] pens = new BrushFamily[MOST + 1];

    static void load(SharedPreferences kept) { level = Math.max(0, Math.min(MOST, kept.getInt("pressure", 5))); }
    static void set(SharedPreferences kept, int l) { level = l; kept.edit().putInt("pressure", l).apply(); }
    static int level() { return level; }

    /** The force that gives the thickest, darkest line: all of it at 1, a fifth of it at 10. */
    static float full(int l) { return (float) Math.pow(0.2, (Math.max(1, l) - 1) / 9.0); }
    private static float thin(int l) { return Math.max(0.3f, 1 - 0.09f * l); }
    private static float thick(int l) { return 1 + 0.2f * l; }

    /** How wide a line is at this force, as a share of the pen's width. Ordinary writing is about 1. */
    static float width(int l, float force) { return thin(l) + (thick(l) - thin(l)) * Math.max(0, Math.min(1, (force - TOUCH) / (full(l) - TOUCH))); }

    static Brush pen(Ink i) {
        if (pens[level] == null) {
            float half = thick(level) / 2; // the library lets a tip grow to twice its size, so it starts at half the widest
            List<BrushBehavior> by = new ArrayList<>();
            if (level > 0) by.add(by(BrushBehavior.Source.NORMALIZED_PRESSURE, TOUCH, full(level), BrushBehavior.Target.SIZE_MULTIPLIER, thin(level) / half, 2));
            BrushTip tip = BrushTip.builder().setScaleX(level > 0 ? half : 1).setScaleY(level > 0 ? half : 1).setCornerRounding(1).setBehaviors(by).build();
            pens[level] = new BrushFamily(tip, new BrushPaint(Arrays.asList()), "pen " + level);
        }
        return Brush.createWithColorIntArgb(pens[level], i.color, i.width, 0.1f);
    }

    static BrushBehavior by(BrushBehavior.Source s, float from, float to, BrushBehavior.Target t, float a, float b) {
        return new BrushBehavior.Builder().setSource(s).setSourceValueRangeStart(from).setSourceValueRangeEnd(to).setSourceOutOfRangeBehavior(BrushBehavior.OutOfRange.CLAMP)
            .setTarget(t).setTargetModifierRangeStart(a).setTargetModifierRangeEnd(b).setResponseTimeMillis(30).build();
    }

    private Press() { }
}

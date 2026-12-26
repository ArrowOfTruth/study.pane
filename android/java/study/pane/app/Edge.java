package study.pane.app;

import android.graphics.RectF;
import android.view.MotionEvent;
import androidx.input.motionprediction.MotionEventPredictor;
import androidx.pdf.ink.WetStrokesViewTouchHandler;
import java.lang.reflect.Field;

/** Keeps a stroke on its page. The library ends one for good as soon as the pen gets to the page's edge, or only seems about to, and won't
 *  start a wide highlighter near it at all. Here the stroke runs along the edge while the pen is past it, and goes on when it's back. */
final class Edge {
    private final Lasso where;
    private RectF page; // where the middle of the line may be

    Edge(Lasso w) { where = w; }

    /** The library guesses where the pen will be next, to draw sooner. A guess past the edge would end the stroke, so it's left out. */
    void mind(WetStrokesViewTouchHandler brush, android.view.View strokes) {
        MotionEventPredictor real = MotionEventPredictor.newInstance(strokes);
        try {
            Field f = WetStrokesViewTouchHandler.class.getDeclaredField("motionEventPredictor");
            f.setAccessible(true);
            f.set(brush, new MotionEventPredictor() {
                @Override public void record(MotionEvent e) { real.record(e); }
                @Override public MotionEvent predict() {
                    MotionEvent e = real.predict();
                    if (e == null || page == null || in(e)) return e;
                    e.recycle();
                    return null;
                }
            });
        } catch (ReflectiveOperationException e) { throw new IllegalStateException("Google's PDF library changed", e); }
    }

    private boolean in(MotionEvent e) {
        for (int i = 0; i < e.getHistorySize(); i++) if (!page.contains(e.getHistoricalX(i), e.getHistoricalY(i))) return false;
        return page.contains(e.getX(), e.getY());
    }

    /** The same touch, with every place that's past the edge moved onto it. To be recycled when it's another one. `width`: the line's, in points. */
    MotionEvent keep(MotionEvent e, float width) {
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
            RectF r = where.pageAround(e.getX(), e.getY());
            page = r == null ? null : new RectF(r);
            if (page != null) {
                float d = width / 2 * where.zoom() + 1;
                page.inset(d, d);
                if (page.width() < 2 || page.height() < 2) page = null;
            }
        }
        if (page == null || e.getPointerCount() != 1 || in(e)) return e;
        MotionEvent.PointerProperties[] who = { new MotionEvent.PointerProperties() };
        e.getPointerProperties(0, who[0]);
        MotionEvent.PointerCoords[] at = { new MotionEvent.PointerCoords() };
        MotionEvent out = null;
        for (int i = 0, n = e.getHistorySize(); i <= n; i++) {
            if (i < n) e.getHistoricalPointerCoords(0, i, at[0]); else e.getPointerCoords(0, at[0]);
            at[0].x = Math.max(page.left, Math.min(page.right - 0.5f, at[0].x));
            at[0].y = Math.max(page.top, Math.min(page.bottom - 0.5f, at[0].y));
            long t = i < n ? e.getHistoricalEventTime(i) : e.getEventTime();
            if (out == null) out = MotionEvent.obtain(e.getDownTime(), t, e.getAction(), 1, who, at, e.getMetaState(), e.getButtonState(), 1, 1, e.getDeviceId(), e.getEdgeFlags(), e.getSource(), e.getFlags());
            else out.addBatch(t, at, e.getMetaState());
        }
        return out;
    }
}

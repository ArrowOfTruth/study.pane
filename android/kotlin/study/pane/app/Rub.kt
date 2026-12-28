package study.pane.app;

import android.graphics.PointF;
import android.graphics.RectF;
import android.view.MotionEvent;
import androidx.pdf.annotation.content.HighlightAnnotation;
import androidx.pdf.annotation.content.KeyedPdfAnnotation;
import androidx.pdf.annotation.content.PathPdfObject;
import androidx.pdf.annotation.content.PdfAnnotation;
import androidx.pdf.annotation.content.PdfObject;
import androidx.pdf.annotation.content.StampAnnotation;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The eraser: takes away every stroke it passes over, whole, and one rub is one step for Undo. The library's own looks at a single
 *  place for each picture on the screen, so a quick flick jumps over strokes, and takes a large pencil stroke away square by square. */
final class Rub extends android.view.View {
    private static final float NEAR = 8; // dp around the tip
    private final Lasso.Home home;
    private final Lasso where; // knows where the pages are
    private final android.graphics.Paint ring = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
    private final ArrayDeque<float[]> path = new ArrayDeque<>(); // page, then from and to on it, not looked at yet
    private Map<Integer, List<KeyedPdfAnnotation>> strokes;
    private final Set<String> gone = new HashSet<>();
    private boolean on, lifted, reading;
    private int page;
    private PointF at;
    private float tipX, tipY;

    Rub(android.content.Context c, Lasso.Home h, Lasso w) {
        super(c);
        home = h;
        where = w;
        ring.setStyle(android.graphics.Paint.Style.STROKE);
        ring.setColor(Look.color(getContext(), R.color.soft));
        ring.setStrokeWidth(1.5f * getResources().getDisplayMetrics().density);
        setVisibility(GONE);
    }

    /** A ring around the tip, as far as it reaches, while it erases. */
    @Override protected void onDraw(android.graphics.Canvas c) { c.drawCircle(tipX, tipY, NEAR * getResources().getDisplayMetrics().density, ring); }

    /** Whether a rub isn't finished: it may have taken nothing away yet, but still will. */
    boolean busy() { return on; }

    /** The wksht is being left. If the pen's lift never came, this is it. */
    void finish() { if (on) { lifted = true; setVisibility(GONE); work(); } }

    void touch(MotionEvent e) {
        int a = e.getActionMasked();
        if (a == MotionEvent.ACTION_DOWN) {
            if (!on) { gone.clear(); path.clear(); strokes = null; }
            on = true;
            lifted = false;
            at = null;
        }
        if (a == MotionEvent.ACTION_DOWN || a == MotionEvent.ACTION_MOVE || a == MotionEvent.ACTION_UP) {
            for (int i = 0; i < e.getHistorySize(); i++) to(e.getHistoricalX(i), e.getHistoricalY(i));
            to(e.getX(), e.getY());
        }
        if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) lifted = true;
        tipX = e.getX();
        tipY = e.getY();
        setVisibility(lifted ? GONE : VISIBLE);
        invalidate();
        work();
    }

    private void to(float x, float y) {
        int p = where.pageAt(x, y);
        if (p < 0) { at = null; return; }
        PointF q = where.on(p, x, y);
        if (at == null || p != page) at = q;
        page = p;
        path.add(new float[] { p, at.x, at.y, q.x, q.y });
        at = q;
    }

    /** Look at what the eraser has passed over since the last time. A save under way, or a stroke still being handed over, goes first. */
    private void work() {
        History h = home.undo();
        if (!on || reading) return;
        if (h == null || strokes == null && (home.saving() || h.busy())) { postDelayed(this::work, 40); return; }
        Set<Integer> pages = new HashSet<>();
        for (float[] s : path) if (strokes == null || !strokes.containsKey((int) s[0])) pages.add((int) s[0]);
        if (!pages.isEmpty()) {
            reading = true;
            h.rubbing(true); // nothing is saved or undone until this rub ends
            h.strokes(pages, m -> {
                reading = false;
                if (m == null) { path.clear(); end(); return; }
                if (strokes == null) strokes = m; else strokes.putAll(m);
                work();
            });
            return;
        }
        List<KeyedPdfAnnotation> hit = new ArrayList<>();
        float near = NEAR * getResources().getDisplayMetrics().density / where.zoom();
        for (float[] s; (s = path.poll()) != null; ) for (List<KeyedPdfAnnotation> whole : Pencil.whole(strokes.get((int) s[0]))) {
            if (gone.contains(whole.get(0).getKey())) continue;
            boolean touched = false;
            for (KeyedPdfAnnotation k : whole) touched |= touched || hit(k.getAnnotation(), s, near);
            if (touched) for (KeyedPdfAnnotation k : whole) { gone.add(k.getKey()); hit.add(k); }
        }
        if (!hit.isEmpty()) h.erase(hit);
        if (lifted) end();
    }

    private void end() {
        on = false;
        strokes = null;
        home.undo().rubbing(false);
    }

    /** Whether a stroke is within reach of a bit of the eraser's way: near its outline, or under the tip. */
    static boolean hit(PdfAnnotation a, float[] s, float near) {
        if (a instanceof HighlightAnnotation) {
            for (RectF r : ((HighlightAnnotation) a).getBounds()) if (crosses(r, s, near)) return true;
            return false;
        }
        if (!(a instanceof StampAnnotation) || !crosses(((StampAnnotation) a).getBounds(), s, near)) return false;
        for (PdfObject o : ((StampAnnotation) a).getPdfObjects()) {
            if (!(o instanceof PathPdfObject)) continue;
            int round = 0;
            float sx = 0, sy = 0, x = 0, y = 0;
            boolean open = false;
            List<PathPdfObject.PathInput> l = ((PathPdfObject) o).getInputs();
            for (int i = 0; i <= l.size(); i++) { // each outline is closed at its end
                boolean start = i == l.size() || l.get(i).getCommand() == PathPdfObject.PathInput.MOVE_TO;
                float tx = start ? sx : l.get(i).getX(), ty = start ? sy : l.get(i).getY();
                if (open) {
                    if (apart(x, y, tx, ty, s) <= near * near) return true;
                    if (y <= s[4] != ty <= s[4] && (tx - x) * (s[4] - y) / (ty - y) + x > s[3]) round += ty > y ? 1 : -1;
                }
                if (i == l.size()) break;
                x = l.get(i).getX();
                y = l.get(i).getY();
                if (start) { sx = x; sy = y; open = true; }
            }
            if (round != 0) return true;
        }
        return false;
    }

    /** Whether the way there comes close to a box at all. */
    private static boolean crosses(RectF r, float[] s, float near) {
        return Math.min(s[1], s[3]) <= r.right + near && Math.max(s[1], s[3]) >= r.left - near && Math.min(s[2], s[4]) <= r.bottom + near && Math.max(s[2], s[4]) >= r.top - near;
    }

    /** How far two lines are from each other, squared. */
    private static float apart(float ax, float ay, float bx, float by, float[] s) {
        float d1 = side(ax, ay, bx, by, s[1], s[2]), d2 = side(ax, ay, bx, by, s[3], s[4]), d3 = side(s[1], s[2], s[3], s[4], ax, ay), d4 = side(s[1], s[2], s[3], s[4], bx, by);
        if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
        return Math.min(Math.min(far(s[1], s[2], ax, ay, bx, by), far(s[3], s[4], ax, ay, bx, by)), Math.min(far(ax, ay, s[1], s[2], s[3], s[4]), far(bx, by, s[1], s[2], s[3], s[4])));
    }

    private static float side(float ax, float ay, float bx, float by, float x, float y) { return (bx - ax) * (y - ay) - (by - ay) * (x - ax); }

    private static float far(float x, float y, float ax, float ay, float bx, float by) {
        float dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n == 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / n));
        return (x - ax - t * dx) * (x - ax - t * dx) + (y - ay - t * dy) * (y - ay - t * dy);
    }
}

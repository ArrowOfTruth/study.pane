package study.pane.app;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PointF;
import android.graphics.RectF;
import android.util.SparseArray;
import android.view.MotionEvent;
import android.view.View;
import androidx.pdf.annotation.PdfViewportState;
import androidx.pdf.annotation.content.KeyedPdfAnnotation;
import androidx.pdf.annotation.content.PathPdfObject;
import androidx.pdf.annotation.content.PdfObject;
import androidx.pdf.annotation.content.StampAnnotation;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** The lasso: draw all the way around strokes to pick them, then drag them somewhere else on the page. It lies over the page, and gets the pen
 *  while it's the tool in use. Each move is one step for Undo (History). */
final class Lasso extends View {
    interface Home {
        History undo();
        androidx.pdf.annotation.AnnotationsView ink();
        boolean saving();
    }

    private final Home home;
    private final float dp = getResources().getDisplayMetrics().density;
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), fill = new Paint(), stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    final SparseArray<RectF> at = new SparseArray<>(); // each page's place in this view
    private int first, count;
    private float zoom = 1;
    private boolean on;

    private Path loop; // being drawn, in this view
    private final List<PointF> corners = new ArrayList<>(); // the same, on the page
    private int page = -1;
    private List<KeyedPdfAnnotation> picked = new ArrayList<>();
    private Map<Integer, List<KeyedPdfAnnotation>> all; // everything on the pages showing, for drawing it without what's being dragged
    private RectF box; // around what's picked, on the page
    private boolean dragging;
    private float fromX, fromY, dx, dy; // the drag, on the page

    Lasso(Context c, Home h) {
        super(c);
        home = h;
        line.setStyle(Paint.Style.STROKE);
        line.setColor(Look.color(getContext(), R.color.accent));
        line.setStrokeWidth(1.8f * dp);
        line.setPathEffect(new DashPathEffect(new float[] { 6 * dp, 4 * dp }, 0));
        fill.setColor(Look.color(getContext(), R.color.accent) & 0xffffff | 0x14000000);
        stroke.setStyle(Paint.Style.FILL);
        setVisibility(GONE);
    }

    boolean on() { return on; }
    void on(boolean o) { on = o; if (!o) clear(); }

    /** Where the pages are now. */
    void place(SparseArray<RectF> pages, int first, int count, float zoom) {
        at.clear();
        for (int i = 0; i < pages.size(); i++) at.put(pages.keyAt(i), new RectF(pages.valueAt(i)));
        this.first = first;
        this.count = count;
        this.zoom = zoom;
        if (getVisibility() == VISIBLE) invalidate();
    }

    /** Where a page is on the screen, or null when none of it shows. */
    RectF page(int n) { return at.get(n); }

    /** Let go of what's picked. */
    void clear() {
        if (dragging) hide(false);
        picked = new ArrayList<>();
        box = null;
        loop = null;
        dragging = false;
        dx = dy = 0;
        setVisibility(GONE);
    }

    /** The page with something picked, or -1. */
    int page() { return picked.isEmpty() ? -1 : page; }

    /** A save gave the strokes new names. */
    void renamed(Map<String, String> names) {
        if (picked.isEmpty()) return;
        List<KeyedPdfAnnotation> now = new ArrayList<>();
        for (KeyedPdfAnnotation a : picked) {
            String n = names == null ? null : names.get(a.getKey());
            if (n == null) { clear(); return; }
            now.add(new KeyedPdfAnnotation(n, a.getAnnotation()));
        }
        picked = now;
    }

    void touch(MotionEvent e) {
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: down(e.getX(), e.getY()); break;
            case MotionEvent.ACTION_MOVE:
                for (int i = 0; i < e.getHistorySize(); i++) move(e.getHistoricalX(i), e.getHistoricalY(i));
                move(e.getX(), e.getY());
                break;
            case MotionEvent.ACTION_UP: up(); break;
            case MotionEvent.ACTION_CANCEL: if (dragging) { hide(false); dragging = false; dx = dy = 0; } else clear(); break;
            default:
        }
        invalidate();
    }

    private void down(float x, float y) {
        if (box != null && at.get(page) != null) {
            PointF p = on(page, x, y);
            float near = 14 * dp / zoom;
            if (p.x > box.left - near && p.x < box.right + near && p.y > box.top - near && p.y < box.bottom + near) {
                dragging = true;
                fromX = p.x;
                fromY = p.y;
                dx = dy = 0;
                hide(true);
                return;
            }
        }
        clear();
        page = pageAt(x, y);
        if (page < 0) return;
        corners.clear();
        corners.add(on(page, x, y));
        loop = new Path();
        loop.moveTo(x, y);
        setVisibility(VISIBLE);
    }

    private void move(float x, float y) {
        if (at.get(page) == null) return;
        PointF p = on(page, x, y);
        if (dragging) { // what's picked stays on its page
            RectF r = at.get(page);
            dx = Math.max(-box.left, Math.min(r.width() / zoom - box.right, p.x - fromX));
            dy = Math.max(-box.top, Math.min(r.height() / zoom - box.bottom, p.y - fromY));
        } else if (loop != null) {
            corners.add(p);
            loop.lineTo(x, y);
        }
    }

    private void up() {
        if (dragging) {
            dragging = false;
            if (Math.abs(dx) + Math.abs(dy) < 1) { dx = dy = 0; hide(false); } else put();
            return;
        }
        if (loop == null) return;
        loop = null;
        if (corners.size() < 3 || home.undo() == null) { clear(); return; }
        List<Integer> showing = new ArrayList<>();
        for (int p = first; p < first + count; p++) showing.add(p);
        if (!showing.contains(page)) showing.add(page);
        int saves = home.undo().saves(), of = page;
        home.undo().strokes(showing, m -> {
            if (m == null || page != of || loop != null || home.undo().saves() != saves) { if (loop == null) clear(); return; }
            all = m;
            for (List<KeyedPdfAnnotation> whole : Pencil.whole(m.get(page))) if (inside(corners, whole)) for (KeyedPdfAnnotation a : whole) {
                picked.add(a);
                RectF b = bounds((StampAnnotation) a.getAnnotation());
                if (box == null) box = b; else box.union(b);
            }
            if (picked.isEmpty()) clear();
            invalidate();
        });
    }

    /** Move them for good. A save under way goes first. */
    private void put() {
        History h = home.undo();
        if (home.saving() || h.busy()) { postDelayed(this::put, 40); return; }
        if (picked.isEmpty()) return; // let go meanwhile
        List<KeyedPdfAnnotation> to = new ArrayList<>();
        for (KeyedPdfAnnotation a : picked) to.add(new KeyedPdfAnnotation(a.getKey(), moved((StampAnnotation) a.getAnnotation(), dx, dy)));
        h.move(picked, to, ok -> {
            if (!ok) { hide(false); clear(); return; }
            picked = to;
            box.offset(dx, dy);
            dx = dy = 0;
            invalidate();
        });
    }

    /** Whether the loop goes all the way around a stroke, with none of its ink outside. Where the loop was left open, a straight line closes it.
     *  Only strokes: text highlights belong to their words. */
    static boolean inside(List<PointF> corners, List<KeyedPdfAnnotation> whole) {
        RectF all = null;
        for (KeyedPdfAnnotation a : whole) {
            if (!(a.getAnnotation() instanceof StampAnnotation)) return false;
            for (PdfObject o : ((StampAnnotation) a.getAnnotation()).getPdfObjects()) if (!(o instanceof PathPdfObject)) return false;
            RectF b = bounds((StampAnnotation) a.getAnnotation());
            if (b != null) { if (all == null) all = b; else all.union(b); }
        }
        if (all == null) return false;
        boolean near = false; // a loop that stays clear of it is around all of it or none of it
        for (int i = 0, j = corners.size() - 1; i < corners.size() && !near; j = i++) {
            PointF a = corners.get(i), b = corners.get(j);
            near = Math.max(a.x, b.x) >= all.left && Math.min(a.x, b.x) <= all.right && Math.max(a.y, b.y) >= all.top && Math.min(a.y, b.y) <= all.bottom;
        }
        if (!near) return inside(corners, all.centerX(), all.centerY());
        for (KeyedPdfAnnotation a : whole) for (PdfObject o : ((StampAnnotation) a.getAnnotation()).getPdfObjects()) {
            List<PathPdfObject.PathInput> l = ((PathPdfObject) o).getInputs();
            float sx = 0, sy = 0, x = 0, y = 0;
            for (int i = 0; i <= l.size(); i++) { // each outline is closed at its end
                boolean start = i == l.size() || l.get(i).getCommand() == PathPdfObject.PathInput.MOVE_TO;
                if (!start || i > 0) {
                    float tx = start ? sx : l.get(i).getX(), ty = start ? sy : l.get(i).getY();
                    int n = Math.max(1, (int) Math.ceil(Math.hypot(tx - x, ty - y))); // a point apart, so a loop that cuts between two corners is seen
                    for (int k = 1; k <= n; k++) if (!inside(corners, x + (tx - x) * k / n, y + (ty - y) * k / n)) return false;
                    x = tx;
                    y = ty;
                }
                if (start && i < l.size()) { x = sx = l.get(i).getX(); y = sy = l.get(i).getY(); }
            }
        }
        return true;
    }

    /** Whether the loop goes around a place. A place it goes around twice counts too, as where its end laps over its start. */
    private static boolean inside(List<PointF> corners, float x, float y) {
        int turns = 0;
        for (int i = 0, j = corners.size() - 1; i < corners.size(); j = i++) {
            PointF a = corners.get(i), b = corners.get(j);
            if (a.y > y != b.y > y && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) turns += a.y > b.y ? 1 : -1;
        }
        return turns != 0;
    }

    private static RectF bounds(StampAnnotation a) {
        RectF r = null;
        for (PdfObject o : a.getPdfObjects()) for (PathPdfObject.PathInput p : ((PathPdfObject) o).getInputs()) {
            if (r == null) r = new RectF(p.getX(), p.getY(), p.getX(), p.getY()); else r.union(p.getX(), p.getY());
        }
        return r;
    }

    private static StampAnnotation moved(StampAnnotation a, float dx, float dy) {
        RectF b = new RectF(a.getBounds());
        b.offset(dx, dy);
        List<PdfObject> objects = new ArrayList<>();
        for (PdfObject o : a.getPdfObjects()) {
            PathPdfObject p = (PathPdfObject) o;
            List<PathPdfObject.PathInput> in = new ArrayList<>(p.getInputs().size());
            for (PathPdfObject.PathInput i : p.getInputs()) in.add(new PathPdfObject.PathInput(i.getX() + dx, i.getY() + dy, i.getCommand()));
            objects.add(new PathPdfObject(p.getBrushColor(), p.getBrushWidth(), in));
        }
        return new StampAnnotation(a.getPageNum(), b, objects);
    }

    /** While they're dragged, this draws them, so the library's view leaves them out. */
    private void hide(boolean hidden) {
        if (all == null || home.ink() == null) return;
        SparseArray<List<KeyedPdfAnnotation>> rest = new SparseArray<>();
        for (Integer p : all.keySet()) {
            List<KeyedPdfAnnotation> l = new ArrayList<>(all.get(p));
            if (p == page) {
                java.util.Set<String> mine = new java.util.HashSet<>();
                for (KeyedPdfAnnotation a : picked) mine.add(a.getKey());
                l.removeIf(a -> mine.contains(a.getKey()));
                if (!hidden) l.addAll(picked);
            }
            rest.put(p, l);
        }
        home.ink().updateDisplayState(new PdfViewportState(first, count, at.clone(), zoom), rest);
    }

    float zoom() { return zoom; }
    /** The page at a place on the screen, or -1. */
    int pageAt(float x, float y) { for (int i = 0; i < at.size(); i++) if (at.valueAt(i).contains(x, y)) return at.keyAt(i); return -1; }
    /** Where the page at a place on the screen lies, or null. */
    RectF pageAround(float x, float y) { int p = pageAt(x, y); return p < 0 ? null : at.get(p); }
    PointF on(int p, float x, float y) { RectF r = at.get(p); return new PointF((x - r.left) / zoom, (y - r.top) / zoom); }

    @Override protected void onDraw(Canvas c) {
        if (loop != null) c.drawPath(loop, line);
        RectF r = at.get(page);
        if (box == null || r == null) return;
        Matrix m = new Matrix();
        m.postTranslate(dx, dy);
        m.postScale(zoom, zoom);
        m.postTranslate(r.left, r.top);
        if (dragging || dx != 0 || dy != 0) {
            c.save();
            c.concat(m);
            for (KeyedPdfAnnotation a : picked) for (PdfObject o : ((StampAnnotation) a.getAnnotation()).getPdfObjects()) {
                PathPdfObject p = (PathPdfObject) o;
                Path path = new Path();
                for (PathPdfObject.PathInput i : p.getInputs()) if (i.getCommand() == PathPdfObject.PathInput.MOVE_TO) path.moveTo(i.getX(), i.getY()); else path.lineTo(i.getX(), i.getY());
                stroke.setColor(p.getBrushColor());
                c.drawPath(path, stroke);
            }
            c.restore();
        }
        RectF b = new RectF(box);
        m.mapRect(b);
        b.inset(-6 * dp, -6 * dp);
        c.drawRoundRect(b, 5 * dp, 5 * dp, fill);
        c.drawRoundRect(b, 5 * dp, 5 * dp, line);
    }
}

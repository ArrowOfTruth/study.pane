package study.pane.app;

import android.graphics.Bitmap;
import android.graphics.RectF;
import androidx.ink.authoring.InProgressStrokeId;
import androidx.ink.authoring.InProgressStrokesFinishedListener;
import androidx.ink.authoring.InProgressStrokesView;
import androidx.ink.brush.Brush;
import androidx.ink.brush.BrushBehavior;
import androidx.ink.brush.BrushFamily;
import androidx.ink.brush.BrushPaint;
import androidx.ink.brush.BrushTip;
import androidx.ink.brush.SelfOverlap;
import androidx.ink.strokes.Stroke;
import androidx.ink.strokes.StrokeInput;
import androidx.ink.strokes.StrokeInputBatch;
import androidx.pdf.annotation.content.KeyedPdfAnnotation;
import androidx.pdf.annotation.content.PathPdfObject;
import androidx.pdf.annotation.content.PdfAnnotation;
import androidx.pdf.annotation.content.PdfObject;
import androidx.pdf.annotation.content.StampAnnotation;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.function.BiConsumer;

/** A pencil that shades. Every page has the same paper: a fixed grain of high and low spots. A stroke colors the spots it reaches, the
 *  high ones first and more of them the harder it's pressed, so going over a place again darkens it. Held upright it draws a line, and
 *  leaning over it a wide, soft band. While it's drawn, the ink library shows the grain as a picture; when the pen lifts, the same grain
 *  is cut into shapes, since that is all Google's PDF library can save. So a pencil stroke is ink like any other, in any PDF viewer. */
final class Pencil implements InProgressStrokesFinishedListener {
    private static final float STEP = 0.4f; // points between two samples of the paper
    private static final int PAPER = 512; // samples, then the grain repeats
    /** Where leaning starts to widen the line, and where it's at its widest: radians from upright. Writing is mostly under the first. */
    private static final float LEAN = 0.82f, FLAT = 1.12f;
    private static final int TILE = 144; // samples: a large stroke is saved in squares of this size, since one can't be larger than about 1 MB
    private static final int WHOLE = 9_000; // corners a stroke may have and still be saved in one piece
    private static final float[] FROM = { 0.1f, 0.31f, 0.52f, 0.73f, 0.94f }; // see-through layers, each from this much darkness up, so gray builds in small steps
    private static final int[] INK = { 44, 48, 54, 64, 78 }; // how much each covers, of 255. All even: an odd one marks where a stroke begins (whole)
    private static final float ROUGH = 0.62f; // how much the grain counts beside the pressure: more looks like charcoal
    private static final String GRAIN = "pencil";
    private static final float[] paper = paper();
    private static final Map<String, BrushFamily> families = new HashMap<>();
    private static Bitmap picture;

    private final InProgressStrokesView view;
    private final InProgressStrokesFinishedListener theirs;
    private final Map<InProgressStrokeId, Integer> pages;
    private final BiConsumer<List<PdfAnnotation>, Stroke> then;
    private final java.util.concurrent.ExecutorService work = java.util.concurrent.Executors.newSingleThreadExecutor(); // one at a time, so strokes stay in order
    private int left; // strokes being cut into shapes

    /** `theirs` goes on taking every other stroke. `then` gets each finished pencil stroke, in one piece or several. */
    Pencil(InProgressStrokesView view, InProgressStrokesFinishedListener theirs, Map<InProgressStrokeId, Integer> pages, BiConsumer<List<PdfAnnotation>, Stroke> then) {
        this.view = view;
        this.theirs = theirs;
        this.pages = pages;
        this.then = then;
        view.setTextureBitmapStore(id -> GRAIN.equals(id) ? picture() : null);
        view.removeFinishedStrokesListener(theirs);
        view.addFinishedStrokesListener(this);
    }

    @Override public void onStrokesFinished(Map<InProgressStrokeId, Stroke> strokes) {
        Map<InProgressStrokeId, Stroke> rest = new LinkedHashMap<>(strokes), mine = new LinkedHashMap<>();
        for (Map.Entry<InProgressStrokeId, Stroke> e : strokes.entrySet()) if (families.containsValue(e.getValue().getBrush().getFamily())) { mine.put(e.getKey(), e.getValue()); rest.remove(e.getKey()); }
        if (!rest.isEmpty()) {
            if (left == 0) theirs.onStrokesFinished(rest);
            else { left++; work.execute(() -> main.post(() -> { left--; theirs.onStrokesFinished(rest); })); } // after the pencil stroke before it, so Undo goes in order
        }
        if (mine.isEmpty()) return;
        for (Map.Entry<InProgressStrokeId, Stroke> e : mine.entrySet()) { // beside the screen's own work, or the next stroke would wait for a large one
            Integer page = pages.get(e.getKey());
            left++;
            work.execute(() -> {
                List<PdfAnnotation> l = new ArrayList<>();
                try { if (page != null) l = shade(e.getValue(), page); } catch (RuntimeException | OutOfMemoryError x) { android.util.Log.e("pane", "pencil", x); }
                List<PdfAnnotation> done = l;
                main.post(() -> {
                    left--;
                    view.removeFinishedStrokes(java.util.Collections.singleton(e.getKey()));
                    if (!done.isEmpty()) then.accept(done, e.getValue());
                });
            });
        }
    }

    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());
    /** Whether a stroke isn't in the PDF yet. */
    boolean busy() { return left > 0; }
    void close() { work.shutdown(); }

    /** Make the paper ahead of the first stroke, which would wait for it. */
    static void ready() { new Thread(Pencil::picture).start(); }

    /** How wide it gets when it lies flat. */
    private static float flat(float width) { return Math.min(48, 8 + 6 * width); }

    // ---- while it's drawn

    static Brush brush(Ink i) {
        int level = Press.level();
        float w = i.width;
        BrushFamily f = families.computeIfAbsent(w + " " + level, name -> {
            float wide = flat(w);
            BrushTip tip = BrushTip.builder().setScaleX(wide / w / 2).setScaleY(wide / w / 2).setCornerRounding(1).setBehaviors(Arrays.asList( // the library lets a tip grow to twice its size, so it starts at half the widest
                Press.by(BrushBehavior.Source.TILT_IN_RADIANS, LEAN, FLAT, BrushBehavior.Target.SIZE_MULTIPLIER, 2 * w / wide, 2),
                Press.by(BrushBehavior.Source.TILT_IN_RADIANS, LEAN, FLAT, BrushBehavior.Target.OPACITY_MULTIPLIER, 1.3f, 0.6f),
                Press.by(BrushBehavior.Source.NORMALIZED_PRESSURE, 0, level == 0 ? 1 : Press.full(level) / 0.75f, BrushBehavior.Target.OPACITY_MULTIPLIER, level == 0 ? 0.9f : 0.35f, level == 0 ? 0.9f : 1.5f))).build();
            BrushPaint.TextureLayer grain = BrushPaint.TextureLayer.builder(GRAIN, PAPER * STEP, PAPER * STEP).setSizeUnit(BrushPaint.TextureSizeUnit.STROKE_COORDINATES)
                .setOrigin(BrushPaint.TextureOrigin.STROKE_SPACE_ORIGIN).setMapping(BrushPaint.TextureMapping.TILING).setWrapX(BrushPaint.TextureWrap.REPEAT).setWrapY(BrushPaint.TextureWrap.REPEAT).build();
            return new BrushFamily(tip, new BrushPaint(Arrays.asList(grain), new ArrayList<>(), SelfOverlap.ANY), "pencil " + name);
        });
        return Brush.createWithColorIntArgb(f, i.color, i.width, 0.1f);
    }

    /** The paper as the ink library wants it: white, and see-through where a middling stroke wouldn't reach. */
    static synchronized Bitmap picture() {
        if (picture != null) return picture;
        int k = 2, n = PAPER * k;
        int[] px = new int[n * n];
        for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
            float g = between(x / (float) k, y / (float) k), a = 1;
            for (int l = 0; l < INK.length; l++) a *= 1 - INK[l] / 255f * Math.max(0, Math.min(1, 0.5f + (0.62f - ROUGH * (g - 0.35f) - FROM[l]) * 9));
            px[y * n + x] = Math.round(255 * (1 - a)) << 24 | 0xffffff;
        }
        return picture = Bitmap.createBitmap(px, n, n, Bitmap.Config.ARGB_8888);
    }

    // ---- the paper

    /** Smooth noise that repeats without a seam, evened out so that a share x of it is under x. */
    private static float[] paper() {
        int n = PAPER * PAPER;
        Random r = new Random(18);
        float[] a = new float[n], b = new float[n];
        for (int i = 0; i < n; i++) a[i] = (float) r.nextGaussian();
        float[] w = new float[9];
        for (int i = 0; i < 9; i++) w[i] = (float) Math.exp(-(i - 4) * (i - 4) / (2 * 0.9 * 0.9));
        for (int pass = 0; pass < 2; pass++) { // across, then down
            for (int y = 0; y < PAPER; y++) for (int x = 0; x < PAPER; x++) {
                float s = 0;
                for (int i = 0; i < 9; i++) s += w[i] * (pass == 0 ? a[y * PAPER + (x + i - 4 & PAPER - 1)] : a[(y + i - 4 & PAPER - 1) * PAPER + x]);
                b[y * PAPER + x] = s;
            }
            float[] t = a; a = b; b = t;
        }
        long[] order = new long[n]; // each height above its place, so sorting is quick
        for (int i = 0; i < n; i++) order[i] = (long) (a[i] * 1e6f) << 32 | i;
        Arrays.sort(order);
        for (int i = 0; i < n; i++) b[(int) order[i]] = i / (float) n;
        return b;
    }

    private static float at(int x, int y) { return paper[(y & PAPER - 1) * PAPER + (x & PAPER - 1)]; }
    private static float between(float x, float y) {
        int i = (int) Math.floor(x), j = (int) Math.floor(y);
        float u = x - i, v = y - j;
        return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
    }

    // ---- when the pen lifts

    /** How hard it counts as pressed, from 0 to 1. */
    private static float force(float p) { int l = Press.level(); return l == 0 ? 0.5f : Math.min(1, p * 0.75f / Press.full(l)); }

    private static float mix(float a, float b, float t) { return a + (b - a) * t; }
    private static float ease(float t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }

    /** How dark the stroke is at each sample of the paper, then the shapes of the spots it reaches. */
    static List<PdfAnnotation> shade(Stroke stroke, int page) {
        StrokeInputBatch in = stroke.getInputs();
        int n = in.getSize();
        List<PdfAnnotation> out = new ArrayList<>();
        if (n == 0) return out;
        float w = stroke.getBrush().getSize(), wide = flat(w);
        float[][] p = new float[n][]; // x, y, width, darkness, lean
        float x0 = Float.MAX_VALUE, y0 = x0, x1 = -x0, y1 = -x0;
        for (int i = 0; i < n; i++) {
            StrokeInput s = in.get(i);
            float lean = s.hasTilt() ? Math.max(0, Math.min(1, (s.getTiltRadians() - LEAN) / (FLAT - LEAN))) : 0, press = s.hasPressure() ? force(s.getPressure()) : 0.5f, r = mix(w, wide, lean);
            p[i] = new float[] { s.getX(), s.getY(), r, mix(0.55f + 0.75f * press, 0.2f + 0.7f * press, lean), lean };
            x0 = Math.min(x0, s.getX() - r / 2);
            x1 = Math.max(x1, s.getX() + r / 2);
            y0 = Math.min(y0, s.getY() - r / 2);
            y1 = Math.max(y1, s.getY() + r / 2);
        }
        int left = (int) Math.floor(x0 / STEP) - 2, top = (int) Math.floor(y0 / STEP) - 2, wd = (int) Math.ceil(x1 / STEP) + 3 - left, hg = (int) Math.ceil(y1 / STEP) + 3 - top;
        float[] now = new float[wd * hg], best = new float[wd * hg], rest = new float[wd * hg], apart = new float[wd * hg], last = new float[wd * hg]; // this pass over a spot, the darkest before it, the others, how separate this one is from them, and how far along the stroke was then
        Arrays.fill(last, -1e9f);
        float far = 0;
        for (int i = 0; i < n; i++) {
            float[] b = p[i], a = i == 0 ? b : p[i - 1];
            float len = (float) Math.hypot(b[0] - a[0], b[1] - a[1]);
            int parts = Math.max(1, (int) Math.ceil(len / Math.max(0.35f, Math.min(a[2], b[2]) * 0.12f)));
            for (int k = i == 0 ? parts : 1; k <= parts; k++) {
                float t = k / (float) parts;
                dab(now, best, rest, apart, last, wd, hg, mix(a[0], b[0], t) / STEP - left, mix(a[1], b[1], t) / STEP - top, mix(a[2], b[2], t), mix(a[3], b[3], t), mix(a[4], b[4], t), far + len * t);
            }
            far += len;
        }
        for (int i = 0; i < now.length; i++) {
            float d = Math.max(now[i], best[i]) + 0.5f * (rest[i] + apart[i] * Math.min(now[i], best[i]));
            now[i] = d < 0.55f ? d : 0.55f + 0.57f * (1 - (float) Math.exp((0.55f - d) / 0.57f)); // graphite only gets so dark, and the grain still shows
        }

        int color = stroke.getBrush().getColorIntArgb() & 0xffffff;
        List<List<PathPdfObject.PathInput>> whole = new ArrayList<>();
        int corners = 0;
        for (float from : FROM) { List<PathPdfObject.PathInput> l = new ArrayList<>(); trace(now, wd, left, top, 0, 0, wd - 1, hg - 1, from, l); whole.add(l); corners += l.size(); }
        if (corners <= WHOLE) { add(out, whole, color, w, page); return out; }
        for (int y = 0; y < hg - 1 + TILE; y += TILE) for (int x = 0; x < wd - 1 + TILE; x += TILE) {
            List<List<PathPdfObject.PathInput>> tile = new ArrayList<>();
            for (int i = 0; i < FROM.length; i++) { // each layer's squares lie a little further up and left, so their edges don't add up to a line you can see
                int by = i * TILE / FROM.length;
                List<PathPdfObject.PathInput> l = new ArrayList<>();
                trace(now, wd, left, top, Math.max(0, x - by), Math.max(0, y - by), Math.min(wd - 1, x + TILE - by), Math.min(hg - 1, y + TILE - by), FROM[i], l);
                tile.add(l);
            }
            add(out, tile, color, w, page);
        }
        return out;
    }

    /** One touch of the tip: soft at the edge, softer the more it leans. */
    private static void dab(float[] now, float[] best, float[] rest, float[] apart, float[] last, int wd, int hg, float cx, float cy, float width, float dark, float lean, float far) {
        float r = (width / 2 + 0.3f) / STEP, core = mix(0.55f, 0.4f, lean), again = 1.6f * width + 2;
        for (int y = Math.max(0, (int) Math.ceil(cy - r)); y <= Math.min(hg - 1, (int) (cy + r)); y++) for (int x = Math.max(0, (int) Math.ceil(cx - r)); x <= Math.min(wd - 1, (int) (cx + r)); x++) {
            float q = (float) Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) / r;
            if (q >= 1) continue;
            int i = y * wd + x;
            if (far - last[i] > again) {
                rest[i] += apart[i] * Math.min(now[i], best[i]);
                best[i] = Math.max(now[i], best[i]);
                now[i] = 0;
                apart[i] = ease((far - last[i] - again) / (3 * again)); // little by little, or a turn leaves a hard line
            } // it had been away, and came over this spot again
            last[i] = far;
            now[i] = Math.max(now[i], dark * (1 - ease((q - core) / (1 - core))));
        }
    }

    private static void add(List<PdfAnnotation> out, List<List<PathPdfObject.PathInput>> layers, int color, float width, int page) {
        List<PdfObject> objects = new ArrayList<>();
        RectF b = null;
        for (int l = 0; l < layers.size(); l++) {
            if (layers.get(l).isEmpty()) continue;
            objects.add(new PathPdfObject(INK[l] + (out.isEmpty() && objects.isEmpty() ? 1 : 0) << 24 | color, width, layers.get(l)));
            for (PathPdfObject.PathInput i : layers.get(l)) if (b == null) b = new RectF(i.getX(), i.getY(), i.getX(), i.getY()); else b.union(i.getX(), i.getY());
        }
        if (b == null) return;
        b.inset(-1, -1); // room to spare, or the edge is shaved off where two squares meet
        out.add(new StampAnnotation(page, b, objects));
    }

    /** A page's strokes, each whole: the pieces a large pencil stroke was saved in are together again. They're next to each other in
     *  the PDF, and only the first has the odd number. */
    static List<List<KeyedPdfAnnotation>> whole(List<KeyedPdfAnnotation> page) {
        List<List<KeyedPdfAnnotation>> out = new ArrayList<>();
        int color = -1; // of the pencil stroke the last piece belongs to
        for (KeyedPdfAnnotation a : page) {
            int c = a.getAnnotation() instanceof StampAnnotation ? lead((StampAnnotation) a.getAnnotation()) : 0, rgb = c & 0xffffff;
            if (c != 0 && (c >>> 24 & 1) == 0 && rgb == color) { out.get(out.size() - 1).add(a); continue; }
            color = c == 0 ? -1 : rgb;
            List<KeyedPdfAnnotation> l = new ArrayList<>();
            l.add(a);
            out.add(l);
        }
        return out;
    }

    /** The first layer's color, or 0 when it isn't from a pencil. */
    private static int lead(StampAnnotation a) {
        int first = 0;
        for (PdfObject o : a.getPdfObjects()) {
            if (!(o instanceof PathPdfObject)) return 0;
            int c = ((PathPdfObject) o).getBrushColor(), cover = c >>> 24 & ~1;
            boolean ours = false;
            for (int i : INK) ours |= i == cover;
            if (!ours) return 0;
            if (first == 0) first = c;
        }
        return first;
    }

    /** The outlines of the spots the stroke reaches in one square: where its darkness and the paper are even. Each cell between four
     *  samples gives a bit of outline from one of its sides to another, and the bits are then followed from side to side. */
    private static void trace(float[] dark, int wd, int left, int top, int ax, int ay, int bx, int by, float from, List<PathPdfObject.PathInput> out) {
        if (bx <= ax || by <= ay) return;
        int w = bx - ax + 3, h = by - ay + 3; // with a rim of blank paper, laid right on the edge, that closes every outline
        float[] f = new float[w * h];
        boolean any = false;
        Arrays.fill(f, -1);
        for (int y = ay; y <= by; y++) for (int x = ax; x <= bx; x++) {
            float d = dark[y * wd + x];
            if (d <= 0) continue;
            float v = d - ROUGH * (at(x + left, y + top) - 0.35f) - from;
            f[(y - ay + 1) * w + x - ax + 1] = v == 0 ? 1e-6f : v;
            any |= v >= 0;
        }
        if (!any) return;
        int[] next = new int[w * h * 2];
        Arrays.fill(next, -1);
        int[] c = new int[4], e = new int[4];
        for (int y = 0; y < h - 1; y++) for (int x = 0; x < w - 1; x++) {
            int i = y * w + x;
            c[0] = i; c[1] = i + 1; c[2] = i + w + 1; c[3] = i + w;
            boolean a = f[c[0]] > 0, b = f[c[1]] > 0, g = f[c[2]] > 0, j = f[c[3]] > 0;
            if (a == b && b == g && g == j) continue;
            e[0] = i * 2; e[1] = (i + 1) * 2 + 1; e[2] = (i + w) * 2; e[3] = i * 2 + 1; // the sides, by their first corner: across even, down odd
            for (int s = 0; s < 4; s++) {
                if (!(f[c[s]] > 0) || f[c[(s + 1) % 4]] > 0) continue; // from where the outline leaves the spot to where it comes back
                int t = (s + 1) % 4;
                while (f[c[(t + 1) % 4]] <= 0) t = (t + 1) % 4;
                next[e[s]] = e[t];
            }
        }
        float[] loop = new float[1024];
        for (int s = 0; s < next.length; s++) {
            if (next[s] < 0) continue;
            int n = 0;
            for (int i = s; next[i] >= 0; ) {
                int to = next[i], one = i / 2, two = one + (i % 2 == 0 ? 1 : w);
                next[i] = -1;
                float t = f[one] / (f[one] - f[two]);
                if (n + 2 > loop.length) loop = Arrays.copyOf(loop, n * 2);
                loop[n++] = (left + ax + mix(rim(one % w, w), rim(two % w, w), t)) * STEP;
                loop[n++] = (top + ay + mix(rim(one / w, h), rim(two / w, h), t)) * STEP;
                i = to;
            }
            corners(loop, n / 2, out);
        }
    }

    private static float rim(int i, int n) { return Math.max(0, Math.min(n - 3, i - 1)); }

    /** Keep the corners that matter: one that's nearly on the line between its neighbors adds size and nothing to see. */
    private static void corners(float[] l, int n, List<PathPdfObject.PathInput> out) {
        float area = 0;
        for (int i = 0, j = n - 1; i < n; j = i++) area += l[j * 2] * l[i * 2 + 1] - l[i * 2] * l[j * 2 + 1];
        if (n < 3 || Math.abs(area) < 0.1f) return;
        float px = l[0], py = l[1];
        out.add(new PathPdfObject.PathInput(px, py, PathPdfObject.PathInput.MOVE_TO));
        float slack = 0;
        for (int i = 1; i < n; i++) {
            float x = l[i * 2], y = l[i * 2 + 1], qx = l[(i + 1) % n * 2], qy = l[(i + 1) % n * 2 + 1], d = (float) Math.hypot(qx - px, qy - py);
            slack += d == 0 ? 0 : ((qx - px) * (y - py) - (qy - py) * (x - px)) / d;
            if (Math.abs(slack) < 0.08f) continue;
            slack = 0;
            out.add(new PathPdfObject.PathInput(px = x, py = y, PathPdfObject.PathInput.LINE_TO));
        }
    }
}

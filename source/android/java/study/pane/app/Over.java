package study.pane.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.SparseArray;
import android.view.View;
import java.io.File;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The answers laid over the wksht: each answer page exactly over its question page, wherever that is on the screen. */
final class Over extends View {
    private static final int WIDEST = 4096;
    private final ExecutorService work = Executors.newSingleThreadExecutor(); // the only thread that touches the PDF
    private final Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG), white = new Paint();
    private final SparseArray<RectF> at = new SparseArray<>();
    private final SparseArray<Bitmap> drawn = new SparseArray<>();
    private final SparseArray<Integer> asked = new SparseArray<>(); // page -> the width being drawn
    private final File file;
    private PdfRenderer pdf;

    Over(Context c, File answers) {
        super(c);
        file = answers;
        white.setColor(Color.WHITE);
        setVisibility(GONE);
    }

    boolean on() { return getVisibility() == VISIBLE; }

    /** Where each question page is now, in this view. */
    void place(SparseArray<RectF> pages, int first, int count) {
        at.clear();
        for (int i = 0; i < pages.size(); i++) {
            int p = pages.keyAt(i);
            if (p >= first && p < first + count) at.put(p, new RectF(pages.valueAt(i)));
        }
        if (on()) { draw(); invalidate(); }
    }

    void show(boolean on) {
        setVisibility(on ? VISIBLE : GONE);
        if (on) draw(); else { drawn.clear(); asked.clear(); }
    }

    /** Have the pages showing drawn, sharp enough for the size they are now. */
    private void draw() {
        for (int i = drawn.size() - 1; i >= 0; i--) if (at.get(drawn.keyAt(i)) == null) { asked.remove(drawn.keyAt(i)); drawn.removeAt(i); }
        for (int i = 0; i < at.size(); i++) {
            int p = at.keyAt(i), w = Math.min(WIDEST, Math.round(at.valueAt(i).width()));
            Integer had = asked.get(p);
            if (w <= 0 || had != null && had >= w * 0.9 && had <= w * 2) continue;
            asked.put(p, w);
            work.execute(() -> {
                Bitmap b = page(p, w);
                post(() -> { if (on() && at.get(p) != null && b != null) { drawn.put(p, b); invalidate(); } });
            });
        }
    }

    private Bitmap page(int p, int w) {
        try {
            if (pdf == null) pdf = new PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY));
            if (p >= pdf.getPageCount()) return null;
            try (PdfRenderer.Page page = pdf.openPage(p)) {
                Bitmap b = Bitmap.createBitmap(w, Math.max(1, Math.round((float) w * page.getHeight() / page.getWidth())), Bitmap.Config.ARGB_8888);
                b.eraseColor(Color.WHITE);
                page.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                return b;
            }
        } catch (IOException | RuntimeException | OutOfMemoryError e) { android.util.Log.w("pane", "answers", e); return null; }
    }

    @Override protected void onDraw(Canvas c) {
        for (int i = 0; i < at.size(); i++) {
            Bitmap b = drawn.get(at.keyAt(i));
            c.drawRect(at.valueAt(i), white);
            if (b != null) c.drawBitmap(b, null, at.valueAt(i), smooth);
        }
    }

    void close() {
        work.execute(() -> { if (pdf != null) pdf.close(); });
        work.shutdown();
    }
}

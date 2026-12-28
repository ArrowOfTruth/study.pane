package study.pane.app;

import android.view.MotionEvent;
import androidx.pdf.view.PdfView;
import androidx.pdf.view.fastscroll.FastScroller;

/** The library's handle at a page's right edge. It has the page's number beside it, which the bar says already, so it's out of sight except while you drag it. */
final class Grip {
    private static final int AWAY = -100_000; // px past the edge
    private final PdfView pdf;
    private final int beside;

    Grip(PdfView v) { pdf = v; beside = v.getFastScrollPageIndicatorMarginEnd(); show(false); }

    /** Each touch on the window, before the page gets it. */
    void touch(MotionEvent e) {
        int a = e.getActionMasked();
        if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) { show(false); return; }
        FastScroller f = a == MotionEvent.ACTION_DOWN ? pdf.getFastScroller() : null;
        if (f == null) return;
        int[] at = new int[2];
        pdf.getLocationInWindow(at);
        show(f.isPointOnThumb$pdf_viewer(e.getX() - at[0], e.getY() - at[1], pdf.getWidth()));
    }
    private void show(boolean on) { int to = on ? beside : AWAY; if (pdf.getFastScrollPageIndicatorMarginEnd() != to) pdf.setFastScrollPageIndicatorMarginEnd(to); }
}

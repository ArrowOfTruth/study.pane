package study.pane.app;

import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import androidx.pdf.ink.EditableDocumentViewModel;
import androidx.pdf.ink.EditablePdfViewerFragment;
import androidx.pdf.ink.state.AnnotationDrawingMode;
import kotlinx.coroutines.flow.MutableStateFlow;

/** The pen writes, and erases while its button is held. Fingers and a resting hand only move the page: the library would let them write. */
final class Hand implements View.OnTouchListener {
    private static final int BUTTONS = MotionEvent.BUTTON_STYLUS_PRIMARY | MotionEvent.BUTTON_STYLUS_SECONDARY | MotionEvent.BUTTON_SECONDARY | MotionEvent.BUTTON_TERTIARY;
    private final Sheet sheet;
    private final View.OnTouchListener popup, ink;
    private final androidx.pdf.ink.WetStrokesViewTouchHandler brush;
    private final MutableStateFlow<AnnotationDrawingMode> tool;
    private Edge edge;
    private float width; // of the line being drawn, in points
    private boolean pen, key, hover, loop, rub; // loop: the lasso has this stroke. rub: the eraser has it
    boolean samsung;

    @SuppressWarnings("unchecked")
    Hand(Sheet s) {
        sheet = s;
        popup = new androidx.pdf.ink.PopupDismissalTouchListener(s.annotationToolbar);
        ink = (View.OnTouchListener) History.get(EditablePdfViewerFragment.class, "pdfContentLayoutTouchListener", s);
        brush = (androidx.pdf.ink.WetStrokesViewTouchHandler) History.get(EditablePdfViewerFragment.class, "wetStrokesViewTouchHandler", s);
        tool = (MutableStateFlow<AnnotationDrawingMode>) History.get(EditableDocumentViewModel.class, "_drawingMode", s.model());
    }

    static boolean pen(MotionEvent e) { return e.getToolType(0) == MotionEvent.TOOL_TYPE_STYLUS || e.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER; }

    /** Whether the pen should erase: its eraser end, or its button, which pens tell about in different ways: with each touch, only
     *  while they hover, as a key, or with Samsung's own numbers. */
    private boolean held(MotionEvent e) { return samsung || key || hover || e.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER || (e.getButtonState() & BUTTONS) != 0; }
    void hover(MotionEvent e) { hover = (e.getButtonState() & BUTTONS) != 0; }
    boolean key(int k, boolean down) {
        if (k < KeyEvent.KEYCODE_STYLUS_BUTTON_PRIMARY || k > KeyEvent.KEYCODE_STYLUS_BUTTON_TAIL) return false;
        key = down;
        return true;
    }

    private void as(int action, View v, MotionEvent e) {
        MotionEvent x = MotionEvent.obtain(e);
        x.setAction(action);
        MotionEvent kept = edge == null ? x : edge.keep(x, width);
        ink.onTouch(v, kept);
        if (kept != x) kept.recycle();
        x.recycle();
    }

    // ---- while a save goes on beside the screen, or an Undo waits its turn, what the pen starts is kept, and done right after

    private final java.util.ArrayDeque<MotionEvent> kept = new java.util.ArrayDeque<>();
    private boolean holding;
    void hold(boolean on) {
        holding = on;
        if (!on) for (MotionEvent e; (e = kept.poll()) != null; e.recycle()) onTouch(sheet.part(androidx.pdf.viewer.fragment.R.id.pdfContentLayout), e);
    }

    @Override public boolean onTouch(View v, MotionEvent e) {
        if (holding && pen(e) && (!kept.isEmpty() || e.getActionMasked() == MotionEvent.ACTION_DOWN)) { kept.add(MotionEvent.obtain(e)); return true; }
        int a = e.getActionMasked();
        Lasso lasso = sheet.home().lasso;
        if (a == MotionEvent.ACTION_DOWN) {
            pen = pen(e) && !sheet.home().covered(); // over the answers, the pen moves the page too
            loop = pen && lasso.on() && !held(e);
            if (pen && !loop) lasso.clear();
        }
        if (popup.onTouch(v, e)) return true;
        if (loop) { if (sheet.home().pens.visible()) lasso.touch(e); return true; }
        if (!pen) return sheet.pdf.dispatchTouchEvent(e) || true;
        Rub eraser = sheet.home().rub;
        if (a == MotionEvent.ACTION_DOWN) {
            rub = held(e) || tool.getValue() instanceof AnnotationDrawingMode.EraserMode;
        } else if (a == MotionEvent.ACTION_MOVE && !rub && held(e)) { // pressed while writing: that stroke ends here, and stays
            as(MotionEvent.ACTION_UP, v, e);
            rub = true;
            MotionEvent x = MotionEvent.obtainNoHistory(e);
            x.setAction(MotionEvent.ACTION_DOWN);
            if (sheet.home().pens.visible()) eraser.touch(x);
            x.recycle();
            return true;
        }
        if (rub) {
            if (sheet.home().pens.visible()) eraser.touch(e);
            if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) hover = false;
            return true;
        }
        if (a == MotionEvent.ACTION_DOWN) { // the library has its own pen, which hardly feels pressure, and no pencil
            Ink i = sheet.home().pens.now();
            width = i == null ? 1 : i.width;
            if (edge == null) { edge = new Edge(lasso); edge.mind(brush, sheet.part(androidx.pdf.R.id.pdf_wet_strokes_view)); }
            if (i != null && !i.light) brush.setBrushForInking(i.kind.equals(Ink.LEAD) ? Pencil.brush(i) : Press.pen(i));
        }
        MotionEvent x = edge.keep(e, width);
        try { return ink.onTouch(v, x); } finally { if (x != e) x.recycle(); }
    }
}

package study.pane.app;

import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ProgressBar;
import androidx.ink.authoring.InProgressStrokesView;
import androidx.pdf.PdfDocument;
import androidx.pdf.PdfWriteHandle;
import androidx.pdf.ink.EditableDocumentViewModel;
import androidx.pdf.ink.EditablePdfViewerFragment;
import androidx.pdf.view.PdfView;
import androidx.test.espresso.idling.CountingIdlingResource;

/** The PDF itself: the library's own screen, with the app's undo, pencil, and page keys. */
public final class Sheet extends EditablePdfViewerFragment implements Lasso.Home {
    PdfView pdf;
    Grip grip;
    private final CountingIdlingResource strokes = new CountingIdlingResource("strokes"); // counts those started and not handed over

    History undo;
    Pencil lead;
    boolean ready;
    private int pages;

    EditableDocumentViewModel model() { return getDocumentViewModel(); }
    <T extends View> T part(int id) { return requireView().findViewById(id); }
    /** Whether anything was written or changed since the last save. */
    boolean changed() { return undo == null ? hasUnsavedChanges() : undo.changed(); }
    private int aim; // the page asked for last: it takes a moment to be there
    void go(int p) {
        if (!ready) return;
        aim = Math.max(0, Math.min(pages - 1, p));
        if (home().next >= 0) home().next = aim;
        Guard.sized(pdf, () -> pdf.scrollToPage(aim));
    }
    /** Make the page as high as the screen, or as wide. What's in the middle stays there, as far as the page's edges allow. */
    void fit(boolean high) { fit(high, -1); }
    /** Where you are in it, for opening it again there. */
    void spot(android.content.Intent i) { i.putExtra("zoom", pdf.getZoom()).putExtra("x", pdf.getScrollX()).putExtra("y", pdf.getScrollY()); }
    /** And go to this page, unless it's higher than the screen: then the part you were at counts. */
    void fit(boolean high, int to) {
        if (!ready) return;
        if (drawing()) { pdf.postDelayed(() -> { if (isAdded()) fit(high, to); }, 40); return; } // the last stroke gets to its page first
        android.graphics.RectF r = home().lasso.page(page());
        float w = pdf.getWidth(), h = pdf.getHeight(), z = pdf.getZoom();
        if (r == null || r.isEmpty() || w == 0 || h == 0) return;
        float zoom = Math.max(pdf.getMinZoom(), Math.min(pdf.getMaxZoom(), z * (high ? h / r.height() : w / r.width()))), k = zoom / z;
        float x = along((r.left + pdf.getScrollX()) * k, r.width() * k, w, (w / 2 - r.left) / r.width()), y = along((r.top + pdf.getScrollY()) * k, r.height() * k, h, (h / 2 - r.top) / r.height());
        home().fitted = high;
        home().lasso.clear();
        pdf.setZoom(zoom);
        pdf.scrollTo(Math.round(x), Math.round(y));
        if (to >= 0 && r.height() * k <= h + 1) go(to);
    }
    /** Whether it has its size, and no other is on its way. */
    boolean sized() { return pdf.getWidth() > 0 && pdf.getHeight() > 0 && !((View) home().state.getParent()).isLayoutRequested() && !pdf.isLayoutRequested(); }
    /** Where to scroll to: a page that fits in the middle, and a longer one with the same spot of it in the middle. */
    private static float along(float page, float size, float room, float spot) {
        return size <= room + 1 ? page - (room - size) / 2 : Math.max(page, Math.min(page + size - room, page + spot * size - room / 2));
    }
    /** Undo, or redo. Each waits its turn, so they're done in the order they were pressed. What the pen starts after one waits for it too, or that would be what's undone. */
    void step(boolean forward) {
        if (undo == null) return;
        steps.add(forward);
        if (steps.size() == 1) next();
        pause();
        if (home() != null) home().able();
    }
    private final java.util.ArrayDeque<Boolean> steps = new java.util.ArrayDeque<>();
    private void next() {
        if (!isAdded()) { steps.clear(); return; }
        if (undo.busy() || home().writing || drawing() || home().rub.busy()) { pdf.postDelayed(this::next, 40); return; } // a save, or the last step, goes first
        boolean forward = steps.remove();
        if (undo.can(forward)) { home().lasso.clear(); undo.step(forward); }
        if (steps.isEmpty()) pause(); else next();
    }
    private boolean beside; // a save goes on, beside the screen's own work: see apply()
    private void pause() { if (home() != null && home().hand != null) home().hand.hold(beside || !steps.isEmpty()); }
    private void saving(boolean on) { beside = on; pause(); }
    /** Whether a step waits its turn. */
    boolean waits() { return !steps.isEmpty(); }
    /** Whether one is about to be done: a save before then would be of the page without it. */
    boolean stepping() { return !steps.isEmpty() && !drawing() && !home().rub.busy(); }
    @Override public History undo() { return undo; }
    @Override public androidx.pdf.annotation.AnnotationsView ink() { return (androidx.pdf.annotation.AnnotationsView) History.get(EditablePdfViewerFragment.class, "annotationView", this); }
    @Override public boolean saving() { return home() == null || home().writing || drawing(); }

    WkshtActivity home() { return (WkshtActivity) getActivity(); }
    /** Whether strokes are still in the live layer. The library hands them to the PDF a moment after the pen lifts, and a save
     *  before then would lose them. (Its flush() does it at once, but can crash the pen's drawing.) */
    boolean drawing() { return !strokes.isIdleNow() || lead != null && lead.busy(); }

    /** The page that shows the most, and the first of them when some show as much. */
    int page() {
        if (pdf != null && pdf.getHeight() > 0) here = ReadActivity.Page.most(home().lasso.at, pdf.getFirstVisiblePage(), pdf.getHeight(), aim);
        return here;
    }
    private int here; // the last it was with a real size: while a phone turns, nothing shows for a moment

    @Override public void onPdfViewCreated(PdfView v) { super.onPdfViewCreated(v); pdf = v; grip = new Grip(v); Guard.watch(v);
        v.addOnViewportChangedListener((first, count, at, zoom) -> { WkshtActivity h = home(); if (h == null || h.lasso == null) return;
            h.lasso.place(at, first, count, zoom);
            if (h.over != null) h.over.place(at, first, count);
            h.soon();
            h.paged();
        });
    }

    @Override public void onViewCreated(View v, Bundle old) {
        super.onViewCreated(v, old);
        v.<InProgressStrokesView>findViewById(androidx.pdf.R.id.pdf_wet_strokes_view).setInProgressStrokeCounter(strokes);
        Guard.still(v.findViewById(androidx.pdf.R.id.pdf_wet_strokes_view));
        annotationToolbar.setAreAnimationsEnabled$pdf_viewer(false);
        @SuppressWarnings("unchecked") java.util.Map<androidx.ink.authoring.InProgressStrokeId, Integer> on = (java.util.Map<androidx.ink.authoring.InProgressStrokeId, Integer>) History.get(EditablePdfViewerFragment.class, "strokeIdToPageNumMap", this);
        lead = new Pencil(v.findViewById(androidx.pdf.R.id.pdf_wet_strokes_view), (androidx.ink.authoring.InProgressStrokesFinishedListener) History.get(EditablePdfViewerFragment.class, "wetStrokesOnFinishedListener", this), on,
            (pieces, stroke) -> { if (undo != null) undo.add(pieces); });
        for (int id : new int[] { androidx.pdf.viewer.fragment.R.id.pdfLoadingProgressBar, androidx.pdf.viewer.fragment.R.id.savingProgressBar }) {
            ProgressBar b = v.findViewById(id);
            if (b != null) b.setIndeterminateDrawable(null); // a spinner
        }
        v.findViewById(androidx.pdf.viewer.fragment.R.id.pdfContentLayout).setOnTouchListener(home().hand = new Hand(this));
        home().buttons();
    }

    @Override public void onLoadDocumentSuccess(PdfDocument d) {
        super.onLoadDocumentSuccess(d);
        setEditModeEnabled(true);
        undo = new History(getDocumentViewModel());
        undo.also = home().lasso::page;
        undo.renamed = home().lasso::renamed;
        home().pens.begin();
        pages = d.getPageCount();
        ready = true;
        home().sections = new Sections(d);
        home().paged();
        home().quiet.requestFocus();
        android.content.Intent i = home().getIntent();
        int p = i.getBooleanExtra("beside", false) || i.getIntExtra("page", 0) < 1 ? home().place().getInt(home().paper.file().getName(), 0) : i.getIntExtra("page", 0) - 1; // a section's part of it, or where you were
        if (p > 0 && p < d.getPageCount()) { aim = p; pdf.post(() -> Guard.sized(pdf, () -> pdf.scrollToPage(p))); }
        if (i.hasExtra("zoom")) { // it opened again by itself, for a newer copy: everything as it was
            float z = i.getFloatExtra("zoom", 1);
            int x = i.getIntExtra("x", 0), y = i.getIntExtra("y", 0);
            if (i.hasExtra("high")) home().fitted = i.getBooleanExtra("high", false);
            if (home().film == null) pdf.post(() -> Guard.sized(pdf, () -> { pdf.setZoom(z); pdf.scrollTo(x, y); }));
            if (i.getBooleanExtra("hidden", false)) home().pens.hide();
            if (i.getBooleanExtra("answers", false)) home().answers();
            for (String n : new String[] { "zoom", "x", "y", "high", "hidden", "answers" }) i.removeExtra(n);
        }
        pdf.post(this::hideTools);
        pdf.post(() -> { if (isAdded() && home() != null) home().begin(p > 0 && p < pages ? p : 0); });
    }

    /** The library's own tool row goes out of sight, off the screen: the bar works it. And no view turns gray when a key is pressed. */
    private void hideTools() {
        annotationToolbar.setTranslationY(-20_000);
        annotationToolbar.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        annotationToolbar.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        plain(requireView());
    }

    static void plain(View v) {
        v.setDefaultFocusHighlightEnabled(false);
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) plain(((ViewGroup) v).getChildAt(i));
    }

    @Override public void onLoadDocumentError(Throwable e) {
        super.onLoadDocumentError(e);
        Opener.say(home(), "That wksht can't be opened: " + e.getMessage());
    }

    /** Put what was written into the PDF. Beside the screen's own work, unless the pen has only just been here or the wksht is put
     *  aside: then the library does it at once, and everything waits, so nothing that is still on its way can be lost. */
    void apply() {
        WkshtActivity h = home();
        if (h.hand == null || h.down || drawing() || !isResumed() || SystemClock.uptimeMillis() - h.lastPen < 2_000) { applyDraftEdits(); return; }
        saving(true);
        try { Saver.run(getDocumentViewModel(), this::applyDraftEdits); } catch (RuntimeException e) { saving(false); throw e; }
    }

    @Override public void onApplyEditsSuccess(PdfWriteHandle h) { if (undo != null) undo.after(); saving(false); home().write(h); }
    @Override public void onApplyEditsFailed(Throwable e) { saving(false); home().failed(e); }
}

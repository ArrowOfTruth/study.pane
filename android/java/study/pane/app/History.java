package study.pane.app;

import android.graphics.RectF;
import androidx.pdf.annotation.content.HighlightAnnotation;
import androidx.pdf.annotation.content.KeyedPdfAnnotation;
import androidx.pdf.annotation.content.PdfAnnotation;
import androidx.pdf.annotation.content.StampAnnotation;
import androidx.pdf.annotation.history.AnnotationRecordsHistoryImpl;
import androidx.pdf.annotation.history.AnnotationRecordsHistoryManager;
import androidx.pdf.annotation.manager.PdfAnnotationsManager;
import androidx.pdf.annotation.models.KeyedAnnotationRecord;
import androidx.pdf.annotation.operations.AnnotationOperationsTracker;
import androidx.pdf.annotation.registry.AnnotationHandleRegistry;
import androidx.pdf.ink.EditableDocumentViewModel;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.LinkedList;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.function.Consumer;
import java.util.function.IntSupplier;
import kotlinx.coroutines.flow.MutableStateFlow;

/** Undo and Redo that outlast a save. Google's library forgets both at each one, because a saved stroke gets a new name. So what
 *  could be undone is kept aside, and put back under the new names: a page's strokes are in the same order before and after. If
 *  they ever don't match, nothing is put back, and Undo starts over, as the library has it. Undo and Redo themselves are done here too:
 *  the library's lose a move, and put back an erased stroke that was already saved a second time. */
final class History {
    private static final int MOST = AnnotationRecordsHistoryManager.MAX_STACK_SIZE;
    private final EditableDocumentViewModel model;
    private List<KeyedAnnotationRecord> undo, redo, saved = new ArrayList<>(); // saved: what could be undone when the file was last right
    private Map<Integer, List<KeyedPdfAnnotation>> was;
    private final IdentityHashMap<KeyedAnnotationRecord, Move> moves = new IdentityHashMap<>();
    private boolean busy;
    private int saves;
    IntSupplier also = () -> -1; // a page whose strokes' new names someone else needs too
    Consumer<Map<String, String>> renamed = n -> { }; // told them after each save, or null when they aren't known

    /** Strokes moved together: each one before and after. Or drawn together, the pieces of one large pencil stroke: then there is no before. Or erased in one rub: no after. */
    private static final class Move { final List<KeyedPdfAnnotation> from, to; Move(List<KeyedPdfAnnotation> f, List<KeyedPdfAnnotation> t) { from = f; to = t; } }

    History(EditableDocumentViewModel m) { model = m; }

    /** Whether anything was written, erased, undone, or redone since the last save. */
    boolean changed() { return !same(stack("undoStack"), saved); }
    boolean busy() { return busy; }
    /** Whether there's something to undo, or to redo, right now. The library tells its buttons a moment later, and a tap in that moment would be lost. */
    boolean can(boolean forward) { return !stack(forward ? "redoStack" : "undoStack").isEmpty(); }
    int saves() { return saves; }

    /** Undo, or redo. */
    void step(boolean forward) {
        LinkedList<KeyedAnnotationRecord> from = stack(forward ? "redoStack" : "undoStack"), to = stack(forward ? "undoStack" : "redoStack");
        if (busy || from.isEmpty()) return;
        KeyedAnnotationRecord x = from.pop();
        to.push(x);
        flags();
        Move m = moves.get(x);
        KeyedPdfAnnotation a = x.getKeyedAnnotation();
        busy = true;
        Consumer<Boolean> then = ok -> { busy = false; draw(); };
        if (m != null && m.from.isEmpty()) all(m.to, 0, forward, then);
        else if (m != null && m.to.isEmpty()) all(m.from, 0, !forward, then);
        else if (m != null) change(forward ? m.to : m.from, 0, then);
        else if (x.getRecordType() == KeyedAnnotationRecord.Add.INSTANCE == forward) back(a, then);
        else Later.call(k -> manager().removeAnnotation(a.getKey(), (kotlin.coroutines.Continuation<? super PdfAnnotation>) (Object) k), (v, wrong) -> { if (wrong != null) android.util.Log.e("pane", "undo", wrong); then.accept(wrong == null); });
    }

    /** Move strokes: `from` is each as it is, `to` as it should be, under the same names. One step for Undo. */
    void move(List<KeyedPdfAnnotation> from, List<KeyedPdfAnnotation> to, Consumer<Boolean> then) {
        busy = true;
        change(to, 0, ok -> {
            busy = false;
            if (ok) {
                ((AnnotationRecordsHistoryManager) get(EditableDocumentViewModel.class, "recordsHistoryManager", model)).recordUpdate(from.get(0));
                moves.put(stack("undoStack").peek(), new Move(new ArrayList<>(from), new ArrayList<>(to)));
            }
            draw();
            then.accept(ok);
        });
    }

    /** Add a stroke that comes in one piece or several. One step for Undo. */
    void add(List<PdfAnnotation> pieces) {
        List<KeyedPdfAnnotation> l = new ArrayList<>();
        for (PdfAnnotation a : pieces) l.add(new KeyedPdfAnnotation(manager().addAnnotation(a), a));
        ((AnnotationRecordsHistoryManager) get(EditableDocumentViewModel.class, "recordsHistoryManager", model)).recordAdd(l.get(0));
        if (l.size() > 1) moves.put(stack("undoStack").peek(), new Move(new ArrayList<>(), l));
        draw();
    }

    /** Put all of these back, or take them away. */
    private void all(List<KeyedPdfAnnotation> l, int i, boolean back, Consumer<Boolean> then) {
        if (i == l.size()) { then.accept(true); return; }
        Consumer<Boolean> next = ok -> all(l, i + 1, back, then);
        if (back) back(l.get(i), next);
        else Later.call(k -> manager().removeAnnotation(l.get(i).getKey(), (kotlin.coroutines.Continuation<? super PdfAnnotation>) (Object) k), (v, wrong) -> next.accept(wrong == null));
    }

    // ---- the eraser. One rub, whatever it takes away, is one step for Undo, and nothing is saved or undone until it ends

    private List<KeyedPdfAnnotation> rubbed;
    private int going; // strokes on their way out

    void rubbing(boolean on) {
        if (on) { if (rubbed == null) rubbed = new ArrayList<>(); busy = true; return; }
        if (rubbed == null || going > 0) { if (going > 0) ending = true; return; }
        ending = false;
        List<KeyedPdfAnnotation> l = rubbed;
        rubbed = null;
        busy = false;
        if (l.isEmpty()) return;
        ((AnnotationRecordsHistoryManager) get(EditableDocumentViewModel.class, "recordsHistoryManager", model)).recordRemove(l.get(0));
        if (l.size() > 1) moves.put(stack("undoStack").peek(), new Move(l, new ArrayList<>()));
    }

    private boolean ending;
    void erase(List<KeyedPdfAnnotation> l) {
        going++;
        rubbed.addAll(l);
        all(l, 0, false, ok -> { going--; draw(); if (ending) rubbing(false); });
    }

    /** Give each stroke the shape it has in the list. */
    private void change(List<KeyedPdfAnnotation> list, int i, Consumer<Boolean> then) {
        if (i == list.size()) { then.accept(true); return; }
        KeyedPdfAnnotation a = list.get(i);
        Later.call(k -> manager().updateAnnotation(a.getKey(), a.getAnnotation(), (kotlin.coroutines.Continuation<? super PdfAnnotation>) (Object) k), (v, wrong) -> {
            if (wrong != null) { android.util.Log.e("pane", "move", wrong); then.accept(false); return; }
            change(list, i + 1, then);
        });
    }

    /** Put a stroke back. One that's in the saved PDF is only no longer removed, and never added again. */
    private void back(KeyedPdfAnnotation a, Consumer<Boolean> then) {
        AnnotationHandleRegistry names = (AnnotationHandleRegistry) get(MANAGER, "handleRegistry", manager());
        if (names.getSourceId(a.getKey()) == null) { manager().addAnnotation(a); then.accept(true); return; }
        ((AnnotationOperationsTracker) get(MANAGER, "operationsTracker", manager())).removeEntry(a.getKey());
        change(java.util.Collections.singletonList(a), 0, then); // it may have been moved before it was erased
    }

    /** Show the pages as they are now. */
    private void draw() {
        kotlin.ranges.IntRange r = (kotlin.ranges.IntRange) get(EditableDocumentViewModel.class, "visiblePageRange", model);
        model.fetchAnnotationsForPageRange$pdf_ink(r.getFirst(), r.getLast());
    }

    /** Note what can be undone, then save. If something is written meanwhile, note it again. */
    void before(Runnable save) { before(save, 5); }

    private void before(Runnable save, int tries) {
        List<KeyedAnnotationRecord> u = new ArrayList<>(stack("undoStack")), r = new ArrayList<>(stack("redoStack"));
        TreeSet<Integer> pages = new TreeSet<>();
        for (KeyedAnnotationRecord x : u) pages.add(x.getKeyedAnnotation().getAnnotation().getPageNum());
        for (KeyedAnnotationRecord x : r) pages.add(x.getKeyedAnnotation().getAnnotation().getPageNum());
        if (also.getAsInt() >= 0) pages.add(also.getAsInt());
        strokes(pages, now -> {
            if (now != null && tries > 0 && !(same(u, stack("undoStack")) && same(r, stack("redoStack")))) { before(save, tries - 1); return; }
            boolean ok = now != null && tries > 0;
            undo = ok ? u : null;
            redo = ok ? r : null;
            was = ok ? now : null;
            save.run();
        });
    }

    /** The library has saved, and forgotten: put back what could be undone. */
    void after() {
        saves++;
        saved = new ArrayList<>();
        busy = true; // until it's put back, there is nothing to undo or redo, and one pressed now would be lost
        fresh(this::back);
    }

    /** Google's library keeps a page's strokes as they were before the save, until another page's are asked for. So ask for another's. */
    private void fresh(Runnable then) {
        androidx.pdf.PdfDocument d = (androidx.pdf.PdfDocument) get(EditableDocumentViewModel.class, "editablePdfDocument", model);
        PdfAnnotationsManager m = manager();
        if (d == null || m == null) { then.run(); return; }
        kotlin.ranges.IntRange r = (kotlin.ranges.IntRange) get(EditableDocumentViewModel.class, "visiblePageRange", model);
        int other = r.getFirst() > 0 ? r.getFirst() - 1 : r.getLast() + 1;
        Later.call(k -> d.getAnnotationsForPage(other, (kotlin.coroutines.Continuation<? super List<KeyedPdfAnnotation>>) (Object) k), (v, wrong) -> {
            try { ((androidx.pdf.annotation.repository.AnnotationsRepository) get(MANAGER, "annotationsRepository", m)).clear(); }
            catch (RuntimeException e) { android.util.Log.e("pane", "undo", e); } // nothing may be saved until what's next has run
            then.run();
        });
    }

    private void back() {
        if (undo == null) { busy = false; moves.clear(); renamed.accept(null); draw(); return; }
        List<KeyedAnnotationRecord> u = undo, r = redo;
        undo = redo = null;
        busy = true;
        strokes(was.keySet(), now -> {
            busy = false;
            Map<String, String> names = now == null ? null : names(was, now);
            was = null;
            IdentityHashMap<KeyedAnnotationRecord, Move> old = new IdentityHashMap<>(moves);
            moves.clear();
            renamed.accept(names);
            draw(); // the screen still has the old names, and the eraser would look for them
            if (names == null) { android.util.Log.w("pane", "undo starts over"); return; }
            LinkedList<KeyedAnnotationRecord> undos = stack("undoStack"), redos = stack("redoStack");
            boolean fresh = !undos.isEmpty() || !redos.isEmpty(); // something was written since
            int room = Math.max(0, MOST - undos.size());
            for (KeyedAnnotationRecord x : u.subList(0, Math.min(room, u.size()))) saved.add(renamed(x, names, old));
            undos.addAll(saved);
            if (!fresh) for (KeyedAnnotationRecord x : r) redos.add(renamed(x, names, old));
            flags();
        });
    }

    private KeyedAnnotationRecord renamed(KeyedAnnotationRecord x, Map<String, String> names, Map<KeyedAnnotationRecord, Move> old) {
        KeyedAnnotationRecord y = new KeyedAnnotationRecord(x.getRecordType(), renamed(x.getKeyedAnnotation(), names));
        Move m = old.get(x);
        if (m != null) moves.put(y, new Move(renamed(m.from, names), renamed(m.to, names)));
        return y;
    }

    private static List<KeyedPdfAnnotation> renamed(List<KeyedPdfAnnotation> l, Map<String, String> names) {
        List<KeyedPdfAnnotation> out = new ArrayList<>();
        for (KeyedPdfAnnotation a : l) out.add(renamed(a, names));
        return out;
    }

    private static KeyedPdfAnnotation renamed(KeyedPdfAnnotation a, Map<String, String> names) { return new KeyedPdfAnnotation(names.getOrDefault(a.getKey(), a.getKey()), a.getAnnotation()); }

    /** Each stroke's name before the save -> after it. Null if they don't match up. */
    private static Map<String, String> names(Map<Integer, List<KeyedPdfAnnotation>> was, Map<Integer, List<KeyedPdfAnnotation>> now) {
        Map<String, String> out = new HashMap<>();
        for (Integer p : was.keySet()) {
            List<KeyedPdfAnnotation> a = was.get(p), b = now.get(p);
            if (b.size() < a.size()) return null;
            for (int i = 0; i < a.size(); i++) {
                if (!alike(a.get(i).getAnnotation(), b.get(i).getAnnotation())) return null;
                out.put(a.get(i).getKey(), b.get(i).getKey());
            }
        }
        return out;
    }

    private static boolean alike(PdfAnnotation a, PdfAnnotation b) {
        if (a.getClass() != b.getClass()) return false;
        RectF x = bounds(a), y = bounds(b);
        return x == null || y == null || Math.abs(x.centerX() - y.centerX()) < 3 && Math.abs(x.centerY() - y.centerY()) < 3; // points; saving rounds them
    }

    private static RectF bounds(PdfAnnotation a) {
        if (a instanceof StampAnnotation) return ((StampAnnotation) a).getBounds();
        if (!(a instanceof HighlightAnnotation)) return null;
        RectF all = new RectF();
        for (RectF r : ((HighlightAnnotation) a).getBounds()) all.union(r);
        return all;
    }

    /** Everything written on these pages, saved or not. Null if it can't be read. */
    void strokes(Iterable<Integer> pages, Consumer<Map<Integer, List<KeyedPdfAnnotation>>> then) { next(pages.iterator(), new HashMap<>(), then); }

    @SuppressWarnings("unchecked")
    private void next(Iterator<Integer> pages, Map<Integer, List<KeyedPdfAnnotation>> out, Consumer<Map<Integer, List<KeyedPdfAnnotation>>> then) {
        PdfAnnotationsManager m = manager();
        if (m == null) { then.accept(null); return; }
        if (!pages.hasNext()) { then.accept(out); return; }
        int p = pages.next();
        Later.call(k -> m.getAnnotations(p, (kotlin.coroutines.Continuation<? super List<KeyedPdfAnnotation>>) (Object) k), (v, wrong) -> {
            if (wrong != null) { android.util.Log.w("pane", "strokes", wrong); then.accept(null); return; }
            out.put(p, new ArrayList<>((List<KeyedPdfAnnotation>) v));
            next(pages, out, then);
        });
    }

    // ---- the library's own lists, which it keeps to itself

    private static final Class<?> MANAGER = androidx.pdf.annotation.manager.PdfDocumentAnnotationsManager.class;
    private PdfAnnotationsManager manager() { return (PdfAnnotationsManager) get(EditableDocumentViewModel.class, "annotationsManager", model); }

    private Object lists() {
        Object h = get(EditableDocumentViewModel.class, "recordsHistoryManager", model);
        return h == null ? null : get(AnnotationRecordsHistoryManager.class, "annotationRecordsHistory", h);
    }

    @SuppressWarnings("unchecked")
    private LinkedList<KeyedAnnotationRecord> stack(String name) {
        Object l = lists();
        return l == null ? new LinkedList<>() : (LinkedList<KeyedAnnotationRecord>) get(AnnotationRecordsHistoryImpl.class, name, l);
    }

    private void flags() {
        show("_canUndo", !stack("undoStack").isEmpty());
        show("_canRedo", !stack("redoStack").isEmpty());
    }

    @SuppressWarnings("unchecked")
    private void show(String name, boolean on) { ((MutableStateFlow<Boolean>) get(AnnotationRecordsHistoryImpl.class, name, lists())).setValue(on); }

    private static boolean same(List<?> a, List<?> b) {
        if (a.size() != b.size()) return false;
        Iterator<?> j = b.iterator();
        for (Object x : a) if (x != j.next()) return false;
        return true;
    }

    static Object get(Class<?> c, String field, Object of) {
        try {
            Field f = c.getDeclaredField(field);
            f.setAccessible(true);
            return f.get(of);
        } catch (ReflectiveOperationException e) { throw new IllegalStateException("Google's PDF library changed", e); }
    }
}

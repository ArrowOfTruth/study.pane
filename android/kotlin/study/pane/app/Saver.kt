package study.pane.app;

import android.os.Handler;
import android.os.Looper;
import androidx.pdf.EditablePdfDocument;
import androidx.pdf.EditsDraft;
import androidx.pdf.ink.EditableDocumentViewModel;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import kotlin.coroutines.Continuation;
import kotlin.coroutines.CoroutineContext;
import kotlin.coroutines.intrinsics.IntrinsicsKt;

/** Puts what was written into the PDF beside the screen's own work. Google's library does it on the main thread. With a large
 *  shaded area that's most of a second, and many on a device that's busy: nothing answers until then, what the pen does can get lost, and
 *  after five seconds Android offers to close the app.
 *  Whatever is written while it goes on would be lost, since the library then forgets all it had: so the pen has to wait (Hand.hold). */
final class Saver {
    private static final Handler main = new Handler(Looper.getMainLooper());

    /** Run the library's own save, with its PDF's slow step on another thread. The answer comes back on the main one. */
    static void run(EditableDocumentViewModel model, Runnable save) {
        EditablePdfDocument real = model.getEditablePdfDocument$pdf_ink();
        if (real == null) { save.run(); return; }
        model.setEditablePdfDocument$pdf_ink((EditablePdfDocument) Proxy.newProxyInstance(EditablePdfDocument.class.getClassLoader(), new Class<?>[] { EditablePdfDocument.class }, (p, m, a) -> {
            if (m.getName().equals("applyEdits")) return edits(real, (EditsDraft) a[0], a[1]);
            try { return m.invoke(real, a); } catch (InvocationTargetException e) { throw e.getCause(); }
        }));
        try { save.run(); } finally { model.setEditablePdfDocument$pdf_ink(real); } // the save has taken it by now
    }

    @SuppressWarnings("unchecked")
    private static Object edits(EditablePdfDocument real, EditsDraft what, Object k) {
        Continuation<Object> then = (Continuation<Object>) k, back = new Continuation<Object>() {
            @Override public CoroutineContext getContext() { return then.getContext(); }
            @Override public void resumeWith(Object r) { main.post(() -> then.resumeWith(r)); }
        };
        new Thread(() -> {
            Object r;
            try { r = real.applyEdits(what, (Continuation<? super java.util.List<String>>) (Object) back); }
            catch (Throwable e) { r = kotlin.ResultKt.createFailure(e); }
            if (r != IntrinsicsKt.getCOROUTINE_SUSPENDED()) back.resumeWith(r);
        }, "save").start();
        return IntrinsicsKt.getCOROUTINE_SUSPENDED();
    }
}

package study.pane.app;

import android.os.Handler;
import android.os.Looper;
import androidx.pdf.view.PdfView;
import java.util.Collections;
import java.util.Set;
import java.util.WeakHashMap;

/** Two things about Google's PDF library, version 1.0.0-beta01 (found 2026.12.23). Sent to a page while its view has no size yet, or for a moment none, as when a phone is turned,
 *  it makes the zoom 0: the page is lost, and a picture with no width or height closes the whole app, with whatever isn't saved yet. So go to a page only with sized().
 *  And if such a picture is still asked for, only that picture is lost, and it's asked for again. Every other error still closes the app, as it should. */
final class Guard {
    private static final Set<PdfView> views = Collections.newSetFromMap(new WeakHashMap<>());
    private static final Handler main = new Handler(Looper.getMainLooper());
    private static boolean on;
    private static int times;

    private Guard() { }

    /** Do this now, or as soon as the view has a size. */
    static void sized(PdfView v, Runnable then) {
        if (v.getWidth() > 0 && v.getHeight() > 0) { then.run(); return; }
        v.addOnLayoutChangeListener(new android.view.View.OnLayoutChangeListener() {
            @Override public void onLayoutChange(android.view.View x, int l, int t, int r, int b, int ol, int ot, int or, int ob) {
                if (r <= l || b <= t) return;
                v.removeOnLayoutChangeListener(this);
                v.post(() -> sized(v, then));
            }
        });
    }

    static boolean known(Throwable e) { return e instanceof IllegalArgumentException && "width and height must be > 0".equals(e.getMessage()); }

    /** Look after this one too. */
    static void watch(PdfView v) {
        views.add(v);
        if (on) return;
        on = true;
        Thread.UncaughtExceptionHandler was = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            if (t == Looper.getMainLooper().getThread() || !known(e)) { if (was != null) was.uncaughtException(t, e); return; }
            android.util.Log.w("pane", "a page's picture had no size; asking for it again");
            main.postDelayed(Guard::again, 300);
        });
    }

    /** Another zoom, by too little to see, makes the library draw its pages anew. */
    private static void again() {
        if (times++ > 20) return;
        for (PdfView v : views) if (v.isAttachedToWindow() && v.getWidth() > 0) v.setZoom(v.getZoom() * (times % 2 == 0 ? 0.9995f : 1.0005f));
    }
}

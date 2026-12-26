package study.pane.app;

import java.io.FileOutputStream;

/** Which marks the tests reached (tools/coverage.py). It's only in a copy of the app made for that, never in the one that goes out. */
final class Cov {
    interface Does<E extends Throwable> { void go() throws E; }
    interface Gives<T, E extends Throwable> { T get() throws E; }
    private static final java.util.BitSet had = new java.util.BitSet();
    private static FileOutputStream out;

    static synchronized void at(int n) {
        if (had.get(n)) return;
        had.set(n);
        try {
            String here = System.getenv("PANE_COVER");
            if (out == null) out = new FileOutputStream(here == null ? "/data/data/study.pane.app/cover.txt" : here + "/sync.txt", true);
            out.write((n + "\n").getBytes()); // at once: a test can end the app at any moment
        } catch (java.io.IOException e) { had.clear(n); }
    }
    static <E extends Throwable> void at(int n, Does<E> f) throws E { at(n); f.go(); }
    static <T, E extends Throwable> T at(int n, Gives<T, E> f) throws E { at(n); return f.get(); }
}

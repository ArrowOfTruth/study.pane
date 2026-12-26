package study.pane.app;

import android.content.Context;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;

/** The file of the wksht that's open, and how a save gets into its place: beside it first, checked, and then moved over it whole. Nothing of the screen is in here,
 *  so tests/sync/ tries it with three devices at once. */
final class Paper {
    interface Count { int of(File f) throws IOException; }

    private final Context c;
    private final Count count;
    private final int pages;
    private File file;
    private volatile String path; // null for the pen test's copy
    private boolean fresh; // there is no file of it yet: `file` is empty pages outside the synced folder
    private File blank; // a copy of the wksht from when nothing was written on it yet, if it was so when it was opened
    private long size, changed; // the file as last read or written here, to see a change from outside

    Paper(Context c, File file, String path, boolean fresh, Count count) throws IOException {
        this.c = c; this.file = file; this.path = path; this.fresh = fresh; this.count = count;
        seen();
        pages = count.of(file);
    }

    File file() { return file; }
    String path() { return path; }
    int pages() { return pages; }
    boolean fresh() { return fresh; }
    private void seen() { size = file.length(); changed = file.lastModified(); }

    /** Where a save is written first: the same disk as the wksht, but not a synced folder. */
    File beside(boolean copy) { return new File(copy ? file.getParentFile() : new File(Store.root(c), "study.pane"), file.getName() + ".tmp"); }

    /** Move a finished save over the wksht, once it's sure to be whole. If the wksht changed from outside meanwhile (a sync),
     *  that one stays, and this one goes beside it. Its name, or nothing when the wksht itself was saved. */
    String keep(File tmp) throws IOException {
        if (count.of(tmp) != pages) throw new IOException("the saved copy has the wrong number of pages");
        synchronized (Store.class) {
            if (fresh) return begin(tmp);
            boolean same = file.lastModified() == changed && file.length() == size;
            if (same) { // when all you wrote is erased again, the wksht is what it was, to the letter, and not one that only looks the same
                boolean written = Store.written(tmp);
                if (written && blank == null && !Store.written(file)) Files.copy(file.toPath(), (blank = File.createTempFile("blank", ".pdf", c.getCacheDir())).toPath(), StandardCopyOption.REPLACE_EXISTING);
                File was = blank != null ? blank : file;
                if (!written && was.isFile() && !Store.written(was)) Files.copy(was.toPath(), tmp.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            return into(same ? file : Store.beside(file), tmp);
        }
    }

    /** Its first save: now it gets its place. */
    private String begin(File tmp) throws IOException {
        if (!Store.written(tmp)) { tmp.delete(); return null; }
        File to = new File(Store.root(c), path);
        if (to.exists()) to = Store.beside(to); else Files.createDirectories(to.getParentFile().toPath());
        blank = file;
        fresh = false;
        return into(to, tmp);
    }

    /** Go on writing in that one. */
    private String into(File to, File tmp) throws IOException {
        boolean own = to.getName().equals(file.getName());
        Files.move(tmp.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        if (!own && path != null) path = path.substring(0, path.lastIndexOf('/') + 1) + to.getName();
        file = to;
        seen();
        return own ? null : to.getName();
    }

    void close() { if (blank != null) blank.delete(); }
}

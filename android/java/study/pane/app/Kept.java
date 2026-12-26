package study.pane.app;

import android.content.Context;
import android.net.Uri;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;

/** Wkshts with writing on them that gave way to another version, whichever way that came about: you chose the other one, or a newer one came from
 *  OneDrive, or it's gone there. Each stays here for 30 days, and Settings can put it back. They're outside the synced folder, so they never go to OneDrive. */
final class Kept {
    static final int DAYS = 30;

    /** One of them. Theirs: it was OneDrive's, and not this device's. */
    static final class One {
        final File file;
        final String path;
        final long when;
        final boolean theirs;
        One(File f) {
            String[] n = f.getName().split("\\.", 3);
            file = f; when = Long.parseLong(n[0]); theirs = n[1].equals("o"); path = Uri.decode(n[2]);
        }
        String name() { return path.substring(path.lastIndexOf('/') + 1); }
        /** Its place for Store.file, so the reader can open it. */
        String place() { return "kept/" + file.getName(); }
        String time() { return time(when); }
        static String time(long t) { return java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT).format(new java.util.Date(t)); }
    }

    static File dir(Context c) { return new File(c.getFilesDir(), "kept"); }

    /** Keep a copy. It throws when it can't, and then the wksht mustn't be replaced. */
    static synchronized void put(Context c, String path, File from, boolean theirs) throws IOException {
        String h = Sync.hash(from);
        for (One k : all(c)) if (k.path.equals(path) && k.file.length() == from.length() && Sync.hash(k.file).equals(h)) return; // that one is kept already
        Files.createDirectories(dir(c).toPath());
        long now = System.currentTimeMillis();
        File to;
        do to = new File(dir(c), now++ + "." + (theirs ? "o" : "t") + "." + Uri.encode(path)); while (to.exists());
        File tmp = new File(dir(c), "new.tmp");
        Files.copy(from.toPath(), tmp.toPath(), StandardCopyOption.REPLACE_EXISTING);
        if (!Sync.hash(tmp).equals(h)) throw new IOException("a copy of what you wrote couldn't be kept");
        Files.move(tmp.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE);
    }

    /** All of them, newest first. */
    static List<One> all(Context c) {
        List<One> out = new ArrayList<>();
        String[] in = dir(c).list();
        if (in != null) for (String n : in) if (n.matches("\\d+\\.[ot]\\..+")) out.add(new One(new File(dir(c), n)));
        out.sort((a, b) -> Long.compare(b.when, a.when));
        return out;
    }
    static One find(Context c, String name) { for (One k : all(c)) if (k.file.getName().equals(name)) return k; return null; }

    /** Put one back in its place, and so in OneDrive with the next sync. What's there now is kept in turn, if there's writing on it. False when that wksht is open. */
    static boolean back(Context c, One k) throws IOException {
        synchronized (Store.class) { // so a sync isn't just putting a newer one in its place
            if (k.path.equals(WkshtActivity.open())) return false;
            File to = new File(Store.here(c), k.path);
            if (to.isFile() && Store.written(to)) put(c, k.path, to, false);
            Files.createDirectories(to.toPath().getParent());
            Files.move(k.file.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            to.setLastModified(System.currentTimeMillis());
        }
        Sync.changed(c, k.path);
        return true;
    }

    /** Let go of the ones that are over 30 days old. */
    static synchronized void tidy(Context c) {
        for (One k : all(c)) if (System.currentTimeMillis() - k.when > DAYS * 86_400_000L) k.file.delete();
    }
}

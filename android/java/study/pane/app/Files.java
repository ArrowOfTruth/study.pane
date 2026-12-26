package study.pane.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Hands one file to the app it opens in (a study guide to Word, an update to Android), to read and never to change. */
public final class Files extends ContentProvider {
    static Uri uri(String path) {
        return new Uri.Builder().scheme("content").authority("study.pane.app.files").path(path).build();
    }

    private static String path(Uri uri) {
        String p = uri.getPath();
        return p == null ? "" : p.replaceFirst("^/+", "");
    }

    private File find(Uri uri) throws FileNotFoundException {
        File f = Store.file(getContext(), path(uri));
        if (f == null) throw new FileNotFoundException(path(uri));
        return f;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return Store.type(path(uri)); }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!mode.equals("r")) throw new FileNotFoundException("It can only be read");
        return ParcelFileDescriptor.open(find(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public Cursor query(Uri uri, String[] want, String selection, String[] args, String order) {
        File f = Store.file(getContext(), path(uri));
        if (want == null) want = new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE, "mime_type", "last_modified" };
        MatrixCursor c = new MatrixCursor(want, 1);
        if (f == null) return c;
        Object[] row = new Object[want.length];
        for (int i = 0; i < want.length; i++) {
            switch (want[i]) {
                case OpenableColumns.DISPLAY_NAME: row[i] = f.getName(); break;
                case OpenableColumns.SIZE: row[i] = f.length(); break;
                case "mime_type": row[i] = getType(uri); break;
                case "last_modified": row[i] = f.lastModified(); break;
                default: break;
            }
        }
        c.addRow(row);
        return c;
    }

    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}

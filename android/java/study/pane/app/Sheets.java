package study.pane.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.graphics.pdf.PdfRendererPreV;
import android.graphics.pdf.RenderParams;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.Base64;

/** A PDF whose pages can be drawn with what's written on them: to compare two (CompareActivity), and for the small picture of a class note. Android 15 changed the name of what does it. */
interface Sheets extends AutoCloseable {
    int pages();
    void draw(int page, Bitmap on);
    int[] size(int page);
    void close();

    static Sheets of(File f) throws IOException {
        ParcelFileDescriptor d = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        RenderParams all = new RenderParams.Builder(RenderParams.RENDER_MODE_FOR_DISPLAY)
            .setRenderFlags(RenderParams.FLAG_RENDER_STAMP_ANNOTATIONS | RenderParams.FLAG_RENDER_HIGHLIGHT_ANNOTATIONS | RenderParams.FLAG_RENDER_TEXT_ANNOTATIONS | RenderParams.FLAG_RENDER_FREETEXT_ANNOTATIONS).build();
        if (Build.VERSION.SDK_INT >= 35) {
            PdfRenderer r = new PdfRenderer(d);
            return new Sheets() {
                public int pages() { return r.getPageCount(); }
                public int[] size(int p) { try (PdfRenderer.Page x = r.openPage(p)) { return new int[] { x.getWidth(), x.getHeight() }; } }
                public void draw(int p, Bitmap b) { try (PdfRenderer.Page x = r.openPage(p)) { x.render(b, null, null, all); } }
                public void close() { r.close(); }
            };
        }
        PdfRendererPreV r = new PdfRendererPreV(d);
        return new Sheets() {
            public int pages() { return r.getPageCount(); }
            public int[] size(int p) { try (PdfRendererPreV.Page x = r.openPage(p)) { return new int[] { x.getWidth(), x.getHeight() }; } }
            public void draw(int p, Bitmap b) { try (PdfRendererPreV.Page x = r.openPage(p)) { x.render(b, null, null, all); } }
            public void close() { r.close(); }
        };
    }

    /** The first page of one, small, with what's written on it. It's drawn once for each time the file changes, and kept in the app's own cache. */
    static String picture(Context c, String path) {
        File f = Note.is(path) && WkshtActivity.can() ? Store.file(c, path) : null;
        if (f == null) return "";
        File dir = new File(c.getCacheDir(), "notes.pictures"), to = new File(dir, f.getName() + "." + f.lastModified() + "." + f.length() + ".jpg");
        try {
            if (!to.exists()) {
                dir.mkdirs();
                File[] all = dir.listFiles();
                if (all != null) for (File old : all) if (old.getName().startsWith(f.getName() + ".")) old.delete();
                Bitmap b;
                try (Sheets s = of(f)) {
                    int[] size = s.size(0);
                    b = Bitmap.createBitmap(360, 360 * size[1] / size[0], Bitmap.Config.ARGB_8888);
                    b.eraseColor(Color.WHITE);
                    s.draw(0, b);
                }
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                b.compress(Bitmap.CompressFormat.JPEG, 80, out);
                java.nio.file.Files.write(to.toPath(), out.toByteArray());
            }
            return "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(java.nio.file.Files.readAllBytes(to.toPath()));
        } catch (IOException | RuntimeException e) { return ""; }
    }
}

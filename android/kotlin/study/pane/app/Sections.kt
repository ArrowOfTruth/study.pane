package study.pane.app;

import android.app.AlertDialog;
import android.graphics.Typeface;
import android.text.SpannableStringBuilder;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.widget.ArrayAdapter;
import androidx.pdf.PdfDocument;
import androidx.pdf.content.PdfPageTextContent;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.IntConsumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The wksht's slides or sections, read from the title at the top of each page: "Slide 14: WKSHT Q 1/3: <title> (0:21:05–0:24:40)". */
final class Sections {
    private static final Pattern TITLE = Pattern.compile("^\\s*(.{1,60}?): WKSHT Q \\d+(?:/\\d+)?: (.+?)(?: \\(([^()]*\\d[^()]*)\\))?\\s*$");

    private static final class Section { String label, title, where; int first, pages; }

    private final List<Section> all = new ArrayList<>();
    private final int count;
    private int read;
    private Runnable more; // the list is open: show what's new in it

    Sections(PdfDocument d) { count = d.getPageCount(); next(d, 1); }

    private void next(PdfDocument d, int p) {
        read = p;
        if (more != null) more.run();
        if (p >= count) return;
        Later.call(k -> d.getPageContent(p, (kotlin.coroutines.Continuation<? super PdfDocument.PdfPageContent>) (Object) k), (v, wrong) -> {
            if (wrong != null && wrong.getClass().getSimpleName().contains("Cancel")) return;
            if (v != null) for (PdfPageTextContent t : ((PdfDocument.PdfPageContent) v).getTextContents()) if (add(p, t.getText())) break;
            next(d, p + 1);
        });
    }

    private boolean add(int p, String text) {
        for (String line : text.split("[\\r\\n]+")) {
            Matcher m = TITLE.matcher(line);
            if (!m.matches()) continue;
            Section s = all.isEmpty() ? null : all.get(all.size() - 1);
            if (s == null || !s.label.equals(m.group(1)) || !s.title.equals(m.group(2))) {
                s = new Section();
                s.label = m.group(1);
                s.title = m.group(2);
                s.where = m.group(3);
                s.first = p;
                all.add(s);
            }
            s.pages = p - s.first + 1;
            return true;
        }
        return false;
    }

    private int dim; // the color of what matters less

    /** Show the list. The section that page `at` is in is marked. */
    void show(WkshtActivity a, int at, History written, IntConsumer go) {
        List<CharSequence> rows = new ArrayList<>();
        ArrayAdapter<CharSequence> list = new ArrayAdapter<>(a, android.R.layout.simple_list_item_1, rows);
        int[] here = { 0 };
        dim = a.getColor(R.color.soft);
        Set<Integer> on = new java.util.HashSet<>();
        Runnable fill = () -> {
            rows.clear();
            rows.add(at == 0 ? bold("First page", "  you're here", null) : bold("First page", "", null));
            for (Section s : all) {
                boolean in = at >= s.first && at < s.first + s.pages;
                if (in) here[0] = rows.size();
                int w = 0;
                for (int p = s.first; p < s.first + s.pages; p++) if (on.contains(p)) w++;
                String note = (s.where == null ? "" : s.where + "   ") + s.pages + (s.pages == 1 ? " page" : " pages")
                    + (w == 0 ? "" : w == s.pages ? "   written on" : "   " + w + " written on") + (in ? "   you're here" : "");
                rows.add(bold(s.label, "  " + s.title, note));
            }
            if (read < count) rows.add("Reading the rest of the pages");
            list.notifyDataSetChanged();
        };
        fill.run();
        AlertDialog d = new AlertDialog.Builder(a).setTitle("Go to").setAdapter(list, (x, i) -> { if (i == 0) go.accept(0); else if (i <= all.size()) go.accept(all.get(i - 1).first); })
            .setNegativeButton("Close", null).create();
        d.setOnDismissListener(x -> more = null);
        more = fill;
        Opener.still(d);
        d.getListView().setSelection(Math.max(0, here[0] - 2));
        List<Integer> pages = new ArrayList<>();
        for (int p = 0; p < count; p++) pages.add(p);
        written.strokes(pages, m -> {
            if (m == null) return;
            for (Integer p : m.keySet()) if (!m.get(p).isEmpty()) on.add(p);
            if (d.isShowing()) fill.run();
        });
    }

    private CharSequence bold(String first, String then, String note) {
        SpannableStringBuilder b = new SpannableStringBuilder(first).append(then);
        b.setSpan(new StyleSpan(Typeface.BOLD), 0, first.length(), 0);
        if (note != null) { int n = b.length(); b.append("\n").append(note); b.setSpan(new ForegroundColorSpan(dim), n, b.length(), 0); b.setSpan(new android.text.style.RelativeSizeSpan(0.8f), n, b.length(), 0); }
        return b;
    }
}

package study.pane.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.pdf.view.annotation.AnnotationToolbarView;
import androidx.pdf.view.annotation.AnnotationToolbarViewModel;
import androidx.pdf.view.annotation.brush.model.BrushSizes;
import androidx.pdf.view.annotation.colorpalette.model.Color;
import androidx.pdf.view.annotation.colorpalette.model.ColorsKt;
import androidx.pdf.view.annotation.colorpalette.model.PaletteItem;
import androidx.pdf.view.annotation.state.AnnotationToolbarState;
import androidx.pdf.view.annotation.state.ToolAttributes;
import androidx.pdf.view.annotation.tool.AnnotationToolInfo;
import androidx.pdf.view.annotation.tool.Highlighter;
import androidx.pdf.view.annotation.tool.Pen;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** The pens: the one in use, with any width and color, and your favorites, as many as you like, in a bar that scrolls, after the eraser. There can be several
 *  bars, which take each other's place, each with the pen you last used on it. At the end of each are the button for the next bar, and the +. */
final class Pens {
    static final String ERASER = "ERASER";
    /** The favorites there are to begin with (the user's choice, 2026.12.23). Raise SET when they change: favorites kept from before then get the new ones too (start). */
    private static final String FIRST = "PEN 1 #000000|PEN 1 #E63938|HIGHLIGHTER 24 #C9D131|HIGHLIGHTER 24 #4ABEB0|PENCIL 1.5 #CB3439|PENCIL 1.5 #CF973C|PENCIL 1.5 #C9D131|PENCIL 1.5 #34CE38"
        + "|PENCIL 1.5 #3533CC|PENCIL 1.5 #7F37C1|PENCIL 1.5 #C974A1|PENCIL 1.5 #855C3F|PENCIL 1.5 #5C8585|PENCIL 1.5 #A58C35";
    private static final String BEFORE = "PEN 1 #000000|PEN 1 #DD0000|PENCIL 1.5 #2B2B2B|PENCIL 1.5 #D62828|PENCIL 1.5 #1F5FD1|HIGHLIGHTER 24 #FFFF00"; // set 1
    private static final int SET = 3; // 3: a second bar comes with it, the first one with pens for its pencils (the user's choice, 2026.12.23)
    private final Activity a;
    private final AnnotationToolbarViewModel tools;
    private final AnnotationToolbarView.AnnotationToolbarListener theirs;
    private final SharedPreferences kept;
    private final List<List<Ink>> bars = new ArrayList<>(); // every favorites bar there is
    private final List<Ink> last = new ArrayList<>(); // the pen last used on each, or null
    private int bar;
    private List<Ink> favorites; // the bar that shows
    private final LinearLayout row;
    final Bar.Scroll scroll;
    final View rubber; // the eraser, first in the row
    private final TextView swap; // and last, the next bar,
    private final View add; // then the +
    private final Color like;
    private final float d;
    private final Runnable changed;
    private final java.util.Map<String, Ink> own = new java.util.HashMap<>(); // each kind as it was last used
    private String kind = Ink.PEN; // the one in use, or the one before the eraser or the lasso
    private boolean began;

    /** `changed` is run when another tool is picked, and when there is something else to undo or redo. */
    Pens(Activity a, AnnotationToolbarView toolbar, Runnable changed) {
        this.a = a;
        this.changed = changed;
        d = a.getResources().getDisplayMetrics().density;
        tools = (AnnotationToolbarViewModel) History.get(AnnotationToolbarView.class, "viewModel", toolbar);
        theirs = (AnnotationToolbarView.AnnotationToolbarListener) History.get(AnnotationToolbarView.class, "annotationToolbarListener", toolbar);
        like = (Color) ColorsKt.getPenPaletteItems(a).get(0);
        kept = a.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE);
        Press.load(kept);
        new Thread(Pencil::picture).start(); // the pencil's paper, ready before it's used
        for (String k : Ink.KINDS) {
            Ink i = Ink.of(kept.getString(k, ""));
            own.put(k, i == null ? Ink.first(k) : i);
        }
        start();

        // The library's row does the work out of sight, so it and the PDF always agree. It knows five widths; a pen has its own.
        toolbar.setAnnotationToolbarListener(new AnnotationToolbarView.AnnotationToolbarListener() {
            @Override public void onToolChanged(AnnotationToolInfo t) { theirs.onToolChanged(t instanceof Pen || t instanceof Highlighter ? tool(own.get(kind)) : t); }
            @Override public void onUndo() { }
            @Override public void onRedo() { }
            @Override public void onAnnotationVisibilityChanged(boolean v) { theirs.onAnnotationVisibilityChanged(v); }
        });
        Later.call(k -> tools.getState().collect((s, x) -> { changed.run(); return kotlin.Unit.INSTANCE; }, k), (v, wrong) -> { }); // it goes on for as long as the wksht is open

        row = new LinearLayout(a);
        scroll = new Bar.Scroll(a);
        scroll.addView(row);
        add = new Bar.Tool(a, Bar.plus());
        add.setContentDescription("Add a favorite pen");
        add.setOnClickListener(v -> add(null));
        rubber = new View(a) { @Override protected void onDraw(Canvas c) { Ink.rubber(c, getWidth(), getHeight(), d, isSelected()); } };
        rubber.setContentDescription("Eraser");
        rubber.setOnClickListener(v -> eraser());
        swap = new TextView(a);
        swap.setTextSize(11);
        swap.setIncludeFontPadding(false);
        swap.setTextColor(Look.color(a, R.color.text));
        swap.setGravity(Gravity.CENTER_HORIZONTAL);
        android.graphics.drawable.Drawable arrows = Bar.swap();
        arrows.setTint(Look.color(a, R.color.text));
        arrows.setBounds(0, 0, px(17), px(17));
        swap.setCompoundDrawables(null, arrows, null, null);
        swap.setOnClickListener(v -> swap());
        swap.setOnLongClickListener(v -> { bars(); return true; });
        fill();
    }

    private static List<Ink> list(String s) {
        List<Ink> l = new ArrayList<>();
        for (String x : s.split("\\|")) { Ink i = Ink.of(x); if (i != null) l.add(i); }
        return l;
    }

    /** The favorites as they were left. When there is a newer set to begin with, that comes first, once, then the pens you added yourself. */
    private void start() {
        String s = kept.getString("favorites", null);
        int set = s == null ? 0 : kept.getInt("set", 1);
        if (s != null) for (String x : s.split("/", -1)) bars.add(list(x));
        if (set < 2) {
            List<Ink> first = list(FIRST);
            if (s != null) for (Ink i : bars.remove(0)) if (!first.contains(i) && !list(BEFORE).contains(i)) first.add(i);
            bars.add(0, first);
        }
        for (String x : kept.getString("bars.last", "").split("/", -1)) if (last.size() < bars.size()) last.add(Ink.of(x));
        while (last.size() < bars.size()) last.add(null);
        bar = Math.max(0, Math.min(bars.size() - 1, kept.getInt("bar", 0)));
        if (set < 3) {
            List<Ink> pens = new ArrayList<>();
            for (Ink i : bars.get(0)) { Ink p = i.kind.equals(Ink.LEAD) ? new Ink(Ink.PEN, i.width, i.color) : i; if (!pens.contains(p)) pens.add(p); }
            bars.add(1, pens);
            last.add(1, null);
            if (bar > 0) bar++; // the one you were on is one further now
        }
        favorites = bars.get(bar);
        save();
    }

    private static final int END = 30; // dp: the eraser, and the two at the end
    private int px(float dp) { return Math.round(dp * d); }
    private static AnnotationToolInfo tool(Ink i) { return i.light ? new Highlighter(i.width, i.color, null) : new Pen(i.width, i.color); }

    /** The PDF is open: take up the last pen again. */
    void begin() { began = true; use(shown(own.getOrDefault(kept.getString("tool", Ink.PEN), own.get(Ink.PEN)))); }

    /** This pen when it's a favorite. Otherwise the first favorite like it, since only the favorites show which pen is in use. */
    private Ink shown(Ink i) {
        if (favorites.isEmpty() || favorites.contains(i)) return i;
        for (Ink f : favorites) if (f.kind.equals(i.kind)) return f;
        return favorites.get(0);
    }

    /** The pen in use, or null for the eraser and the lasso. */
    Ink now() { return any() && !ERASER.equals(state().getSelectedTool()) ? own.get(kind) : null; }
    private AnnotationToolbarState state() { return tools.getState().getValue(); }
    boolean on(String tool) { return tool.equals(ERASER) ? ERASER.equals(state().getSelectedTool()) : now() != null && kind.equals(tool); }
    boolean undo(boolean forward) { return forward ? state().getCanRedo() : state().getCanUndo(); }
    /** Hide all ink, or show it again. */
    void hide() {
        AnnotationToolbarState s = state();
        tools.updateState(new AnnotationToolbarState(s.getSelectedTool(), !s.isAnnotationVisible(), s.getCanUndo(), s.getCanRedo(), false, s.isColorPaletteEnabled(), false,
            row(kind.equals(Ink.LIGHT) ? Ink.PEN : kind), row(Ink.LIGHT), s.getDockedState(), s.isExpanded()));
        theirs.onAnnotationVisibilityChanged(visible());
        changed.run();
    }
    boolean any() { return tools.getState().getValue().getSelectedTool() != null; }
    boolean visible() { return tools.getState().getValue().isAnnotationVisible(); }

    void use(int i) { if (i < favorites.size()) use(favorites.get(i)); }
    /** The favorite after the one in use, or before it. */
    void next(int by) {
        if (favorites.isEmpty()) return;
        int i = favorites.indexOf(now());
        use(favorites.get(i < 0 ? by > 0 ? 0 : favorites.size() - 1 : (i + by + favorites.size()) % favorites.size()));
    }

    // ---- more than one bar

    /** The next bar takes this one's place. With only one, make another. */
    void swap() { if (bars.size() < 2) bars(); else show((bar + 1) % bars.size()); }

    /** Show a bar, with the pen last used on it. The eraser or the lasso stays on, and that pen is the one after it. */
    private void show(int n) {
        bar = n;
        favorites = bars.get(n);
        keep();
        Ink l = last.get(n), i = favorites.contains(l) ? l : shown(own.get(kind));
        scroll.scrollTo(0, 0);
        if (now() != null) use(i); else own.put(kind = i.kind, i);
    }

    /** Go to a bar, make one, or remove the one that shows. */
    void bars() {
        List<String> names = new ArrayList<>();
        List<Runnable> does = new ArrayList<>();
        for (int n = 0; n < bars.size(); n++) if (n != bar) {
            int to = n;
            names.add("Go to bar " + (n + 1) + " (" + bars.get(n).size() + (bars.get(n).size() == 1 ? " pen)" : " pens)"));
            does.add(() -> show(to));
        }
        names.add("New bar, empty");
        does.add(() -> make(new ArrayList<>()));
        names.add("New bar, a copy of this one");
        does.add(() -> make(new ArrayList<>(favorites)));
        if (bars.size() > 1) {
            names.add("Remove this bar");
            does.add(() -> Opener.still(new android.app.AlertDialog.Builder(a).setTitle("Remove bar " + (bar + 1) + "?").setMessage("Its " + favorites.size() + (favorites.size() == 1 ? " pen goes" : " pens go") + " with it. What you wrote stays.")
                .setPositiveButton("Remove", (x, i) -> { bars.remove(bar); last.remove(bar); show(Math.min(bar, bars.size() - 1)); }).setNegativeButton("Cancel", null).create()));
        }
        Opener.still(new android.app.AlertDialog.Builder(a).setTitle("Favorites bar " + (bar + 1) + " of " + bars.size()).setItems(names.toArray(new String[0]), (x, i) -> does.get(i).run()).setNegativeButton("Close", null).create());
    }

    private void make(List<Ink> pens) {
        bars.add(bar + 1, pens);
        last.add(bar + 1, null);
        show(bar + 1);
        if (pens.isEmpty()) Opener.say(a, "Add pens to it with the +.");
    }

    void use(Ink i) {
        own.put(kind = i.kind, i);
        if (favorites.contains(i) && !i.equals(last.get(bar))) { last.set(bar, i); save(); }
        kept.edit().putString(i.kind, i.toString()).putString("tool", i.kind).apply();
        select(i.light ? Ink.LIGHT : Ink.PEN);
        row.post(() -> { View v = row.getChildAt(1 + favorites.indexOf(i)); if (v != null) scroll.see(v); }); // one scrolled out of sight, picked by its key
    }

    private void select(String tool) {
        AnnotationToolbarState s = tools.getState().getValue();
        tools.updateState(new AnnotationToolbarState(tool, s.isAnnotationVisible(), s.getCanUndo(), s.getCanRedo(), false, tool != null && !tool.equals(ERASER), false,
            row(kind.equals(Ink.LIGHT) ? Ink.PEN : kind), row(Ink.LIGHT), s.getDockedState(), s.isExpanded()));
        changed.run();
    }

    /** A pen as the library's row keeps it, for its color there. */
    private ToolAttributes row(String k) {
        Ink i = own.get(k);
        List<Integer> sizes = i.light ? BrushSizes.INSTANCE.getHighlightBrushSizes$pdf_viewer() : BrushSizes.INSTANCE.getPenBrushSizes$pdf_viewer();
        int near = 0;
        for (int n = 0; n < sizes.size(); n++) if (Math.abs(sizes.get(n) - i.width) < Math.abs(sizes.get(near) - i.width)) near = n;
        PaletteItem c = new Color(i.color, like.getOutlineColor(), like.getTickColor(), Ink.hex(i.color));
        return new ToolAttributes(near, 0, c);
    }

    /** The eraser, or back to the pen before it. */
    void eraser() {
        if (on(ERASER)) back(); else { select(ERASER); scroll.see(rubber); }
    }
    /** No pen: the lasso has the page. */
    void none() { select(null); }
    void back() { use(own.get(kind)); }

    /** Change the pen in use. */
    void change() {
        Ink i = own.get(kind);
        if (favorites.contains(i)) { change(favorites.indexOf(i)); return; }
        new PenDialog(a).pen(Ink.name(i.kind), i, "Done", this::use, new String[] { "Add to favorites" }, Arrays.asList(this::add));
    }

    private void add(Ink i) {
        if (i == null) { new PenDialog(a).pen("New favorite pen", own.get(kind), "Add", this::add, null, null); return; }
        if (favorites.contains(i)) Opener.say(a, "That pen is in your favorites already."); else { favorites.add(i); keep(); }
        use(i);
    }

    private void change(int n) {
        Ink was = favorites.get(n);
        new PenDialog(a).pen("Change favorite pen", was, "Done", i -> { favorites.set(n, i); keep(); use(i); }, new String[] { "◀ Move", "Move ▶", "Remove" }, Arrays.asList(
            i -> move(n, n - 1, i), i -> move(n, n + 1, i), i -> remove(n)));
    }

    /** Take one out. If it's the pen in use, the one that takes its place there is next. */
    private void remove(int n) {
        Ink was = favorites.remove(n);
        keep();
        if (favorites.isEmpty() || favorites.contains(was) || !was.equals(own.get(was.kind))) return;
        Ink next = favorites.get(Math.min(n, favorites.size() - 1));
        if (was.equals(now())) use(next);
        else if (kind.equals(was.kind)) own.put(kind = next.kind, next); // the eraser or the lasso is on: this is the pen after it
    }

    private void move(int from, int to, Ink i) {
        favorites.remove(from);
        favorites.add(Math.max(0, Math.min(favorites.size(), to)), i);
        keep();
    }

    private void keep() { save(); fill(); }

    private void save() {
        StringBuilder b = new StringBuilder();
        StringBuilder l = new StringBuilder();
        for (int n = 0; n < bars.size(); n++) {
            b.append(n == 0 ? "" : "/").append(bars.get(n).stream().map(Ink::toString).collect(java.util.stream.Collectors.joining("|")));
            l.append(n == 0 ? "" : "/").append(last.get(n) == null ? "" : last.get(n).toString());
        }
        kept.edit().putString("favorites", b.toString()).putString("bars.last", l.toString()).putInt("bar", bar).putInt("set", SET).apply();
    }

    private void fill() {
        row.removeAllViews();
        row.addView(rubber, new LinearLayout.LayoutParams(px(END), px(Look.HIGH)));
        swap.setText(bars.size() < 2 ? "" : String.valueOf(bar + 1));
        swap.setPadding(0, px(bars.size() < 2 ? 15.5f : 9), 0, 0);
        swap.setContentDescription(bars.size() < 2 ? "Add another favorites bar" : "Swap favorites bars (" + (bar + 1) + " of " + bars.size() + ")");
        for (int n = 0; n < favorites.size(); n++) {
            int me = n;
            Ink i = favorites.get(n);
            View v = new View(a) { @Override protected void onDraw(Canvas c) { i.draw(c, getWidth(), getHeight(), d, i.equals(now())); } };
            v.setContentDescription("Favorite " + (n + 1) + ": " + Ink.name(i.kind).toLowerCase(java.util.Locale.ROOT) + " " + Ink.size(i.width) + ", " + Ink.hex(i.color));
            v.setOnClickListener(x -> { if (i.equals(now())) change(me); else use(i); }); // the one in use opens, to be changed
            v.setOnLongClickListener(x -> { change(me); return true; });
            v.setTag(Bar.Scroll.PEN);
            row.addView(v, new LinearLayout.LayoutParams(px(Bar.Scroll.MOST), px(Look.HIGH)));
        }
        for (View v : new View[] { swap, add }) row.addView(v, new LinearLayout.LayoutParams(px(END), px(Look.HIGH)));
    }

    /** Raise the one in use. */
    void look() { rubber.setSelected(on(ERASER)); if (began) for (int i = 0; i < row.getChildCount(); i++) row.getChildAt(i).invalidate(); }
}

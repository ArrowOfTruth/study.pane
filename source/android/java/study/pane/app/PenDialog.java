package study.pane.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.IntConsumer;

/** Changing a pen: which kind, how wide, and any color, from swatches, the whole spectrum, or its hex code. */
final class PenDialog {
    private final int BACK, SOFT, TEXT, DIM; // the bar's own colors, since these boxes are part of it
    private static final int[] QUICK = { 0xffff3636, 0xffffc933, 0xfffaeb00, 0xff2debcf, 0xff3392ff, 0xff1a47ff, 0xff9933ff, 0xff000000 };
    private static final int RECENT = 6;

    private final Activity a;
    private final float d;
    PenDialog(Activity a) {
        this.a = a;
        d = a.getResources().getDisplayMetrics().density;
        BACK = Look.color(a, R.color.card); SOFT = Look.color(a, R.color.line); TEXT = Look.color(a, R.color.text); DIM = Look.color(a, R.color.soft);
    }

    /** Change a pen. `more` adds a line of buttons under it: a name, then what it does with the pen as it is there. */
    void pen(String title, Ink from, String yes, Consumer<Ink> then, String[] names, List<Consumer<Ink>> more) {
        Ink[] now = { from };
        SharedPreferences kept0 = a.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE);
        int[] level = { Press.level() };
        LinearLayout all = box();
        all.addView(text(title, 18, TEXT, true));
        List<Runnable> look = new ArrayList<>();
        Runnable show = () -> { for (Runnable r : look) r.run(); };

        LinearLayout kinds = row();
        java.util.Map<String, Ink> kept = new java.util.HashMap<>(); // each kind as it was, so going back and forth loses nothing
        for (String kind : Ink.KINDS) {
            java.util.function.Supplier<Ink> its = () -> now[0].kind.equals(kind) ? now[0] : kept.getOrDefault(kind, Ink.first(kind)).color(now[0].color);
            View v = new View(a) {
                @Override protected void onDraw(Canvas c) { its.get().draw(c, getWidth(), getHeight(), d * 1.5f, now[0].kind.equals(kind)); }
            };
            v.setContentDescription(Ink.name(kind));
            v.setOnClickListener(x -> {
                if (now[0].kind.equals(kind)) return;
                kept.put(now[0].kind, now[0]);
                now[0] = its.get();
                show.run();
            });
            look.add(v::invalidate);
            kinds.addView(v, new LinearLayout.LayoutParams(px(58), px(92)));
        }
        View sample = new View(a) {
            @Override protected void onDraw(Canvas c) {
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                p.setColor(Color.WHITE);
                c.drawRoundRect(0, 0, getWidth(), getHeight(), px(10), px(10), p);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeCap(now[0].light ? Paint.Cap.BUTT : Paint.Cap.ROUND);
                p.setColor(now[0].color);
                if (now[0].light) p.setAlpha(102);
                p.setStrokeWidth(Math.min(getHeight() * 0.8f, now[0].width * getResources().getDisplayMetrics().widthPixels / 1224f)); // as wide as on a wksht that fills the screen
                android.graphics.Path s = new android.graphics.Path();
                s.moveTo(getWidth() * 0.14f, getHeight() * 0.6f);
                s.cubicTo(getWidth() * 0.35f, getHeight() * 0.05f, getWidth() * 0.6f, getHeight() * 1.05f, getWidth() * 0.86f, getHeight() * 0.4f);
                if (now[0].light) { c.drawPath(s, p); return; }
                android.graphics.PathMeasure m = new android.graphics.PathMeasure(s, false); // pressed lightly at the start, and hard at the end
                float w = p.getStrokeWidth(), at[] = new float[2], from[] = null;
                boolean lead = now[0].kind.equals(Ink.LEAD);
                for (int i = 0; i <= 120; i++) {
                    m.getPosTan(m.getLength() * i / 120, at, null);
                    float force = 0.06f + 0.64f * i / 120;
                    if (lead) p.setAlpha(level[0] == 0 ? 150 : Math.round(60 + 180 * Math.min(1, force * 0.75f / Press.full(level[0])))); else p.setStrokeWidth(w * Press.width(level[0], force));
                    if (lead) p.setStrokeCap(Paint.Cap.BUTT);
                    if (from != null) c.drawLine(from[0], from[1], at[0], at[1], p);
                    from = at.clone();
                }
            }
        };
        look.add(sample::invalidate);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(0, px(76), 1);
        sp.leftMargin = px(10);
        kinds.addView(sample, sp);
        all.addView(kinds, under(8));

        all.addView(slider("Width", look, () -> now[0].steps() - 1, () -> now[0].step(), () -> Ink.size(now[0].width), n -> { now[0] = now[0].step(n); show.run(); }), under(6));
        View press = slider("Pressure sensitivity, for every pen", look, () -> Press.MOST, () -> level[0], () -> level[0] == 0 ? "Off" : "" + level[0], n -> { level[0] = n; show.run(); });
        look.add(() -> press.setVisibility(now[0].light ? View.INVISIBLE : View.VISIBLE)); // a highlighter is as wide however it's pressed
        all.addView(press, under(2));

        LinearLayout colors = row();
        for (int q : QUICK) colors.addView(dot(q, look, () -> now[0].color == q, v -> { now[0] = now[0].color(q); show.run(); }), new LinearLayout.LayoutParams(0, px(42), 1));
        View any = new Dot(a) {
            @Override protected void onDraw(Canvas c) {
                boolean quick = false;
                for (int q : QUICK) quick |= now[0].color == q;
                float x = getWidth() / 2f, y = getHeight() / 2f, r = Math.min(x, y) - px(4);
                p.setShader(new SweepGradient(x, y, new int[] { 0xffff3b3b, 0xffffe53b, 0xff3bff5a, 0xff3bf2ff, 0xff3b59ff, 0xffff3bf0, 0xffff3b3b }, null));
                c.drawCircle(x, y, r, p);
                p.setShader(null);
                p.setColor(quick ? 0xffffffff : now[0].color); // its middle is the pen's own color when that isn't one of the dots
                c.drawCircle(x, y, quick ? r * 0.35f : r * 0.7f, p);
            }
        };
        any.setContentDescription("Any color");
        any.setOnClickListener(v -> color(now[0].color, c -> { now[0] = now[0].color(c); show.run(); }));
        look.add(any::invalidate);
        colors.addView(any, new LinearLayout.LayoutParams(0, px(42), 1));
        all.addView(colors, under(10));

        AlertDialog[] me = new AlertDialog[1];
        if (names != null) {
            LinearLayout l = row();
            for (int i = 0; i < names.length; i++) {
                Consumer<Ink> m = more.get(i);
                TextView b = flat(names[i], 14, v -> { me[0].dismiss(); m.accept(now[0]); });
                b.setBackground(round(SOFT, 18));
                LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, px(38), 1);
                if (i > 0) p.leftMargin = px(8);
                l.addView(b, p);
            }
            all.addView(l, under(14));
        }
        all.addView(ends(me, yes, () -> { Press.set(kept0, level[0]); then.accept(now[0]); }), under(12));
        show.run();
        me[0] = show(all, 400);
    }

    /** A line with a name, less, a slider, more, and its value. */
    private View slider(String name, List<Runnable> look, java.util.function.IntSupplier most, java.util.function.IntSupplier at, java.util.function.Supplier<String> value, IntConsumer set) {
        LinearLayout all = new LinearLayout(a), l = row();
        all.setOrientation(LinearLayout.VERTICAL);
        all.addView(text(name, 12, DIM, false));
        SeekBar bar = new SeekBar(a);
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(Look.color(a, R.color.accent)));
        bar.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(DIM));
        bar.setThumbTintList(android.content.res.ColorStateList.valueOf(Look.color(a, R.color.accent)));
        bar.setContentDescription(name);
        TextView size = text("", 15, TEXT, true);
        size.setGravity(Gravity.CENTER);
        look.add(() -> { bar.setMax(most.getAsInt()); bar.setProgress(at.getAsInt(), false); size.setText(value.get()); });
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar b, int n, boolean user) { if (user) set.accept(n); }
            @Override public void onStartTrackingTouch(SeekBar b) { }
            @Override public void onStopTrackingTouch(SeekBar b) { }
        });
        IntConsumer by = n -> { int s = at.getAsInt() + n; if (s >= 0 && s <= most.getAsInt()) set.accept(s); };
        TextView less = flat("−", 24, v -> by.accept(-1)), more = flat("+", 24, v -> by.accept(1));
        less.setContentDescription(name + ", less");
        more.setContentDescription(name + ", more");
        l.addView(less, new LinearLayout.LayoutParams(px(44), px(44)));
        l.addView(bar, new LinearLayout.LayoutParams(0, px(44), 1));
        l.addView(more, new LinearLayout.LayoutParams(px(44), px(44)));
        l.addView(size, new LinearLayout.LayoutParams(px(40), px(44)));
        all.addView(l);
        return all;
    }

    /** Pick a color. */
    void color(int from, IntConsumer then) {
        int[] now = { from | 0xff000000 };
        float[] hsv = new float[3];
        Color.colorToHSV(now[0], hsv);
        LinearLayout all = box();
        List<Runnable> look = new ArrayList<>();
        Runnable show = () -> { for (Runnable r : look) r.run(); };
        IntConsumer pick = c -> { now[0] = c | 0xff000000; float h = hsv[0]; Color.colorToHSV(now[0], hsv); if (hsv[1] == 0) hsv[0] = h; show.run(); };

        // ---- swatches, or the spectrum
        SharedPreferences kept = a.getSharedPreferences("wksht.pens", Context.MODE_PRIVATE);
        boolean[] spectrum = { kept.getBoolean("spectrum", false) };
        LinearLayout tabs = row();
        View grid = new Grid(a, now, pick);
        LinearLayout wide = new LinearLayout(a);
        wide.setOrientation(LinearLayout.VERTICAL);
        View field = new Field(a, hsv, () -> { now[0] = Color.HSVToColor(hsv); show.run(); }), light = new Light(a, hsv, () -> { now[0] = Color.HSVToColor(hsv); show.run(); });
        wide.addView(field, new LinearLayout.LayoutParams(-1, px(236)));
        wide.addView(light, new LinearLayout.LayoutParams(-1, px(34)));
        ((LinearLayout.LayoutParams) light.getLayoutParams()).topMargin = px(14);
        TextView[] tab = new TextView[2];
        for (int i = 0; i < 2; i++) {
            boolean s = i == 1;
            tab[i] = flat(s ? "Spectrum" : "Swatches", 15, v -> { spectrum[0] = s; kept.edit().putBoolean("spectrum", s).apply(); show.run(); });
            tabs.addView(tab[i], new LinearLayout.LayoutParams(0, px(40), 1));
        }
        look.add(() -> {
            for (int i = 0; i < 2; i++) Look.press(tab[i], spectrum[0] == (i == 1), R.color.accent);
            grid.setVisibility(spectrum[0] ? View.GONE : View.VISIBLE);
            wide.setVisibility(spectrum[0] ? View.VISIBLE : View.GONE);
            grid.invalidate();
            field.invalidate();
            light.invalidate();
        });
        all.addView(tabs);
        all.addView(grid, new LinearLayout.LayoutParams(-1, px(284)));
        all.addView(wide, new LinearLayout.LayoutParams(-1, px(284)));
        ((LinearLayout.LayoutParams) grid.getLayoutParams()).topMargin = px(14);
        ((LinearLayout.LayoutParams) wide.getLayoutParams()).topMargin = px(14);

        // ---- before and after, and its numbers
        LinearLayout numbers = row();
        View both = new View(a) {
            @Override protected void onDraw(Canvas c) {
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                android.graphics.Path r = new android.graphics.Path();
                r.addRoundRect(0, 0, getWidth(), getHeight(), px(8), px(8), android.graphics.Path.Direction.CW);
                c.clipPath(r);
                p.setColor(from | 0xff000000);
                c.drawRect(0, 0, getWidth() / 2f - 1, getHeight(), p);
                p.setColor(now[0]);
                c.drawRect(getWidth() / 2f + 1, 0, getWidth(), getHeight(), p);
                p.setStyle(Paint.Style.STROKE); // or a dark one can't be told from the box
                p.setStrokeWidth(px(2));
                p.setColor(DIM);
                c.drawPath(r, p);
                p.setStyle(Paint.Style.FILL);
            }
        };
        look.add(both::invalidate);
        numbers.addView(both, new LinearLayout.LayoutParams(px(56), px(38)));
        boolean[] filling = { false }; // the boxes are being filled in here, not typed in
        String[] names = { "Hex", "Red", "Green", "Blue" };
        EditText[] boxes = new EditText[4];
        for (int i = 0; i < 4; i++) {
            LinearLayout one = new LinearLayout(a);
            one.setOrientation(LinearLayout.VERTICAL);
            TextView n = text(names[i], 12, DIM, false);
            n.setGravity(Gravity.CENTER);
            one.addView(n, new LinearLayout.LayoutParams(-1, -2));
            EditText e = new EditText(a);
            e.setTextSize(15);
            e.setTextColor(TEXT);
            e.setGravity(Gravity.CENTER);
            e.setSingleLine(true);
            e.setPadding(0, px(3), 0, px(3));
            e.setBackground(Look.shape(a, Look.color(a, R.color.bg), SOFT));
            e.setSelectAllOnFocus(true);
            e.setImeOptions(EditorInfo.IME_ACTION_DONE | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
            e.setContentDescription(names[i]);
            if (i == 0) e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
            else e.setInputType(InputType.TYPE_CLASS_NUMBER);
            e.setFilters(new InputFilter[] { new InputFilter.LengthFilter(i == 0 ? 9 : 3) });
            one.addView(e, new LinearLayout.LayoutParams(-1, -2));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, i == 0 ? 1.6f : 1);
            p.leftMargin = px(8);
            numbers.addView(one, p);
            boxes[i] = e;
            int me = i;
            e.addTextChangedListener(new TextWatcher() {
                @Override public void beforeTextChanged(CharSequence s, int x, int y, int z) { }
                @Override public void onTextChanged(CharSequence s, int x, int y, int z) { }
                @Override public void afterTextChanged(Editable s) {
                    if (filling[0]) return;
                    Integer c = me == 0 ? hex(s.toString()) : rgb(boxes);
                    e.setTextColor(c == null ? Look.color(a, R.color.warn) : TEXT);
                    if (c != null) pick.accept(c);
                }
            });
        }
        look.add(() -> {
            filling[0] = true;
            String[] v = { Ink.hex(now[0]), "" + Color.red(now[0]), "" + Color.green(now[0]), "" + Color.blue(now[0]) };
            for (int i = 0; i < 4; i++) if (!boxes[i].hasFocus()) { boxes[i].setText(v[i]); boxes[i].setTextColor(TEXT); }
            filling[0] = false;
        });
        for (EditText e : boxes) e.setOnFocusChangeListener((v, f) -> { if (!f) show.run(); }); // tidies up a half-typed one
        all.addView(numbers, under(14));

        // ---- the last ones used
        List<Integer> recent = recent(kept);
        if (!recent.isEmpty()) {
            all.addView(text("Recently used", 13, DIM, false), under(14));
            LinearLayout r = row();
            for (int c : recent) r.addView(dot(c, look, () -> now[0] == c, v -> { for (EditText e : boxes) e.clearFocus(); pick.accept(c); }), new LinearLayout.LayoutParams(0, px(42), 1));
            for (int i = recent.size(); i < RECENT; i++) r.addView(new View(a), new LinearLayout.LayoutParams(0, px(42), 1));
            all.addView(r, under(4));
        }
        all.setFocusableInTouchMode(true); // so no box starts with the keyboard up, and a touch outside one puts it away
        View.OnTouchListener away = (v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN && a != null) for (EditText b : boxes) if (b.hasFocus()) {
                b.clearFocus();
                a.getSystemService(android.view.inputmethod.InputMethodManager.class).hideSoftInputFromWindow(b.getWindowToken(), 0);
            }
            return false;
        };
        for (View v : new View[] { all, grid, field, light, tab[0], tab[1] }) v.setOnTouchListener(away);

        AlertDialog[] me = new AlertDialog[1];
        Runnable done = () -> {
            recent.remove((Integer) now[0]);
            recent.add(0, now[0]);
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < Math.min(RECENT, recent.size()); i++) b.append(Ink.hex(recent.get(i))).append(' ');
            kept.edit().putString("recent", b.toString().trim()).apply();
            then.accept(now[0]);
        };
        all.addView(ends(me, "Done", done), under(12));
        for (EditText e : boxes) e.setOnEditorActionListener((v, id, k) -> { // the keyboard's own Done, which covers the button
            if (k != null && k.getAction() != android.view.KeyEvent.ACTION_DOWN || (v == boxes[0] ? hex(v.getText().toString()) : rgb(boxes)) == null) return true; // not a color yet
            me[0].dismiss();
            done.run();
            return true;
        });
        show.run();
        me[0] = show(all, 400);
        all.requestFocus();
    }

    private static List<Integer> recent(SharedPreferences kept) {
        List<Integer> out = new ArrayList<>();
        for (String s : kept.getString("recent", "").split(" ")) { Integer c = hex(s); if (c != null) out.add(c); }
        return out;
    }

    /** "#FF3636", "ff3636", or the short "f33". Null when it isn't a color yet. */
    static Integer hex(String s) {
        s = s.trim().replaceFirst("^(#|0[xX])", "");
        if (s.matches("[0-9a-fA-F]{3}")) s = s.replaceAll("(.)", "$1$1");
        return s.matches("[0-9a-fA-F]{6}") ? (Integer) (int) (Long.parseLong(s, 16) | 0xff000000L) : null;
    }

    private static Integer rgb(EditText[] b) {
        int c = 0xff;
        for (int i = 1; i < 4; i++) {
            String s = b[i].getText().toString();
            if (!s.matches("\\d{1,3}") || Integer.parseInt(s) > 255) return null;
            c = c << 8 | Integer.parseInt(s);
        }
        return c;
    }

    // ---- the parts

    /** 13 columns: grays, then twelve hues, light to dark. */
    private final class Grid extends View {
        private final float[] hues = { 0, 27, 45, 57, 95, 145, 170, 210, 230, 268, 304, 338 }, light = { 0.12f, 0.22f, 0.36f, 0.5f, 0.65f }, dark = { 0.9f, 0.8f, 0.7f, 0.57f, 0.42f, 0.24f };
        private final int[] now;
        private final IntConsumer pick;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        Grid(Context c, int[] now, IntConsumer pick) { super(c); this.now = now; this.pick = pick; }

        private int at(int x, int y) {
            if (x == 0) { int v = Math.round(255 * (12 - y) / 12f); return Color.rgb(v, v, v); }
            float h = hues[x - 1];
            return y < 5 ? Color.HSVToColor(new float[] { h, light[y], 1 }) : y == 5 ? Color.HSVToColor(new float[] { h, 0.788f, 1 })
                : y == 6 ? Color.HSVToColor(new float[] { h, 1, 1 }) : Color.HSVToColor(new float[] { h, 0.96f, dark[y - 7] });
        }

        @Override protected void onDraw(Canvas c) {
            float w = getWidth() / 13f, h = getHeight() / 13f;
            int mx = -1, my = 0;
            p.setStyle(Paint.Style.FILL);
            for (int y = 0; y < 13; y++) for (int x = 0; x < 13; x++) {
                p.setColor(at(x, y));
                c.drawRect(x * w, y * h, (x + 1) * w + 1, (y + 1) * h + 1, p);
                if (at(x, y) == now[0]) { mx = x; my = y; }
            }
            if (mx < 0) return;
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(px(4));
            p.setColor(0xaa000000);
            c.drawRoundRect(mx * w, my * h, (mx + 1) * w, (my + 1) * h, px(4), px(4), p);
            p.setStrokeWidth(px(2));
            p.setColor(Color.WHITE);
            c.drawRoundRect(mx * w, my * h, (mx + 1) * w, (my + 1) * h, px(4), px(4), p);
        }

        @Override public boolean onTouchEvent(MotionEvent e) {
            getParent().requestDisallowInterceptTouchEvent(true);
            if (e.getActionMasked() != MotionEvent.ACTION_CANCEL)
                pick.accept(at((int) Math.max(0, Math.min(12, e.getX() * 13 / getWidth())), (int) Math.max(0, Math.min(12, e.getY() * 13 / getHeight()))));
            return true;
        }
    }

    /** Every hue across, and how strong it is down. */
    private final class Field extends View {
        private final float[] hsv;
        private final Runnable then;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        Field(Context c, float[] hsv, Runnable then) { super(c); this.hsv = hsv; this.then = then; }

        @Override protected void onDraw(Canvas c) {
            p.setStyle(Paint.Style.FILL);
            int[] h = new int[13];
            for (int i = 0; i < 13; i++) h[i] = Color.HSVToColor(new float[] { i * 30 % 360, 1, 1 });
            p.setShader(new LinearGradient(0, 0, getWidth(), 0, h, null, Shader.TileMode.CLAMP));
            c.drawRect(0, 0, getWidth(), getHeight(), p);
            p.setShader(new LinearGradient(0, 0, 0, getHeight(), 0x00ffffff, 0xffffffff, Shader.TileMode.CLAMP));
            c.drawRect(0, 0, getWidth(), getHeight(), p);
            p.setShader(null);
            mark(c, p, hsv[0] / 360 * getWidth(), (1 - hsv[1]) * getHeight(), px(11), Color.HSVToColor(hsv));
        }

        @Override public boolean onTouchEvent(MotionEvent e) {
            getParent().requestDisallowInterceptTouchEvent(true);
            hsv[0] = Math.max(0, Math.min(0.9999f, e.getX() / getWidth())) * 360;
            hsv[1] = 1 - Math.max(0, Math.min(1, e.getY() / getHeight()));
            if (hsv[2] < 0.1f) hsv[2] = 1; // from black, every color would still be black
            then.run();
            return true;
        }
    }

    /** From black to the color at its brightest. */
    private final class Light extends View {
        private final float[] hsv;
        private final Runnable then;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        Light(Context c, float[] hsv, Runnable then) { super(c); this.hsv = hsv; this.then = then; }

        @Override protected void onDraw(Canvas c) {
            float r = getHeight() / 2f;
            p.setStyle(Paint.Style.FILL);
            p.setShader(new LinearGradient(r, 0, getWidth() - r, 0, Color.BLACK, Color.HSVToColor(new float[] { hsv[0], hsv[1], 1 }), Shader.TileMode.CLAMP));
            c.drawRoundRect(0, 0, getWidth(), getHeight(), r, r, p);
            p.setShader(null);
            mark(c, p, r + hsv[2] * (getWidth() - 2 * r), r, r - px(3), Color.HSVToColor(hsv));
        }

        @Override public boolean onTouchEvent(MotionEvent e) {
            getParent().requestDisallowInterceptTouchEvent(true);
            float r = getHeight() / 2f;
            hsv[2] = Math.max(0, Math.min(1, (e.getX() - r) / (getWidth() - 2 * r)));
            then.run();
            return true;
        }
    }

    private void mark(Canvas c, Paint p, float x, float y, float r, int color) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(color);
        c.drawCircle(x, y, r, p);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(px(4));
        p.setColor(0x88000000);
        c.drawCircle(x, y, r, p);
        p.setStrokeWidth(px(2));
        p.setColor(Color.WHITE);
        c.drawCircle(x, y, r, p);
    }

    private static class Dot extends View {
        final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        Dot(Context c) { super(c); }
    }

    private View dot(int color, List<Runnable> look, java.util.function.BooleanSupplier on, View.OnClickListener then) {
        View v = new Dot(a) {
            @Override protected void onDraw(Canvas c) {
                float x = getWidth() / 2f, y = getHeight() / 2f, r = Math.min(x, y) - px(4);
                p.setStyle(Paint.Style.FILL);
                p.setColor(color);
                c.drawCircle(x, y, r, p);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(on.getAsBoolean() ? px(3) : px(1));
                p.setColor(on.getAsBoolean() ? TEXT : DIM);
                c.drawCircle(x, y, r, p);
            }
        };
        v.setContentDescription(Ink.hex(color));
        v.setOnClickListener(then);
        look.add(v::invalidate);
        return v;
    }

    private int px(float dp) { return Math.round(dp * d); }
    private LinearLayout row() { LinearLayout l = new LinearLayout(a); l.setGravity(Gravity.CENTER_VERTICAL); return l; }
    private LinearLayout.LayoutParams under(int gap) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = px(gap); return p; }
    private GradientDrawable round(int color, float r) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(px(r)); return g; }

    private LinearLayout box() {
        LinearLayout l = new LinearLayout(a);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(px(22), px(18), px(22), px(12));
        return l;
    }

    private TextView text(String s, float size, int color, boolean bold) {
        TextView t = new TextView(a);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        if (bold) t.setTypeface(null, android.graphics.Typeface.BOLD);
        return t;
    }

    private TextView flat(String s, float size, View.OnClickListener then) {
        TextView t = text(s, size, TEXT, true);
        t.setGravity(Gravity.CENTER);
        t.setOnClickListener(then);
        return t;
    }

    private View ends(AlertDialog[] me, String yes, Runnable then) {
        LinearLayout l = row();
        l.addView(flat("Cancel", 16, v -> me[0].dismiss()), new LinearLayout.LayoutParams(0, px(46), 1));
        View line = new View(a);
        line.setBackgroundColor(SOFT);
        l.addView(line, new LinearLayout.LayoutParams(px(1), px(18)));
        l.addView(flat(yes, 16, v -> { me[0].dismiss(); then.run(); }), new LinearLayout.LayoutParams(0, px(46), 1));
        return l;
    }

    private AlertDialog show(LinearLayout all, int width) {
        ScrollView s = new ScrollView(a);
        s.setOverScrollMode(View.OVER_SCROLL_NEVER);
        s.addView(all, new ViewGroup.LayoutParams(-1, -2));
        AlertDialog x = new AlertDialog.Builder(a).create();
        x.setView(s);
        Opener.still(x, BACK, SOFT);
        if (x.getWindow() != null) x.getWindow().setLayout(Math.min(px(width), a.getResources().getDisplayMetrics().widthPixels - px(16)), -2);
        return x;
    }
}

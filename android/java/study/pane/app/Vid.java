package study.pane.app;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.Drawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import java.io.File;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A vid in a window over the wksht, or beside it (Beside), or by itself on the whole screen. It plays the copy on this device, or straight from OneDrive when there is none. How far you got goes to the pane's progress (Store.spot). */
final class Vid extends Beside implements TextureView.SurfaceTextureListener {
    private static final float[] SPEEDS = { 0.75f, 1, 1.25f, 1.5f, 1.75f, 2 };

    private final String key;
    private final TextureView picture;
    private final TextView say, time, speed, mark;
    private final Said said;
    private Said.Words words; // the transcript, once you've asked for it
    private TextView script;
    private LinearLayout middle;
    private boolean done;
    private final ImageView play;
    private final SeekBar bar;
    private final Track track;
    private final java.util.BitSet seen = new java.util.BitSet(); // the seconds that were played, on any device
    private MediaPlayer player;
    private Surface surface;
    private boolean ready, wanted = true, streams, asked, ended, closed, dragging, held, moved; // held: a call stopped it; moved: to another place, since the last save
    private int wide, high, from; // the picture's size, and where to begin, in ms
    private final JSONArray turns;
    private JSONArray fresh = new JSONArray(); // the pieces played since the last save, in seconds
    private double last = -1;
    private long told;

    Vid(Activity a, String key, Room home) {
        super(a, home, "vid", 2, FLOAT, 0.4f);
        this.key = key;
        JSONObject v = Store.vid(a, key);
        if (v == null) v = new JSONObject();
        turns = v.optJSONArray("turns");
        from = (int) (1000 * v.optDouble("at", 0));
        seen(v.optJSONArray("watched"));
        try { seen(new JSONObject(Store.spot(a, key)).optJSONArray("pieces")); } catch (JSONException e) { /* none waiting */ }
        try { double at = new JSONObject(Store.spot(a, key)).getDouble("at"); from = at > 5 ? (int) (1000 * at) : 0; } catch (JSONException e) { /* the list has the newest */ }

        done = v.optBoolean("done");
        LinearLayout all = new LinearLayout(a), head = row(), foot = row();
        all.setOrientation(LinearLayout.VERTICAL);
        TextView title = Look.title(a, v.optString("title", "Vid"));
        head.addView(title, new LinearLayout.LayoutParams(0, -1, 1));
        if (home != null) places(head, title);
        mark = home != null ? null : Look.word(a, "", x -> mark()); // beside a wksht, the bar over it has these two
        if (home == null) { // as over a wksht: the way back, what it is, and the buttons in a bar of glass
            head.addView(Look.back(a, "Done", x -> a.finish()), 0, new LinearLayout.LayoutParams(px(ROW), px(ROW)));
            LinearLayout bar = Look.bar(a);
            if (Opener.wkshtOf(a, key) != null) bar.addView(Look.word(a, "Wksht", x -> Opener.beside(a, key, 0)));
            said = new Said(a, v.optString("captions"));
            if (said.any()) bar.addView(script = Look.word(a, "Transcript", x -> words()));
            bar.addView(mark);
            head.addView(bar, new LinearLayout.LayoutParams(-2, px(ROW)));
            marked();
        } else said = new Said(a, v.optString("captions"));
        FrameLayout stage = new FrameLayout(a);
        stage.setBackgroundColor(Color.BLACK);
        picture = new TextureView(a);
        picture.setSurfaceTextureListener(this);
        stage.addView(picture, new LayoutParams(-1, -1, Gravity.CENTER));
        stage.addView(said, new LayoutParams(-1, -1, Gravity.CENTER));
        say = text("", 14);
        say.setTextColor(Color.WHITE); // the stage is black
        say.setGravity(Gravity.CENTER);
        say.setPadding(px(16), 0, px(16), 0);
        stage.addView(say, new LayoutParams(-1, -1));
        stage.setOnClickListener(x -> toggle());
        stage.setContentDescription("The vid. Tap to play or pause");
        stage.addOnLayoutChangeListener((x, l, t, r, b, l2, t2, r2, b2) -> { if (r - l != r2 - l2 || b - t != b2 - t2) post(this::shape); });
        play = button("Play or pause", Bar.play(false), x -> toggle());
        foot.addView(play);
        foot.addView(word("\u221210", "10 seconds back", x -> skip(-10)));
        foot.addView(word("+10", "10 seconds ahead", x -> skip(10)));
        bar = new SeekBar(a);
        bar.setBackground(null); // no ripple
        android.content.res.ColorStateList purple = android.content.res.ColorStateList.valueOf(Look.color(a, R.color.vid));
        bar.setProgressDrawable(track = new Track());
        bar.setThumbTintList(purple);
        bar.setFocusable(false);
        bar.setContentDescription("Place in the vid");
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar b, int n, boolean you) { if (you) clock(n * 100); }
            @Override public void onStartTrackingTouch(SeekBar b) { dragging = true; }
            @Override public void onStopTrackingTouch(SeekBar b) { dragging = false; to(b.getProgress() * 100); }
        });
        foot.addView(bar, new LinearLayout.LayoutParams(0, -1, 1));
        time = text("", 12);
        foot.addView(time);
        speed = word("", "Speed", x -> faster(0));
        foot.addView(speed);
        if (said.any()) foot.addView(word("CC", "Captions", x -> captions()));
        Look.floats(foot);
        int gap = home == null ? Look.gap(a) : 0;
        middle = new LinearLayout(a); // the vid, and its transcript beside it, or under it where there's more room there
        middle.addView(stage, new LinearLayout.LayoutParams(0, -1, 1));
        for (View x : new View[] { head, middle, foot }) {
            LinearLayout.LayoutParams p = x == middle ? new LinearLayout.LayoutParams(-1, 0, 1) : new LinearLayout.LayoutParams(-1, px(ROW));
            if (x != middle) p.setMargins(gap, gap, gap, gap);
            all.addView(x, p);
        }
        addView(all, new LayoutParams(-1, -1));
        if (home != null) grips();
        showSpeed();
        if (home == null) Look.keys(title);
        middle.addOnLayoutChangeListener((x, l, t, r, b, l2, t2, r2, b2) -> { if (r - l != r2 - l2 || b - t != b2 - t2) post(this::share); });
        if (home == null && said.any() && saved().getBoolean("words", false)) words();
        setKeepScreenOn(true);
        a.getSystemService(android.net.ConnectivityManager.class).registerDefaultNetworkCallback(costs);
        a.registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        open();
        main.post(tick);
    }


    /** Mark it completed, or not. The main screen writes it down. */
    void mark() {
        done = !done;
        Store.mark(a, key, done);
        MainActivity.poke();
        Opener.say(a, "The vid is " + (done ? "marked completed." : "not marked completed now."));
        marked();
    }
    private void marked() { mark.setText(done ? "\u2713 Completed" : "Completed"); Look.press(mark, done, R.color.done); }

    // ---- what is said (Said)

    /** How large the captions are, or off. */
    private void captions() {
        Opener.still(new android.app.AlertDialog.Builder(a).setTitle("Captions").setSingleChoiceItems(Said.NAMES, said.size(), (d, i) -> { said.size(i); d.dismiss(); }).setNegativeButton("Close", null).create());
    }
    /** The transcript, or put it away. Only where the vid has the whole screen: beside a wksht there's no room to read it. */
    private void words() {
        boolean on = words == null || words.getVisibility() != VISIBLE;
        if (words == null) middle.addView(words = said.words(this::to, this::words), new LinearLayout.LayoutParams(0, -1, 0));
        if (!on) words.quiet();
        words.setVisibility(on ? VISIBLE : GONE);
        saved().edit().putBoolean("words", on).apply();
        Look.press(script, on, R.color.accent);
        share();
        if (on) words.post(() -> words.follow(true));
    }
    private void share() {
        if (words == null) return;
        boolean under = middle.getHeight() > middle.getWidth();
        View stage = middle.getChildAt(0);
        middle.setOrientation(under ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        boolean on = words.getVisibility() == VISIBLE;
        int high = on && under ? Math.min(middle.getHeight() * 45 / 100, Math.round(middle.getWidth() / shape())) : 0; // the picture's own height, and the rest is for the words
        stage.setLayoutParams(under ? on ? new LinearLayout.LayoutParams(-1, high) : new LinearLayout.LayoutParams(-1, 0, 1) : new LinearLayout.LayoutParams(0, -1, 1));
        words.setLayoutParams(under ? new LinearLayout.LayoutParams(-1, 0, 1) : new LinearLayout.LayoutParams(Math.min(px(400), Math.max(px(260), middle.getWidth() * 3 / 10)), -1));
    }

    // ---- its parts

    private TextView text(String s, int size) { TextView t = new TextView(a); t.setText(s); t.setTextSize(size); t.setTextColor(Look.color(a, R.color.text)); t.setGravity(Gravity.CENTER_VERTICAL); return t; }
    private TextView word(String s, String name, OnClickListener f) {
        TextView t = Look.word(a, s, f);
        t.setContentDescription(name);
        t.setPadding(px(6), 0, px(6), 0);
        return t;
    }
    @Override float shape() { // the picture keeps its shape, as large as fits
        float s = wide > 0 && high > 0 ? (float) wide / high : 16 / 9f;
        View stage = (View) picture.getParent();
        int w = stage.getWidth(), h = stage.getHeight();
        if (w > 0 && h > 0) {
            int pw = Math.min(w, Math.round(h * s)), ph = Math.min(h, Math.round(w / s));
            ViewGroup.LayoutParams p = picture.getLayoutParams();
            if (p.width != pw || p.height != ph) { p.width = pw; p.height = ph; picture.requestLayout(); }
            ViewGroup.LayoutParams s2 = said.getLayoutParams(); // the captions go on the picture, not on the black around it
            if (s2.width != pw || s2.height != ph) { s2.width = pw; s2.height = ph; said.requestLayout(); }
        }
        return s;
    }

    // ---- playing

    private void open() {
        JSONObject v = Store.vid(a, key);
        String path = v == null ? "" : v.optString("file");
        File here = Store.file(a, path);
        streams = here == null;
        if (here != null) { load(here.getPath()); return; }
        if (path.isEmpty()) { trouble("There's no saved copy of this vid."); return; }
        if (!Drive.signedIn(a)) { trouble("This vid isn't on this device. Sign in to OneDrive in Settings to play it from there, or to download it."); return; }
        android.net.ConnectivityManager net = a.getSystemService(android.net.ConnectivityManager.class);
        if (net.getActiveNetwork() == null) { trouble("This vid isn't on this device, and there's no connection. Settings can download the vids while you have one."); return; }
        if (net.isActiveNetworkMetered()) { trouble("This vid isn't on this device, and this connection may charge for data. It plays on Wi-Fi."); return; }
        say.setText("Opening it from OneDrive.");
        new Thread(() -> {
            String at = null, wrong = "";
            try {
                JSONObject i = Sync.seen(a, path);
                if (i == null) wrong = "This vid isn't in your OneDrive.";
                else at = Drive.address(a, i.optString("id"));
            } catch (IOException e) { wrong = Sync.plain(e); }
            String to = at, w = wrong;
            main.post(() -> { if (closed) return; if (to == null) trouble(w); else if (net.isActiveNetworkMetered()) open(); else load(to); }); // it can have changed meanwhile, and open says so
        }).start();
    }

    private void trouble(String s) { say.setText(s); say.setVisibility(VISIBLE); showPlay(); }

    private void load(String at) {
        if (player != null) player.release();
        ready = ended = false;
        MediaPlayer m = player = new MediaPlayer();
        m.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build());
        m.setOnVideoSizeChangedListener((x, w, h) -> { wide = w; high = h; lay(false); shape(); });
        m.setOnPreparedListener(x -> {
            if (x != player) return;
            ready = true;
            bar.setMax(x.getDuration() / 100);
            say.setVisibility(streams ? VISIBLE : GONE);
            say.setText("");
            if (from > 0 && from < x.getDuration() - 1000) x.seekTo(from, MediaPlayer.SEEK_CLOSEST);
            clock(from);
            if (wanted) start();
        });
        m.setOnInfoListener((x, what, extra) -> {
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) { say.setText("Loading"); say.setVisibility(VISIBLE); }
            else if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END || what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) say.setVisibility(GONE);
            return false;
        });
        m.setOnSeekCompleteListener(x -> { last = -1; clock(x.getCurrentPosition()); });
        m.setOnCompletionListener(x -> { if (x != player || !ready) return; note(); ended = true; wanted = false; report(); showPlay(); clock(x.getDuration()); });
        m.setOnErrorListener((x, what, extra) -> {
            if (x != player) return true;
            from = ready ? now() : from;
            ready = false;
            report();
            if (streams && !asked) { asked = true; open(); } // OneDrive's address is only good for a while: get another, and go on from here
            else trouble("This vid can't be played (" + what + ", " + extra + ").");
            return true;
        });
        try {
            if (surface != null) m.setSurface(surface);
            m.setDataSource(at);
            m.prepareAsync();
        } catch (IOException | RuntimeException e) { player = null; m.release(); trouble("This vid can't be played: " + e.getMessage()); }
    }

    private final AudioFocusRequest focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
        .setOnAudioFocusChangeListener(n -> { // a call, or another app that plays something
            if (n == AudioManager.AUDIOFOCUS_LOSS) pause();
            else if (n == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) { boolean was = playing(); pause(); held = was; } // it goes on after
            else if (n == AudioManager.AUDIOFOCUS_GAIN && held) start();
        }).build();
    private final BroadcastReceiver unplugged = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { pause(); } }; // the headphones
    /** The Wi-Fi went in the middle of a vid that comes from OneDrive: the player would go on over the phone's data by itself. */
    private final android.net.ConnectivityManager.NetworkCallback costs = new android.net.ConnectivityManager.NetworkCallback() {
        @Override public void onCapabilitiesChanged(android.net.Network n, android.net.NetworkCapabilities can) {
            if (!Drive.free(can)) main.post(() -> {
                if (closed || !streams || player == null) return;
                from = now();
                pause();
                player.release();
                player = null;
                ready = false;
                trouble("This connection may charge for data, so the vid stopped. It goes on from here on Wi-Fi.");
            });
        }
    };

    private int now() { try { return player == null || !ready ? from : player.getCurrentPosition(); } catch (IllegalStateException e) { return from; } }
    boolean playing() { return player != null && ready && player.isPlaying(); }

    private void start() {
        wanted = true;
        if (!ready) return;
        held = false;
        if (a.getSystemService(AudioManager.class).requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { wanted = false; showPlay(); return; } // a call is going on
        if (ended) { ended = false; player.seekTo(0, MediaPlayer.SEEK_CLOSEST); }
        last = -1;
        try { player.setPlaybackParams(new PlaybackParams().setSpeed(rate())); } catch (IllegalStateException | IllegalArgumentException e) { /* at its own speed */ }
        player.start();
        asked = false;
        showPlay();
    }

    @Override void pause() {
        wanted = held = false;
        if (playing()) { note(); player.pause(); }
        last = -1;
        report();
        showPlay();
    }

    void toggle() {
        if (player == null) { wanted = true; open(); } // it couldn't be opened before
        else if (playing()) pause(); else start();
    }

    void skip(int seconds) { to(now() + seconds * 1000); }
    private void to(int ms) {
        if (!ready) return;
        note();
        last = -1;
        ended = false;
        moved = true;
        int n = Math.max(0, Math.min(player.getDuration() - 200, ms));
        player.seekTo(n, MediaPlayer.SEEK_CLOSEST);
        clock(n);
    }

    private float rate() { return saved().getFloat("speed", 1); }
    /** Slower (-1), faster (1), or the next one, and from the fastest back to the slowest (0). */
    void faster(int by) {
        int i = 0;
        for (int n = 0; n < SPEEDS.length; n++) if (Math.abs(SPEEDS[n] - rate()) < 0.01f) i = n;
        i = by == 0 ? (i + 1) % SPEEDS.length : Math.max(0, Math.min(SPEEDS.length - 1, i + by));
        saved().edit().putFloat("speed", SPEEDS[i]).apply();
        showSpeed();
        if (playing()) try { player.setPlaybackParams(new PlaybackParams().setSpeed(SPEEDS[i])); } catch (IllegalStateException | IllegalArgumentException e) { /* it stays */ }
    }
    private void showSpeed() { String s = String.valueOf(rate()); speed.setText(s.replaceFirst("\\.0$", "") + "\u00d7"); }
    private void showPlay() { Drawable i = Bar.play(playing()); play.setImageDrawable(i); Look.main(play); play.setSelected(playing()); }

    private static String clock(long s, boolean hours) { return hours ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String.format(java.util.Locale.ROOT, "%d:%02d", s / 60, s % 60); }
    private void clock(int ms) {
        said.at(ms);
        int all = ready ? player.getDuration() : 0;
        time.setText(all == 0 ? "" : clock(ms / 1000, all >= 3_600_000) + (getWidth() > 0 && getWidth() < px(290) ? "" : " / " + clock(all / 1000, all >= 3_600_000))); // a narrow one keeps the room for its timeline
        int part = all < 1000 ? 0 : Math.min(100, 100 * seen.cardinality() / (all / 1000));
        if (part > 0 && getWidth() >= px(620)) time.append(", " + part + "% watched");
        bar.setContentDescription("Place in the vid" + (part > 0 ? ", " + part + "% watched" : ""));
        if (!dragging) bar.setProgress(ms / 100);
        track.invalidateSelf();
    }

    // ---- how far you got

    /** The same rule as on the computer (windows/page/vid.js): only what was really played counts, not what was skipped. */
    private void note() {
        double t = now() / 1000.0;
        if (last >= 0 && t > last && t - last < 2 * rate() + 1) {
            try {
                JSONArray p = fresh.length() == 0 ? null : fresh.getJSONArray(fresh.length() - 1);
                if (p != null && p.getDouble(1) == last) p.put(1, t); else fresh.put(new JSONArray().put(last).put(t));
            } catch (JSONException e) { /* it can't be */ }
        }
        if (last >= 0 && t > last && t - last < 2 * rate() + 1) seen.set((int) last, (int) t + 1);
        last = t;
    }
    private void seen(JSONArray pieces) { for (int i = 0; pieces != null && i < pieces.length(); i++) { JSONArray p = pieces.optJSONArray(i); if (p != null && p.optDouble(1) > p.optDouble(0)) seen.set((int) p.optDouble(0), (int) Math.ceil(p.optDouble(1))); } }

    /** The timeline: the parts you've watched are filled in, as on the computer. */
    private final class Track extends Drawable {
        private final android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        @Override public void draw(android.graphics.Canvas c) {
            android.graphics.Rect b = getBounds();
            float half = px(5), mid = b.exactCenterY(), all = ready ? player.getDuration() / 1000f : 0;
            android.graphics.Path round = new android.graphics.Path();
            round.addRoundRect(b.left, mid - half, b.right, mid + half, half, half, android.graphics.Path.Direction.CW);
            c.save();
            c.clipPath(round);
            int soft = Look.color(a, R.color.soft);
            c.drawColor(Color.argb(66, Color.red(soft), Color.green(soft), Color.blue(soft)));
            paint.setColor(Look.color(a, R.color.vid));
            for (int from = seen.nextSetBit(0); from >= 0 && all > 0; ) {
                int to = seen.nextClearBit(from);
                c.drawRect(b.left + b.width() * Math.min(1, from / all), mid - half, b.left + b.width() * Math.min(1, to / all), mid + half, paint);
                from = seen.nextSetBit(to);
            }
            c.restore();
        }
        @Override public void setAlpha(int n) { }
        @Override public void setColorFilter(android.graphics.ColorFilter f) { }
        @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
    }

    private void report() {
        told = System.currentTimeMillis();
        if (!ready && fresh.length() == 0 || fresh.length() == 0 && last < 0 && !ended && !moved) return;
        try {
            JSONArray pieces = new JSONArray();
            try { pieces = new JSONObject(Store.spot(a, key)).getJSONArray("pieces"); } catch (JSONException e) { /* none waiting */ }
            for (int i = 0; i < fresh.length(); i++) pieces.put(fresh.get(i));
            int all = player.getDuration();
            if (all <= 0) return;
            fresh = new JSONArray();
            moved = false;
            Store.spot(a, key, new JSONObject().put("at", ended ? 0 : Math.round(now() / 100.0) / 10.0).put("length", Math.round(all / 100.0) / 10.0).put("pieces", pieces).put("when", told).toString());
        } catch (JSONException | IllegalStateException e) { /* the next one */ }
        MainActivity.poke();
    }

    /** The page of the wksht that goes with where the vid is, from 1, or 0 if it has none. */
    int page() {
        int t = now() / 1000, p = 0;
        for (int i = 0; turns != null && i < turns.length(); i++) { JSONArray x = turns.optJSONArray(i); if (i == 0 || x.optDouble(0) <= t) p = x.optInt(1); }
        return p;
    }
    @Override boolean turns() { return turns != null && turns.length() > 0; }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (playing()) {
                note();
                if (!dragging) clock(now());
                if (System.currentTimeMillis() - told > 5_000) report();
            }
            main.postDelayed(this, playing() ? Math.max(15, Math.min(250, (long) (said.next(now()) / rate()) + 5)) : 250); // sooner when a caption is due
        }
    };

    /** The keys of the pane on the computer, but for L, which is the lasso here: ahead is Shift+L too, and by itself where there's no lasso. */
    @Override boolean key(KeyEvent e) {
        Runnable r;
        if (words != null && words.getVisibility() == VISIBLE && words.typing()) return e.getKeyCode() == KeyEvent.KEYCODE_ESCAPE && (e.getAction() != KeyEvent.ACTION_DOWN || words.back());
        switch (e.getKeyCode()) {
            case KeyEvent.KEYCODE_X: if (!said.any() || e.isShiftPressed() && home != null) return false; r = e.isShiftPressed() ? this::words : said::flip; break;
            case KeyEvent.KEYCODE_MINUS: if (!said.any()) return false; r = () -> said.size(said.size() - 1); break;
            case KeyEvent.KEYCODE_EQUALS: case KeyEvent.KEYCODE_PLUS: if (!said.any()) return false; r = () -> said.size(said.size() + 1); break;
            case KeyEvent.KEYCODE_SPACE: case KeyEvent.KEYCODE_K: case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: r = this::toggle; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY: r = this::start; break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: r = this::pause; break;
            case KeyEvent.KEYCODE_J: r = () -> skip(-10); break;
            case KeyEvent.KEYCODE_P: if (home != null) return false; r = () -> Opener.beside(a, key, 0); break; // the same key closes it there
            case KeyEvent.KEYCODE_D: if (home != null) return false; r = this::mark; break; // the wksht's own
            case KeyEvent.KEYCODE_L: if (home != null && !e.isShiftPressed()) return false; r = () -> skip(10); break;
            case KeyEvent.KEYCODE_DPAD_LEFT: if (home != null) return false; r = () -> skip(-10); break;
            case KeyEvent.KEYCODE_DPAD_RIGHT: if (home != null) return false; r = () -> skip(10); break;
            case KeyEvent.KEYCODE_COMMA: if (!e.isShiftPressed()) return false; r = () -> faster(-1); break;
            case KeyEvent.KEYCODE_PERIOD: if (!e.isShiftPressed()) return false; r = () -> faster(1); break;
            default: return false;
        }
        if (e.getAction() == KeyEvent.ACTION_DOWN && (e.getRepeatCount() == 0 || e.getKeyCode() == KeyEvent.KEYCODE_J || e.getKeyCode() == KeyEvent.KEYCODE_L)) r.run();
        return true;
    }

    @Override void close() {
        if (closed) return;
        pause();
        closed = true;
        a.unregisterReceiver(unplugged);
        a.getSystemService(android.net.ConnectivityManager.class).unregisterNetworkCallback(costs);
        main.removeCallbacks(tick);
        if (player != null) player.release();
        player = null;
        ready = false;
        a.getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
    }

    @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { surface = new Surface(t); if (player != null) player.setSurface(surface); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) { }
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) { if (player != null) player.setSurface(null); if (surface != null) surface.release(); surface = null; return true; }
    @Override public void onSurfaceTextureUpdated(SurfaceTexture t) { }
}

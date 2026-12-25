package study.pane.app;

import android.app.Activity;
import android.os.Bundle;
import android.view.KeyEvent;

/** A vid by itself, on the whole screen. */
public final class VidActivity extends Activity {
    private Vid vid;

    @Override protected void onCreate(Bundle old) {
        super.onCreate(old);
        String key = getIntent().getStringExtra("key");
        if (key == null) { finish(); return; }
        setContentView(vid = new Vid(this, key, null));
    }
    @Override protected void onResume() {
        super.onResume();
        Look.whole(this);
    }
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        if (vid != null && vid.key(e)) return true;
        if (e.getKeyCode() == KeyEvent.KEYCODE_ESCAPE) { if (e.getAction() == KeyEvent.ACTION_DOWN) finish(); return true; }
        return super.dispatchKeyEvent(e);
    }
    @Override protected void onPause() { if (vid != null) vid.pause(); super.onPause(); }
    @Override protected void onDestroy() { if (vid != null) vid.close(); super.onDestroy(); }
    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }
}

package study.pane.measure;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.WebView;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import org.jacoco.agent.rt.IAgent;
import org.jacoco.agent.rt.RT;

/**
 * Writes down which lines and branches of the app have run. It's only in the app that's made for
 * measuring the tests (build_app.py --measured), and never in one that goes out.
 *
 * <p>The tests end the app without warning, so what ran is written every {@link #EVERY}
 * milliseconds. Android starts a provider before any screen, so nothing that runs is missed.
 */
public final class Measure extends ContentProvider {
  private static final String TAG = "measure";
  private static final int EVERY = 400;
  private static final int LONGEST = 8000;

  @Override
  public boolean onCreate() {
    File folder = new File(getContext().getFilesDir(), "measured");
    folder.mkdirs();
    File file = new File(folder, Process.myPid() + "." + System.currentTimeMillis() + ".exec");
    Thread writes = new Thread(() -> write(file), TAG);
    writes.setDaemon(true);
    writes.start();
    // A web view's page starts at once, so what measures it has to be there before the first one.
    WebView.setWebContentsDebuggingEnabled(true);
    File waits = new File(folder, "wait");
    File here = new File(folder, "here." + Process.myPid());
    long end = SystemClock.uptimeMillis() + LONGEST;
    while (waits.exists() && !here.exists() && SystemClock.uptimeMillis() < end) {
      SystemClock.sleep(20);
    }
    if (waits.exists() && !here.exists()) {
      Log.w(TAG, "nothing came to measure the pages");
    }
    return true;
  }

  private static void write(File file) {
    IAgent agent = RT.getAgent();
    File part = new File(file.getPath() + ".part");
    while (true) {
      try {
        Files.write(part.toPath(), agent.getExecutionData(false));
        Files.move(part.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE);
      } catch (IOException e) {
        Log.w(TAG, "could not write what ran", e);
      }
      SystemClock.sleep(EVERY);
    }
  }

  @Override
  public Cursor query(Uri uri, String[] columns, String where, String[] with, String order) {
    return null;
  }

  @Override
  public String getType(Uri uri) {
    return null;
  }

  @Override
  public Uri insert(Uri uri, ContentValues values) {
    return null;
  }

  @Override
  public int delete(Uri uri, String where, String[] with) {
    return 0;
  }

  @Override
  public int update(Uri uri, ContentValues values, String where, String[] with) {
    return 0;
  }
}

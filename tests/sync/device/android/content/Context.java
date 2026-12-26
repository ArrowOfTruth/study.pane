package android.content;

import java.io.File;
import java.util.Map;
import java.util.TreeMap;

/** As much of Android's as the app's syncing asks for. What it keeps outlives the app: disk is the device's own. */
public class Context {
    public static final int MODE_PRIVATE = 0;
    private final File dir;
    private final Map<String, Map<String, Object>> disk;
    public Context() { this(null, null); }
    public Context(File dir, Map<String, Map<String, Object>> disk) { this.dir = dir; this.disk = disk; }

    public Context getApplicationContext() { return this; }
    public File getFilesDir() { return made("files"); }
    public File getCacheDir() { return made("cache"); }
    private File made(String n) { File f = new File(dir, n); f.mkdirs(); return f; }
    public SharedPreferences getSharedPreferences(String name, int mode) { synchronized (disk) { return new SharedPreferences(disk.computeIfAbsent(name, k -> new TreeMap<>())); } }
    public <T> T getSystemService(Class<T> c) { try { return c.getDeclaredConstructor().newInstance(); } catch (ReflectiveOperationException e) { throw new IllegalStateException(e); } }
}

import android.app.UiAutomation;
import android.graphics.Point;
import android.view.Display;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.File;
import java.nio.file.Files;

/** What's on the virtual tablet's screen, as a screen reader would read it, over and over from one program (tablet.py). Android's own "uiautomator dump" says the same, but starts
 *  anew and waits a full second each time: that was most of what the tests waited for. Each line it's sent gets one answer: the screen, or nothing, and then a line with only "end". */
public final class Eyes {
    public static void main(String[] a) throws Exception {
        Class<?> shell = Class.forName("com.android.uiautomator.core.UiAutomationShellWrapper"), dumper = Class.forName("com.android.uiautomator.core.AccessibilityNodeInfoDumper");
        Object on = shell.getConstructor().newInstance();
        shell.getMethod("connect").invoke(on);
        shell.getMethod("setCompressedLayoutHierarchy", boolean.class).invoke(on, false);
        UiAutomation eyes = (UiAutomation) shell.getMethod("getUiAutomation").invoke(on);
        Object screens = Class.forName("android.hardware.display.DisplayManagerGlobal").getMethod("getInstance").invoke(null);
        File f = new File("/data/local/tmp/eyes.xml");
        java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(System.in));
        while (in.readLine() != null) {
            byte[] says = new byte[0];
            try {
                try { UiAutomation.class.getMethod("clearCache").invoke(eyes); } catch (NoSuchMethodException e) { /* before Android 14 */ } // or it repeats what it saw before
                try { eyes.waitForIdle(120, 2_000); } catch (java.util.concurrent.TimeoutException e) { /* something on it keeps changing: as it is, then */ }
                AccessibilityNodeInfo top = eyes.getRootInActiveWindow();
                if (top != null) {
                    Display d = (Display) screens.getClass().getMethod("getRealDisplay", int.class).invoke(screens, Display.DEFAULT_DISPLAY);
                    Point size = new Point();
                    d.getRealSize(size);
                    f.delete();
                    dumper.getMethod("dumpWindowToFile", AccessibilityNodeInfo.class, File.class, int.class, int.class, int.class).invoke(null, top, f, d.getRotation(), size.x, size.y);
                    if (f.exists()) says = Files.readAllBytes(f.toPath());
                }
            } catch (Exception e) { System.err.println(e); }
            System.out.write(says);
            System.out.write("\nend\n".getBytes());
            System.out.flush();
        }
        System.exit(0);
    }
}

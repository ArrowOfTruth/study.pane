package android.util;

/** Whatever the app would only write down here is a fault in the test. */
public class Log {
    public static volatile Throwable wrong;
    public static int e(String tag, String what, Throwable t) { wrong = t; return 0; }
}

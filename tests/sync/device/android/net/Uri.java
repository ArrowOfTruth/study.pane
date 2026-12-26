package android.net;

import java.nio.charset.StandardCharsets;

public class Uri {
    public static String encode(String s) {
        StringBuilder b = new StringBuilder();
        for (byte x : s.getBytes(StandardCharsets.UTF_8)) { char c = (char) (x & 255); if (c < 128 && (Character.isLetterOrDigit(c) || "_-!.~'()*".indexOf(c) >= 0)) b.append(c); else b.append(String.format("%%%02X", (int) c)); }
        return b.toString();
    }
    public static String decode(String s) { return java.net.URLDecoder.decode(s.replace("+", "%2B"), StandardCharsets.UTF_8); }
}

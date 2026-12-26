package study.pane.app;

import android.app.Activity;
import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;

/** Your class notes, the part written with the pen: plain pages with the date and the class at the top, in the course's product/notes/. They're a wksht to WkshtActivity and Sync,
 *  except that a class has none until you write the first stroke. (shared/page/notes.js has the part you type.) */
final class Note {
    private static final int PAGES = 40, W = 612, H = 792; // letter size, in points

    static boolean is(String path) { return path != null && path.matches("[^/]+/product/notes/(lec|lab)/[0-9.]{10}/[^/]+\\.notes\\.pdf"); }
    /** The course and the class it's of, for the typed part: "kite.101|lec/2027-01-19". */
    static String of(String path) { String[] p = path.split("/"); return p[0] + "|" + p[3] + "/" + p[4].replace('.', '-'); }
    /** What to call one, in a question about it. */
    static String word(String path) { return is(path) ? "notes page" : "wksht"; }

    /** Open a class's notes. If there are none yet, the pages are made outside the synced folder, and go to their place with the first save. */
    static void open(Activity a, String path, String head) {
        if (!is(path) || Store.root(a) == null || !Store.ready(a)) { Opener.say(a, "This device has to sync once before it can keep notes."); return; }
        if (!WkshtActivity.can()) { Opener.old(a); return; }
        android.content.Intent i = new android.content.Intent(a, WkshtActivity.class).putExtra("path", path).addFlags(android.content.Intent.FLAG_ACTIVITY_NO_ANIMATION);
        if (Store.file(a, path) == null) try {
            File f = new File(a.getCacheDir(), "notes/" + path.substring(path.lastIndexOf('/') + 1));
            f.getParentFile().mkdirs();
            Files.write(f.toPath(), blank(head));
            i.putExtra("fresh", f.getPath());
        } catch (IOException e) { Opener.say(a, "The page couldn't be made: " + e.getMessage()); return; }
        a.startActivity(i);
    }

    /** Pages with a line of text at the top and a thin line under it, and nothing else. They share what's drawn on them, so the file is small. */
    static byte[] blank(String head) throws IOException {
        String said = head.replaceAll("[^\\x20-\\x7e]", " ").replaceAll("([\\\\()])", "\\\\$1");
        String draw = "BT /F 13 Tf 0.31 0.32 0.29 rg 40 " + (H - 40) + " Td (" + said + ") Tj ET 0.79 0.77 0.71 RG 0.8 w 40 " + (H - 50) + " m " + (W - 40) + " " + (H - 50) + " l S";
        StringBuilder kids = new StringBuilder();
        for (int n = 0; n < PAGES; n++) kids.append(n + 5).append(" 0 R ");
        java.util.List<String> its = new java.util.ArrayList<>();
        its.add("<</Type/Catalog/Pages 2 0 R>>");
        its.add("<</Type/Pages/Count " + PAGES + "/Kids[" + kids.toString().trim() + "]/MediaBox[0 0 " + W + " " + H + "]/Resources<</Font<</F 3 0 R>>>>>>");
        its.add("<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>");
        its.add("<</Length " + draw.length() + ">>stream\n" + draw + "\nendstream");
        for (int n = 0; n < PAGES; n++) its.add("<</Type/Page/Parent 2 0 R/Contents 4 0 R>>");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        put(out, "%PDF-1.7\n");
        StringBuilder at = new StringBuilder("0000000000 65535 f \n");
        for (int n = 0; n < its.size(); n++) {
            at.append(String.format(java.util.Locale.ROOT, "%010d 00000 n \n", out.size()));
            put(out, (n + 1) + " 0 obj\n" + its.get(n) + "\nendobj\n");
        }
        int start = out.size();
        put(out, "xref\n0 " + (its.size() + 1) + "\n" + at + "trailer\n<</Size " + (its.size() + 1) + "/Root 1 0 R>>\nstartxref\n" + start + "\n%%EOF\n");
        return out.toByteArray();
    }
    /** Whether nothing was ever written on them: they're the pages with their own first line, and not one letter more. The computer goes by the same (windows/pages.js). */
    static boolean empty(File f) throws IOException {
        if (f.length() > 20_000) return false;
        byte[] b = Files.readAllBytes(f.toPath());
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\(((?:[^\\\\()]|\\\\.)*)\\) Tj ET").matcher(new String(b, StandardCharsets.ISO_8859_1));
        return m.find() && java.util.Arrays.equals(blank(m.group(1).replaceAll("\\\\(.)", "$1")), b);
    }
    private static void put(ByteArrayOutputStream out, String s) throws IOException { out.write(s.getBytes(StandardCharsets.ISO_8859_1)); }

    // ---- for the page (android/page/tablet.js)

    /** The written ones of a course: each file's place, from the course's folder. */
    static String written(Context c, String folder) {
        JSONArray out = new JSONArray();
        File top = Store.root(c) == null ? null : new File(Store.root(c), folder + "/product/notes");
        for (File side : in(top)) for (File day : in(side)) for (File f : in(day)) if (f.getName().endsWith(".notes.pdf") && written(f)) out.put("product/notes/" + side.getName() + "/" + day.getName() + "/" + f.getName());
        return out.toString();
    }
    private static final java.util.Map<String, Boolean> known = new java.util.concurrent.ConcurrentHashMap<>();
    /** The computer makes the pages of every class ahead of time, so that one is there says nothing. */
    private static boolean written(File f) {
        return known.computeIfAbsent(f.getPath() + "|" + f.lastModified() + "|" + f.length(), k -> { try { return !empty(f); } catch (IOException e) { return true; } });
    }
    private static File[] in(File d) { File[] all = d == null ? null : d.listFiles(); if (all == null) return new File[0]; java.util.Arrays.sort(all); return all; }
}

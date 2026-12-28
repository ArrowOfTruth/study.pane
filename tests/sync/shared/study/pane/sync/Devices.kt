package study.pane.app;

import java.io.File;
import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Three devices and a computer change the same files at random, and sync at random: also in the middle of each other's syncs, with OneDrive failing now and then, and with Android ending
 *  the app at any moment. Then everything settles, and it's checked that nothing anyone wrote is gone, that nothing was put aside without you having chosen, and that all of them have the same.
 *  Each round is made from its number, so one that goes wrong can mostly be run again by it: what two of them do at the very same moment can come in another order.   java Devices <classes> <android.jar> <first round> <rounds> */
public final class Devices {
    static final String[] NAMES = { "sm.x910", "sm.s928u", "sm.x200" };
    static final String W = "test.999/product/wkshts/lec/ch.0", N = "test.999/product/notes/lec/2027.01.19/test.999.lec.2027.01.19.notes.pdf";
    static final Pattern INK = Pattern.compile("/Stamp (\\w+)");
    static URL[] app;
    static final AtomicInteger TOOK = new AtomicInteger(); // how often one did

    final Random r;
    final Cloud cloud = new Cloud();
    final Path dir;
    final Map<String, Map<String, Map<String, Object>>> disks = new HashMap<>();
    final Map<String, Device> on = new TreeMap<>();
    final Set<String> written = new TreeSet<>(), given = new HashSet<>(); // every stroke, and the ones that may be left with only a kept copy: you, or the computer, let go of them
    final Map<String, Integer> done = new HashMap<>();
    final Map<String, String> opened = new java.util.concurrent.ConcurrentHashMap<>(); // what's in the wksht that's open on each: only its own writing may change that, and a newer copy that takes its place
    final Set<String> busy = java.util.concurrent.ConcurrentHashMap.newKeySet();
    final List<String> story = java.util.Collections.synchronizedList(new ArrayList<>());
    int strokes, versions, depth;
    boolean calm;
    volatile Throwable fault; // found on one of the app's own threads, which keeps it to itself

    Devices(long seed) throws Exception { r = new Random(seed); dir = Files.createTempDirectory("sync." + seed + "."); cloud.took = (who, text) -> { opened.put(who, text); TOOK.incrementAndGet(); }; }

    static Device device(String name, File dir, Map<String, Map<String, Object>> disk, Cloud cloud) throws Exception {
        dir.mkdirs();
        return (Device) new URLClassLoader(app, Devices.class.getClassLoader()).loadClass("study.pane.app.Phone").getConstructor(String.class, File.class, Map.class, Cloud.class).newInstance(name, dir, disk, cloud);
    }
    void start(String name) throws Exception { cloud.start(name); on.put(name, device(name, dir.resolve(name).toFile().getCanonicalFile(), disks.computeIfAbsent(name, k -> new HashMap<>()), cloud)); }

    synchronized boolean chance(double p) { return r.nextDouble() < p; }
    synchronized int pick(int n) { return r.nextInt(n); }
    static Set<String> ink(String s) { Set<String> all = new TreeSet<>(); if (s != null) for (Matcher m = INK.matcher(s); m.find(); ) all.add(m.group(1)); return all; }

    String sync(String who) throws Exception {
        Device d = on.get(who);
        busy.add(who);
        String said;
        try { said = d.sync(); } finally { busy.remove(who); }
        if (fault != null) throw new AssertionError(fault.getMessage(), fault instanceof AssertionError ? null : fault);
        story.add(who + " synced" + (said.isEmpty() ? "" : ": " + said));
        if (cloud.dead(who)) { opened.remove(who); start(who); return said; }
        Map<String, String> has = d.files();
        no(d.open() != null && !opened.get(who).equals(has.get(d.open())), who + ": the open wksht was changed under the pen");
        for (Map.Entry<String, String> f : has.entrySet()) if (d.yours(f.getKey()) && d.waiting() == 0) for (String s : ink(f.getValue())) no(!cloud.ever.contains(s), who + " says all of it is in OneDrive, and " + s + " never was");
        return said;
    }

    /** Something one of them does. In: the device that's in the middle of a sync, or null. */
    void something(String in) throws Exception {
        String who = NAMES[pick(NAMES.length)];
        Device d = on.get(who);
        int k = pick(100);
        if (k < 34) {
            List<String> its = new ArrayList<>(d.files().keySet().stream().filter(d::yours).filter(p -> p.endsWith(".pdf")).toList());
            if (its.isEmpty() || chance(0.1) && !its.contains(N)) its = List.of(N);
            write(who, d.open() != null ? d.open() : its.get(pick(its.size())));
        } else if (k < 42) {
            int n = done.merge(who, 1, Integer::sum);
            d.progress("test.999", "{\"n\":" + n + "}");
        } else if (k < 50) {
            List<String> its = d.files().keySet().stream().filter(d::yours).filter(p -> p.endsWith(".pdf")).toList();
            open(who, d.open() != null || its.isEmpty() ? null : its.get(pick(its.size())));
        } else if (k < 60) answer(who);
        else if (k < 66) computer();
        else if (k < 76) d.rest();
        else if (!who.equals(in)) sync(who);
    }
    synchronized void write(String who, String path) throws Exception {
        String s = who.substring(3) + "x" + ++strokes;
        synchronized (written) { written.add(s); }
        on.get(who).write(path, "\n/Stamp " + s);
        if (path.equals(on.get(who).open())) opened.merge(who, "\n/Stamp " + s, String::concat);
        story.add(who + " writes " + s + " on " + path);
    }
    synchronized void open(String who, String path) throws Exception {
        Device d = on.get(who);
        d.open(path); // from here on no sync touches it
        if (path != null) { String has = d.files().get(path); if (has == null) d.open(null); else opened.put(who, has); }
        story.add(who + " has open: " + d.open());
    }
    void answer(String who) throws Exception {
        Device d = on.get(who);
        for (Map.Entry<String, String> q : d.asks().entrySet()) {
            String which = List.of("mine", "theirs", "both").get(pick(3)), path = q.getKey(), there = cloud.text(path);
            Set<String> mine = ink(d.files().get(path)), theirs = ink(there);
            if (which.equals("both") && there == null) which = "mine"; // it isn't offered then
            if (!d.answer(path, which, q.getValue())) continue;
            if (which.equals("mine")) given.addAll(theirs);
            if (which.equals("theirs")) given.addAll(mine);
            story.add(who + " chooses " + which + " for " + path);
        }
    }
    /** The computer builds a wksht again, takes one away, or makes something else. */
    void computer() {
        if (chance(0.3)) { // the pages for a class: made ahead, and taken away again when it moves, but only with nothing on them
            synchronized (cloud) { String has = cloud.text(N); if (has == null) cloud.put(N, Cloud.PAGES); else if (has.equals(Cloud.PAGES)) cloud.remove(N); else return; }
            story.add("the computer makes the notes' pages, or takes the empty ones away");
            return;
        }
        String w = W + (1 + pick(3)) + "/a.wksht.pdf";
        int k = pick(10);
        if (k < 6) { cloud.put("test.999/product/wksht.answers/lec/ch.01/a.wksht.answers.pdf", "%PDF answers " + ++versions); return; }
        synchronized (cloud) { // what's written on that version is only kept: the user is asked before a wksht is built again
            given.addAll(ink(cloud.text(w)));
            if (k < 9) cloud.put(w, "%PDF version " + ++versions); else cloud.remove(w);
        }
        story.add("the computer " + (k < 9 ? "builds " : "takes away ") + w);
    }

    void meanwhile(String who, String what, boolean after) throws IOException {
        try { happens(who, what, after); } catch (AssertionError e) { if (fault == null) fault = e.getCause() == null ? e : e.getCause(); throw e; }
    }
    private void happens(String who, String what, boolean after) throws IOException {
        no(!busy.contains(who) && !cloud.dead(who), who + " is still at work after its sync ended: " + what);
        if (calm) return;
        String[] of = what.split(" ", 2);
        boolean line = of[0].equals("since") || of[0].equals("upload"); // only there nothing else of that device is at work
        if (cloud.dead(who)) throw new Cloud.Ended();
        if (line && chance(0.03)) { story.add(who + " is ended " + (after ? "after " : "before ") + what); cloud.end(who); }
        if (chance(0.02)) { story.add(who + " loses the network " + (after ? "after " : "before ") + what); throw new IOException("the network went away"); }
        if (of.length > 1 && of[1].contains("/product/") && on.get(who).yours(of[1]) && chance(0.25)) // the very file that's on its way
            try { if (chance(0.7)) write(who, of[1]); else if (on.get(who).open() == null) open(who, of[1]); } catch (Exception e) { throw new AssertionError(e); }
        synchronized (this) {
            if (depth > 0 || !chance(0.12)) return;
            depth++;
        }
        Throwable[] wrong = new Throwable[1];
        Thread t = new Thread(() -> { try { something(who); } catch (Throwable e) { wrong[0] = e; } }); // on its own: the app may interrupt this one
        t.start();
        for (boolean on = true; on; ) try { t.join(); on = false; } catch (InterruptedException e) { /* it still has to end */ }
        synchronized (this) { depth--; }
        if (wrong[0] != null) throw wrong[0] instanceof AssertionError a ? a : new AssertionError(wrong[0]);
    }

    void run() throws Exception {
        for (int i = 1; i < 4; i++) cloud.put(W + i + "/a.wksht.pdf", "%PDF version " + ++versions);
        cloud.put("study.pane/cloud.sync/tablet/snapshot.json", "{}");
        calm = true;
        for (String n : NAMES) { start(n); no(!sync(n).isEmpty(), "the first sync"); }
        calm = false;
        cloud.meanwhile = this::meanwhile;
        for (int i = 0; i < 60; i++) something(null);

        calm = true;
        for (String n : NAMES) { open(n, null); on.get(n).rest(); }
        boolean settled = false;
        for (int i = 0; i < 25 && !settled; i++) {
            settled = true;
            for (String n : NAMES) {
                String said = sync(n);
                // Only on Windows, where this can run too: its virus scanner holds a file that was just written, and a file can't take its place. Android and GitHub's computers never do that. The app says so and goes on with the next sync, as here.
                for (int k = 0; k < 5 && said.contains("AccessDeniedException") && java.io.File.separatorChar == '\\'; k++) { Thread.sleep(100); said = sync(n); }
                no(!said.isEmpty(), n + " says, with nothing in its way: " + said);
                if (!on.get(n).asks().isEmpty()) { answer(n); settled = false; }
                if (on.get(n).waiting() > 0) settled = false;
            }
            for (String n : NAMES) if (!same(n)) settled = false;
        }
        Map<String, String> there = cloud.files();
        Set<String> up = new TreeSet<>(), somewhere = new TreeSet<>();
        there.values().forEach(t -> up.addAll(ink(t)));
        somewhere.addAll(up);
        for (String n : NAMES) { on.get(n).files().values().forEach(t -> somewhere.addAll(ink(t))); on.get(n).kept().values().forEach(t -> somewhere.addAll(ink(t))); }
        Set<String> lost = new TreeSet<>(written), aside = new TreeSet<>(written);
        lost.removeAll(somewhere);
        aside.removeAll(up);
        aside.removeAll(given);
        no(!lost.isEmpty(), "gone everywhere: " + lost);
        no(!aside.isEmpty(), "left with only a kept copy, though nobody chose that: " + aside);
        for (String n : NAMES) {
            no(!same(n), n + " has something else than OneDrive");
            no(on.get(n).waiting() > 0 || !on.get(n).asks().isEmpty(), n + " still has something waiting");
            Integer k = done.get(n);
            no(k != null && !("{\"n\":" + k + "}").equals(there.get("study.pane/cloud.sync/progress/devices/" + n + "/test.999.json")), n + "'s progress isn't the newest in OneDrive");
        }
        try (var s = Files.walk(dir)) { s.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete()); }
    }
    boolean same(String n) throws IOException { return on.get(n).files().equals(cloud.files()); }
    static void no(boolean bad, String why) { if (bad) throw new AssertionError(why); }

    // ---- your three choices, one after the other

    static void choices() throws Exception {
        for (String which : List.of("mine", "theirs", "both")) {
            Devices d = new Devices(0);
            String p = W + "1/a.wksht.pdf", a = NAMES[0], b = NAMES[1];
            d.cloud.put(p, "%PDF version 1");
            d.calm = true;
            for (String n : List.of(a, b)) { d.start(n); d.sync(n); }
            d.on.get(a).write(p, "\n/Stamp a");
            d.on.get(b).write(p, "\n/Stamp b");
            d.sync(a);
            d.sync(b);
            Device on = d.on.get(b);
            no(on.asks().size() != 1 || !ink(on.files().get(p)).equals(Set.of("b")) || !ink(d.cloud.text(p)).equals(Set.of("a")), "nothing may change until you choose");
            no(!on.answer(p, which, on.asks().get(p)), "your choice should count");
            no(!d.sync(b).isEmpty(), "after " + which);
            Set<String> there = ink(d.cloud.text(p)), kept = new TreeSet<>();
            on.kept().values().forEach(t -> kept.addAll(ink(t)));
            no(!there.equals(Set.of(which.equals("mine") ? "b" : "a")) || !ink(on.files().get(p)).equals(there), which + ": what's in OneDrive is " + there);
            no(!kept.equals(which.equals("mine") ? Set.of("a") : which.equals("theirs") ? Set.of("b") : Set.of()), which + ": what's kept is " + kept);
            no(on.waiting() > 0 || !on.asks().isEmpty(), which + ": something is still waiting");
            no(d.cloud.files().size() != (which.equals("both") ? 2 : 1), which + ": " + d.cloud.files().keySet());
        }
    }

    /** You choose theirs, and open it before theirs has come: it stays as it is, what's on it goes on counting as waiting, and your choice is done once you close it. */
    static void opened() throws Exception {
        for (boolean busy : new boolean[] { true, false }) opened(busy);
    }
    /** busy: the pen is at work on it. Then your choice waits, and else it's done on the open wksht. */
    static void opened(boolean busy) throws Exception {
        Devices d = new Devices(0);
        String p = W + "1/a.wksht.pdf", a = NAMES[0], b = NAMES[1];
        d.cloud.put(p, "%PDF version 1");
        d.calm = true;
        for (String n : List.of(a, b)) { d.start(n); d.sync(n); }
        d.on.get(a).write(p, "\n/Stamp a");
        d.on.get(b).write(p, "\n/Stamp b");
        d.sync(a);
        d.sync(b);
        Device on = d.on.get(b);
        no(!on.answer(p, "theirs", on.asks().get(p)), "your choice should count");
        d.cloud.meanwhile = (who, what, after) -> { if (who.equals(b) && what.endsWith(p) && on.open() == null) try { on.open(p); on.busy(busy); d.opened.put(b, on.files().get(p)); } catch (Exception e) { throw new AssertionError(e); } };
        d.sync(b);
        no(on.open() == null, "it was never opened meanwhile");
        if (busy) no(!ink(on.files().get(p)).equals(Set.of("b")) || on.waiting() != 1, "opened first: " + on.waiting() + " waiting");
        else no(!ink(on.files().get(p)).equals(Set.of("a")) || on.waiting() > 0 || !p.equals(on.open()) || on.kept().values().stream().noneMatch(t -> ink(t).equals(Set.of("b"))), "opened, and nobody writes: your choice is done there, and the other one is kept");
        d.cloud.meanwhile = d::meanwhile;
        on.open(null);
        on.rest();
        no(!d.sync(b).isEmpty() || !ink(on.files().get(p)).equals(Set.of("a")) || on.waiting() > 0 || !on.asks().isEmpty(), "closed again: your choice is done, without being asked again");
    }

    /** You're asked about a wksht that was taken away, and it's built again, so you choose both. Taken away once more before the next sync, what you wrote still goes to OneDrive. */
    static void gone() throws Exception {
        Devices d = new Devices(0);
        String p = W + "1/a.wksht.pdf", a = NAMES[0];
        d.cloud.put(W + "2/a.wksht.pdf", "%PDF version 1"); // with nothing there at all, a sync changes nothing
        d.cloud.put(p, "%PDF version 1");
        d.calm = true;
        d.start(a);
        d.sync(a);
        Device on = d.on.get(a);
        on.write(p, "\n/Stamp a");
        d.cloud.remove(p);
        d.sync(a);
        no(on.asks().size() != 1, "it's asked about what's gone there");
        no(!on.answer(p, "both", on.asks().get(p)), "your choice should count");
        no(!d.sync(a).isEmpty() || !ink(d.cloud.text(p)).equals(Set.of("a")) || on.waiting() > 0 || !on.asks().isEmpty(), "both, with none there: yours goes up, and isn't only kept");
    }

    /** You wrote on a class's notes before their pages from the computer were here, and the network goes away just as OneDrive's are looked at: yours still count as waiting. */
    static void unseen() throws Exception {
        Devices d = new Devices(0);
        String a = NAMES[0];
        d.cloud.put(W + "1/a.wksht.pdf", "%PDF version 1");
        d.calm = true;
        d.start(a);
        d.sync(a);
        Device on = d.on.get(a);
        d.write(a, N);
        d.cloud.put(N, Cloud.PAGES + "\n/Stamp theirs");
        boolean[] gone = new boolean[1];
        d.cloud.meanwhile = (who, what, after) -> { if (what.equals("download " + N)) { gone[0] = true; throw new IOException("the network went away"); } };
        no(d.sync(a).isEmpty() || !gone[0], "the network should have gone away");
        no(on.waiting() != 1, "what you wrote isn't in OneDrive, and " + on.waiting() + " wait");
        d.cloud.meanwhile = d::meanwhile;
        no(!d.sync(a).isEmpty() || on.asks().size() != 1 || on.waiting() != 1, "and then you're asked");
    }

    // ---- the wksht that's open, and a newer copy of it

    private static final String P = W + "1/a.wksht.pdf", A = NAMES[0], B = NAMES[1];
    /** Two devices with the same wksht, open on the second one. */
    static Devices two() throws Exception {
        Devices d = new Devices(0);
        d.cloud.put(P, "%PDF version 1");
        d.cloud.put(W + "2/a.wksht.pdf", "%PDF version 1");
        d.calm = true;
        for (String n : List.of(A, B)) { d.start(n); d.sync(n); }
        d.open(B, P);
        return d;
    }
    static Set<String> has(Device d) throws IOException { return ink(d.files().get(P)); }

    static void newer() throws Exception {
        Devices d = two();
        Device a = d.on.get(A), b = d.on.get(B);
        a.write(P, "\n/Stamp a");
        d.sync(A);
        d.sync(B);
        no(!has(b).equals(Set.of("a")) || !P.equals(b.open()) || !b.asks().isEmpty() || b.waiting() > 0, "nobody writes on it: the newer copy is there at once, and it's still open");

        d.write(B, P); // and goes on: what you write goes up once you stop, and nothing comes meanwhile
        String mine = "s928ux1";
        d.sync(B);
        no(ink(d.cloud.text(P)).contains(mine) || b.waiting() != 1, "it went up while the pen was at work");
        b.rest();
        d.sync(B);
        no(!ink(d.cloud.text(P)).equals(Set.of("a", mine)) || b.waiting() > 0, "it goes up once the pen rests");
        d.sync(A);
        a.write(P, "\n/Stamp a2");
        d.sync(A);
        d.sync(B);
        no(!has(b).equals(Set.of("a", mine, "a2")) || b.kept().values().stream().noneMatch(t -> ink(t).equals(Set.of("a", mine))), "the one it replaced is kept");

        d = two(); // it comes while you write: nothing is touched, and you're asked
        a = d.on.get(A); b = d.on.get(B);
        a.write(P, "\n/Stamp a");
        d.sync(A);
        d.write(B, P);
        d.sync(B);
        b.rest();
        d.sync(B);
        no(!has(b).equals(Set.of(mine)) || !ink(d.cloud.text(P)).equals(Set.of("a")) || b.asks().size() != 1, "written on both: it has to ask, and touch neither");

        for (boolean closes : new boolean[] { false, true }) { // you begin to write, or close it, just as it comes down
            Devices e = two();
            Device x = e.on.get(A), y = e.on.get(B);
            x.write(P, "\n/Stamp a");
            e.sync(A);
            boolean[] once = new boolean[1];
            e.cloud.meanwhile = (who, what, after) -> {
                if (once[0] || !who.equals(B) || !what.equals("download " + P)) return;
                once[0] = true;
                try { if (closes) { e.write(B, P); e.open(B, null); y.rest(); } else e.write(B, P); } catch (Exception z) { throw new AssertionError(z); }
            };
            e.sync(B);
            no(!once[0] || !has(y).equals(Set.of(mine)), "what you began just then has to stay: " + has(y));
            y.rest();
            e.sync(B);
            no(!has(y).equals(Set.of(mine)) || y.asks().size() != 1, "and then you're asked");

            Devices f = two(); // closed with nothing written: the newer one is simply there
            Device u = f.on.get(A), v = f.on.get(B);
            u.write(P, "\n/Stamp a");
            f.sync(A);
            f.cloud.meanwhile = (who, what, after) -> { if (who.equals(B) && what.equals("download " + P)) try { f.open(B, null); } catch (Exception z) { throw new AssertionError(z); } };
            f.sync(B);
            f.sync(B);
            no(!has(v).equals(Set.of("a")) || !v.asks().isEmpty(), "closed meanwhile");
        }
    }

    /** The pages for a class's notes, which the computer makes ahead of time. */
    static void pages() throws Exception {
        for (boolean first : new boolean[] { true, false }) { // you begin before they come, or on the ones that came
            Devices d = two();
            Device b = d.on.get(B);
            if (first) { b.write(N, "\n/Stamp b"); d.cloud.put(N, Cloud.PAGES); } else { d.cloud.put(N, Cloud.PAGES); d.sync(B); b.write(N, "\n/Stamp b"); }
            b.rest();
            no(!d.sync(B).isEmpty() || !b.asks().isEmpty() || !ink(d.cloud.text(N)).equals(Set.of("b")), "what you write on them goes up, without a question");
        }
        Devices d = two(); // the class moved: they go from every device, but not with something on them
        Device a = d.on.get(A), b = d.on.get(B);
        d.cloud.put(N, Cloud.PAGES);
        for (String n : List.of(A, B)) d.sync(n);
        b.write(N, "\n/Stamp b");
        b.rest();
        d.cloud.remove(N);
        for (String n : List.of(A, B)) d.sync(n);
        no(a.files().containsKey(N), "empty ones that are gone in OneDrive go here too");
        no(!ink(b.files().get(N)).equals(Set.of("b")) || b.asks().size() != 1, "written on meanwhile: you're asked, and they stay");
    }

    // ---- the rules by themselves: every way the three versions of a file can be the same or not

    static void rules() throws Exception {
        Path t = Files.createTempDirectory("sync.rules.");
        Device d = device(NAMES[0], t.toFile(), new HashMap<>(), new Cloud());
        String[] v = { null, "A", "B", "C", "?" };
        for (String here : v) for (String base : v) for (String there : v) for (int k = 0; k < 3; k++) {
            if ("?".equals(here) || "?".equals(there)) continue;
            boolean yours = k > 0, own = k == 2;
            String x = d.decide(here, base, there, yours, own), at = here + " here, " + base + " before, " + there + " there, yours " + yours + ", own " + own + ": " + x;
            boolean newHere = here != null && !here.equals(base) && !here.equals(there), newThere = there != null && !there.equals(base) && !there.equals(here);
            no(yours && newHere && Set.of("DOWN", "DROP", "FORGET", "SAME").contains(x), "your writing would be lost: " + at);
            no(!own && newThere && here != null && x.equals("UP"), "the other one would be lost: " + at);
            no(yours && !own && newHere && newThere && !x.equals("ASK"), "it has to ask: " + at);
            no(yours && !own && newHere && there != null && there.equals(base) && !x.equals("UP"), "the tablet's newer one wins: " + at);
            no(!yours && (x.equals("UP") || x.equals("ASK")), "that never goes up: " + at);
            no(here != null && here.equals(there) && !x.equals("SAME"), "they are the same: " + at);
            no(here == null && there != null && !x.equals("DOWN"), "it has to come: " + at);
        }
        String head = "Tue, January 19, 2027      TEST 999 LEC"; // the same as in tests/unit/notes.js: the computer's pages and the app's have to be the same, to the letter
        byte[] blank = d.blank(head);
        no(!Cloud.hash(blank).equals("v6dtvnZCtViFJs+SgO4r45UQiVQ="), "the notes' pages aren't the same as the computer's: " + Cloud.hash(blank));
        File its = t.resolve("blank").toFile();
        Files.write(its.toPath(), blank);
        no(!d.empty(its), "nothing is written on empty pages");
        Files.write(its.toPath(), Cloud.bytes(Cloud.text(blank) + "\n/Stamp a"));
        no(d.empty(its), "and one letter more is something");
        Files.write(its.toPath(), d.blank("a (b) \\ c"));
        no(!d.empty(its), "whatever the course is called");
        Cloud.PAGES = Cloud.text(blank);
        String c = "test.999/", dev = "study.pane/cloud.sync/progress/devices/";
        Map<String, String> kind = new TreeMap<>(Map.of(c + "product/wkshts/lec/ch.01/a.wksht.pdf", "up", c + "product/notes/lec/2027.01.19/a.notes.pdf", "up", dev + "sm.x910/test.999.json", "up", dev + "this.pc/test.999.json", "",
            c + "product/maps/lec/ch.01/a.html", "", c + "source/reading/hale/chapters/ch.01.a.pdf", "books", c + "_untracked/source/vids/lec/ch.01/a.mkv", "vids", c + "agent/lec/ch.01/readme.md", "never", "study.pane/readme.md", "never"));
        kind.put(c + "product/notes/lec/2027.01.19/a.notes.md", "never"); // what's typed is the computer's
        kind.put(c + "source/reading/hale/original.pdf", "never");
        kind.put(c + "product/wksht.answers/lec/ch.01/a.wksht.answers.pdf", "");
        kind.forEach((p, k) -> { String has = d.kind(p); no(!(d.yours(p) ? "up" : has == null ? "never" : has).equals(k), p + ": not " + k); });
        Random r = new Random(1);
        for (int n : new int[] { 0, 1, 19, 20, 159, 160, 161, 4096, 65536, 200_001 }) {
            byte[] b = new byte[n];
            r.nextBytes(b);
            File f = t.resolve("h").toFile();
            Files.write(f.toPath(), b);
            no(!d.hash(f).equals(Cloud.hash(b)), "the check value of " + n + " bytes");
        }
    }

    public static void main(String[] a) throws Exception {
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> { if (!(e instanceof Cloud.Ended)) e.printStackTrace(System.out); }); // that one is meant
        app = new URL[] { new File(a[0]).toURI().toURL(), new File(a[1]).toURI().toURL() };
        try { rules(); choices(); opened(); gone(); unseen(); newer(); pages(); } catch (Throwable e) { System.out.println("Round of the rules: " + e); System.exit(1); } // the app's own threads would keep it going
        long first = Long.parseLong(a[2]), n = Long.parseLong(a[3]);
        AtomicInteger bad = new AtomicInteger(), wrote = new AtomicInteger();
        java.util.stream.LongStream.range(first, first + n).parallel().forEach(k -> {
            Devices d = null;
            try { d = new Devices(k); d.run(); wrote.addAndGet(d.written.size()); }
            catch (Throwable e) {
                if (bad.incrementAndGet() > 3) return;
                synchronized (Devices.class) {
                    System.out.println("Round " + k + ": " + e + (e.getCause() == null ? "" : " / " + e.getCause()));
                    if (!(e instanceof AssertionError) || e.getCause() != null) (e.getCause() == null ? e : e.getCause()).printStackTrace(System.out);
                    if (d != null) System.out.println("    " + String.join("\n    ", d.story) + "\n    " + d.dir);
                }
            }
        });
        System.out.println(n + " rounds, " + wrote + " strokes, " + TOOK + " newer copies of an open wksht: " + (bad.get() == 0 ? "all there" : bad + " went wrong"));
        System.exit(bad.get() == 0 ? 0 : 1);
    }
}

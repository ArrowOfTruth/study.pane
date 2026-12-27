"""Test the Android app on a virtual tablet, and at a phone's size: a pen with pressure, tilt, and its button writes on a wksht made for the test, and the saved PDF is checked.

    python tests/run.py tablet                          build the app, start three virtual tablets, have each take the next test, and stop them
    python tests/run.py tablet pencil lasso             only these
    python tests/run.py tablet --changed                only those whose own part of the app changed since they passed last (covers.py)
    python tests/run.py tablet --left                   only those that haven't passed yet on this very app: what a release still asks for
    python tests/run.py tablet phone                    only the ones at a phone's size, whose names start with phone_
    python tests/run.py tablet --apk FILE               test this build instead
    python tests/run.py tablet --device emulator-5554   on a virtual tablet that's running already, which is left running

In a copy for working on the code, how each test went is written down as soon as it has ended, with the very app it ran on. Until the app's code changes, every run takes that same app, and once all of them
have passed on it, it's kept, with what passed (tested.py). So after a failure that was a test's own fault, only what's left has to run.

Run it after changing the app, and before keeping a newer version of any library it's built with (updates.py). It takes about 15 minutes. --tablets 1 needs less memory (about 5 GB for each). It never uses a real tablet, your wkshts, or your progress. Pictures of the screen go in the
folder it names. What it can't tell: how the pen feels, and whether a resting hand is ignored.

Needs the Android SDK in C:/Android with its emulator and a system image, and pymupdf and pillow. The virtual tablet is kept in C:/Android/pane.avd.
"""

import argparse, base64, contextlib, datetime, functools, hashlib, html, http.server, io, itertools, json, math, os, random, re, shutil, socket, struct, subprocess, sys, tempfile, threading, time, urllib.parse, zlib
from pathlib import Path
import pymupdf
from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parent
PANE = HERE.parents[1]
sys.path[:0] = [str(PANE / d) for d in ('tests/runners', 'course.tools', 'tools')]
import covers  # noqa: E402
import tested  # noqa: E402
from where import AWAY, DEV, EXE  # noqa: E402

SDK = Path(os.environ.get('ANDROID_HOME', 'C:/Android'))
MADE_UP = PANE / 'tests/made.up/pages'  # maps and study guides of the made-up courses (made_up.py)
APP, W, H = 'study.pane.app', 1920, 1200
ROOT, KEPT = (
    f'/data/data/{APP}/files/onedrive',
    f'/data/data/{APP}/files/kept',
)  # where the app keeps its files, and the wkshts that were replaced
WKSHT, VID2 = (
    f'test.999/product/wkshts/lec/ch.01/test.999.ch.01.extracurricular.test.part.{n}.wksht.pdf'
    for n in ('01', '02')
)
FILM, BOOK = (
    'test.999/_untracked/source/vids/lec/ch.01/extracurricular.test/test.999.ch.01.extracurricular.test.part.01.mkv',
    'test.999/source/reading/test/chapters/ch.01.test.pdf',
)
BKEY, BWKSHT = (
    'test.999|wksht:ch.01:test',
    'test.999/product/wkshts/lec/ch.01/test.999.ch.01.test.wksht.pdf',
)  # the book's
SAID = 'study.pane/cloud.sync/tablet/captions/test.999.json'  # what the vid says, as the pane on the computer puts it there
KEY, KEY2 = 'test.999|vid:aaaaaaaaaaa', 'test.999|vid:bbbbbbbbbbb'
PENS = 'PEN 1 #000000|PEN 3 #DD0000|PENCIL 1.5 #2B2B2B|PENCIL 1.5 #1F5FD1|HIGHLIGHTER 24 #FFFF00'
KEYS = {'back': 4, 'enter': 66}  # Android's own. The app itself has no keys (the user, 2026.12.26)
PT, TOP = (
    1920 / 1224,
    72,
)  # screen pixels to a point of the page, and where the first page starts under the bar
args = out = None
PHONE = 1080, 2400, 420  # 411 x 914 dp, an ordinary one


def size(w=1920, h=1200, density=240, wide=False):
    """Make the virtual tablet's screen as large as this, and a phone's lie on its side or stand."""
    global W, H, PT, TOP
    sh(f'wm size {w}x{h}; wm density {density}')
    W, H = (h, w) if wide else (w, h)
    PT, TOP = W / 1224, round(48 * density / 160)  # the bar has nothing over it or under it

    def turned():  # asked again each time: while the size is still changing, Android can miss it
        sh(f'wm user-rotation lock {int(wide)}')
        return shot().size == (W, H)

    try:
        until(turned, 'the screen in its new size')
    except AssertionError:  # it stayed as it was, or on its side: from the start
        sh(f'wm size reset; wm user-rotation free; wm size {w}x{h}; wm density {density}')
        until(turned, 'the screen in its new size')


def small():
    return min(W, H) == PHONE[0]


def phone(f):
    """This test, on a screen the size of a phone's."""

    def g():
        size(*PHONE)
        try:
            f()
        except Exception:
            shot(f'{g.__name__}.failed.phone')  # before the screen has its own size again
            raise
        finally:
            size()

    g.__name__ = f.__name__ if f.__name__.startswith('phone_') else f'phone_{f.__name__}'
    g.__doc__ = f.__doc__
    return g


FROZE = 3  # what a share of the tests ends with then


class Frozen(BaseException):
    """The virtual tablet itself no longer answers, whatever it's asked. No test can go on, so none may catch it."""


def adb(*a, data=None, check=True):
    for left in range(6, -1, -1):
        try:
            p = subprocess.run(
                [str(SDK / f'platform-tools/adb{EXE}'), '-s', args.device, *map(str, a)],
                input=data,
                capture_output=True,
                timeout=90 + 15 * SLOW,
            )
        except subprocess.TimeoutExpired:
            raise Frozen(
                f'{args.device} has not answered for {90 + 15 * SLOW:.0f} seconds'
            ) from None
        if (
            not check
            or not p.returncode
            or not re.search(rb"device offline|device '[^']*' not found", p.stderr)
        ):
            break
        if not left:
            raise Frozen(f'{args.device} has been gone for 30 seconds')
        time.sleep(5)
    if check and p.returncode:
        raise RuntimeError(f'adb {a[:3]}: {p.stderr.decode(errors="replace")[:300]}')
    return p.stdout


# A press, a tap, or typing waits until a window can take it, and until the one before has been dealt with. Android throws away what a window that's just opening gets, and whatever has waited for 10 seconds on a slow tablet.
# A test that wants to be quicker than that says /system/bin/input.
READY = """input() { for i in $(seq 200); do dumpsys input | sed '/time of last ANR/q' | grep -qE 'FocusedWindows: <none>|(Inbound|Outbound|Wait)Queue: length' || break; sleep 0.05; done; /system/bin/input "$@"; }; """


def sh(c):
    if re.search(r'(^|[;{ ])input (tap|swipe|text|key)', c):
        c = READY + c
    return adb('shell', c, check=False).decode(errors='replace').replace('\r', '')


SLOW = float(
    os.environ.get('PANE_SLOW', 1)
)  # how much longer than here everything may take. GitHub's computers have four processors, and no graphics card


def until(f, what, seconds=20):
    end = time.time() + seconds * SLOW
    while time.time() < end:
        v = f()
        if v:
            return v
        time.sleep(0.4)
    raise AssertionError(f'never happened: {what}')


def own(at):
    """Make files in the app's own folder the app's: its user, and its label, which restorecon doesn't know right after an install."""
    sh(
        f'chown -R $(stat -c %u:%g /data/data/{APP}) {at}; chcon -R $(stat -c %C /data/data/{APP}) {at}'
    )


def push(data, to):
    f = out / 'push.tmp'
    f.write_bytes(data if isinstance(data, bytes) else data.encode())
    sh(f'mkdir -p {os.path.dirname(to)}')
    adb('push', f, to)
    if to.startswith(ROOT):
        own(f'/data/data/{APP}/files')


PARTS = (
    'kit',
    'pens',
    'wksht',
    'reader',
    'drive',
    'lists',
    'phones',
    'semester',
    'whole',
)  # tablet/, by screen. They all share this file's names, as if they were in it
for part in PARTS:
    _text = (PANE / f'tests/tablet/{part}.py').read_text(encoding='utf-8')
    if _twice := [n for n in re.findall(r'^def (\w+)', _text, re.M) if n in globals()]:
        sys.exit(f'tests/tablet/{part}.py gives a name that is taken to something else: {_twice}')
    exec(compile(_text, f'tablet/{part}.py', 'exec'))

SPENT, INSIDE = (
    {},
    [],
)  # the seconds a test spent on each of these, without what they used of each other: where a quicker test has to come from


def timed(name, f):
    @functools.wraps(f)
    def g(*a, **k):
        start = time.time()
        INSIDE.append(0)
        try:
            return f(*a, **k)
        finally:
            whole_ = time.time() - start
            SPENT[name] = SPENT.get(name, 0) + whole_ - INSIDE.pop()
            if INSIDE:
                INSIDE[-1] += whole_

    return g


for _f, _name in (
    ('settle', 'coming to rest'),
    ('press', 'keys'),
    ('tap_at', 'taps'),
    ('play', 'the pen'),
    ('look_now', 'reading the screen'),
    ('shot', 'pictures'),
    ('until', 'waiting for something'),
    ('fresh', 'starting over'),
    ('push', 'files'),
    ('look', 'looking at pages'),
    ('type_', 'typing'),
):
    globals()[_f] = timed(_name, globals()[_f])

TESTS = [
    writes,
    pressure,
    pencil,
    shading,
    presses,
    meanwhile,
    button,
    eraser,
    rub,
    flick,
    edge,
    lasso,
    around,
    starts,
    room,
    pages,
    answers,
    done,
    colors,
    mixes,
    goes,
    tries,
    plays,
    captions,
    drops,
    bars,
    hides,
    fits,
    long,
    outside,
    remembers,
    follows,
    vid,
    reads,
    book,
    sections,
    follows_book,
    guides,
    opens,
    beside,
    notes,
    studies,
    marked,
    popped,
    onedrive,
    folder,
    troubles,
    syncs,
    lives,
    replaces,
    untouched,
    updates,
    returns,
    theme,
    front,
    recolors,
    downloads,
    costs,
    mobile,
    shares,
    phone_pen,
    phone_wksht,
    phone_vid,
    phone_reads,
    phone_book,
    wakes,
    pinches,
    semester,
    spoken,
    evening,
    *map(
        phone,
        [
            spoken,
            captions,
            semester,
            answers,
            colors,
            beside,
            notes,
            studies,
            marked,
            onedrive,
            theme,
            front,
            recolors,
        ],
    ),
]  # only what looks or works another way there: tools/coverage.py says what a test reaches that no other does


def rules():
    """How the app syncs, without a tablet: every rule, and three devices at once (sync.py). First, since it's quick. On GitHub's computers it runs once, beside the build."""
    if (
        not tested.RESULTS
        and subprocess.run(
            [sys.executable, '-X', 'utf8', str(HERE / 'sync.py'), '0', '40']
        ).returncode
    ):
        sys.exit('FAIL rules')
    print('PASS rules', flush=True)


# ---- the virtual tablet

GPU = os.environ.get(
    'PANE_GPU', 'host'
)  # the computer's own graphics card. Without one it's lavapipe (tests.yml): swiftshader_indirect, the usual way to draw without a card, ends the virtual tablet itself on a book, a vid, or the main screen's soft light (2026.12.25)


def boot(port):
    images = sorted(
        SDK.glob('system-images/android-*/google_apis/x86_64')
    )  # one that lets adb be root
    if not images:
        sys.exit(
            'The virtual tablet needs a system image: sdkmanager "system-images;android-36.1;google_apis;x86_64"'
        )
    home = SDK / 'pane.avd'
    name = f'pane.{port}'  # each its own disk: two that start on one at the same moment can end up with neither
    d = home / f'{name}.avd'
    with (
        contextlib.suppress(OSError),
        socket.create_connection(('127.0.0.1', port), 1),
    ):  # before its disk is removed: two runs at once ruin each other
        sys.exit(
            f'Another run is using the virtual tablet at {port}. Wait for it, or stop it, and start this one again.'
        )
    shutil.rmtree(
        d, ignore_errors=True
    )  # a new one each time, removed again at the end (about 4 GB)
    d.mkdir(parents=True)
    (home / f'{name}.ini').write_text(f'avd.ini.encoding=UTF-8\npath={d}\ntarget=android-36\n')
    (d / 'config.ini').write_text(f"""AvdId = {name}
PlayStore.enabled = false
abi.type = x86_64
hw.cpu.arch = x86_64
hw.cpu.ncore = {min(4, os.cpu_count())}
hw.ramSize = 4096
hw.lcd.width = {W}
hw.lcd.height = {H}
hw.lcd.density = 240
hw.keyboard = yes
hw.gpu.enabled = yes
hw.gpu.mode = {GPU}
disk.dataPartition.size = 6442450944
image.sysdir.1 = {images[-1].relative_to(SDK).as_posix()}/
tag.id = google_apis
""")
    env = {
        **os.environ,
        'ANDROID_AVD_HOME': str(home),
        'ANDROID_HOME': str(SDK),
        'ANDROID_SDK_ROOT': str(SDK),
    }
    args.device = f'emulator-{port}'
    p = subprocess.Popen(
        [
            str(SDK / f'emulator/emulator{EXE}'),
            '-avd',
            name,
            '-port',
            str(port),
            '-no-window',
            '-no-audio',
            '-no-boot-anim',
            '-no-snapshot',
            '-gpu',
            GPU,
        ],
        env=env,
        stdout=(out / f'emulator.{port}.log').open('w'),
        stderr=subprocess.STDOUT,
    )
    return p


TIMES = AWAY / 'tests/tablet.times.json'  # how long each test took the last time


def share(todo, n, ready, tell, again=True):
    """Start n virtual tablets. Whichever is free takes the next test, the longest ones first, so all of them end at about the same time. How many failed.
    ready: gives the app to test, once it's built. tell: hears how each test went, as soon as it has ended.

    A virtual tablet sometimes freezes after a quarter of an hour (2026.12.24: four times, each in another test, and all of those passed in other runs). Why isn't known. That says nothing about the
    app, so what it hadn't finished runs on a new one, once. Freezing there too is a failure."""
    took = json.loads(TIMES.read_text()) if TIMES.exists() else {}
    todo = sorted(todo, key=lambda t: -took.get(t.__name__, 60))
    n = min(n, len(todo))
    first = 5580 if again else 5600  # a new one never waits for what the frozen one still holds
    line = out / f'line.{first}'  # which tests are taken, and how they went
    line.mkdir()
    tablets, runs, codes = [], [], []
    try:
        for i in range(n):
            tablets.append(boot(first + 2 * i))
        apk = ready()
        for i in range(n):
            args.device, off = f'emulator-{first + 2 * i}', []

            def up():
                if tablets[i].poll() is not None:
                    raise RuntimeError(
                        f'a virtual tablet stopped by itself: {out / f"emulator.{first + 2 * i}.log"}'
                    )
                if not off and quiet():
                    off.append(1)
                return sh('getprop sys.boot_completed').strip() == '1'

            until(up, 'the virtual tablet starting', 300)
            runs.append(
                subprocess.Popen(
                    [
                        sys.executable,
                        '-X',
                        'utf8',
                        __file__,
                        '--device',
                        args.device,
                        '--apk',
                        str(apk),
                        '--each',
                        *(['--measured', args.measured] if args.measured else []),
                        *(['--slow'] if args.slow else []),
                        *(t.__name__ for t in todo),
                    ],
                    env={**os.environ, 'PANE_LINE': str(line), 'PANE_EYES': str(eyes())},
                )
            )
        heard = set()
        while True:
            over = all(
                r.poll() is not None for r in runs
            )  # asked first, or the last one could end unheard
            for f in sorted(set(line.glob('*.json')) - heard, key=lambda f: f.stat().st_mtime):
                w = json.loads(f.read_text())
                heard.add(f)
                tell(todo[int(f.stem.split('.')[0])].__name__, w['ok'], w['took'])
            if over:
                break
            time.sleep(2)
        codes = [r.returncode for r in runs]
    finally:
        for r in runs:
            r.kill()
        for i, t in enumerate(tablets):
            args.device = f'emulator-{first + 2 * i}'
            try:
                adb('emu', 'kill', check=False)
                t.wait(60)
            except Frozen, subprocess.TimeoutExpired:
                subprocess.run(
                    ['taskkill', '/F', '/T', '/PID', str(t.pid)]
                    if EXE
                    else ['pkill', '-9', '-P', str(t.pid)],
                    capture_output=True,
                )  # what it started too: that's the tablet itself, and the next run needs its place
                with contextlib.suppress(subprocess.TimeoutExpired):
                    t.wait(30)
        shutil.rmtree(SDK / 'pane.avd', ignore_errors=True)
    went = {
        int(f.stem.split('.')[0]): json.loads(f.read_text())
        for f in sorted(line.glob('*.json'), key=lambda f: len(f.name))
    }  # the second time, for one that failed
    took.update({todo[k].__name__: w['took'] for k, w in went.items() if w['ok']})
    TIMES.parent.mkdir(parents=True, exist_ok=True)
    TIMES.write_text(json.dumps(took, indent=1, sort_keys=True) + '\n')
    bad, left = (
        sum(not w['ok'] for w in went.values()),
        [t for k, t in enumerate(todo) if k not in went],
    )
    if left and FROZE in codes and again:
        print(
            f'On a new virtual tablet, from one that froze: {", ".join(t.__name__ for t in left)}',
            flush=True,
        )
        return bad + share(left, n, lambda: apk, tell, False)
    for t in left:
        print(f'FAIL {t.__name__}: it never ended', flush=True)
    return bad + len(left)


# Google's own apps and services that a new virtual tablet is busy with for minutes, and no test uses. gms, its services, is the busiest by far
BUSY = 'gms deskclock apps.messaging tts googlequicksearchbox gm calendar apps.photos youtube apps.youtube.music apps.maps apps.wellbeing apps.safetyhub projection.gearhead'


def quiet():
    """Switch those off, and notices that come down over a test. Whether Android has come far enough to do it: the sooner, the less they've begun."""
    return 'gms new state' in sh(
        '; '.join(f'pm disable-user --user 0 com.google.android.{p}' for p in BUSY.split())
        + '; settings put global heads_up_notifications_enabled 0'
    )


def rested():
    """Wait until a tablet that has just started is done with itself. Of 14 tests that failed once and then passed (2026.12.26), 8 were the first one on their tablet."""
    quiet()
    start, calm = time.time(), 0

    def idle():
        v = [int(x) for x in sh('head -1 /proc/stat').split()[1:9]]
        return sum(v), v[3] + v[4]

    was = idle()
    while calm < 3 and time.time() - start < 150:
        time.sleep(2)
        now = idle()
        calm = calm + 1 if now[1] - was[1] > 0.7 * (now[0] - was[0]) else 0
        was = now
    if time.time() - start > 25:
        print(
            '  busy until then:',
            '; '.join(
                ' '.join(x.split())
                for x in sh('top -b -n 1 -m 6 -q -o TIME+,NAME -s 1').strip().splitlines()
            ),
            flush=True,
        )
    print(
        f'The virtual tablet {"came to rest" if calm == 3 else "was still busy"} after {time.time() - start:.0f} s',
        flush=True,
    )


def mine(k):
    """Take a test, unless another tablet has it."""
    line = os.environ.get('PANE_LINE')
    if line:
        try:
            (Path(line) / f'{k}.taken').touch(exist_ok=False)
        except FileExistsError:
            return False
    return True


def main():
    global args, out
    a = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    a.add_argument('names', nargs='*')
    a.add_argument(
        '--measured',
        help='write down there which lines of the app run, with the app of build_app.py --measured (give that as --apk)',
    )
    a.add_argument(
        '--each', action='store_true', help=argparse.SUPPRESS
    )  # the names just as given, twice if they're there twice
    a.add_argument('--device')
    a.add_argument('--apk')
    a.add_argument(
        '--changed',
        action='store_true',
        help='only the tests whose own part of the app changed since they passed last (covers.py)',
    )
    a.add_argument(
        '--left',
        action='store_true',
        help="only the tests that haven't passed yet on this very app (tested.py)",
    )
    a.add_argument('--tablets', type=int, default=3)
    a.add_argument(
        '--slow', action='store_true', help='on a tablet that is busy with other things'
    )
    a.add_argument(
        '--times', type=int, default=1, help='to catch one that fails only now and then'
    )
    args = a.parse_args()
    if 'phone' in args.names:
        args.names = [n for n in args.names if n != 'phone'] + [
            t.__name__ for t in TESTS if t.__name__.startswith('phone_')
        ]
    todo = [t for t in TESTS if not args.names or t.__name__ in args.names] * args.times
    if args.each:
        todo = [t for n in args.names for t in TESTS if t.__name__ == n]
    unknown = set(args.names) - {t.__name__ for t in TESTS}
    if unknown:
        sys.exit(
            f'no such test: {", ".join(sorted(unknown))}. There are: {", ".join(t.__name__ for t in TESTS)}'
        )
    if args.device and not args.device.startswith('emulator-'):
        sys.exit('only a virtual tablet: these tests remove files')
    out = Path(tempfile.mkdtemp(prefix='tablet.tests.'))
    print(f'Pictures: {out}', flush=True)
    before = {} if args.device or args.apk else covers.now('tablet')
    if args.changed:
        want = set(covers.due('tablet', before))
        todo = [t for t in todo if t.__name__ in want]
        print(
            f'Changed since they passed: {", ".join(t.__name__ for t in todo) or "nothing"}',
            flush=True,
        )
        if not todo:
            sys.exit(0)
    if args.left:
        want = set(tested.left('tablet')) if tested.kept() else {t.__name__ for t in TESTS}
        todo = [t for t in todo if t.__name__ in want]
        if not todo:
            sys.exit(print(tested.say('tablet')))
        print(f'Left: {", ".join(t.__name__ for t in todo)}', flush=True)
    if not args.device:
        rules()
        code, counts = (
            tested.code('tablet'),
            [],
        )  # counts: the hash of the app's file, once it's sure that these tests count for a release
        same = DEV and not args.apk and tested.kept()
        if same:
            print(f'The app they ran on before: {same}', flush=True)
        build = (
            None
            if args.apk or same
            else subprocess.Popen(
                [
                    sys.executable,
                    '-X',
                    'utf8',
                    str(PANE / 'android/build_app.py'),
                    '--out',
                    str(out),
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
            )
        )

        def ready():  # it's built while the virtual tablets start
            if build:
                says = build.communicate()[0]
                if build.returncode:
                    sys.exit(says[-3000:])
            app = Path(args.apk or same or out / 'study.pane.apk')
            until(
                lambda: app.exists() or app.with_name('none').exists(), 'the app being built', 200
            )  # on GitHub another computer builds it meanwhile
            if not app.exists():
                sys.exit("There's no app to test: it couldn't be built.")
            if args.measured:
                return app  # it isn't the one that goes out, so nothing it passes counts for a release
            if (DEV or tested.RESULTS) and not tested.builder().check(app):
                to = tested.APK
                if DEV and (not to.exists() or tested.sha(to) != tested.sha(app)):
                    to.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(app, to)
                counts.append(tested.builder().contents(app))
            elif DEV or tested.RESULTS:
                print(
                    "The app isn't built from the code that's here, so this run does not count for a release.",
                    flush=True,
                )
            return app

        def tell(name, ok, took):
            if counts and not tested.tell('tablet', code, {name: ok}, counts[0], {name: took}):
                print(
                    'The code changed while the tests ran, so this run no longer counts for a release.',
                    flush=True,
                )
                counts.clear()
            if before and ok:
                covers.passed('tablet', [name], before)

        bad = share(todo, max(1, args.tablets), ready, tell)
        print('all of them passed' if not bad else 'some failed')
        if counts and DEV:
            print(tested.say('tablet'))
        sys.exit(1 if bad else 0)
    each(todo)


def uncovered():
    """Close Android's box about another program that froze, such as the home screen: it covers the app, and every test after it would fail (2026.12.25: all eight on one tablet). It goes away with its program. One about the app itself stays."""
    for p in set(
        re.findall(r'Application Not Responding: ([\w.]+)', sh('dumpsys window windows'))
    ) - {APP}:
        print(f'  {p} froze, so it was closed', flush=True)
        sh(f'am force-stop {p}; am kill {p}')


def one(t, name):
    """Run one test, and say how it went. name: what it's written down as."""
    start, wrong, system = time.time(), None, ''
    SPENT.clear()
    try:
        for again in range(3, -1, -1):
            uncovered()
            if (W, H) != (1920, 1200) or shot().size != (W, H):
                size()  # the test before made it another size, or couldn't put it back
            fresh()
            try:
                t()
                whole()
                break
            except Exception:
                if (
                    'buffer overrun for device Test Pen' not in sh('logcat -d -s InputReader')
                    or not again
                ):
                    raise
                print(
                    f'  {t.__name__} starts over: the virtual tablet was too busy to take in all the pen did',
                    flush=True,
                )
    except Exception as e:
        wrong = f'{type(e).__name__}: {e}'
        system = sh(
            "logcat -b all -d -v time | grep -vE 'SettingsToPropertiesMapper|gs.intelligence|PrefCtrlListHelper|CredManRegistration' | tail -n 20000"
        )  # what Android itself says: whether it closed the app, and why
        shot(f'{t.__name__}.failed')
        (out / f'{t.__name__}.failed.txt').write_text(
            look_now() or '', encoding='utf-8'
        )  # and what a screen reader would read on it
    log = sh('logcat -d -s AndroidRuntime:E pane:W')
    if args.measured:
        collected(name)
    if 'the ink was still being drawn' in log and not wrong:
        wrong = "the ink library's drawing thread didn't stop in time (Guard)"
    crash = (
        'FATAL EXCEPTION: ' in log
        and f'Process: {APP}' in log
        or re.search(r'am_crash.*\b' + re.escape(APP), sh('logcat -b events -d -s am_crash:I'))
    )  # the second: also one in native code, as in a library that draws
    if not wrong and 'picture had no size' in log:
        wrong = 'a page was gone to before its view had a size (Guard)'
    ok = not (wrong or crash)
    slow = ''
    if not ok:
        asked = time.time()
        sh(':')
        slow = f' [the tablet took {time.time() - asked:.1f} s to answer, and usually 0.1]'  # how busy this computer was
        (out / f'{t.__name__}.log').write_text(log, encoding='utf-8')
        (out / f'{t.__name__}.android.log').write_text(system, encoding='utf-8')
    spent = ', '.join(
        f'{n} {s:.0f}' for n, s in sorted(SPENT.items(), key=lambda x: -x[1]) if s >= 1
    )
    print(
        f'{"PASS" if ok else "FAIL"} {t.__name__} ({time.time() - start:.0f} s: {spent}){": " + str(wrong)[:600] if wrong else ""}{" THE APP CRASHED" if crash else ""}{slow}',
        flush=True,
    )
    if os.environ.get('PANE_LINE'):
        f = Path(os.environ['PANE_LINE']) / f'{name}.part'
        f.write_text(json.dumps({'ok': ok, 'took': round(time.time() - start)}))
        f.replace(f.with_suffix('.json'))  # whole at once: it's read right away
    return ok


MEASURED = f'/data/data/{APP}/files/measured'


def measures():
    """Have the app wait at each start until its pages are measured, and start what does that."""
    to = Path(args.measured)
    to.mkdir(parents=True, exist_ok=True)
    sh(f'mkdir -p {MEASURED}; touch {MEASURED}/wait')
    own(f'/data/data/{APP}/files')
    return subprocess.Popen(
        [
            'node',
            str(HERE / 'measure.pages.ts'),
            str(SDK / f'platform-tools/adb{EXE}'),
            args.device,
            APP,
            str(to / 'pages'),
        ],
        stderr=(to / f'pages.{args.device}.log').open('w'),
    )


def collected(name):
    """Get what the app wrote down while a test ran. It's written twice a second, so the last bit has to be waited for."""
    time.sleep(1)
    to = Path(args.measured) / 'java'
    to.mkdir(exist_ok=True)
    for f in sh(f'cd {MEASURED} && ls *.exec').split():
        (to / f'{name}.{args.device}.{f}').write_bytes(adb('exec-out', f'cat {MEASURED}/{f}'))
    sh(f'am force-stop {APP}; cd {MEASURED} && rm -f *.exec *.part here.*')


def each(todo):
    """Run these on the virtual tablet that's there (--device): the ones no other tablet has taken. One that fails runs once more at the end. If it passes then, that counts, and it's named
    (tested.py): it can be a fault that shows only now and then."""
    until(
        lambda: adb('root', check=False) and time.sleep(2) is None and sh('id -u').strip() == '0',
        'the virtual tablet letting the tests in',
        60,
    )
    until(
        lambda: (
            adb(
                'shell',
                'touch /sdcard/ready && sleep 2 && rm /sdcard/ready && echo yes',
                check=False,
            ).strip()
            == b'yes'
        ),
        "the virtual tablet's storage",
        90,
    )  # it's put in place again after starting
    sh(
        'settings put global hide_error_dialogs 1'
    )  # before anything else is asked of it: while it's still starting is when its own programs freeze
    adb('uninstall', APP, check=False)
    adb('install', '-r', args.apk)
    adb('push', eyes(), '/data/local/tmp/eyes.jar')
    sh(
        'settings put secure long_press_timeout 5000'
    )  # a tap on a slow tablet can last over half a second, which is a long press otherwise: it selects a button's word and doesn't press it
    sh(
        f'settings put system screen_off_timeout 1800000; settings put global stay_on_while_plugged_in 7; wm dismiss-keyguard'
    )
    rested()
    busy = (
        subprocess.Popen(
            [
                str(SDK / f'platform-tools/adb{EXE}'),
                '-s',
                args.device,
                'shell',
                'for i in 1 2 3 4 5 6; do while :; do :; done & done; wait # makes.it.slow',
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if args.slow
        else None
    )
    pages = measures() if args.measured else None
    failed = {k: t for k, t in enumerate(todo) if mine(k) and not one(t, k)}
    if failed:
        print(f'Once more: {", ".join(t.__name__ for t in failed.values())}', flush=True)
    bad = sum(not one(t, f'{k}.again') for k, t in failed.items())
    if pages:
        pages.kill()
    if busy:
        busy.kill()
        sh(
            'pkill -f makes.it.slo[w]'
        )  # they go on by themselves, and a tablet that's kept got slower with every run
    if EYES:
        EYES.kill()
    print('all passed' if not bad else f'{bad} failed')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    try:
        main()
    except Frozen as e:
        print(f'STOPPED: the virtual tablet froze. {e}.', flush=True)
        sys.exit(FROZE)

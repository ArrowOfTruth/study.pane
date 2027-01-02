"""The virtual tablet the tests run on: asking things of it, waiting for it, and what's on it.

Part of tablet.py, which runs them.
"""

import collections
import functools
import itertools
import os
import re
import shlex
import struct
import subprocess
import time
import zlib
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from types import FunctionType

from PIL import Image, ImageChops
from taken import WHERE, differ, found, places, steady
from where import EXE

PANE = Path(__file__).resolve().parents[2]


class Tablet:
    """The one these tests run on, as it is now: which it is, and its screen."""

    device = ''  # its name for adb
    apk: Path | None = None  # the app that's tested
    out = Path()  # the folder for pictures
    since = ''  # when it started (started_at)
    same_day = False  # whether the test that runs now begins on the same morning each time (taken)
    eyes: subprocess.Popen[bytes] | None = None  # what reads the screen (Eyes.kt) while it runs
    w, h = 1920, 1200
    pt, top = (
        1920 / 1224,
        72,
    )  # screen pixels to a point of the page, and where the first page starts under the bar


tablet = Tablet()


class Memory:
    """What the test that runs now has read of the tablet: kept when it fails (evidence.py)."""

    # What Android reads on the screen. kit.py knows how
    reads: Callable[[], str] = staticmethod(lambda: '')
    # Has the page drawn once more, all of it. kit.py knows how
    draws: Callable[[], None] = staticmethod(lambda: None)

    def __init__(self) -> None:
        """Start with nothing."""
        self.commands: collections.deque[str] = collections.deque(maxlen=300)  # with each answer
        self.files: collections.deque[tuple[str, bytes]] = collections.deque(maxlen=8)
        self.readouts: collections.deque[str] = collections.deque(maxlen=10)  # Android's
        self.threads: list[str] = []  # what each of the app's threads did as it failed
        self.screen: Image.Image | None = None  # the last picture of it

    def forget(self) -> None:
        """Start over, for the next test."""
        self.__init__()

    def file(self, path: str, data: bytes) -> None:
        """Note a file that was read, once for as long as it stays the same."""
        if not self.files or self.files[-1] != (path, data):
            self.files.append((path, data))


memory = Memory()
# The seconds a test spent on each of these, without what they used of each other: where a quicker
# test has to come from
SPENT: dict[str, float] = {}
INSIDE: list[float] = []


def timed[**P, R](name: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    """Add how long each call takes to what the test spent on this."""

    def around(f: Callable[P, R]) -> Callable[P, R]:
        @functools.wraps(f)
        def g(*a: P.args, **k: P.kwargs) -> R:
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

    return around


SDK = Path(os.environ.get('ANDROID_HOME', 'C:/Android'))

# maps and study guides of the made-up courses (made_up.py)
MADE_UP = PANE / 'tests/helpers/made.up/pages'

APP = 'study.pane.app'

ROOT, KEPT = (
    f'/data/data/{APP}/files/onedrive',
    f'/data/data/{APP}/files/kept',
)  # where the app keeps its files, and the wkshts that were replaced

WKSHT, VID2 = (
    f'test.999/product/wkshts/lec/ch.01/test.999.ch.01.extracurricular.test.part.{n}.wksht.pdf'
    for n in ('01', '02')
)

FILM, BOOK = (
    (
        'test.999/_untracked/source/vids/lec/ch.01/extracurricular.test/'
        'test.999.ch.01.extracurricular.test.part.01.mkv'
    ),
    'test.999/source/reading/test/chapters/ch.01.test.pdf',
)

BKEY, BWKSHT = (
    'test.999|wksht:ch.01:test',
    'test.999/product/wkshts/lec/ch.01/test.999.ch.01.test.wksht.pdf',
)  # the book's

SAID = (
    'study.pane/cloud.sync/tablet/captions/'
    'test.999.json'
)  # what the vid says, as the pane on the computer puts it there

KEY, KEY2 = 'test.999|vid:aaaaaaaaaaa', 'test.999|vid:bbbbbbbbbbb'

PENS = 'PEN 1 #000000|PEN 3 #DD0000|PENCIL 1.5 #2B2B2B|PENCIL 1.5 #1F5FD1|HIGHLIGHTER 24 #FFFF00'

KEYS = {'back': 4, 'enter': 66}  # Android's own. The app itself has no keys (the user, 2026.12.26)

PHONE = 1080, 2400, 420  # 411 x 914 dp, an ordinary one


def size(w: int = 1920, h: int = 1200, density: int = 240, wide: bool = False) -> None:
    """Make the virtual tablet's screen as large as this.

    A phone's can lie on its side or stand.
    """
    sh(f'wm size {w}x{h}; wm density {density}')
    tablet.w, tablet.h = (h, w) if wide else (w, h)
    tablet.pt, tablet.top = (
        tablet.w / 1224,
        round(48 * density / 160),
    )  # the bar has nothing over it or under it

    def turned() -> (
        bool
    ):  # asked again each time: while the size is still changing, Android can miss it
        sh(f'wm user-rotation lock {int(wide)}')
        return shot().size == (tablet.w, tablet.h)

    try:
        until(turned, 'the screen in its new size')
    except AssertionError:  # it stayed as it was, or on its side: from the start
        sh(f'wm size reset; wm user-rotation free; wm size {w}x{h}; wm density {density}')
        until(turned, 'the screen in its new size')


def small() -> bool:
    """Say whether the screen has a phone's size."""
    return min(tablet.w, tablet.h) == PHONE[0]


def phone(f: FunctionType) -> FunctionType:
    """Run this test on a screen the size of a phone's."""

    def g() -> None:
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
    """The virtual tablet itself no longer answers, whatever it's asked.

    No test can go on, so none may catch it.
    """

    what = 'froze'


class Restarted(Frozen):
    """The virtual tablet has started again by itself, and what it was set to is gone."""

    what = 'started again'


class StoodStill(Frozen):
    """The virtual tablet still answers, but has stopped drawing, so the app waits for it."""

    what = 'stopped drawing'


def adb(*a: Path | str, data: bytes | None = None, check: bool = True) -> bytes:
    """Have adb do something on the virtual tablet, again if it was too busy."""
    for left in itertools.count(6, -1):
        try:
            p = subprocess.run(
                [str(SDK / f'platform-tools/adb{EXE}'), '-s', tablet.device, *map(str, a)],
                input=data,
                capture_output=True,
                timeout=90 + 15 * SLOW,
                check=False,
            )
        except subprocess.TimeoutExpired:
            raise Frozen(
                f'{tablet.device} has not answered for {90 + 15 * SLOW:.0f} seconds'
            ) from None
        if (
            not check
            or not p.returncode
            or not re.search(rb"device offline|device '[^']*' not found", p.stderr)
        ):
            if check and p.returncode:
                raise RuntimeError(f'adb {a[:3]}: {p.stderr.decode(errors="replace")[:300]}')
            return p.stdout
        if not left:
            raise Frozen(f'{tablet.device} has been gone for 30 seconds')
        time.sleep(5)
    raise AssertionError('it always answers or freezes')


# A press, a tap, or typing waits until a window can take it, and until the one before has been
# dealt with. Android throws away what a window that's just opening gets, and whatever has waited
# for 10 seconds on a slow tablet.
# A test that wants to be quicker than that says /system/bin/input.
READY = (
    "input() { for i in $(seq 200); do dumpsys input | sed '/time of last ANR/q' | "
    "grep -qE 'FocusedWindows: <none>|(Inbound|Outbound|Wait)Queue: length' || break; "
    'sleep 0.05; done; /system/bin/input "$@"; }; '
)


def sh(c: str) -> str:
    """Run a command on the virtual tablet, and return what it says."""
    if re.search(r'(^|[;{ ])input (tap|swipe|text|key)', c):
        c = READY + c
    said = adb('shell', c, check=False).decode(errors='replace').replace('\r', '')
    memory.commands.append(f'$ {c.removeprefix(READY)}\n{said[:4000]}')
    return said


SLOW = float(
    os.environ.get('PANE_SLOW', '1')
    # how much longer than here everything may take. GitHub's computers have four processors, and
    # no graphics card
)


@timed('waiting for something')
def until[T](f: Callable[[], T | None], what: str, seconds: float = 20) -> T:
    """Wait until f gives something, and return that."""
    end = time.time() + seconds * SLOW
    while time.time() < end:
        v = f()
        if v:
            return v
        time.sleep(0.4)
    raise AssertionError(f'never happened: {what}')


def started_at() -> str:
    """Return what's the same until the virtual tablet starts again, or '' when it can't say."""
    return sh('getprop ro.boottime.init').strip()


def still_the_same(first: str) -> None:
    """Stop when the virtual tablet has started again since it said this (started_at).

    It does that when its kernel breaks down (2026.12.30: once in 744 tests). Then adb may do
    less, so every test after it would fail for that alone.
    """
    if started_at() == first:
        return
    for _ in range(60):  # it may still be starting
        if sh('getprop sys.boot_completed').strip() == '1':
            break
        time.sleep(1)
    if started_at() == first:
        return  # it was only gone for a moment
    why = sh('getprop ro.boot.bootreason').strip() or sh('getprop sys.boot.reason').strip()
    raise Restarted(f'{tablet.device} started again by itself. Android says why: {why or "?"}')


# The call to the emulator that a thread waits in. Android hands it what's to be drawn through a
# pipe (qemu_pipe), and every such call ends in _enc
WAITS = re.compile(r'\bqemu_pipe_read\+.*?\b(\w+_enc)\+\d', re.DOTALL)


def waits_in(threads: str) -> str:
    """Return the call to the emulator that the app's drawing waits in, or '' when it doesn't."""
    drawing = re.search(r'^"RenderThread".*?(?:\n\n|\Z)', threads, re.MULTILINE | re.DOTALL)
    call = WAITS.search(drawing[0]) if drawing else None
    return str(call[1]) if call else ''


def still_drawing() -> None:
    """Stop when the app only waits for the virtual tablet to draw: that isn't the app's fault.

    Drawing always waits a little, so one look says nothing. In 238 looks at tests that ran, 6 or 7
    seconds apart, it was in the same call 3 times in a row only when the tablet had stopped for
    good (2026.12.30: for 105 seconds, in 1 of 20 tries).
    """
    for i in range(3):
        if i:
            time.sleep(6)
        asks = f'timeout 20 debuggerd -j $(pidof {APP})'
        memory.threads.append(adb('shell', asks, check=False).decode(errors='replace'))
        call = waits_in(memory.threads[-1])
        if not call or call != waits_in(memory.threads[0]):
            return
    raise StoodStill(f'{tablet.device} has not answered {call} for 12 seconds, so the app waits')


def own(at: str) -> None:
    """Make files in the app's own folder the app's.

    Its user, and its label, which restorecon doesn't know right after an install.
    """
    sh(
        f'chown -R $(stat -c %u:%g /data/data/{APP}) {at}; chcon -R $(stat -c %C '
        f'/data/data/{APP}) {at}'
    )


@timed('files')
def push(data: bytes | str, to: str) -> None:
    """Put a file on the virtual tablet."""
    f = tablet.out / 'push.tmp'
    f.write_bytes(data if isinstance(data, bytes) else data.encode())
    sh(f'mkdir -p {PurePosixPath(to).parent}')
    adb('push', f, to)
    if to.startswith(ROOT):
        own(f'/data/data/{APP}/files')


def whole_pdf(path: Path | str, data: bytes) -> None:
    """Fail when a PDF is empty, or has no end (%%EOF): it was short in its place."""
    if b'%%EOF' in data[-1024:]:
        return
    folder = shlex.quote(str(PurePosixPath(path).parent))
    raise AssertionError(
        f'{path} was short in its place: only {len(data)} bytes, from {data[:120]} to '
        f'{data[-40:]}.\nIn its folder right after: {sh(f"date +%T.%N; ls -lai {folder}")}'
    )


READS = 4  # how often a file is read before only part of it counts as a failure


@timed('files')
def read(path: Path | str) -> bytes:
    """Return a file as it's on the virtual tablet, all of it.

    It's opened once, and its size and its bytes are both asked of that open file. So a save that
    moves another one into its place meanwhile changes nothing. With fewer bytes than that, or
    more, it didn't come whole. Then it's read again, and that's printed.

    A PDF that's short on the tablet itself fails at once (whole_pdf): the app moves only whole
    ones into place, and a test that waits for any change would take half of one for a save.

    Of a file that isn't there, it's what Android says about it.
    """
    at = shlex.quote(str(path))
    said = []
    for left in range(READS - 1, -1, -1):
        came = adb('exec-out', f'{{ stat -L -c %s /proc/self/fd/0 && cat; }} < {at}')
        size, _, data = came.partition(b'\n')
        if size and not size.isdigit():
            return came
        memory.file(str(path), data)  # part of it too: that's what the test got
        if size and len(data) == int(size):
            if str(path).endswith('.pdf'):
                whole_pdf(path, data)
            return data
        said.append(f'{len(data)} of {size.decode() or "?"} bytes')
        if left:
            print(f'  read again: {PurePosixPath(path).name} came with {said[-1]}', flush=True)
            time.sleep(0.5)
    raise AssertionError(f'{path} never came whole: {", ".join(said)}')


def messages() -> str:
    """Return the messages that Android shows over the app now, each with ' text=' before it."""
    return sh('dumpsys notification --noredact').partition('Toast Q')[2]


def screen_now() -> Image.Image:
    """Return the screen as a picture."""
    for left in itertools.count(2, -1):
        try:
            raw = zlib.decompress(
                adb('exec-out', 'screencap | gzip -1'), 31
            )  # as a PNG, it takes a busy tablet much longer
            w, h, kind = struct.unpack('<3I', raw[:12])
            assert kind == 1, f'the screen comes in another form: {kind}'
            return Image.frombytes('RGBA', (w, h), raw[16:]).convert('RGB')
        except (zlib.error, struct.error, ValueError):  # only part of the picture came
            if not left:
                raise
            time.sleep(1)
    raise AssertionError('it always gives a picture or stops')


@timed('pictures')
def shot(name: str | None = None) -> Image.Image:
    """Return the screen as a picture, and keep it by this name, once it stands still (taken.py).

    What's returned is from right now, so a test that looks at a moment sees that moment.
    """
    i = memory.screen = screen_now()
    if name is not None:
        first = 'phone.' if small() and not name.startswith('phone') else ''
        to = tablet.out / f'{first}{name}.png'
        if os.environ.get(WHERE, ''):
            # Android's own message over the app goes away after about 4 seconds
            until(lambda: ' text=' not in messages(), "Android's message going away", 15)
            before = screen_now()
            memory.draws()
            after = steady(screen_now(), screen_now)
            after.save(to)
            if differ(before, after):
                box = ImageChops.difference(before, after).getbbox()
                print(f'  {to.name}: drawn anew, it was different at {box}')
        else:
            steady(i, screen_now).save(to)
        if os.environ.get(WHERE, ''):
            found[to] = places(memory.reads())
    return i

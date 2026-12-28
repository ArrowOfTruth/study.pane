"""The virtual tablet the tests run on: asking things of it, waiting for it, and what's on it.

Part of tablet.py, which runs them.
"""

import functools
import os
import re
import struct
import subprocess
import time
import zlib
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from typing import Any

from PIL import Image
from where import EXE

PANE = Path(__file__).resolve().parents[2]


class Tablet:
    """The one these tests run on, as it is now: which it is, and its screen."""

    device = apk = out = eyes = (
        # its name for adb, the app that's tested, the folder for pictures, and what reads the
        # screen (Eyes.java) while it runs
        None
    )
    w, h = 1920, 1200
    pt, top = (
        1920 / 1224,
        72,
    )  # screen pixels to a point of the page, and where the first page starts under the bar


tablet = Tablet()
SPENT, INSIDE = (
    {},
    [],
    # the seconds a test spent on each of these, without what they used of each other: where a
    # quicker test has to come from
)


def timed(name: str) -> Callable[..., Any]:
    """Add how long each call takes to what the test spent on this."""

    def around(f: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(f)
        def g(*a: object, **k: object) -> object:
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

MADE_UP = PANE / 'tests/made.up/pages'  # maps and study guides of the made-up courses (made_up.py)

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


def phone(f: Callable[..., Any]) -> Callable[..., Any]:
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


def adb(*a: Path | str, data: bytes | None = None, check: bool = True) -> bytes:
    """Have adb do something on the virtual tablet, again if it was too busy."""
    for left in range(6, -1, -1):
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
            break
        if not left:
            raise Frozen(f'{tablet.device} has been gone for 30 seconds')
        time.sleep(5)
    if check and p.returncode:
        raise RuntimeError(f'adb {a[:3]}: {p.stderr.decode(errors="replace")[:300]}')
    return p.stdout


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
    return adb('shell', c, check=False).decode(errors='replace').replace('\r', '')


SLOW = float(
    os.environ.get('PANE_SLOW', '1')
    # how much longer than here everything may take. GitHub's computers have four processors, and
    # no graphics card
)


@timed('waiting for something')
def until[T](f: Callable[[], T], what: str, seconds: float = 20) -> T:
    """Wait until f gives something, and return that."""
    end = time.time() + seconds * SLOW
    while time.time() < end:
        v = f()
        if v:
            return v
        time.sleep(0.4)
    raise AssertionError(f'never happened: {what}')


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


@timed('pictures')
def shot(name: str | None = None) -> Image.Image:
    """Return the screen as a picture, and keep it by this name."""
    for left in (2, 1, 0):
        try:
            raw = zlib.decompress(
                adb('exec-out', 'screencap | gzip -1'), 31
            )  # as a PNG, it takes a busy tablet much longer
            w, h, kind = struct.unpack('<3I', raw[:12])
            assert kind == 1, f'the screen comes in another form: {kind}'
            i = Image.frombytes('RGBA', (w, h), raw[16:]).convert('RGB')
            break
        except (zlib.error, struct.error, ValueError):  # only part of the picture came
            if not left:
                raise
            time.sleep(1)
    if name:
        i.save(
            tablet.out
            / f'{"phone." if small() and not name.startswith("phone") else ""}{name}.png'
        )
    return i

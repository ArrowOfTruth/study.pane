"""What all the tests of the Android app use.

The wksht made for them, the app as it is the first time, the pen, and reading the screen. Part of
tablet.py, which runs it.
"""

import base64
import contextlib
import datetime as dt
import hashlib
import html
import itertools
import json
import math
import os
import re
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from typing import Any

import passed_tests as tested
import pymupdf
from device import (
    APP,
    BKEY,
    BOOK,
    BWKSHT,
    FILM,
    KEPT,
    KEY,
    KEY2,
    KEYS,
    PENS,
    ROOT,
    SAID,
    SDK,
    SLOW,
    VID2,
    WKSHT,
    memory,
    own,
    push,
    read,
    sh,
    shot,
    small,
    tablet,
    timed,
    until,
)
from PIL import Image, ImageChops
from taken import MORNING
from where import EXE, sure

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'tests/helpers'


def md5(b: bytes) -> str:
    """Return a file's MD5, as OneDrive has it."""
    return hashlib.md5(b, usedforsecurity=False).hexdigest()


def local(path: str | Path = WKSHT) -> bytes:
    """Return a file as it's on the virtual tablet."""
    return read(f'{ROOT}/{path}')


def red(p: tuple[int, int, int]) -> bool:
    """Say whether a pixel is red."""
    return p[0] > 180 and p[1] < 90 and p[2] < 90


def blue(p: tuple[int, int, int]) -> bool:
    """Say whether a pixel is blue."""
    return p[2] > 180 and p[0] < 90 and p[1] < 90


def near(p: tuple[int, int, int], c: tuple[float, float, float]) -> bool:
    """Say whether a pixel is about this color."""
    return all(abs(a - round(255 * b)) < 12 for a, b in zip(p, c, strict=True))


def paper(
    pages: int = 6, title: str = 'WKSHT Q', color: tuple[float, float, float] = (0.36, 0.2, 0.6)
) -> bytes:
    """Return a wksht with this many pages."""
    d = pymupdf.open()
    for n in range(1, pages + 1):
        p = d.new_page(width=1224, height=720)
        p.draw_rect((0, 58, 1224, 92), fill=color, color=color)
        p.insert_text(
            (10, 82),
            f'Slide {n}: {title} 1: Page {n} (0:0{n}:00-0:0{n + 1}:00)',
            fontsize=18,
            color=(1, 1, 1),
        )
    return bytes(d.tobytes())


def saved(path: str = WKSHT) -> pymupdf.Document:
    """Open the PDF as it's saved on the virtual tablet."""
    data = read(f'{ROOT}/{path}')
    try:
        return pymupdf.open(stream=data, filetype='pdf')
    except pymupdf.FileDataError:
        raise AssertionError(
            (
                f'{path} is no PDF: {len(data)} bytes, from {data[:120]} to {data[-40:]}. In '
                'its folder: '
            )
            + sh(f'ls -la {PurePosixPath(f"{ROOT}/{path}").parent}')
        ) from None


@timed('looking at pages')
def look(page: pymupdf.Page) -> Image.Image:
    """Return the saved page as a picture, a pixel for each point."""
    p = page.get_pixmap(annots=True)
    return Image.frombytes('RGB', (p.width, p.height), p.samples)


def ink(image: Image.Image, box: tuple[int, int, int, int], dark: int = 250) -> int:
    """Count the pixels in a part of a page that have ink.

    The part is given in the screen's own places on the first page.
    """
    x1, y1, x2, y2 = box
    c = image.crop(
        (
            round(x1 / tablet.pt),
            round((y1 - tablet.top) / tablet.pt),
            round(x2 / tablet.pt),
            round((y2 - tablet.top) / tablet.pt),
        )
    )
    return sum(1 for p in pixels(c) if min(p) < dark)


def pixels(i: Image.Image) -> tuple[tuple[int, int, int], ...]:
    """Return the pixels of a picture."""
    b = i.convert('RGB').tobytes()
    return tuple(zip(b[::3], b[1::3], b[2::3], strict=True))


def pixel(i: Image.Image, at: tuple[int, int]) -> tuple[int, int, int]:
    """Return the color of one pixel of a picture."""
    p = i.getpixel(at)
    assert isinstance(p, tuple), 'the picture has no colors'
    return int(p[0]), int(p[1]), int(p[2])


def stamps(d: pymupdf.Document) -> int:
    """Count the pencil strokes in a PDF.

    A stroke that was taken back after a save leaves numbers behind that no object has.
    """
    its = 0
    for x in range(1, d.xref_length()):
        with contextlib.suppress(RuntimeError):  # what it says of such a number
            its += str(d.xref_object(x)).count('/Stamp')
    return its


def prefs(name: str, **v: object) -> None:
    """Write one of the app's small stores."""
    x = ''.join(
        f'<string name="{k}">{s}</string>'
        if isinstance(s, str)
        else (
            f'<{"boolean" if isinstance(s, bool) else "int"} name="{k}" '
            f'value="{str(s).lower()}" />'
        )
        for k, s in v.items()
    )
    push(
        f"<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>{x}</map>",
        f'/data/local/tmp/{name}.xml',
    )
    d = f'/data/data/{APP}/shared_prefs'
    sh(f'mkdir -p {d}; cp /data/local/tmp/{name}.xml {d}/; chmod 771 {d}; chmod 660 {d}/*')
    own(d)


@timed('starting over')
def fresh(tool: str = 'PEN', **more: object) -> None:
    """Return the app as it is the first time, with the test's files and pens."""
    if tablet.same_day:
        sh(f'settings put global auto_time 0; date {MORNING}')
    elif sh('settings get global auto_time').strip() == '0':  # a test before this one set it
        right_clock()
    sh(
        f'am force-stop {APP}; rm -rf {KEPT} /data/data/{APP}/shared_prefs '
        f'/data/data/{APP}/files/onedrive* /data/data/{APP}/files/update '
        f'/data/data/{APP}/files/unsaved /data/data/{APP}/files/journal '
        f'/data/data/{APP}/files/waits '
        f'/data/data/{APP}/cache/* /data/data/{APP}/app_webview*'
    )  # the last: what the main screen folded out

    def item(i: str, t: str, **x: object) -> dict[str, Any]:
        return {
            'id': i,
            'type': t,
            'title': i,
            'done': None,
            'set': 0,
            'at': 0,
            'share': 0,
            'due': None,
            **x,
        }

    v = [
        item(
            'r1',
            'reading',
            section='1-1',
            title='The first section',
            printed='3',
            first=3,
            last=4,
            book='test',
            bookName='Test',
            optional=False,
            file=BOOK,
        ),
        item(KEY.split('|')[1], 'vid', file=FILM, title='Test, part 1', captions=SAID),
        item(
            'w1',
            'vidwksht',
            of=KEY.split('|')[1],
            file=WKSHT,
            label='Wksht',
            turns=[[0, 1], [10, 2], [20, 4]],
        ),
        item(KEY2.split('|')[1], 'vid', file=None),
        item('w2', 'vidwksht', of=KEY2.split('|')[1], file=VID2, label='Wksht'),
    ]
    snap = {
        'format': int(
            sure(
                re.search(
                    r'SNAPSHOT = (\d+)',
                    (PANE / 'apps/shared/rules/rules.ts').read_text(encoding='utf-8'),
                )
            )[1]
        ),
        'saved': '2026-12-22T00:00:00.000Z',
        'problems': [],
        'courses': [
            {
                'code': 'test.999',
                'name': 'TEST 999',
                'title': 'Test',
                'links': [],
                'groups': [
                    {
                        'id': 'lec/exam.01',
                        'label': 'Exam 1',
                        'side': 'lec',
                        'links': [],
                        'units': [
                            {
                                'path': 'test.999/lec/ch.01',
                                'scope': 'ch.01',
                                'kind': 'lec',
                                'label': 'Ch 01',
                                'title': 'Test',
                                'tested': True,
                                'waiting': [],
                                'notMade': [],
                                'links': [],
                                'items': v,
                            }
                        ],
                    }
                ],
            }
        ],
    }
    push(json.dumps(snap), f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json')
    for f in (WKSHT, VID2):
        push(paper(), f'{ROOT}/{f}')
    push(
        paper(title='WKSHT A', color=(0.1, 0.5, 0.25)),
        f'{ROOT}/{WKSHT.replace("wkshts", "wksht.answers").replace(".pdf", ".answers.pdf")}',
    )
    prefs('sync', moved=True, where='My files/courses')
    prefs('wksht.pens', favorites=PENS, set=3, tool=tool, **more)
    sh('logcat -b all -c')


def opened(path: str = WKSHT, key: str = KEY, tools: bool = True, vid: bool = True) -> None:
    """Open a wksht.

    On a phone the tools are put away at first, so bring them out too. The page stays where it was,
    partly under them.
    """
    sh(
        f"am start -W -n {APP}/.WkshtActivity --es path {path} --es key '{key}' --ez vid "
        f'{str(vid).lower()}'
    )
    until(
        purple,
        'the wksht on the screen',
    )
    settle(1)
    if small() and tools:
        tap('Pens')
        settle(0.6)


@timed('coming to rest')
def settle(most: float) -> None:
    """Wait until nothing moves on the screen anymore.

    most: how long that takes when the tablet is busy, which is as long as it waits for something
    that never stops, like a vid.
    """
    # first, time for what a tap or key starts to begin: the input itself was taken in before this
    # (READY). The tablet compares its own pictures, so none has to be sent
    sh(
        f'end=$(($(date +%s%3N) + {round(most * 2000 * SLOW)})); '
        f'sleep {min(most, 0.2) * SLOW:.2f}; was=$(screencap | md5sum); '
        'while [ $(date +%s%3N) -lt $end ]; do sleep 0.15; now=$(screencap | md5sum); '
        '[ "$now" = "$was" ] && break; was=$now; done'
    )


def still(name: str) -> Image.Image:
    """Return the screen once the stroke is finished.

    The pencil does a large one beside everything else, and Undo is there when it's done. Then once
    nothing changes anymore.
    """
    until(
        lambda: re.search(r'content-desc="Undo"[^>]* enabled="true"', dump()),
        'the pencil finishing',
        30,
    )
    was = [shot(name)]

    def done() -> Image.Image | None:
        time.sleep(0.8)
        was.append(shot(name))
        return was[-1] if same(was[-2], was[-1], (0, 80, tablet.w, 1100)) else None

    return until(done, 'nothing changing anymore')


@timed('keys')
def press(*keys: str) -> None:
    """Press what Android itself has a key for: back, and the keyboard's Enter."""
    for k in keys:
        sh(f'input keyevent {KEYS[k]}')
        time.sleep(
            0.15 * SLOW
        )  # to draw it. The next one waits by itself until this one was taken in (READY)


def fill(text: str, enter: bool = True) -> None:
    """Type this in the box that's in use, in place of what's there."""
    sh(f'input keycombination 113 29; input text {text}{"; input keyevent 66" if enter else ""}')
    settle(1)


def purple() -> bool:
    """Whether the wksht's own color is where its first heading goes."""
    at = round(0.6 * tablet.w), tablet.top + round(75 * tablet.pt)
    _, g, b = pixel(shot(), at)
    return b > g + 40


def white() -> bool:
    """Whether there's plain paper low on the screen."""
    return pixel(shot(), (tablet.w // 2, tablet.h * 3 // 4)) == (255, 255, 255)


def favorite(n: int, change: bool = False) -> None:
    """Take this pen of the favorites bar, or open it to change it.

    A tap on the one in use does that.
    """

    def at() -> re.Match[str] | None:
        return re.search(
            rf'content-desc="Favorite {n}: [^"]*"[^>]* '
            r'selected="(\w+)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
            dump(),
        )

    on, a, b, c, d = until(
        lambda: rests(lambda: (m := at()) and m[0]) and (m := at()) and m.groups(),
        f'favorite {n} on the bar',
    )
    if on != 'true':
        tap_at((int(a) + int(c)) // 2, (int(b) + int(d)) // 2)
        until(lambda: sure(at())[1] == 'true', f'favorite {n} in use')
    if change:
        m = until(at, f'favorite {n}')
        tap_at((int(m[2]) + int(m[4])) // 2, (int(m[3]) + int(m[5])) // 2)
        says('Change favorite pen')
    settle(0.5)


def page(n: int) -> None:
    """Go to this page of the wksht, from the list of them."""
    more('Pages')
    tap_first('First page' if n == 1 else f'Slide {n}')
    until(lambda: 'Go to' not in screen(), 'the list closing')
    settle(1)


def scroll(there: Callable[..., Any], up: bool = True, x: float | None = None) -> None:
    """Move the page with a finger, up or down, until this is so."""
    for _ in range(20):
        if there():
            return
        a, b = (tablet.h * 2 // 3, tablet.h // 3) if up else (tablet.h // 3, tablet.h * 2 // 3)
        drag(x or tablet.w // 2, a, x or tablet.w // 2, b)
    raise AssertionError('never came there, however far a finger moved it')


def at_ten() -> None:
    """Have a vid that's paused before 0:20 at 0:10, however long it played until then."""
    tap('\N{MINUS SIGN}10 seconds')
    tap('\N{MINUS SIGN}10 seconds')
    tap('+10 seconds')


def low() -> int:
    """How far down the middle of a vid by itself is.

    Under its bar, which takes more of a phone's screen.
    """
    return tablet.h * 13 // 20


def middle(name: str) -> str:
    """Return the middle of what has this name.

    To tap it from the tablet itself, as fast as it can.
    """
    a, b, c, d = read_out(lambda: sized(bounds(name)), name)
    return f'{(a + c) // 2} {(b + d) // 2}'


@timed('typing')
def type_(text: str) -> None:
    """Type this, each letter once the one before has been taken in.

    All at once, a busy tablet's on-screen keyboard can lose one.
    """
    sh('; '.join(f"input text '{'%s' if c == ' ' else c}'" for c in text))


EYES = Path(__file__).parent / 'eyes'  # what reads the screen there


def eyes() -> Path:
    """Its program, ready for the virtual tablet. Built once for all of them."""
    dex = Path(os.environ.get('PANE_EYES') or tablet.out / 'eyes.jar')
    if not dex.exists():
        with tempfile.TemporaryDirectory() as d:
            b = tested.builder()
            b.standards.get_other('kotlin-compiler')
            library, classes = b.standards.kotlinc() / 'lib/kotlin-stdlib.jar', Path(d) / 'eyes'
            b.run(*b.standards.kotlin([*EYES.rglob('*.kt')], [b.PLATFORM, library], classes))
            b.run(
                b.jdk('java'),
                '-cp',
                b.TOOLS / 'lib/d8.jar',
                'com.android.tools.r8.D8',
                '--min-api',
                '30',
                '--lib',
                b.PLATFORM,
                '--output',
                dex,
                library,
                *classes.rglob('*.class'),
            )
    return dex


@timed('reading the screen')
def look_now(ask: str = '') -> str:
    """Return the names on the screen at once, by a program that stays open there.

    ask: 'all' for everything Android has of it, also what a screen reader wouldn't say, and why.
    """
    if tablet.eyes is None or tablet.eyes.poll() is not None:
        tablet.eyes = subprocess.Popen(
            [
                str(SDK / f'platform-tools/adb{EXE}'),
                '-s',
                tablet.device,
                'shell',
                (
                    'CLASSPATH=/data/local/tmp/eyes.jar:/system/framework/uiautomator.jar exec '
                    'app_process / study.pane.eyes.EyesKt 2>/data/local/tmp/eyes.txt'
                ),
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
    slow = threading.Timer(60, tablet.eyes.kill)  # it can't say anymore: another one is started
    slow.start()
    says = []
    try:
        asks, answer = sure(tablet.eyes.stdin), sure(tablet.eyes.stdout)
        asks.write(f'{ask}\n'.encode())
        asks.flush()
        for its in answer:
            line = its.rstrip(b'\r\n')
            if line == b'end':
                said = b'\n'.join(says).decode(errors='replace').strip()
                if not memory.readouts or memory.readouts[-1] != said:
                    memory.readouts.append(said)
                return said
            says.append(line)
    except OSError:
        pass
    finally:
        slow.cancel()
    return ''


def ask_page(*questions: list[Any]) -> list[dict[str, Any]]:
    """Return what the app's pages answer themselves, over Chrome's debugging line.

    Each question is what ask.the.page.ts takes: [method, params, event].
    """
    p = subprocess.run(
        [
            'node',
            str(Path(__file__).with_name('ask.the.page.ts')),
            str(SDK / f'platform-tools/adb{EXE}'),
            tablet.device,
            sh(f'pidof {APP}').strip(),
        ],
        input=json.dumps(questions),
        capture_output=True,
        encoding='utf-8',
        timeout=90,
        check=False,
    )
    if p.returncode:
        raise RuntimeError(p.stderr.strip()[-500:])
    says: list[dict[str, Any]] = json.loads(p.stdout)
    return says


def dump() -> str:
    """Return what is on the screen now, as a screen reader would read it.

    Android can't always say, as when a screen is just opening: then it's asked again, and an old
    answer never counts. The program that reads it says nothing anymore once Android's own system
    started over, so it's started anew when it has been silent for a third of that time.
    """
    try:
        return until(look_now, 'Android saying what is on the screen', 20)
    except AssertionError:
        if tablet.eyes:
            tablet.eyes.kill()
            tablet.eyes.wait()
    return until(look_now, 'Android saying what is on the screen', 40)


memory.reads = dump


@timed('taps')
def tap_at(x: int, y: int) -> None:
    """Tap this place on the screen."""
    sh(f'input tap {x} {y}')


def rests[T](at: Callable[[], T]) -> T | None:
    """Where something is, once two looks find it at the same place.

    A tap goes wrong when the thing is still moving there.
    """
    was = at()
    return was if was and at() == was else None


def sized(at: list[int] | None) -> list[int] | None:
    """Return this rectangle, or None for one without a size: Android's for what's out of sight."""
    return at if at is not None and at[2] > at[0] and at[3] > at[1] else None


def type_in(name: str) -> list[int]:
    """Tap a box to type in, and return where it is once the keyboard is up and nothing moves.

    What it's in makes room for the keyboard, up to 3 seconds later on a slow tablet, and in more
    than one step: it goes up, and can then get lower, and scroll. So it has to be above the
    keyboard, and at the same place before and after the whole screen is still.
    """
    tap(name)

    def still() -> list[int] | None:
        if 'mInputShown=true' not in sh('dumpsys input_method'):
            return None
        keys = re.search(
            r'touchable region=SkRegion\(\(\d+,(\d+),', sh('dumpsys window InputMethod')
        )
        was = sized(bounds(name))
        if keys is None or was is None or was[3] > int(keys[1]):
            return None
        settle(0.3)
        return was if bounds(name) == was else None

    return until(still, f'"{name}" at rest above the keyboard')


def tap(name: str) -> None:
    """Tap what has this name on the screen, as a screen reader would read it."""

    def at() -> list[int] | None:
        x = dump()
        its = [
            [int(v) for v in m]
            for what in ('content-desc', 'text')  # a box before its label
            for m in re.findall(
                rf'<node[^>]* {what}="{re.escape(name)}"[^>]*bounds="\[(\d+),(\d+)'
                r'\]\[(\d+),(\d+)\]"',
                x,
            )
        ]
        return next(
            ([(a + c) // 2, (b + d) // 2] for a, b, c, d in its if c > a and d > b), None
        )  # one off the screen has no size

    x, y = read_out(lambda: rests(at), name)
    tap_at(x, y)
    settle(0.7)


def top() -> str | None:
    """Return the name of the app's screen that's in front."""
    m = re.search(r'topResumedActivity.*?/\.(\w+)', sh('dumpsys activity activities'))
    return str(m[1]) if m else None


def leave(path: str = WKSHT) -> pymupdf.Document:
    """Go back, which saves. Then what the file holds."""
    press('back')
    until(
        lambda: top() != 'WkshtActivity',
        'leaving the wksht',
        90,
        # a large pencil stroke is still being made into shapes: seconds here, and many more on a
        # busy tablet
    )
    return saved(path)


class DroppedError(Exception):
    """The virtual tablet was too busy to take in all the pen did.

    So what the test sees means nothing.
    """


PENS_MADE = itertools.count(1)

# How the pen is held, then the places it goes through (pen)
type Stroke = tuple[str, *tuple[tuple[float, float], ...]]


def pen(*strokes: Stroke, rest: float = 1.2) -> None:
    """Return a virtual pen.

    A stroke: 'p=0.5 t=20 b' (pressure, tilt in degrees, button held; v: pixels between samples),
    then the places it goes through. b=2: the button is pressed at the third of them, in the middle
    of the stroke.
    """
    name = f'Test Pen {next(PENS_MADE)}'
    ev: list[dict[str, Any]] = [
        {
            'id': 1,
            'command': 'register',
            'name': name,
            'vid': 0x2D1F,
            'pid': 0x1111,
            'bus': 'usb',
            'configuration': [
                {'type': 100, 'data': [1, 3]},
                {'type': 101, 'data': [0x140, 0x141, 0x14A, 0x14B]},
                {'type': 103, 'data': [0, 1, 0x18, 0x1A, 0x1B]},
                {'type': 110, 'data': [1]},
            ],
            'abs_info': [
                {
                    'code': c,
                    'info': {
                        'value': 0,
                        'minimum': a,
                        'maximum': b,
                        'fuzz': 0,
                        'flat': 0,
                        'resolution': 0,
                    },
                }
                for c, a, b in (
                    (0, 0, tablet.w - 1),
                    (1, 0, tablet.h - 1),
                    (0x18, 0, 4095),
                    (0x1A, -90, 90),
                    (0x1B, -90, 90),
                )
            ],
        }
    ]

    def wait(ms: int) -> None:
        ev.append({'id': 1, 'command': 'delay', 'duration': ms})

    def send(*e: tuple[int, int, int]) -> None:
        ev.append({'id': 1, 'command': 'inject', 'events': [x for t in e for x in t] + [0, 0, 0]})

    for how, *at in strokes:
        o = {k: v for k, _, v in (w.partition('=') for w in how.split())}
        force, tilt = float(o.get('p', 0.5)), round(float(o.get('t', 20)))
        button, late = int('b' in o and not o['b']), int(o.get('b') or 0)
        way = [at[0]]
        far = float(o.get('v', 14))
        press = 0  # which of the samples the button is pressed at, if it's while writing
        for i, (a, b) in enumerate(itertools.pairwise(at), 1):
            n = max(1, round(math.dist(a, b) / far))
            way += [
                (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
                for i in range(1, n + 1)
            ]
            press = len(way) - 1 if i == late else press
        send(
            (3, 0, round(way[0][0])),
            (3, 1, round(way[0][1])),
            (3, 0x1A, 0),
            (3, 0x1B, tilt),
            (1, 0x140, 1),
            (1, 0x14B, button),
        )
        wait(30)
        send((1, 0x14A, 1), (3, 0x18, round(force * 4095)))
        wait(
            20
            # as a real pen: when the next place has the very same time as the touch, which a slow
            # tablet can make of it, the start of the line is lost
        )
        for i, (x, y) in enumerate(way[1:]):
            send((3, 0, round(x)), (3, 1, round(y)), (3, 0x18, round(force * 4095) - i % 2))
            wait(6)
            if i + 1 == press:
                send((1, 0x14B, 1))
                wait(6)
        send((1, 0x14A, 0), (3, 0x18, 0))
        wait(30)
        send((1, 0x14B, 0), (1, 0x140, 0))
        wait(350)
    if rest:
        wait(300)
    play(name, ev)
    time.sleep(rest)
    if rest:
        whole()


@timed('the pen')
def play(name: str, ev: list[dict[str, Any]]) -> None:
    """Do what a virtual pen or fingers do, once Android knows them."""
    push(json.dumps(ev[0]), '/data/local/tmp/pen.new.json')
    push(
        '\n'.join(map(json.dumps, [{'id': 1, 'command': 'updateTimeBase'}, *ev[1:]])),
        '/data/local/tmp/pen.json',
    )
    # Android drops what a pen does before it knows the pen, which can take a while on a busy
    # tablet. Its delays count from the new time base
    said = sh(
        '{ (cat /data/local/tmp/pen.new.json; echo; n=0; '
        f"until dumpsys input | grep -q '{name}$' || [ $n -gt 100 ]; do "
        'n=$((n+1)); sleep 0.1; done; '
        "[ $n -gt 100 ] && echo 'no pen' >&2; sleep 0.8; "
        'cat /data/local/tmp/pen.json) | uinput -; } 2>&1'
    )
    assert 'no pen' not in said, 'Android never knew the virtual pen'


def fingers(name: str) -> dict[str, Any]:
    """Return what tells Android of a virtual screen that two fingers can touch."""
    return {
        'id': 1,
        'command': 'register',
        'name': name,
        'vid': 0x2D1F,
        'pid': 0x1112,
        'bus': 'usb',
        'configuration': [
            {'type': 100, 'data': [1, 3]},
            {'type': 101, 'data': [0x14A]},
            {'type': 103, 'data': [0x2F, 0x35, 0x36, 0x39]},
            {'type': 110, 'data': [1]},
        ],
        'abs_info': [
            {
                'code': c,
                'info': {
                    'value': 0,
                    'minimum': 0,
                    'maximum': m,
                    'fuzz': 0,
                    'flat': 0,
                    'resolution': 0,
                },
            }
            for c, m in ((0x2F, 1), (0x35, tablet.w - 1), (0x36, tablet.h - 1), (0x39, 65535))
        ],
    }


def tap_twice(x: int, y: int) -> None:
    """Tap there twice, as quickly as a double tap: "input tap" takes too long for that."""
    name = f'Test Fingers {next(PENS_MADE)}'
    down = [3, 0x2F, 0, 3, 0x39, 50, 3, 0x35, x, 3, 0x36, y, 1, 0x14A, 1, 0, 0, 0]
    up = [3, 0x2F, 0, 3, 0x39, -1, 1, 0x14A, 0, 0, 0, 0]
    ev = [
        its
        for events, rest in ((down, 50), (up, 50), (down, 50), (up, 400))
        for its in (
            {'id': 1, 'command': 'inject', 'events': events},
            {'id': 1, 'command': 'delay', 'duration': rest},
        )
    ]  # the last one is longer: once the fingers are gone, Android drops what it hadn't read
    play(name, [fingers(name), *ev])


def spread(x: float, y: int, a: int = 60, b: int = 420) -> None:
    """Two fingers there, moving apart from each other."""
    name = f'Test Fingers {next(PENS_MADE)}'
    ev: list[dict[str, Any]] = [fingers(name)]
    for i in range(26):
        d = a + (b - a) * i // 25
        both = [
            t
            for s, at in ((0, x - d), (1, x + d))
            for t in (
                (3, 0x2F, s),
                *([(3, 0x39, 50 + s)] if not i else []),
                (3, 0x35, at),
                (3, 0x36, y),
            )
        ]
        ev += [
            {
                'id': 1,
                'command': 'inject',
                'events': [v for t in both + ([(1, 0x14A, 1)] if not i else []) for v in t]
                + [0, 0, 0],
            },
            {'id': 1, 'command': 'delay', 'duration': 12},
        ]
    ev += [
        {
            'id': 1,
            'command': 'inject',
            'events': [
                v
                for t in ((3, 0x2F, 0), (3, 0x39, -1), (3, 0x2F, 1), (3, 0x39, -1), (1, 0x14A, 0))
                for v in t
            ]
            + [0, 0, 0],
        },
        {'id': 1, 'command': 'delay', 'duration': 400},
    ]
    play(name, ev)
    settle(0.7)


def whole() -> None:
    """Android says so when it lost some of the pen's input.

    The log is cleared before each test.
    """
    if 'buffer overrun for device Test Pen' in sh('logcat -d -s InputReader'):
        raise DroppedError


def shade(how: str, x1: int, y1: int, x2: int, y2: int, step: int = 18) -> Stroke:
    """Return a stroke that goes to and fro over a rectangle."""
    way: list[tuple[int, int]] = []
    for y in range(y1, y2, step):
        way += [(x1, y), (x2, y + step // 2)]
    return (how, *way)


def same(a: Image.Image, b: Image.Image, box: tuple[int, int, int, int] | None = None) -> bool:
    """Count the pixels that differ between two pictures."""
    d = (
        ImageChops.difference(a.crop(box) if box else a, b.crop(box) if box else b)
        .convert('L')
        .point(lambda v: 255 if v > 24 else 0)
    )
    return sum(d.histogram()[255:]) < 60


LINE = [(300, 500), (700, 500)]
AT = (290, 480, 710, 520)
BLOCK = (900, 400, 1700, 700)


def with_book() -> None:
    """Add a book's wksht as well.

    Its page 2 and 3 go with the book's page 3, 4 with 4, and 5 with 5. Section 1-1 starts at the
    wksht's page 2, and 1-2 at 4.
    """
    snap = json.loads(sh(f'cat {ROOT}/study.pane/cloud.sync/tablet/snapshot.json'))
    v = snap['courses'][0]['groups'][0]['units'][0]['items']
    v[0].update(last=3, turn=2, part=2)
    v[1:1] = [
        {
            **v[0],
            'id': 'r2',
            'section': '1-2',
            'title': 'The second section',
            'first': 4,
            'last': 6,
            'turn': 4,
            'part': 4,
        },
        {
            **v[0],
            'id': BKEY.split('|')[1],
            'type': 'wksht',
            'title': 'Txtbk wksht',
            'file': BWKSHT,
            'turns': [[0, 0], [3, 2], [3.5, 3], [4, 4], [5, 5], [6, 0]],
        },
    ]
    push(json.dumps(snap), f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json')
    push(rainbow(612, 792), f'{ROOT}/{BOOK}')
    push(paper(), f'{ROOT}/{BWKSHT}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: 'sections' in kept('vids').get('all', ''), 'the list')


def book_at(n: int, x: int | None = None) -> list[int]:
    """Wait until the book's window shows this page."""
    b = until(lambda: bounds('Book window'), 'the book')
    until(
        lambda: near(pixel(shot(), (x or (b[0] + b[2]) // 2, (b[1] + b[3]) // 2)), PAINT[n - 1]),
        f'page {n} of the book',
    )
    settle(1.2)
    i = shot()
    top = [y for y in range(b[1], b[3]) if max(pixel(i, ((b[0] + b[2]) // 2, y))) < 12]
    assert len(top) > 20, 'the top of the page is cut off'
    return b


def quick(b: bytes) -> str:
    """OneDrive's check value of a file (quickXorHash), written another way than the app's.

    One big number, a byte at a time.
    """
    n = 0
    for i, x in enumerate(b):
        s = i * 11 % 160
        n ^= x << s
    n = (n & (1 << 160) - 1) ^ (n >> 160) ^ (len(b) << 96)
    return base64.b64encode(n.to_bytes(20, 'little')).decode()


def screen() -> str:
    """Return all text on the screen."""
    return html.unescape(' '.join(re.findall(r' text="([^"]*)"', dump()))).replace('\n', ' ')


def half_read(what: str) -> bool:
    """Say whether the page shows this, by its text and its names, at this very moment."""
    named = "e=>e.ariaLabel||e.title||e.placeholder||''"
    has = f"""document.visibilityState==='visible' && [document.body.innerText,
        ...[...document.querySelectorAll('[aria-label],[title],[placeholder]')]
            .filter(e => e.checkVisibility()).map({named})
    ].some(s => s.includes({json.dumps(what)}))"""
    try:
        pages = ask_page(['Runtime.evaluate', {'expression': has}])
    except (RuntimeError, ValueError, subprocess.TimeoutExpired):  # it has no page now
        return False
    return any(page['answers'][0].get('result', {}).get('value') is True for page in pages)


def told_anew() -> None:
    """Have Chrome tell Android all of the page that shows once more, as it is.

    It leaves the page out for a moment, only for a screen reader, and then not anymore. So Chrome
    forgets each part of it that it kept, and makes it anew. Nothing on the screen changes, and
    what the page itself leaves out for a screen reader stays left out.
    """
    anew = """document.visibilityState==='visible' && new Promise(done => {
        const parts = [...document.body.children].filter(e => !e.hasAttribute('aria-hidden'));
        for (const e of parts) e.setAttribute('aria-hidden', 'true');
        setTimeout(() => {
            for (const e of parts) e.removeAttribute('aria-hidden');
            done(true);
        }, 600);
    })"""
    with contextlib.suppress(RuntimeError, ValueError, subprocess.TimeoutExpired):  # as above
        ask_page(['Runtime.evaluate', {'expression': anew, 'awaitPromise': True}])


def drawn_anew() -> None:
    """Have Chrome draw all of the page that shows once more, as it is, for a picture that's kept.

    When what's on a page moved, it sometimes leaves a strip of what was there, 33 dots high. On
    GitHub's computers, without a graphics card, that was so in one to four of about 260 pictures,
    and not always on the same screens. Whether a real device ever does it isn't known, so each
    time this changes a picture, shot says where. For a moment the page gets a layer of its own,
    and then not anymore, so nothing that was drawn before is used again. Nothing moves, and it
    says the same.
    """
    anew = """document.visibilityState==='visible' && new Promise(done => {
        const its = document.documentElement.style;
        its.willChange = 'opacity';
        its.opacity = '0.99';
        setTimeout(() => {
            its.willChange = its.opacity = '';
            setTimeout(() => done(true), 200);
        }, 200);
    })"""
    with contextlib.suppress(RuntimeError, ValueError, subprocess.TimeoutExpired):  # as above
        ask_page(['Runtime.evaluate', {'expression': anew, 'awaitPromise': True}])


memory.draws = drawn_anew


def read_out[T](find: Callable[[], T | None], what: str, seconds: float = 20) -> T:
    """Wait until find has this from what Android reads out, and return that.

    A screen reader that asks while a page is still loading can get a part of it with nothing in
    it yet. Android's WebView 134 keeps what it once gave of a part. When something is added to it
    later, it gives the part's new place, but the old, empty contents, also to another reader,
    though Chrome itself has all of the page. That's WebView's own fault: a page with nothing of
    the pane's shows it each time, with <div><div></div></div>, the inner one 24 pixels high and
    without an id or a role, read while it's empty, and then given a button. By Chromium's source
    it's so up to 137, and corrected from 138 on. That newer one wasn't tried here.

    So every few seconds the page itself is asked. When it shows this, Chrome is made to tell it
    anew, and that's printed.

    It counts only once Android reads it out, at its place on the screen. What the page doesn't
    show, or leaves out for a screen reader, is never helped along.
    """
    name, end, shows = f'"{what}" on the screen', time.time() + seconds * SLOW, False
    look = min(5, seconds / 2)
    while True:
        with contextlib.suppress(AssertionError):
            return until(find, name, look)
        if time.time() >= end:
            more_ = ', though the page itself has it' if shows else ''
            raise AssertionError(f'never happened: {name}{more_}')
        shows = half_read(what)
        if shows:
            print(f'  Android read out only part of the page, without "{what}"', flush=True)
            told_anew()


def says(what: str, seconds: int = 30) -> str:
    """Wait until the screen says this, and return all it says."""
    return read_out(lambda: s if what in (s := screen()) else None, what, seconds)


def kept(name: str) -> dict[str, str]:
    """Return what the app has in one of its small stores."""
    x = sh(f'cat /data/data/{APP}/shared_prefs/{name}.xml 2>/dev/null')
    return {
        k: html.unescape(v or w)
        for k, v, w in re.findall(r'<\w+ name="([^"]+)"(?: value="([^"]*)" ?/)?>([^<]*)', x)
    }


def here(at: Path | None = None) -> dict[str, str]:
    """Every file the app keeps, by its place, with its MD5."""
    return {
        p[2:]: h
        for h, p in (
            x.split('  ', 1)
            for x in sh(
                f'cd {at or ROOT} 2>/dev/null && find . -type f -exec md5sum {{}} +'
            ).splitlines()
        )
    }


def tap_last(name: str, rest: bool = True) -> None:
    """Tap the last thing of this name: a dialog's button, not the one under it.

    rest: whether to wait until the screen is still again. Not for what goes away by itself.
    """

    def at() -> list[list[int]]:
        its = re.findall(
            r'<node[^>]* text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump()
        )
        last = [[int(v) for v in b] for t, *b in its if t.lower() == name.lower()][-1:]
        return last if last and sized(last[0]) is not None else []  # never one under it instead

    a, b, c, d = read_out(lambda: rests(at), name)[0]
    tap_at((a + c) // 2, (b + d) // 2)
    if rest:
        settle(0.7)


def reply(name: str, rest: bool = True) -> None:
    """Tap a button of a question about a wksht, once the screen is still.

    The app leaves out a tap that comes within 0.3 seconds after the question opened: a person
    can't have read it yet, and meant what was there before.
    """
    settle(1)
    tap_last(name, rest)


def chapter() -> None:
    """Return the main screen, with the chapter open: on a phone, the list of them comes first."""
    sh(f'am start -W -n {APP}/.MainActivity')

    def there() -> bool | None:
        if 'The first section' in screen():
            settle(1)
            return (
                'The first section' in screen()
            )  # still: a phone that's turning upright shows it first as it was on its side
        (small() and tap_like('Reading')) or tap_like('Ch 01') or tap_like(
            'Exam 1'
            # nothing in it is started, so the exam is folded. One tap for each look: a second
            # would go by where things were
        )
        return None

    until(
        there, 'the chapter', 60
    )  # a busy tablet can take 8 seconds to say what is on its screen


def more(name: str) -> None:
    """Pick this from the bar, or from its menu."""
    m = re.search(
        rf'(?:text|content-desc)="{re.escape(name)}"[^>]*bounds="\[(-?\d+),(-?\d+)'
        r'\]\[(-?\d+),(-?\d+)\]"',
        dump(),
    )
    if (
        not m or int(m[1]) >= tablet.w or int(m[3]) <= int(m[1])
    ):  # the bar can have it further on than a phone's screen goes
        tap('Menu')
    tap(name)


def completed() -> bool:
    """Whether the wksht's menu says it's completed. The menu is closed again."""
    tap('Menu')
    x = until(
        lambda: re.search(r'text="Completed"[^>]* selected="(\w+)"', dump()),
        'Completed in the menu',
    )
    press('back')
    settle(0.5)
    return str(x[1]) == 'true'


def unfold(menu: str = 'Menu') -> None:
    """Open one of the two menus of the main screen: the one with the three lines, or 'Classes'."""
    last = {'Menu': 'Settings', 'Classes': r'\d LEC'}[
        menu
    ]  # a line of it, which shows only while it's open. The calendar has a plain LEC

    def there() -> re.Match[str] | None:
        return re.search(rf'(text|content-desc)="[^"]*{last}"', dump())

    if not there():
        until(
            lambda: tap_like(menu, 'content-desc') or tap_like(menu), f'the button of {menu}'
        )  # it says more while there's something to say (Menu, 3 flashcards ready)
        until(there, menu)


def pick(name: str, menu: str = 'Menu') -> None:
    """Something in one of the two menus of the main screen."""
    unfold(menu)
    tap(name)


def tap_like(start: str, what: str = 'text') -> bool:
    """Tap what starts with this, where it was at the last look. Whether it was there."""

    def at() -> list[int] | None:
        its = [
            [int(v) for v in m]
            for m in re.findall(
                rf'{what}="{re.escape(start)}[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )
        ]
        return next(
            (i for i in its if i[2] > i[0] and i[3] > i[1]), None
        )  # one out of sight has no size

    m = rests(at)
    if m is not None:
        a, b, c, d = m
        tap_at((a + c) // 2, (b + d) // 2)
        settle(0.7)
    return m is not None


def tap_first(start: str) -> None:
    """Tap what starts with this, as soon as it's there."""
    read_out(lambda: tap_like(start), start)


def reach(name: str, x: float = 0.75) -> None:
    """Tap this after moving the page up until all of it shows.

    And is still there once the page has come to rest. x: where across the screen the finger moves
    it.
    """
    was: list[tuple[int, ...] | None] = [None]  # where it was before the page last moved up

    def shows() -> tuple[int, ...] | None:
        b = [
            [int(v) for v in m]
            for m in re.findall(
                rf'(?:text|content-desc)="{re.escape(name)}"[^>]*bounds="\[(\d+),(\d+)'
                r'\]\[(\d+),(\d+)\]"',
                dump(),
            )
        ]
        return next(
            (
                tuple(x)
                for x in b
                if x[3] - x[1] >= min(x[2] - x[0], tablet.h // 30) and x[3] < tablet.h
            ),
            None,
        )

    def all_of_it() -> bool | None:
        at = now = shows()
        if at is not None:
            settle(0.7)
            now = shows()
            if now == at and (
                at[3] < tablet.h * 0.95 or at == was[0]
            ):  # clear of the bottom edge, or the page has ended there
                return True
        past = at is not None and now is None  # it was still sliding, and went by: back a little
        was[0] = at
        sh(
            f'input swipe {int(tablet.w * x)} '
            f'{tablet.h // 2 if past else tablet.h * 3 // 4} {int(tablet.w * x)} '
            f'{tablet.h * 3 // 4 if past else tablet.h // 2} 400'
        )
        settle(0.7)
        return None

    if top() == 'DriveActivity':
        # the first time, the calendar's colors in Settings push what's under them down once
        # they're drawn
        with contextlib.suppress(AssertionError):
            until(lambda: 'Each color is used once' in screen(), 'the colors', 10)
    until(all_of_it, f'all of "{name}"', 40)
    tap(name)


def movie() -> bytes:
    """Return a vid of 40 seconds that is red for its first half, and blue after, with a tone.

    It's kept here, so that no tablet needs FFmpeg. It was made with ffmpeg -f lavfi -i
    color=red:size=640x360:rate=24:duration=20 -f lavfi -i
    color=blue:size=640x360:rate=24:duration=20 -f lavfi -i sine=duration=40 -filter_complex
    [0][1]concat[v] -map [v] -map 2 -c:v libx264 -pix_fmt yuv420p -g 24 -c:a aac
    """
    return (PANE / 'tests/helpers/movie.mkv').read_bytes()


def drag(x: float, y: int, to_x: float, to_y: int) -> None:
    """Drag a finger, and lift it just where it stopped.

    "input swipe" sends its places by the clock, so on a slow tablet the last one can be far from
    the end.
    """
    steps = (
        [(x + (to_x - x) * i // 6, y + (to_y - y) * i // 6) for i in range(1, 7)]
        + [(to_x + 1, to_y), (to_x, to_y)]
        # nearly still before it lifts, as a real one: Android guesses where a moving one goes next
        # (15 pixels too far), and keeps to its guess when the next place is the very same
    )
    sh(
        '; '.join(
            [
                f'input motionevent DOWN {x} {y}',
                *(f'input motionevent MOVE {a} {b}' for a, b in steps),
                f'input motionevent UP {to_x} {to_y}',
            ]
        )
    )
    settle(0.7)


def bounds(name: str) -> list[int] | None:
    """Return the rectangle of what has this name, or None."""
    m = re.search(
        rf'content-desc="{re.escape(name)}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
        dump(),
    )
    return [int(v) for v in m.groups()] if m else None


def stamps_on(page: pymupdf.Page) -> int:
    """Count the pencil strokes on a page."""
    written = str(sure(page.parent).xref_object(page.xref)).count('/Stamp')
    return written + sum(
        1 for a in page.annots() if a.type[1] == 'Stamp'
    )  # annots() leaves out one that is written into the page itself


PAINT = [
    (0.9, 0.1, 0.1),
    (0.1, 0.6, 0.1),
    (0.1, 0.1, 0.9),
    (0.9, 0.6, 0.1),
    (0.6, 0.1, 0.6),
    (0.1, 0.6, 0.6),
]


def rainbow(w: int = 1224, h: int = 720) -> bytes:
    """Return a book whose pages can be told apart.

    Upright ones have a black band along the top.
    """
    d = pymupdf.open()
    for c in PAINT:
        p = d.new_page(width=w, height=h)
        p.draw_rect((0, 0, w, h), fill=c, color=c)
        if h > w:
            p.draw_rect((0, 0, w, 40), fill=(0, 0, 0))
    return bytes(d.tobytes(no_new_id=True))


def fits_in(*names: str) -> list[str]:
    """Nothing on the screen goes past its sides, and what's on the same bar doesn't overlap.

    These are on it.
    """
    x = dump()
    got = [
        (html.unescape(d or t), *map(int, b))
        for t, d, *b in re.findall(
            r'<node[^>]* text="([^"]*)"[^>]* '
            r'content-desc="([^"]*)"[^>]*bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"',
            x,
        )
        if t or d
    ]
    bar = sorted((g for g in got if g[4] <= tablet.top + 3), key=lambda g: g[1])
    got = [g for g in got if any(g[1:])]  # nothing of it shows: it's further down
    assert all(a >= 0 and c <= tablet.w and c > a for _, a, _, c, _ in got), [
        g for g in got if g[1] < 0 or g[3] > tablet.w or g[3] <= g[1]
    ]
    assert all(p[3] <= q[1] + 1 for p, q in itertools.pairwise(bar)), bar
    missing = set(names) - {g[0] for g in got}
    assert not missing, (missing, [g[0] for g in got])
    return [g[0] for g in bar]


def today() -> dt.date:
    """Return the date on the tablet, which goes by its own clock."""
    return dt.date.fromisoformat(sh('date +%F').strip())


def clock(day: dt.date, at: str) -> None:
    """Set the tablet's clock, such as to '23:59:50'. It goes on from there."""
    sh(f'settings put global auto_time 0; date {day:%m%d}{at[:2]}{at[3:5]}{day:%Y}.{at[6:]}')


def right_clock() -> None:
    """Set the tablet's clock right again."""
    sh(f'date @{int(time.time())}; settings put global auto_time 1')


def one_day() -> None:
    """Have the test end on the day it begins: near midnight, set the tablet's clock to noon.

    The calendar goes on to the new day at midnight, so what a test put on today is on yesterday
    then. The next test sets the clock right again (fresh).
    """
    if sh('date +%H:%M').strip() >= '23:30':
        clock(today(), '12:00:00')


def dates_say(n: int) -> str:
    """Return the date in n days, as the app writes it."""
    d = today() + dt.timedelta(n)
    return f'{d:%A}, {d:%B} {d.day}'


def closes() -> None:
    """Go back from a book's search, but not from the book.

    Back closes the on-screen keyboard before the search, if that's there.
    """
    until(lambda: 'EditText' in dump(), 'the search')
    until(lambda: 'EditText' not in dump() or press('back'), 'the search closing')
    assert top() == 'ReadActivity', 'Back closes the search first'

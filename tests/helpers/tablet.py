"""Test the Android app on a virtual tablet, and at a phone's size.

A pen with pressure, tilt, and its button writes on a wksht made for the test, and the saved PDF is
checked.

    python tests/run.py functional android              build the app, start three virtual tablets,
        have each take the next test, and stop them
    python tests/run.py functional android pencil lasso    only these
    python tests/run.py functional android phone        only the ones at a phone's size, whose
        names start with phone_
    python tests/run.py local tablet --left             of every type, only those that haven't
        passed yet on this very app
    python tests/run.py local tablet --apk FILE         test this build instead
    python tests/run.py functional android lasso --device emulator-5554    on a virtual tablet
        that's running already, which is left running

In a copy for working on the code, how each test went is written down as soon as it has ended, with
the very app it ran on. Until the app's code changes, every run takes that same app, and once all
of them have passed on it, it's kept, with what passed (passed_tests.py). So after a failure that
was a test's own fault, only what's left has to run.

Run it after changing the app, and before keeping a newer version of any library it's built with
(updates.py). It takes about 15 minutes. --tablets 1 needs less memory (about 5 GB for each). It
never uses a real tablet, your wkshts, or your progress. Pictures of the screen go in the folder it
names, which is gone after a run that passed (temporary.py): only failed tries stay, and after a
run that failed also the logs and pictures. What it can't tell: how the pen feels, and whether a
resting hand is ignored.

A virtual tablet ends with its run, also when that is stopped from outside (goes_too.py), and a
run stops one that an older run left on the port it takes.

Needs the Android SDK in C:/Android with its emulator and a system image, and pymupdf and pillow.
The virtual tablet is kept in C:/Android/pane.avd.
"""

import argparse
import contextlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import traceback
from collections.abc import Callable, Iterable
from pathlib import Path
from types import FunctionType
from typing import IO, Any

if sys.platform == 'win32':
    import msvcrt
else:
    import fcntl

HERE = Path(__file__).resolve().parent
MEASURES = os.environ.get(
    'PANE_MEASURED', ''
)  # the folder for what runs (tests/helpers/covered.py)
PANE = HERE.parents[1]
TYPES = ('functional', 'integration', 'performance', 'end.to.end')  # the folders with its tests
sys.path[:0] = [
    *(str(PANE / f'tests/{kind}/android') for kind in TYPES),
    *(str(PANE / d) for d in ('tests/helpers', 'tools/common')),
]
import evidence  # noqa: E402 - found once the path above is set
import failures  # noqa: E402 - found once the path above is set
import passed_tests as tested  # noqa: E402 - found once the path above is set
import temporary  # noqa: E402 - found once the path above is set
from device import (  # noqa: E402 - found once the path above is set
    APP,
    FROZE,
    SDK,
    SPENT,
    Frozen,
    StoodStill,
    adb,
    memory,
    own,
    phone,
    read,
    sh,
    shot,
    size,
    started_at,
    still_drawing,
    still_the_same,
    tablet,
    until,
)
from drawn import (  # noqa: E402 - found once the path above is set
    cards_damaged_drawn,
    choice_drawn,
    choice_late,
    compare_late,
    damaged_pages_drawn,
    exam_drawn,
    map_drawn,
    phone_large,
    phone_notices,
)
from drive import (  # noqa: E402 - found once the path above is set
    costs,
    downloads,
    ends_at_requests,
    folder,
    lives,
    mobile,
    onedrive,
    replaces,
    returns,
    shares,
    syncs,
    troubles,
    unsaved,
    untouched,
    updates,
)
from evening import evening  # noqa: E402 - found once the path above is set
from goes_too import goes_too  # noqa: E402 - found once the path above is set
from inside import INSIDE  # noqa: E402 - found once the path above is set
from keyboard import keyboard_color_box, keyboard_let_go  # noqa: E402 - found once the path above is set
from kit import eyes, fresh, tap, whole  # noqa: E402 - found once the path above is set
from large import words_as_usual, words_whole  # noqa: E402 - found once the path above is set
from lists import (  # noqa: E402 - found once the path above is set
    front,
    hurried,
    marked,
    midnight,
    notes,
    notes_unsaved,
    pinches,
    popped,
    recolors,
    studies,
    theme,
    ticks_and_cards_unsaved,
    wakes,
)
from long import long  # noqa: E402 - found once the path above is set
from pens import (  # noqa: E402 - found once the path above is set
    around,
    button,
    dies,
    edge,
    ends_unsaved,
    eraser,
    flick,
    lasso,
    meanwhile,
    pencil,
    presses,
    pressure,
    room,
    rub,
    shading,
    starts,
    stays,
    stays_late,
    writes,
)
from phones import phone_book, phone_pen, phone_reads, phone_vid, phone_wksht  # noqa: E402 - found once the path above is set
from reader import beside, book, follows, follows_book, guides, opens, reads, sections  # noqa: E402 - found once the path above is set
from semester import semester  # noqa: E402 - found once the path above is set
from two_places import (  # noqa: E402 - found once the path above is set
    two_places_at_once,
    two_places_beside,
    two_places_cursor,
    two_places_takes_out,
    two_places_turns,
    two_places_waits,
    two_places_written,
)
from waits import (  # noqa: E402 - found once the path above is set
    waits_beside_newer,
    waits_note,
    waits_once,
    waits_rest,
)
from where import AWAY, DEV, EXE, sure  # noqa: E402 - found once the path above is set
from whole import spoken  # noqa: E402 - found once the path above is set
from wksht import (  # noqa: E402 - found once the path above is set
    answers,
    bar_taps,
    bars,
    captions,
    colors,
    done,
    drops,
    fits,
    goes,
    hides,
    mixes,
    outside,
    pages,
    plays,
    remembers,
    swatches,
    tries,
    vid,
)

args = argparse.Namespace()  # what was asked for, once main has read it

TESTS: list[FunctionType] = [
    writes,
    pressure,
    pencil,
    shading,
    presses,
    meanwhile,
    button,
    stays,
    stays_late,
    dies,
    ends_unsaved,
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
    swatches,
    goes,
    tries,
    plays,
    bar_taps,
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
    cards_damaged_drawn,
    damaged_pages_drawn,
    map_drawn,
    notes,
    midnight,
    notes_unsaved,
    ticks_and_cards_unsaved,
    waits_note,
    waits_beside_newer,
    waits_once,
    waits_rest,
    two_places_beside,
    two_places_at_once,
    two_places_written,
    two_places_turns,
    two_places_waits,
    two_places_takes_out,
    two_places_cursor,
    keyboard_let_go,
    keyboard_color_box,
    studies,
    marked,
    popped,
    hurried,
    onedrive,
    folder,
    troubles,
    syncs,
    ends_at_requests,
    lives,
    unsaved,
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
    choice_drawn,
    choice_late,
    compare_late,
    exam_drawn,
    phone_large,
    words_whole,
    words_as_usual,
    phone_notices,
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
            two_places_turns,
            studies,
            marked,
            onedrive,
            theme,
            front,
            recolors,
        ],
    ),
    # only what looks or works another way there: tests/helpers/covered.py says what a test reaches
    # that no other does
]


def rules() -> None:
    """How the app syncs, without a tablet: every rule, and three devices at once (sync.py).

    First, since it's quick. On GitHub's computers it runs once, beside the build.
    """
    if (
        not tested.RESULTS
        and subprocess.run(
            [sys.executable, '-X', 'utf8', str(HERE / 'sync.py'), '0', '40'], check=False
        ).returncode
    ):
        sys.exit('FAIL rules')
    print('PASS rules', flush=True)


# ---- the virtual tablet

GPU = os.environ.get(
    'PANE_GPU',
    'host',
    # the computer's own graphics card. Without one it's lavapipe (tests.yml):
    # swiftshader_indirect, the usual way to draw without a card, ends the virtual tablet itself on
    # a book, a vid, or the main screen's soft light (2026.12.25)
)


PORTS = range(5580, 5680, 2)  # a virtual tablet takes one of these, and the next one up for adb
HELD: dict[int, IO[bytes]] = {}  # the locked file of each port that this run has or had


def lock(f: IO[bytes]) -> bool:
    """Lock this file for this program without waiting, and say whether it has it now."""
    try:
        if sys.platform == 'win32':
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:  # another run has it
        return False
    return True


def is_free(port: int) -> bool:
    """Say whether nothing uses this port, and clear away the disk that an ended run left there."""
    with contextlib.suppress(OSError), socket.create_connection(('127.0.0.1', port), 1):
        return False  # a virtual tablet that outlived its run, or another program
    disk = SDK / f'pane.avd/pane.{port}.avd'
    gone = disk.with_suffix(f'.gone.{os.getpid()}')
    try:
        disk.rename(gone)  # Windows refuses while a program has a file open in it
    except FileNotFoundError:
        return True
    except OSError:
        return False
    shutil.rmtree(gone, ignore_errors=True)
    return True


def programs_on(port: int) -> dict[int, int]:
    """Return the processes of a virtual tablet on this port that a run started, by number.

    And which process started each, or 0 when that one is over. They're known by all of it: the
    emulator's own program in this SDK, and the disk and port that boot gives. Only on Windows,
    where a run is on a computer that stays.
    """
    if sys.platform != 'win32':
        return {}
    asks = (
        '$all = @{}; Get-CimInstance Win32_Process | ForEach-Object { $all[$_.ProcessId] = $_ }; '
        "$all.Values | Where-Object { $_.Name -match '^(emulator\\.exe|qemu-system-.*)$' }"
        ' | ForEach-Object { $by = $all[$_.ParentProcessId]; '
        # a number is used again: what began later than this one didn't start it. Without the
        # time of one of them nobody knows, so it counts as the one that did
        '$on = $by -and -not ($_.CreationDate -and $by.CreationDate -gt $_.CreationDate); '
        "'{0}|{1}|{2}|{3}' -f $_.ProcessId, $(if ($on) { $by.ProcessId } else { 0 }), "
        '$_.ExecutablePath, $_.CommandLine }'
    )
    said = subprocess.run(
        ['powershell', '-NoProfile', '-NonInteractive', '-Command', asks],
        capture_output=True,
        text=True,
        encoding='utf-8',
        errors='replace',
        check=False,
    ).stdout
    its: dict[int, int] = {}
    ours = os.path.normcase(SDK / 'emulator') + os.sep
    for line in said.splitlines():
        number, _, rest = line.partition('|')
        by, _, rest = rest.partition('|')
        program, _, started_as = rest.partition('|')
        is_it = f' -avd pane.{port} -port {port} ' in f'{started_as} '
        if is_it and os.path.normcase(program).startswith(ours):
            its[int(number)] = int(by)
    return its


def end_these(its: Iterable[int]) -> None:
    """End these processes, and not what they started.

    One emulator starts netsimd, which serves the tablets of every run on the computer.
    """
    for number in its:
        subprocess.run(['taskkill', '/F', '/PID', str(number)], capture_output=True, check=False)


def stop_left(port: int) -> bool:
    """Stop a virtual tablet whose run was stopped from outside, and say whether there was one.

    Only for who has the port's lock, and only when what started it is over. Code from before
    2026.12.31 takes a port without a lock, so the lock alone doesn't tell. goes_too ends a tablet
    with its run, so this is for one that an older copy of the code started.
    """
    its = programs_on(port)
    if any(by and by not in its for by in its.values()):
        return False
    end_these(its)
    if its:
        print(f'Stopped a virtual tablet on port {port} that its run had left behind', flush=True)
        end_by = time.time() + 15
        while programs_on(port) and time.time() < end_by:
            time.sleep(0.5)
    return bool(its)


def ends_with_run(its: int, port: int) -> None:
    """Have a virtual tablet end with this run, also when that is stopped from outside.

    It's two programs: the emulator, and the tablet itself, which that one starts a moment later.
    """
    if sys.platform != 'win32':
        return
    try:
        goes_too(its)
        end_by = time.time() + 20
        while not (more := [n for n in programs_on(port) if n != its]) and time.time() < end_by:
            time.sleep(0.2)
        for one_ in more:
            goes_too(one_)
        wrong = '' if more else 'the tablet itself did not start in 20 s'
    except OSError as e:
        wrong = str(e)
    if wrong:
        print(f'This virtual tablet goes on if its run is stopped from outside: {wrong}')


def take_port() -> int:
    """Return a port that's this run's alone, also when others start at the same moment.

    Its file is locked before anything of that port is touched, and the system lets go of it when
    this run ends, however it ends. Two runs that began on one port removed each other's disk
    (2026.12.30). A port this run had before isn't taken again: what froze there may still hold it.
    """
    locks = SDK / 'pane.ports'
    locks.mkdir(parents=True, exist_ok=True)
    for port in PORTS:
        if port in HELD:
            continue
        f = (locks / str(port)).open('ab')
        # one that still runs there can be a tablet that its run left behind
        if lock(f) and (is_free(port) or (stop_left(port) and is_free(port))):
            HELD[port] = f
            return port
        f.close()
    sys.exit(f'No port is free for a virtual tablet, of {PORTS[0]} to {PORTS[-1]}.')


def boot(port: int) -> subprocess.Popen[bytes]:
    """Start a virtual tablet at a port of this run's own (take_port).

    It can be used once `started` returns.
    """
    images = sorted(
        SDK.glob('system-images/android-*/google_apis/x86_64')
    )  # one that lets adb be root
    if not images:
        sys.exit(
            'The virtual tablet needs a system image: sdkmanager '
            '"system-images;android-36.1;google_apis;x86_64"'
        )
    home = SDK / 'pane.avd'
    # each its own disk: two that start on one at the same moment can end up with neither
    name = f'pane.{port}'
    d = home / f'{name}.avd'
    d.mkdir(parents=True)  # a new one each time, removed again at the end (about 4 GB)
    (home / f'{name}.ini').write_text(f'avd.ini.encoding=UTF-8\npath={d}\ntarget=android-36\n')
    (d / 'config.ini').write_text(f"""AvdId = {name}
PlayStore.enabled = false
abi.type = x86_64
hw.cpu.arch = x86_64
hw.cpu.ncore = {min(4, os.cpu_count() or 1)}
hw.ramSize = 4096
hw.lcd.width = {tablet.w}
hw.lcd.height = {tablet.h}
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
    tablet.device = f'emulator-{port}'
    its = subprocess.Popen(
        [
            str(SDK / f'emulator/emulator{EXE}'),
            '-avd',
            name,
            '-port',
            str(port),
            '-no-window',
            '-show-kernel',  # in its log too: the only place that says why the kernel broke down
            '-no-audio',
            '-no-boot-anim',
            '-no-snapshot',
            '-gpu',
            GPU,
        ],
        env=env,
        stdout=(tablet.out / f'emulator.{port}.log').open('w'),
        stderr=subprocess.STDOUT,
    )
    ends_with_run(its.pid, port)
    return its


def started(running: subprocess.Popen[bytes], port: int) -> None:
    """Wait until a virtual tablet that boot started can be used."""
    tablet.device = f'emulator-{port}'
    off: list[int] = []

    def up() -> bool:
        if running.poll() is not None:
            raise RuntimeError(
                f'a virtual tablet stopped by itself: {tablet.out / f"emulator.{port}.log"}'
            )
        if not off and quiet():
            off.append(1)
        return sh('getprop sys.boot_completed').strip() == '1'

    until(up, 'the virtual tablet starting', 300)


def end(running: subprocess.Popen[bytes], port: int) -> None:
    """Stop a virtual tablet that boot started, and remove its disk."""
    tablet.device = f'emulator-{port}'
    try:
        adb('emu', 'kill', check=False)
        running.wait(60)
    except (Frozen, subprocess.TimeoutExpired):
        # the tablet itself too, which the emulator started: the next run needs its place
        if EXE:
            end_these({running.pid: 0, **programs_on(port)})
        else:
            subprocess.run(
                ['pkill', '-9', '-P', str(running.pid)], capture_output=True, check=False
            )
        with contextlib.suppress(subprocess.TimeoutExpired):
            running.wait(30)
    end_by = time.time() + 15
    while programs_on(port) and time.time() < end_by:  # the tablet itself takes longer than that
        time.sleep(0.5)
    home = SDK / 'pane.avd'
    shutil.rmtree(home / f'pane.{port}.avd', ignore_errors=True)
    (home / f'pane.{port}.ini').unlink(missing_ok=True)
    with contextlib.suppress(OSError):  # another one's disk is still there
        home.rmdir()


TIMES = AWAY / 'tests/tablet.times.json'  # how long each test took the last time


def share(
    todo: list[FunctionType],
    n: int,
    ready: Callable[..., Any],
    tell: Callable[..., Any],
    again: bool = True,
) -> int:
    """Start n virtual tablets.

    Whichever is free takes the next test, the longest ones first, so all of them end at about the
    same time. How many failed. ready: gives the app to test, once it's built. tell: hears how each
    test went, as soon as it has ended.

    A virtual tablet sometimes freezes after a quarter of an hour (2026.12.24: four times, each in
    another test, and all of those passed in other runs). Why isn't known. That says nothing about
    the app, so what it hadn't finished runs on a new one, once. Freezing there too is a failure.
    One that starts again by itself (Restarted) or stops drawing (StoodStill) is the same, and what
    it ran then is kept too.
    """
    took = json.loads(TIMES.read_text()) if TIMES.exists() else {}
    todo = sorted(todo, key=lambda t: -took.get(t.__name__, 60))
    n = min(n, len(todo))
    line = tablet.out / f'line.{1 if again else 2}'  # which tests are taken, and how they went
    line.mkdir()
    failed = evidence.base()  # one for all of them, also for a new tablet after one that froze
    ports = [take_port() for _ in range(n)]
    tablets, runs, codes = [], [], []
    try:
        tablets.extend(map(boot, ports))
        apk = ready()
        for port, t in zip(ports, tablets, strict=True):
            started(t, port)
            runs.append(
                subprocess.Popen(
                    [
                        sys.executable,
                        '-X',
                        'utf8',
                        __file__,
                        '--device',
                        tablet.device,
                        '--apk',
                        str(apk),
                        '--each',
                        *(['--slow'] if args.slow else []),
                        *(t.__name__ for t in todo),
                    ],
                    env={
                        **os.environ,
                        'PANE_LINE': str(line),
                        'PANE_RUN': str(tablet.out / f'tablet.{port}'),
                        'PANE_EYES': str(eyes()),
                        'PANE_FAILED': str(failed),
                        'PANE_CONSOLE': str(tablet.out / f'emulator.{port}.log'),
                    },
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
        for port, t in zip(ports, tablets, strict=False):  # one may not have begun
            end(t, port)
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
            'On a new virtual tablet, from one that froze, stopped drawing, or started again: '
            f'{", ".join(t.__name__ for t in left)}',
            flush=True,
        )
        os.environ['PANE_FAILED'] = str(failed)
        return bad + share(left, n, lambda: apk, tell, False)
    for t in left:
        print(f'FAIL {t.__name__}: it never ended', flush=True)
    if its := failures.listed(failed):
        print(f'Kept of each failed try, in {failed}:')
        for x in its:
            print(f'  {x["folder"]}, {failures.after(x)}: {failures.first_line(x["why"])}')
    return bad + len(left)


# Google's own apps and services that a new virtual tablet is busy with for minutes, and no test
# uses. gms, its services, is the busiest by far
BUSY = (
    'gms deskclock apps.messaging tts googlequicksearchbox gm calendar apps.photos '
    'youtube apps.youtube.music apps.maps apps.wellbeing apps.safetyhub '
    'projection.gearhead'
)


def quiet() -> bool:
    """Switch those off, and notices that come down over a test.

    Whether Android has come far enough to do it: the sooner, the less they've begun.
    """
    return 'gms new state' in sh(
        '; '.join(f'pm disable-user --user 0 com.google.android.{p}' for p in BUSY.split())
        + '; settings put global heads_up_notifications_enabled 0'
    )


def rested() -> None:
    """Wait until a tablet that has just started is done with itself.

    Of 14 tests that failed once and then passed (2026.12.26), 8 were the first one on their
    tablet.
    """
    quiet()
    start, calm = time.time(), 0

    def idle() -> tuple[int, int]:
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
        f'The virtual tablet {"came to rest" if calm == 3 else "was still busy"} after '
        f'{time.time() - start:.0f} s',
        flush=True,
    )


def mine(k: int) -> bool:
    """Take a test, unless another tablet has it."""
    line = os.environ.get('PANE_LINE')
    if line is not None:
        try:
            (Path(line) / f'{k}.taken').touch(exist_ok=False)
        except FileExistsError:
            return False
    return True


def main() -> None:
    """Do what the command line asks for."""
    a = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    a.add_argument('names', nargs='*')
    a.add_argument(
        '--each', action='store_true', help=argparse.SUPPRESS
    )  # the names just as given, twice if they're there twice
    a.add_argument('--device')
    a.add_argument('--apk')
    a.add_argument(
        '--left',
        action='store_true',
        help="only the tests that haven't passed yet on this very app (passed_tests.py)",
    )
    a.add_argument('--tablets', type=int, default=3)
    a.add_argument(
        '--slow', action='store_true', help='on a tablet that is busy with other things'
    )
    a.add_argument(
        '--times', type=int, default=1, help='to catch one that fails only now and then'
    )
    a.parse_args(namespace=args)
    tablet.device = args.device or ''
    tablet.apk = Path(args.apk) if args.apk else None
    # another build of the same code, which never goes out. No other one has these
    has_tests = tablet.apk is not None and tested.builder().has_tests(tablet.apk)
    kind = 'inside' if has_tests else 'tablet'
    if has_tests:
        TESTS.extend(INSIDE)
    todo = [t for t in TESTS if not args.names or t.__name__ in args.names] * args.times
    if args.each:
        todo = [t for n in args.names for t in TESTS if t.__name__ == n]
    unknown = set(args.names) - {t.__name__ for t in TESTS}
    if unknown:
        sys.exit(
            f'no such test: {", ".join(sorted(unknown))}. There are: '
            f'{", ".join(t.__name__ for t in TESTS)}'
        )
    if tablet.device and not tablet.device.startswith('emulator-'):
        sys.exit('only a virtual tablet: these tests remove files')
    if 'PANE_RUN' in os.environ:  # for one tablet of a run, which clears it
        tablet.out = Path(os.environ['PANE_RUN'])
        tablet.out.mkdir()
        each(todo)
        return
    with temporary.of_a_run('tablet') as tablet.out:
        print(f'Pictures, until the run is over: {tablet.out}', flush=True)
        go(todo, kind, has_tests)


def go(todo: list[FunctionType], kind: str, has_tests: bool) -> None:
    """Run these tests, on virtual tablets of its own or on the one that's there."""
    if args.left:
        known = has_tests or tested.kept() is not None
        want = set(tested.left(kind)) if known else {t.__name__ for t in TESTS}
        todo = [t for t in todo if t.__name__ in want]
        if not todo:
            sys.exit(print(tested.say(kind)))
        print(f'Left: {", ".join(t.__name__ for t in todo)}', flush=True)
    if not tablet.device:
        rules()
        code = tested.code(kind)
        # the hash of the app's file, once it's sure that these tests count for a release
        counts: list[str | None] = []
        same = tested.kept() if DEV and not tablet.apk else None
        if same is not None:
            print(f'The app they ran on before: {same}', flush=True)
        build = (
            None
            if tablet.apk is not None or same is not None
            else subprocess.Popen(
                [
                    sys.executable,
                    '-X',
                    'utf8',
                    str(PANE / 'tools/build/build_app.py'),
                    '--out',
                    str(tablet.out),
                ],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
            )
        )

        def ready() -> Path:  # it's built while the virtual tablets start
            if build:
                says = build.communicate()[0]
                if build.returncode:
                    sys.exit(says[-3000:])
            app = tablet.apk or same or tablet.out / 'study.pane.apk'
            until(
                lambda: app.exists() or app.with_name('none').exists(), 'the app being built', 200
            )  # on GitHub another computer builds it meanwhile
            if not app.exists():
                sys.exit("There's no app to test: it couldn't be built.")
            if MEASURES:
                # each test has to run without being measured too, so this counts for nothing
                return app
            if (DEV or tested.RESULTS) and not tested.builder().check(app):
                to = tested.APK
                if has_tests:  # only the tests inside it count: the others are for the real one
                    counts.append(None)
                    return app
                if DEV and (not to.exists() or tested.sha(to) != tested.sha(app)):
                    to.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(app, to)
                counts.append(tested.builder().contents(app))
            elif DEV or tested.RESULTS:
                print(
                    "The app isn't built from the code that's here, so this run does not "
                    'count for a release.',
                    flush=True,
                )
            return app

        def tell(name: str, ok: bool, took: int) -> None:
            if counts and not tested.tell(kind, code, {name: ok}, counts[0], {name: took}):
                print(
                    'The code changed while the tests ran, so this run no longer counts for '
                    'a release.',
                    flush=True,
                )
                counts.clear()

        bad = share(todo, max(1, args.tablets), ready, tell)
        print('all of them passed' if not bad else 'some failed')
        if counts and DEV:
            print(tested.say(kind))
        sys.exit(1 if bad else 0)
    each(todo)


def uncovered() -> None:
    """Close Android's box about another program that froze, such as the home screen.

    It covers the app, and every test after it would fail (2026.12.25: all eight on one tablet). It
    goes away with its program. One about the app itself stays.
    """
    for p in set(
        re.findall(r'Application Not Responding: ([\w.]+)', sh('dumpsys window windows'))
    ) - {APP}:
        if p == 'com.android.systemui':  # Android's bars: they can't be closed
            print(f'  {p} froze, so its box was closed', flush=True)
            tap('Wait')
        else:
            print(f'  {p} froze, so it was closed', flush=True)
            sh(f'am force-stop {p}; am kill {p}')


def lost(name: str, e: Frozen, before: dict[Path, int]) -> None:
    """Keep what's known of a test whose virtual tablet froze, stopped drawing, or started again.

    A new tablet runs it again, so that comes first.
    """
    failures.ran_again(evidence.base(), name, ok=False)
    last = '\n'.join([c for c in memory.commands if not c.startswith('$ getprop')][-3:])
    why = f'The virtual tablet {e.what} while {name} ran: {e}'
    said = f'{why}\n{traceback.format_exc()}\nAsked of it last:\n{last}'
    with contextlib.suppress(Frozen):  # one that stopped drawing may stop answering, too
        evidence.keep(name, said, before, answers=isinstance(e, StoodStill))
    print(f'LOST {name}: {why}', flush=True)


def one(t: FunctionType, name: int | str) -> bool:
    """Run one test, and say how it went. name: what it's written down as."""
    start, wrong, trace = time.time(), '', ''
    SPENT.clear()
    memory.forget()
    before = evidence.written()  # the pictures that are there now are of other tries
    try:
        for again in range(3, -1, -1):
            uncovered()
            if (tablet.w, tablet.h) != (1920, 1200) or shot().size != (tablet.w, tablet.h):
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
                    f'  {t.__name__} starts over: the virtual tablet was too busy to take '
                    'in all the pen did',
                    flush=True,
                )
        still_the_same(tablet.since)
    except Frozen as e:  # a new tablet runs it again, so what's known is kept first
        lost(t.__name__, e, before)
        raise
    except Exception as e:  # noqa: BLE001 - a test can go wrong in any way, and the next one runs all the same
        wrong, trace = f'{type(e).__name__}: {e}', traceback.format_exc()
        try:
            still_the_same(tablet.since)
            still_drawing()
        except Frozen as gone:
            lost(t.__name__, gone, before)
            raise
    log = sh('logcat -d -s AndroidRuntime:E pane:W')
    if 'the ink was still being drawn' in log and not wrong:
        wrong = "the ink library's drawing thread didn't stop in time (Guard)"
    crash = ('FATAL EXCEPTION: ' in log and f'Process: {APP}' in log) or re.search(
        r'am_crash.*\b' + re.escape(APP), sh('logcat -b events -d -s am_crash:I')
    )  # the second: also one in native code, as in a library that draws
    # one of the tests inside the app gives the guard that fault on purpose
    given = t.__name__ == 'inside_unlikely'
    if not wrong and not given and 'picture had no size' in log:
        wrong = 'a page was gone to before its view had a size (Guard)'
    if not wrong and 'the screen waits for the disk' in log:
        wrong = 'the main thread waited for the disk (Store.settle)'
    ok = not (wrong or crash)
    if ok and MEASURES:
        try:
            collected(name)
        except Exception as e:  # noqa: BLE001 - what can't be measured has failed, as any other
            wrong, trace = f'{type(e).__name__}: {e}', traceback.format_exc()
            ok = False
    slow = ''
    failures.ran_again(evidence.base(), t.__name__, ok)
    if not ok:
        asked = time.time()
        sh(':')
        slow = (
            f' [the tablet took {time.time() - asked:.1f} s to answer, and usually '
            '0.1]'
        )  # how busy this computer was
        why = '\n'.join(
            x for x in (wrong, 'THE APP CRASHED' if crash else '', slow.strip(), trace) if x
        )
        kept = evidence.keep(t.__name__, why, before)
        print(f'  kept of it: {kept}', flush=True)
        if MEASURES:
            with contextlib.suppress(Exception):  # it's already failed, and that's kept
                collected(name)
    spent = ', '.join(
        f'{n} {s:.0f}' for n, s in sorted(SPENT.items(), key=lambda x: -x[1]) if s >= 1
    )
    print(
        f'{"PASS" if ok else "FAIL"} {t.__name__} ({time.time() - start:.0f} s: {spent})'
        f'{": " + str(wrong)[:600] if wrong else ""}{" THE APP CRASHED" if crash else ""}{slow}',
        flush=True,
    )
    if 'PANE_LINE' in os.environ:
        f = Path(os.environ['PANE_LINE']) / f'{name}.part'
        f.write_text(json.dumps({'ok': ok, 'took': round(time.time() - start)}))
        f.replace(f.with_suffix('.json'))  # whole at once: it's read right away
    return ok


MEASURED = f'/data/data/{APP}/files/measured'  # where the app that's made for measuring writes


def measures() -> subprocess.Popen[bytes]:
    """Have the app wait at each start until its pages are measured, and start what does that."""
    to = Path(MEASURES)
    sh(f'mkdir -p {MEASURED}; touch {MEASURED}/wait')
    own(f'/data/data/{APP}/files')
    return subprocess.Popen(
        [
            'node',
            str(HERE / 'measure.pages.ts'),
            str(SDK / f'platform-tools/adb{EXE}'),
            tablet.device,
            APP,
            str(to / 'javascript'),
        ],
        stdin=subprocess.PIPE,  # closed when this ends, also when it's stopped: then that ends too
        stderr=(to / f'pages.{tablet.device}.log').open('w'),
    )


def collected(name: int | str) -> None:
    """Get what the app wrote down while a test ran.

    It's written twice a second, so the last bit has to be waited for.
    """
    time.sleep(1)
    to = Path(MEASURES) / 'kotlin'
    for f in sh(f'cd {MEASURED} && ls *.exec').split():
        (to / f'{name}.{tablet.device}.{f}').write_bytes(read(f'{MEASURED}/{f}'))
    sh(f'am force-stop {APP}; cd {MEASURED} && rm -f *.exec *.part here.*')


def prepare() -> None:
    """Get a virtual tablet that has just started ready for a test."""
    until(
        lambda: adb('root', check=False) and time.sleep(2) is None and sh('id -u').strip() == '0',
        'the virtual tablet letting the tests in',
        60,
    )
    tablet.since = until(started_at, 'the virtual tablet saying when it started')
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
        # before anything else is asked of it: while it's still starting is when its own programs
        # freeze
    )
    adb('push', eyes(), '/data/local/tmp/eyes.jar')
    sh(
        'settings put secure long_press_timeout 5000'
        # a tap on a slow tablet can last over half a second, which is a long press otherwise: it
        # selects a button's word and doesn't press it
    )
    sh(
        'settings put system screen_off_timeout 1800000; settings put global '
        'stay_on_while_plugged_in 7; wm dismiss-keyguard'
    )
    # Android slides in each screen that a test starts, for half a second, from 144 pixels too far
    # left. A tap meanwhile lands beside what it's for, since Android already gives the place where
    # the screen will be. What an app moves itself still moves (animator_duration_scale)
    sh(
        'settings put global window_animation_scale 0; '
        'settings put global transition_animation_scale 0'
    )
    rested()


def each(todo: list[FunctionType]) -> None:
    """Run these on the virtual tablet that's there (--device): the ones no other tablet has taken.

    One that fails runs once more at the end. If it passes then, that counts, and it's named
    (passed_tests.py): it can be a fault that shows only now and then.
    """
    prepare()
    adb('uninstall', APP, check=False)
    adb('install', '-r', sure(tablet.apk))
    busy = (
        subprocess.Popen(
            [
                str(SDK / f'platform-tools/adb{EXE}'),
                '-s',
                tablet.device,
                'shell',
                'for i in 1 2 3 4 5 6; do while :; do :; done & done; wait # makes.it.slow',
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if args.slow
        else None
    )
    pages = measures() if MEASURES else None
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
    if tablet.eyes:
        tablet.eyes.kill()
    print('all passed' if not bad else f'{bad} failed')
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    try:
        main()
    except Frozen as e:
        print(f'STOPPED: the virtual tablet {e.what}. {e}.', flush=True)
        sys.exit(FROZE)

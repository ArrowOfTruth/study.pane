"""Keep all there is to know about a test that just failed on the virtual tablet.

In the folder of that try (failures.py): why, what the test had read (the files' bytes, what
Android read out, the last picture it took, and every command with its answer), the pictures it
saved, the screen and what's on it now, the app's log and Android's, and the app's own files.
When Android ended the app because it didn't respond, also where each of its threads was then.
All of it is the virtual tablet's, with made-up courses. Part of tablet.py.
"""

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import TYPE_CHECKING

import failures
from device import APP, adb, memory, sh, shot, tablet
from kit import ask_page, look_now

if TYPE_CHECKING:
    from collections.abc import Callable

MOST = 30_000_000  # more of the app's files than this isn't kept: the made-up ones are far less
SAVED = 'files/onedrive* files/kept files/unsaved shared_prefs'  # where the app keeps things
STUCK = '/data/anr'  # where Android writes down what an app did that didn't respond


def base() -> Path:
    """Return the folder for all failed tries of this run."""
    return Path(os.environ.get('PANE_FAILED') or tablet.out / 'failed')


def written() -> dict[Path, int]:
    """Return the files in the run's folder, with when each was last written."""
    return {f: f.stat().st_mtime_ns for f in tablet.out.glob('*') if f.is_file()}


def page_state() -> str:
    """Return the page's own state.

    Its size, its text, and what Chrome would have a screen reader say of it. It tells a page that
    isn't read out whole from one that didn't draw.
    """
    state = (
        '({size: [innerWidth, innerHeight], seen: document.visibilityState, '
        'body: document.body.className, shape: document.body.dataset.shape, '
        'text: document.body.innerText})'
    )
    try:
        return json.dumps(
            ask_page(
                ['Runtime.evaluate', {'expression': state, 'returnByValue': True}],
                ['Accessibility.getFullAXTree'],
            ),
            indent=1,
        )
    except (RuntimeError, ValueError, subprocess.TimeoutExpired) as e:  # it may have no page now
        return json.dumps(f'nothing: {e}')


def saved_files() -> bytes:
    """Return the app's own files, packed."""
    packed = adb(
        'exec-out',
        f'cd /data/data/{APP} && tar -czf - --exclude=link --exclude=keys {SAVED} 2>/dev/null',
        check=False,
    )
    if len(packed) > MOST:
        raise ValueError(f'too large to keep: {len(packed)} bytes')
    return packed


def android_log() -> str:
    """Return what Android itself says: whether it closed the app, and why."""
    return sh(
        'logcat -b all -d -v time | grep -vE '
        "'SettingsToPropertiesMapper|gs.intelligence|PrefCtrlListHelper|"
        "CredManRegistration' | tail -n 20000"
    )


def not_responding(events: str) -> str:
    """Return Android's own line about the app when it didn't respond, or ''.

    events: its log of am_anr. On a virtual tablet the app is ended right then: there's no question
    whether to wait (hide_error_dialogs).
    """
    return next((x.strip() for x in events.splitlines() if f',{APP},' in x), '')


def threads_then() -> str:
    """Return where each thread was when the app didn't respond, as Android wrote it down, or ''.

    fresh() empties the folder, so all of it is this try's.
    """
    return sh(f'cat {STUCK}/anr_* 2>/dev/null | head -c {MOST}')


def keep(test: str, why: str, before: dict[Path, int], answers: bool = True) -> Path:
    """Keep everything about the try that just failed, and return its folder.

    before: written() as the try began. answers: False when the virtual tablet can't be asked
    anything anymore.
    """
    # what the test had read, as it was before anything more is asked
    commands, files = list(memory.commands), list(memory.files)
    readouts, screen = list(memory.readouts), memory.screen
    d = failures.new_try(base(), test, 'tablet', why)
    (d / 'commands.txt').write_text('\n'.join(commands), encoding='utf-8')
    (d / 'read.out.before.txt').write_text('\n\n'.join(readouts), encoding='utf-8')
    for i, (path, data) in enumerate(files, 1):
        (d / 'read').mkdir(exist_ok=True)
        (d / 'read' / f'{i}.{Path(path).name}').write_bytes(data)
    if screen is not None:
        screen.save(d / 'screen.the.test.saw.last.png')
    for f, when in written().items():
        is_one = f.suffix in ('.png', '.txt', '.json', '.log') and f.name != 'push.tmp'
        if is_one and not f.name.startswith('emulator') and before.get(f) != when:
            shutil.copyfile(f, d / f.name)
    if not answers:
        return d
    asks: list[tuple[str, Callable[[], object]]] = [
        ('screen.png', lambda: shot().save(d / 'screen.png')),
        ('read.out.txt', look_now),
        ('read.out.all.txt', lambda: look_now('all')),
        ('page.json', page_state),
        ('app.log', lambda: sh('logcat -d -s AndroidRuntime:E pane:W')),
        ('android.log', android_log),
        ('not.responding.txt', threads_then),
        ('saved.files.tar.gz', saved_files),
    ]
    for name, ask in asks:
        try:
            got = ask()
            if isinstance(got, str) and (got or name != 'not.responding.txt'):
                (d / name).write_text(got, encoding='utf-8')
            elif isinstance(got, bytes):
                (d / name).write_bytes(got)
        except Exception as e:  # noqa: BLE001 - whatever can't be had, the rest is still kept
            (d / f'{name}.missing.txt').write_text(f'{type(e).__name__}: {e}', encoding='utf-8')
    return d

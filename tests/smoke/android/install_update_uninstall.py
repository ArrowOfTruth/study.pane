"""Does the Android app install and open at all? Quick, and before the slow ones.

    python tests/run.py smoke android               build the app, and try it on a virtual tablet
    python tests/run.py smoke android --apk FILE    try this build instead, signed or not

One virtual tablet, and three things, in this order:

- a new install opens on its first screen
- the last released version has a stroke in it, is updated to this one, and still has it
- it's uninstalled, and nothing of it is left

A fault that ends the app anywhere on the way fails it, with what Android says of it.

An update is only taken when both are signed with the same key, and the real one is never used
here. So the last released version is built once more, from the code its tag marks, and both get a
key made for this. It takes a minute or two, so it's kept until the next release.
The virtual tablet has no network: the app would get the real newest version from GitHub.
"""

import argparse
import io
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tools/build'))
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'tests/helpers'))
import build_app
import standards
import tablet as virtual
import temporary
from device import APP, ROOT, WKSHT, Frozen, adb, sh, shot, tablet, until
from kit import AT, LINE, chapter, fresh, ink, leave, look, opened, pen, screen, stamps
from repo import PANE, git
from where import AWAY, utf8

HERE = AWAY / 'smoke'  # the last released version, and the key
FIRST = 'Everything comes from your OneDrive. Sign in to begin.'
MINUTE = 60


def build(*options: str, code: Path = PANE, to: Path) -> Path:
    """Build an app from this code, not signed.

    A folder of its own stands in for yours, where older code looks for your courses.
    """
    script = next(
        f
        # until 2026.12.27 it was in the second place
        for f in (code / 'tools/build/build_app.py', code / 'android/build_app.py')
        if f.is_file()
    )
    env = dict(os.environ)
    if code != PANE:
        env |= dict.fromkeys(('HOME', 'USERPROFILE', 'STUDY_PANE_OWN'), str(code))
    ended = subprocess.run(
        [sys.executable, '-X', 'utf8', script, '--unsigned', '--out', to, *options],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding='utf-8',
        check=False,
    )
    if ended.returncode:
        raise RuntimeError(f'{script} could not build the app:\n{ended.stdout[-3000:]}')
    return to / 'unsigned.apk'


def lend(code: Path) -> None:
    """Give this code what the pane here is built with, when it's the same, so it isn't got again.

    Only when all of it is here: standards.py writes its mark once npm is done. Without it, or
    with another package-lock.json, the build gets it by itself.
    """
    mine, lock = PANE / 'node_modules', code / 'package-lock.json'
    same = lock.is_file() and lock.read_bytes() == (PANE / lock.name).read_bytes()
    if same and not standards.stale(mine, PANE / lock.name):
        shutil.copytree(mine, code / mine.name)


def released() -> Path:
    """Return the last released version, not signed. It's built when it isn't here yet."""
    tag = git('describe', '--tags', '--abbrev=0', '--match', 'v2*', check=False)
    if not tag:
        raise RuntimeError('No released version is in this copy of the code: git fetch --tags')
    kept = HERE / f'{tag}.apk'
    if not kept.exists():
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as its_own:
            code = Path(its_own) / 'pane'
            packed = subprocess.run(
                ['git', 'archive', tag], cwd=PANE, stdout=subprocess.PIPE, check=True
            ).stdout
            with tarfile.open(fileobj=io.BytesIO(packed)) as its:
                its.extractall(code, filter='data')
            lend(code)
            # every other version is newer than this
            made = build('--version', '1', code=code, to=Path(its_own) / 'out')
            HERE.mkdir(parents=True, exist_ok=True)
            for old in HERE.glob('v*.apk'):
                old.unlink()
            shutil.move(made, kept)
    print(f'The last released version: {tag}', flush=True)
    return kept


def fault() -> str:
    """Return what Android's log says of a fault that ended the app, or ''."""
    log = sh('logcat -b main,crash -d -v raw -s AndroidRuntime:E DEBUG:F')
    ended = sh('logcat -b events -d -v raw -s am_crash:I am_anr:I')
    its = next((x for x in log.split('FATAL EXCEPTION: ')[1:] if f'Process: {APP}' in x), '')
    lines = [x for x in ended.splitlines() if APP in x]
    return '\n'.join([*lines, *its.splitlines()[:25]])


def whole(what: str) -> None:
    """Fail if the app ended with a fault up to now."""
    if said := fault():
        raise AssertionError(f'the app ended with a fault: {what}\n{said}')


def installs(app: Path) -> None:
    """Install it where it never was, and open it."""
    adb('install', app)
    sh(f'am start -W -n {APP}/.MainActivity')

    def there() -> bool:
        virtual.uncovered()
        return bool(fault()) or FIRST in screen()

    until(there, f'"{FIRST}" on the first screen', MINUTE)
    whole('opening it for the first time')
    shot('smoke.installed')


def updates(old: Path, app: Path) -> None:
    """Update the released version to it: a stroke that was written before is still there."""
    adb('uninstall', APP)
    adb('install', old)
    fresh()
    opened()
    pen(('p=0.5', *LINE))
    before = leave()
    whole('writing in the released version')
    assert stamps(before) == 1 and ink(look(before[0]), AT) > 200, 'nothing was written in it'
    was = sh(f'sha256sum {ROOT}/{WKSHT}')

    adb('install', '-r', app)
    now = re.search(r'versionCode=(\d+)', sh(f'dumpsys package {APP}'))
    assert now is not None and now[1] != '1', 'the released version is still there'
    chapter()
    assert sh(f'sha256sum {ROOT}/{WKSHT}') == was, 'the update changed the wksht'
    opened()
    pen(('p=0.5', (300, 600), (700, 600)))
    after = leave()
    whole('writing after the update')
    page = look(after[0])
    assert stamps(after) == 2 and ink(page, AT) > 200, 'the stroke from before the update is gone'
    assert len(after) == len(before), 'the wksht lost a page'
    shot('smoke.updated')


def uninstalls() -> None:
    """Take it off again."""
    adb('uninstall', APP)
    assert not sh(f'pm path {APP}').strip(), "it's still installed"
    assert not sh(f'ls -d /data/data/{APP} 2>/dev/null').strip(), 'its files are still there'


def tried(name: str, test: Callable[[], None]) -> bool:
    """Run one of the three, and say how it went."""
    start = time.time()
    sh('logcat -b all -c')
    virtual.uncovered()
    wrong = ''
    try:
        test()
        whole('at the end')
    except Exception as e:  # noqa: BLE001 - it can go wrong in any way, and that has to be said
        said = fault()
        wrong = f': {type(e).__name__}: {e}{"" if said in str(e) else chr(10) + said}'
        shot('smoke.failed')
        (tablet.out / 'smoke.failed.log').write_text(
            sh('logcat -b all -d -v time | tail -n 20000'), encoding='utf-8'
        )
    print(f'{"FAIL" if wrong else "PASS"} {name} ({time.time() - start:.0f} s){wrong}', flush=True)
    return not wrong


def main() -> None:
    """Do all of it, and end with how it went."""
    a = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    a.add_argument('--apk', type=Path)
    said = a.parse_args().apk
    given = said if isinstance(said, Path) else None
    with temporary.of_a_run('tablet') as tablet.out:
        print(f'Pictures, until the run is over: {tablet.out}', flush=True)
        sys.exit(go(given))


def go(given: Path | None) -> int:
    """Try all three on a virtual tablet. Return how it ended."""
    start = time.time()
    with ThreadPoolExecutor(1) as beside:  # while the virtual tablet starts
        apps = beside.submit(lambda: (released(), given or build(to=tablet.out / 'built')))
        port = virtual.take_port()
        running = virtual.boot(port)
        try:
            old, app = (tablet.out / n for n in ('released.apk', 'this.apk'))
            for plain, signed in zip(apps.result(), (old, app), strict=True):
                build_app.sign(plain, signed, HERE / 'keys')
            virtual.started(running, port)
            virtual.prepare()
            sh('cmd connectivity airplane-mode enable')
            print(f'Ready after {time.time() - start:.0f} s', flush=True)
            went = (
                tried('a new install opens', lambda: installs(app))
                and tried('an update keeps what was written', lambda: updates(old, app))
                and tried('it is uninstalled', uninstalls)
            )
        except Frozen as e:
            print(f'STOPPED: the virtual tablet {e.what}. {e}.', flush=True)
            return virtual.FROZE
        finally:
            virtual.end(running, port)
    print(f'{"All is well" if went else "FAILED"} after {time.time() - start:.0f} s', flush=True)
    return 0 if went else 1


if __name__ == '__main__':
    utf8()
    main()

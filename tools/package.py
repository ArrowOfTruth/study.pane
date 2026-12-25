"""The packages anyone can get from GitHub: the pane for Windows as a zip, and the Android app. Only the latest ones of main are kept; every version's code stays marked with a tag.

    python tools/package.py windows <folder>          study.pane.windows.zip: the pane, with Electron in it (get_program.py first)
    python tools/package.py release <folder>          on GitHub: that zip, the signed app, and version.json, which the app looks at, as the newest release. Only when something
                                                      in them changed since the last one
    python tools/package.py test

The workflow (.github/workflows/tests.yml) does this after a push to main that passed every test.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import tested
from repo import LIVE, PANE, REPO

NAMES = ('study.pane.windows.zip', 'study.pane.apk', 'version.json')
LEFT_OUT = {'tests', 'android', '__pycache__'}  # what the pane doesn't need to run
NOTES = '''Study Pane for Windows, and its Android app.

- **Windows:** unpack `study.pane.windows.zip` into a folder of its own, and start `program/study.pane.exe`. It asks where your courses are. Windows may warn that it doesn't know who made it.
- **Android** (11 or newer): open `study.pane.apk` on the tablet or phone. Later versions are offered inside the app.
'''


def made():
    """What the packages are made of, as hashes: a new release only comes when one of them changed."""
    return {'pane': tested.pane(without=('tests', 'android')), 'app': tested.builder().fingerprint()}


def windows(to, program=None):
    """The zip: the program, the pane's code, and other people's licenses."""
    program = program or LIVE / 'program'
    if not (program / 'study.pane.exe').exists():
        sys.exit(f'{program} has no program in it: source/get_program.py gets it.')
    to.mkdir(parents=True, exist_ok=True)
    source = [f for f in sorted((PANE / 'source').rglob('*')) if f.is_file() and not LEFT_OUT & set(f.relative_to(PANE / 'source').parts)]
    with zipfile.ZipFile(to / NAMES[0], 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(program.rglob('*')):
            if f.is_file():
                z.write(f, f"study.pane/program/{f.relative_to(program).as_posix()}")
        for f in [*source, *sorted((PANE / 'notices').glob('*')), PANE / 'readme.md']:
            z.write(f, f'study.pane/{f.relative_to(PANE).as_posix()}')
    print(f'{to / NAMES[0]}: {(to / NAMES[0]).stat().st_size >> 20} MB')


def about(apk):
    """version.json, for an app."""
    b = tested.builder()
    if b.signer(apk) != b.SIGNER:
        sys.exit('The app is signed with another key than the one in use, so no tablet would take it. Nothing was released.')
    return {'version': b.version(apk), 'size': apk.stat().st_size, 'sha256': tested.sha(apk), **made()}


def gh(*a, check=True):
    p = subprocess.run(['gh', *a, '-R', REPO], capture_output=True, text=True, encoding='utf-8')
    if check and p.returncode:
        sys.exit(f"gh {' '.join(a[:2])}: {p.stderr.strip()[:400]}")
    return p.stdout if not p.returncode else ''


def latest(to):
    """What the newest release says of itself, or nothing."""
    gh('release', 'download', '-p', 'version.json', '-D', str(to), '--clobber', check=False)
    f = Path(to) / 'version.json'
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}


def release(at):
    now = about(at / NAMES[1])
    with tempfile.TemporaryDirectory() as t:
        had = latest(t)
    if all(had.get(k) == now[k] for k in made()):
        return print('Nothing in the packages changed, so the last ones stay.')
    (at / NAMES[2]).write_text(json.dumps(now, indent=1) + '\n', encoding='utf-8')
    (at / 'notes.md').write_text(NOTES, encoding='utf-8')
    tag, old = time.strftime('v%Y.%m.%d.%H%M'), [x['tagName'] for x in json.loads(gh('release', 'list', '--json', 'tagName', '-L', '100') or '[]')]
    gh('release', 'create', tag, *(str(at / n) for n in NAMES), '--target', os.environ['GITHUB_SHA'], '--title', tag[1:], '--notes-file', str(at / 'notes.md'), '--latest')
    for x in old:
        gh('release', 'delete', x, '--yes')  # its tag stays
    print(f'{tag} is the latest now.' + (f" Gone: {', '.join(old)}" if old else ''))


def test():
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        (t / 'program/resources/app').mkdir(parents=True)
        (t / 'program/study.pane.exe').write_text('x')
        (t / 'program/resources/app/index.js').write_text('x')
        windows(t / 'out', t / 'program')
        with zipfile.ZipFile(t / 'out' / NAMES[0]) as z:
            has = set(z.namelist())
        assert {'study.pane/program/study.pane.exe', 'study.pane/program/resources/app/index.js', 'study.pane/source/main.js', 'study.pane/source/page/main.html', 'study.pane/source/kinds.json', 'study.pane/notices/readme.md'} <= has, has
        assert not [n for n in has if '/tests/' in n or '/android/' in n or 'signing' in n]
    print('package.py: all right')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a == ['test']:
        test()
    elif len(a) == 2 and a[0] in ('windows', 'release'):
        {'windows': windows, 'release': release}[a[0]](Path(a[1]).resolve())
    else:
        sys.exit(__doc__)

"""The packages anyone can get from GitHub: the pane for Windows as an installer, and the Android app. Only the latest ones of main are kept; every version's code stays marked with a tag.

    python tools/package.py windows <folder>          study.pane.setup.exe: the pane, with Electron in it (get_program.py first), and windows.json, which says what it is
    python tools/package.py older <folder>            the same as an older version, packed quickly: only for the next one. Both can be made at once
    python tools/package.py try-installer <folder> <folder of the older one>
                                                      on GitHub's Windows: install the older one, let it update itself to the other, and uninstall it (installer/install.update.uninstall.js)
    python tools/package.py release <folder>          on GitHub: that installer, the signed app, and version.json, which the installed pane and the app look at, as the newest
                                                      release. Only when something in them changed since the last one

electron-builder makes the installer (MIT license, free). installer/ has what it's told, and package-lock.json the fingerprint of every part of it (without npm's "deprecated" lines, which can have someone's address in them). It installs for one person, so Windows asks for
no administrator. Courses and progress stay in the courses' folder, and settings in the user's own folder, also when it's uninstalled.
    python tools/package.py lock <version>            another electron-builder: only what it's made of is looked up, nothing is installed (tools/updates.py)
    python tools/package.py test

The workflow (.github/workflows/tests.yml) does this after a push to main that passed every test.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import tested
from repo import PANE, PROGRAM, REPO

NAMES = ('study.pane.setup.exe', 'study.pane.apk', 'version.json')
CODE = ('windows', 'shared')  # what the pane needs to run, without any .py
INSTALLER = PANE / 'tools/installer'
NOTES = '''Study Pane for Windows, and its Android app.

- **Windows:** open `study.pane.setup.exe`. Windows may warn that it doesn't know who made it. The first time, the pane asks where your courses are. Later versions are offered inside it.
- **Android** (11 or newer): open `study.pane.apk` on the tablet or phone. Later versions are offered inside the app.
'''


def made():
    """What the packages are made of, as hashes: a new release only comes when one of them changed."""
    return {'pane': tested.pane(parts=CODE), 'app': tested.builder().fingerprint()}


def folder(at, version, pane, program):
    """The installed pane, as a folder: Electron, and in resources/app/ the pane's code, other people's licenses, and which version it is."""
    if not (program / 'study.pane.exe').exists():
        sys.exit(f'{program} has no program in it: windows/get_program.py gets it.')
    shutil.copytree(program, at, ignore=lambda d, names: ['app'] if Path(d) == program / 'resources' else [])
    app = at / 'resources/app'
    for f in sorted(f for d in (*CODE, 'notices') for f in (PANE / d).rglob('*')):
        n = f.relative_to(PANE)
        if f.is_file() and f.suffix not in ('.py', '.pyc'):
            (app / n).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, app / n)
    (app / 'package.json').write_text(json.dumps({'name': 'study.pane', 'productName': 'Study Pane', 'version': version, 'main': 'index.js'}) + '\n')  # the same names as in get_program.py: they say where its settings are
    (app / 'index.js').write_text("require(process.env.STUDY_PANE_TEST || './windows/main.js'); // the variable is for its tests\n")
    (app / 'version.json').write_text(json.dumps({'version': version, 'pane': pane}) + '\n')


def setup(to, version, pane, program, quick=False):
    """Its installer, and what version.json says of it. quick: bigger, for one that's only tried."""
    to.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        work = Path(t)
        folder(work / 'pane', version, pane, program)
        for n in ('package.json', 'package-lock.json'):
            shutil.copyfile(INSTALLER / n, work / n)
        said = json.loads((work / 'package.json').read_text(encoding='utf-8'))
        said['version'] = version
        said['build'].update(electronVersion=(program / 'version').read_text().strip().lstrip('v'), compression='store' if quick else 'normal', directories={'output': str(to)})
        (work / 'package.json').write_text(json.dumps(said))
        npm = shutil.which('npm')
        subprocess.run([npm, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=work, check=True)
        subprocess.run(['node', 'node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64', '--prepackaged', str(work / 'pane'), '--publish', 'never'], cwd=work, check=True)
    f = to / NAMES[0]
    print(f'{f}: {f.stat().st_size >> 20} MB, {version}')
    return {'version': version, 'pane': pane, 'size': f.stat().st_size, 'sha256': tested.sha(f)}


def lock(version):
    """Use this electron-builder, and write down every part of it with its fingerprint."""
    with tempfile.TemporaryDirectory() as t:
        at = Path(t) / 'package.json'
        text = re.sub(r'("electron-builder": )"[^"]+"', rf'\1"{version}"', (INSTALLER / 'package.json').read_text(encoding='utf-8'))
        at.write_text(text, encoding='utf-8', newline='\n')
        subprocess.run([shutil.which('npm'), 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], cwd=t, check=True)
        parts = json.loads((Path(t) / 'package-lock.json').read_text(encoding='utf-8'))
        for p in parts['packages'].values():
            p.pop('deprecated', None)
            p.pop('funding', None)
        (INSTALLER / 'package.json').write_text(text, encoding='utf-8', newline='\n')
        (INSTALLER / 'package-lock.json').write_text(json.dumps(parts, indent=1) + '\n', encoding='utf-8', newline='\n')


def now():
    """This version's number, which is when it was made: 2026.1225.930."""
    t = time.gmtime()
    return f'{t.tm_year}.{t.tm_mon * 100 + t.tm_mday}.{t.tm_hour * 100 + t.tm_min}'


def windows(to):
    (to / 'windows.json').write_text(json.dumps(setup(to, now(), made()['pane'], PROGRAM)) + '\n')


def older(to):
    setup(to, '2020.101.1', 'an older one', PROGRAM, quick=True)


def attempt(at, old):
    """An older one, installed, that updates itself to the one in this folder."""
    if not os.environ.get('GITHUB_ACTIONS'):
        sys.exit("This installs and uninstalls the pane, so it's only for GitHub's computers.")
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        (t / 'new').mkdir()
        shutil.copyfile(at / NAMES[0], t / 'new' / NAMES[0])
        (t / 'new/version.json').write_text(json.dumps({'version': 1, 'windows': json.loads((at / 'windows.json').read_text())}))
        subprocess.run(['node', str(INSTALLER / 'install.update.uninstall.js'), str(old / NAMES[0]), str(t / 'new')], check=True)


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
    now = {**about(at / NAMES[1]), 'windows': json.loads((at / 'windows.json').read_text())}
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
        (t / 'program/resources/app/index.js').write_text('old')
        folder(t / 'out', '2026.1225.930', 'abc', t / 'program')
        has = {f.relative_to(t / 'out').as_posix() for f in (t / 'out').rglob('*')}
        app = 'resources/app/'
        assert {'study.pane.exe', app + 'index.js', app + 'package.json', app + 'version.json', app + 'windows/main.js', app + 'shared/page/main.html', app + 'shared/kinds.json', app + 'notices/readme.md'} <= has, has
        assert not [n for n in has if '/tests' in n or '/android' in n or '/course.tools' in n or 'signing' in n or n.endswith('.py')]
        assert (t / 'out/resources/app/index.js').read_text() != 'old'
    assert re.fullmatch(r'20\d\d\.[1-9]\d{2,3}\.\d{1,4}', now())
    lock, said = (json.loads((INSTALLER / n).read_text(encoding='utf-8')) for n in ('package-lock.json', 'package.json'))
    assert lock['packages']['']['devDependencies'] == said['devDependencies'], 'package-lock.json is for another electron-builder'
    assert all(p.get('integrity') for n, p in lock['packages'].items() if n), 'a part of it has no fingerprint'
    print('package.py: all right')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a == ['test']:
        test()
    elif len(a) == 2 and a[0] == 'lock':
        lock(a[1])
    elif len(a) == 3 and a[0] == 'try-installer':
        attempt(Path(a[1]).resolve(), Path(a[2]).resolve())
    elif len(a) == 2 and a[0] in ('windows', 'older', 'release'):
        {'windows': windows, 'older': older, 'release': release}[a[0]](Path(a[1]).resolve())
    else:
        sys.exit(__doc__)

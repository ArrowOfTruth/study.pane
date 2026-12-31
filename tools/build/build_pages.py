"""Make the pages: complete sets of them, for Windows and for the Android app.

    python build_pages.py            into built/windows and built/android of this repo
    python build_pages.py --to DIR   somewhere else, as DIR/windows and DIR/android
    python build_pages.py test       whether it makes what it should, in a folder of its own

A page's code is in many files that load each other, and Android's web view can't load those from
the app itself. So esbuild puts each page's together into one script, beside its html, style.css,
and a source map, which says which line of ours a line of it came from. It takes under a second,
and whatever starts the pane, its tests, or a build of the app runs it first. A file is only
written when something in it changed, since a pane that's open reads them too.

What the computer's part is made of (apps/windows/) runs as it is, and isn't here.
"""

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'code.standards'))
import standards
from where import utf8

PANE = Path(__file__).resolve().parents[2]
BUILT = PANE / 'built'
ESBUILD = PANE / 'node_modules/esbuild'
STYLE = 'apps/shared/page/style.css'

# Each page: its script, and the file it starts with. The html has the page's name too. Only
# unread has none: it runs in a course's own page (MapActivity.kt).
PAGES = {
    'windows': {
        'main': 'apps/shared/page/start.ts',
        'vid': 'apps/shared/page/vid.ts',
        'answers': 'apps/windows/page/answers.ts',
        'pdf': 'apps/windows/page/pdf.ts',
        'settings': 'apps/windows/page/settings.ts',
        'setup': 'apps/windows/page/syncing.ts',
    },
    'android': {
        'main': 'apps/android/page/start.ts',
        'vid': 'apps/android/page/start.vid.ts',
        'typed': 'apps/android/page/typed.ts',
        'colors': 'apps/android/page/in.settings.ts',
        'unread': 'apps/android/page/start.unread.ts',
    },
}
HTML = {
    'windows': {
        'main.html': 'apps/shared/page/main.html',
        'vid.html': 'apps/shared/page/vid.html',
        'answers.html': 'apps/windows/page/answers.html',
        'pdf.html': 'apps/windows/page/pdf.html',
        'settings.html': 'apps/windows/page/settings.html',
        'setup.html': 'apps/windows/page/setup.html',
    },
    'android': {
        'app.html': 'apps/shared/page/main.html',
        'vid.html': 'apps/shared/page/vid.html',
        'typed.html': 'apps/android/page/typed.html',
        'colors.html': 'apps/android/page/colors.html',
    },
}
# What runs before a page of the pane, with a little more allowed than the page: a script by itself
BEFORE = {'preload': 'apps/windows/page/preload.ts', 'typing': 'apps/windows/page/typing.ts'}
# Electron has the newest Chromium. A tablet can have an older web view, and the colors in
# style.css (color-mix) need at least this one
FOR = {'windows': 'esnext', 'android': 'chrome111'}

VIEWPORT = (
    '<meta name="viewport" content="width=device-width, initial-scale=1, '
    'maximum-scale=1, user-scalable=no" />'
)
# What the pane's own html has another way in the app
CHANGES = {
    'app.html': (
        (r'(<meta charset="utf-8" />)', rf'\1{VIEWPORT}'),
        (
            r'<div class="app">([\s\S]*?<div class="notices">)',
            r'<div class="app bare">\1<div id="tabletbar"></div>',
        ),
        (r'<body class="home">', '<body class="home tablet atlist">'),
    ),
    'vid.html': (
        (r'(<meta charset="utf-8" />)', rf'\1{VIEWPORT}'),
        (r'<body>', '<body class="tablet">'),
        (
            r'media-src file:;',
            'media-src file: https: http://127.0.0.1:*;',
            # from OneDrive, or the tests' stand-in for it, which is all that network.xml lets
            # through
        ),
    ),
}


def text(name: str) -> str:
    """Return a file of this repo, with the same line endings on every computer.

    Git can change them, and the same code has to make the same pages everywhere.
    """
    return (PANE / name).read_bytes().replace(b'\r\n', b'\n').decode()


def how(at: Path = PANE) -> str:
    """One hash of how that copy's pages are made: this file, and which esbuild.

    Nothing for a copy from before 2026.12.27, which had none.
    """
    me, lock = at / 'tools/build/build_pages.py', at / 'package-lock.json'
    if not me.is_file():
        return ''
    esbuild = json.loads(lock.read_text(encoding='utf-8'))['packages']['node_modules/esbuild']
    its = me.read_bytes().replace(b'\r\n', b'\n') + str(esbuild['version']).encode()
    return hashlib.sha256(its).hexdigest()


def bundle(scripts: dict[str, str], to: Path, *settings: str) -> None:
    """Put each script and all it loads into one file, with its source map."""
    p = subprocess.run(
        [
            'node',
            str(ESBUILD / 'bin/esbuild'),
            *(f'{name}={file}' for name, file in scripts.items()),
            '--bundle',
            f'--outdir={to}',
            '--sourcemap',
            '--sources-content=false',
            '--charset=utf8',
            '--log-level=warning',
            *settings,
        ],
        cwd=PANE,  # the names it writes down start here, on every computer
        capture_output=True,
        text=True,
        encoding='utf-8',
        check=False,
    )
    if p.returncode or p.stderr.strip():
        sys.exit(f"The pages can't be built:\n{p.stderr}")


def html(kind: str, name: str, file: str) -> str:
    """Return a page's html, as Windows or the app has it."""
    its = text(file)
    for was, now in CHANGES.get(name, ()) if kind == 'android' else ():
        its, n = re.subn(was, now, its, count=1)
        if not n:
            sys.exit(f"{file} changed: CHANGES here can't find {was}")
    return its


def make(to: Path, kind: str) -> None:
    """Make one set of pages in an empty folder."""
    bundle(PAGES[kind], to, '--format=iife', f'--target={FOR[kind]}')
    if kind == 'windows':
        bundle(BEFORE, to, '--format=cjs', '--platform=node', '--external:electron')
    for name, file in HTML[kind].items():
        (to / name).write_text(html(kind, name, file), encoding='utf-8', newline='\n')
    (to / 'style.css').write_text(text(STYLE), encoding='utf-8', newline='\n')


def build(built: Path = BUILT, kinds: tuple[str, ...] = ('windows', 'android')) -> None:
    """Make them, and put in place what's different.

    Two at once, such as two installers, would write the same files, so the second waits.
    """
    standards.get_npm()  # esbuild, if it isn't here yet or package-lock.json says another
    built.mkdir(parents=True, exist_ok=True)
    with standards.alone(built / 'build.lock'):
        put_together(built, kinds)


def put_together(built: Path, kinds: tuple[str, ...]) -> None:
    """Do that, while no other program does."""
    for kind in kinds:
        to = built / kind
        # as deep as where they go, since a source map says where its files are from there
        with tempfile.TemporaryDirectory(prefix='.new.', dir=built) as temporary:
            new = Path(temporary)
            make(new, kind)
            to.mkdir(exist_ok=True)
            for f in new.iterdir():
                at = to / f.name
                if not at.is_file() or at.read_bytes() != f.read_bytes():
                    f.replace(at)
            for f in to.iterdir():
                if not (new / f.name).exists() and f.name not in had(kind):
                    f.unlink(missing_ok=True)


def had(kind: str) -> set[str]:
    """Return the names of everything in a set of pages."""
    scripts = {*PAGES[kind], *(BEFORE if kind == 'windows' else ())}
    return {*HTML[kind], 'style.css', *(f'{s}.js{end}' for s in scripts for end in ('', '.map'))}


def test() -> None:
    """Check what it makes: every file, one script a page, and nothing written twice."""
    with tempfile.TemporaryDirectory() as temporary:
        to = Path(temporary) / 'built'
        build(to)
        for kind in PAGES:
            its = {f.name: f for f in (to / kind).iterdir()}
            assert set(its) == had(kind), set(its) ^ had(kind)
            for name in HTML[kind]:
                scripts = re.findall(r'<script src="([^"]+)"', its[name].read_text('utf-8'))
                assert len(scripts) == 1, (name, scripts)
                assert scripts[0] in its, (name, scripts)
            for name, f in its.items():
                if name.endswith('.js'):
                    loads = re.findall(r'(?m)^\s*(?:import|export)\b.*', f.read_text('utf-8'))
                    assert not loads, (name, loads)
        when = {f: f.stat().st_mtime_ns for f in to.rglob('*') if f.is_file()}
        (to / 'android/old.js').write_text('gone')
        (to / 'windows/main.js').write_text('other')
        build(to)
        now = {f: f.stat().st_mtime_ns for f in to.rglob('*') if f.is_file()}
        assert set(now) == set(when)
        assert [f.name for f in now if now[f] != when[f]] == ['main.js']
    print('build_pages.py makes the pages as it should')


if __name__ == '__main__':
    utf8()
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument('what', nargs='?', choices=('test',))
    p.add_argument('--to', type=Path, default=BUILT)
    a = p.parse_args()
    if a.what:
        test()
    else:
        build(a.to)

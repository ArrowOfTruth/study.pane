"""The packages anyone can get from GitHub.

The pane for Windows as an installer, and the Android app. The five newest releases stay (KEEP);
an older one is deleted, and never changed. Every version's code stays marked with a tag.

    python tools/build/package.py windows <folder>    study.pane.setup.exe: the pane, with Electron
        in it (get_program.py first), and windows.json, which says what it is
    python tools/build/package.py older <folder>      the same as an older version, packed quickly:
        only for the next one. Both can be made at once
    python tools/build/package.py try-installer <folder> <folder of the older one>
                                                      on GitHub's Windows: install the older one,
                                                          let it update itself to the other, and
                                                          uninstall it. Then the same with the one
                                                          that's out (tests/smoke/windows/)
    python tools/build/package.py try-packed          whether the pane opens at all as it's packed,
        without an installer, so anywhere (tests/smoke/packed/)
    python tools/build/package.py notes               what the next release would say, as it is now
    python tools/build/package.py release <folder>    on GitHub, and only for the branch release:
        that installer, the signed app, and version.json, which the installed pane and the app look
        at, as the newest release. Only when something in them changed since the last one. Then
        the pictures of its screens (tools/release/screens.py) beside them
    python tools/build/package.py rehearse <folder>   the same up to there, with an app that isn't
        signed yet: everything is looked at and written, and nothing is released

electron-builder makes the installer (MIT license, free). installer/ has what it's told, and
    package-lock.json the fingerprint of every part of it (without npm's "deprecated" lines, which
    can have someone's address in them). It installs for one person, so Windows asks for
no administrator. Courses and progress stay in the courses' folder, and settings in the user's own
    folder, also when it's uninstalled.
    python tools/build/package.py lock <version>      another electron-builder: only what it's made
        of is looked up, nothing is installed (tools/build/updates.py)
    python tools/build/package.py test

The workflow .github/workflows/humans.release.always.publish.release.yml does this after a push to
release, with the very packages that passed every test. Their version is when they were made, and
the release has the same one.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tests/helpers'))
import build_pages
import downloads
import installed
import passed_tests as tested
import updates
from repo import PANE, PROGRAM, REPO, git
from where import sure

NAMES = ('study.pane.setup.exe', 'study.pane.apk', 'version.json')
SCREENS = 'screens.zip'  # tools/release/screens.py
CODE = (
    'apps/windows',
    'apps/shared',
    'tools/build/get_program.py',  # it names the Electron that goes out
)  # what the pane is made from
BRANCH = 'refs/heads/release'  # the one branch whose push releases, always at what's out
KEEP = 5  # how many releases stay, the new one counted (the human developer, 2026.12.29)
OWN = re.compile(r'v\d{4}\.\d\d\.\d\d\.\d{4}')  # what a release of the pane is called
INSTALLER = PANE / 'tools/build/installer'
MODULES = PANE / 'node_modules'
LIBRARY = (  # koffi, which the hotkeys ask Windows with: what of it the installed pane needs
    ('koffi', ('package.json', 'LICENSE*', 'vendor/*/LICENSE*', 'index.js', 'src/**/*.js')),
    ('@koromix/koffi-win32-x64', ('package.json', 'index.js', '**/*.node')),
)
NOTES = """Study Pane for Windows, and its Android app.

- **Windows:** open `study.pane.setup.exe`. Windows may warn that it doesn't know who made it. \
The first time, you sign in to your OneDrive, and your courses come to this computer by \
themselves: it needs a OneDrive account. Later versions are offered inside it.
- **Android** (11 or newer): open `study.pane.apk` on the tablet or phone. Later versions are \
offered inside the app.
"""

KINDS = {
    'Added': ('feat',),
    'Changed': ('perf',),
    'Fixed': ('fix',),
    'Removed': ('revert',),
    # what of https://keepachangelog.com/en/1.1.0/ a commit's type says. The other types change
    # nothing for whoever uses it
}
NEWER = 'Changed'  # and where a newer part goes that others made
SECURITY = 'Security'  # what a footer of that name says: the security fault that a commit corrects
URGENT = 'Urgent'  # and this one: what could be lost until the version with this commit is out
OURS = {'build', 'environments', 'privacy', 'release', 'standards', 'tests', 'tools'}
# scopes that are only about how it's made: whoever uses it notices nothing
WORDS = PANE / 'tools/build/release.notes.json'
# { a commit: what the notes say in place of its title, or null for nothing, and why }. A commit
# is never written again, so a title that isn't for whoever uses it is put right here


def titles(log: str) -> list[str]:
    """Return the titles that the notes go by, from lines with a commit and its title."""
    words = json.loads(WORDS.read_text(encoding='utf-8'))
    out = []
    for line in log.splitlines():
        commit, title = line.split(' ', 1)
        says = words[commit]['says'] if commit in words else title.split(': ', 1)[-1]
        if says is not None:
            out.append(title.split(': ', 1)[0] + ': ' + says if ': ' in title else title)
    return out


def changes(
    titles: list[str], newer: list[str] | None = None, safer: list[str] | None = None
) -> str:
    """Return what changed, for people, from the commits' titles (Conventional Commits).

    One that breaks something comes first. newer: the newer parts, in words. safer: what the
    footers say of security.
    """
    its: dict[str, list[str]] = {k: [] for k in KINDS}
    first: list[str] = []
    for x in titles:
        m = re.match(r'(\w+)(?:\((.+?)\))?(!)?: (.+)', x)
        if not m or m[2] in OURS:
            continue
        kind = next((k for k, types in KINDS.items() if m[1].lower() in types), None)
        to = first if m[3] else its[kind] if kind is not None else None
        if to is not None:
            to.append(f'- {m[2] + ": " if m[2] else ""}{m[4][0].upper() + m[4][1:]}')
    its[NEWER] += [f'- {x}' for x in newer or []]
    its[SECURITY] = [f'- {x[0].upper()}{x[1:]}' for x in safer or []]
    return '\n\n'.join(
        '\n'.join([f'### {k}', '', *v])
        for k, v in {'Changed, and works another way now': first, **its}.items()
        if v
    )


def named(newer: list[installed.Newer]) -> list[str]:
    """Return the newer parts in words, each with both versions: a line for each place."""
    where = {
        '': [x for x in newer if x[0] in (installed.ELECTRON, installed.KOFFI)],
        "The Android app's libraries: ": [x for x in newer if ':' in x[0]],
        'What makes the packages: ': [x for x in newer if x[0] in installed.MAKERS],
    }
    return [
        says + '; '.join(f'{part}, from {was} to {now}' for part, was, now in its)
        for says, its in where.items()
        if its
    ]


def reason(titles: str, newer: list[str], safer: list[str], urgent: list[str]) -> str:
    """Return why there's a release, or ''. titles: what changes() makes of the titles alone."""
    if urgent:
        return f'it corrects what could be lost: {"; ".join(urgent)}'
    if safer:
        return 'it corrects a security fault'
    if titles:
        return 'the pane itself changed'
    return 'it has newer parts' if newer else ''


def footers(name: str, commits: str, git: Callable[..., Any]) -> list[str]:
    """Return what the commits say in the footers of this name, each once."""
    said = git('log', f'--format=%(trailers:key={name},valueonly)', commits).splitlines()
    return list(dict.fromkeys(x.strip() for x in said if x.strip()))


def heading(tag: str) -> str:
    """Return a version's heading, with its day. '': what isn't released yet."""
    return f'## [{tag[1:]}] - {tag[1:11].replace(".", "-")}' if tag else '## [Unreleased]'


def released(git: Callable[..., Any] = git) -> list[str]:
    """Return the tags of the releases that are in this commit, the newest first."""
    said = git('tag', '--list', 'v2*', '--sort=-refname', '--merged', 'HEAD')
    return str(said).split()


def history(
    tag: str,
    git: Callable[..., Any] = git,
    newer: Callable[[str, str], list[installed.Newer]] = installed.newer,
    unknown: str = '',
) -> str:
    """Every version so far, the newest first, with what changed in each.

    tag: this one, or '' for what isn't released yet. unknown: a tag that's left out, as if it
    weren't there yet.
    """
    tags = [x for x in released(git) if x not in (tag, unknown)]
    out = []
    for new, old in zip([tag, *tags], [*tags, None], strict=False):
        at = 'HEAD' if new == tag else new
        commits = at if old is None else f'{old}..{at}'
        its = titles(git('log', '--format=%H %s', commits))
        parts = [] if old is None else named(newer(old, at))
        safer, urgent = (footers(x, commits, git) for x in (SECURITY, URGENT))
        why = reason(changes(its), parts, safer, urgent)
        says = changes(its, parts, safer) or 'Nothing that you would notice.'
        out.append('\n\n'.join([heading(new), *([f'Reason: {why}.'] if why else []), says]))
    return '\n\n'.join(out)


def notes() -> None:
    """Print what the next release says, and find words for a commit that isn't there."""
    print(f'{NOTES}\n{history("")}')
    there = set(git('log', '--format=%H').split())
    if lost := json.loads(WORDS.read_text(encoding='utf-8')).keys() - there:
        sys.exit(f'{WORDS.name} has words for no commit of this branch: {", ".join(sorted(lost))}')


def made() -> dict[str, str]:
    """Return what the packages are made of, as hashes.

    A new release only comes when one of them changed.
    """
    return {'pane': tested.pane(parts=CODE), 'app': tested.builder().fingerprint()}


def library(app: Path, modules: Path) -> None:
    """Put koffi beside the pane's code, where Node looks for it.

    Without its own source, its words, and what only other systems need.
    """
    for name, wanted in LIBRARY:
        for what in wanted:
            found = [f for f in (modules / name).glob(what) if f.is_file()]
            if not found:
                sys.exit(f'{name} has no {what}. npm gives the part for Windows only on Windows.')
            for f in found:
                to = app / 'node_modules' / f.relative_to(modules)
                to.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(f, to)


def folder(at: Path, version: str, pane: str, program: Path, modules: Path = MODULES) -> None:
    """Make the installed pane, as a folder.

    Electron, and in resources/app/ the pane's code, the library it has (library()), other
    people's licenses, and which version it is.
    """
    if not (program / 'study.pane.exe').exists():
        sys.exit(f'{program} has no program in it: tools/build/get_program.py gets it.')
    shutil.copytree(
        program, at, ignore=lambda d, _: ['app'] if Path(d) == program / 'resources' else []
    )
    build_pages.build(kinds=('windows',))
    app = at / 'resources/app'
    for f in (
        *(PANE / 'apps/windows').glob('*.ts'),
        *(PANE / 'apps/windows/syncing').glob('*.ts'),
        *(PANE / 'apps/shared/rules').glob('*.ts'),
        PANE / 'apps/shared/kinds.json',
        *(f for f in (build_pages.BUILT / 'windows').iterdir() if f.suffix != '.map'),
        *(PANE / 'notices').iterdir(),
    ):
        n = f.relative_to(PANE)
        (app / n).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(f, app / n)
    library(app, modules)  # build_pages.py has npm get it
    shutil.copyfile(PANE / 'license.txt', app / 'license.txt')
    (app / 'package.json').write_text(
        json.dumps(
            {
                'name': 'study.pane',
                'productName': 'Study Pane',
                'version': version,
                'main': 'index.js',
                'type': 'module',
            }
        )
        + '\n'
    )  # the same names as in get_program.py: they say where its settings are
    (app / 'index.js').write_text(
        "import {pathToFileURL} from 'node:url';\n"
        'const test = process.env.STUDY_PANE_TEST;\n'
        "await import(test ? pathToFileURL(test) : './apps/windows/main.ts');\n"
    )
    (app / 'version.json').write_text(json.dumps({'version': version, 'pane': pane}) + '\n')


def setup(to: Path, version: str, pane: str, program: Path, quick: bool = False) -> dict[str, Any]:
    """Make its installer, and return what version.json says of it.

    quick: bigger, for one that's only tried.
    """
    to.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        work = Path(t)
        folder(work / 'pane', version, pane, program)
        for n in ('package.json', 'package-lock.json', 'uninstall.nsh'):
            shutil.copyfile(INSTALLER / n, work / n)
        said = json.loads((work / 'package.json').read_text(encoding='utf-8'))
        said['version'] = version
        said['build'].update(
            electronVersion=(program / 'version').read_text().strip().lstrip('v'),
            compression='store' if quick else 'normal',
            directories={'output': str(to)},
        )
        (work / 'package.json').write_text(json.dumps(said))
        npm = sure(shutil.which('npm'))
        downloads.must([npm, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], 4, cwd=work)
        downloads.must(  # it gets parts of its own, too
            [
                'node',
                'node_modules/electron-builder/cli.js',
                '--win',
                'nsis',
                '--x64',
                '--prepackaged',
                str(work / 'pane'),
                '--publish',
                'never',
            ],
            6,
            cwd=work,
        )
    f = to / NAMES[0]
    print(f'{f}: {f.stat().st_size >> 20} MB, {version}')
    return {'version': version, 'pane': pane, 'size': f.stat().st_size, 'sha256': tested.sha(f)}


def lock(version: str) -> None:
    """Use this electron-builder, and write down every part of it with its fingerprint."""
    package, parts = INSTALLER / 'package.json', INSTALLER / 'package-lock.json'
    text = re.sub(
        r'("electron-builder": )"[^"]+"',
        rf'\1"{version}"',
        package.read_text(encoding='utf-8'),
    )
    found = json.dumps(updates.npm_lock(text, parts), indent=1) + '\n'
    package.write_text(text, encoding='utf-8', newline='\n')
    parts.write_text(found, encoding='utf-8', newline='\n')


def now() -> str:
    """Return this version's number, which is when it was made: 2026.1225.930."""
    t = time.gmtime()
    return f'{t.tm_year}.{t.tm_mon * 100 + t.tm_mday}.{t.tm_hour * 100 + t.tm_min}'


def windows(to: Path) -> None:
    """Make the installer for Windows."""
    (to / 'windows.json').write_text(json.dumps(setup(to, now(), made()['pane'], PROGRAM)) + '\n')


OLDER = '2020.101.1'


def older(to: Path) -> None:
    """Make an older installer, to try an update from."""
    setup(to, OLDER, 'an older one', PROGRAM, quick=True)


def out(to: Path) -> dict[str, Any]:
    """Get the installer that's out, and return what version.json says of it.

    From the same address as the installed panes, which needs no key.
    """
    to.mkdir()
    for n in (NAMES[2], NAMES[0]):
        address = f'https://github.com/{REPO}/releases/latest/download/{n}'
        (to / n).write_bytes(downloads.get(address))
    said: dict[str, Any] = json.loads((to / NAMES[2]).read_text(encoding='utf-8'))['windows']
    f = to / NAMES[0]
    if (f.stat().st_size, tested.sha(f)) != (said['size'], said['sha256']):
        sys.exit("The installer that's out isn't the one its version.json tells of.")
    return said


def attempt(at: Path, old: Path) -> None:
    """Have an older one update itself to the one in this folder, and then the one that's out."""
    if 'GITHUB_ACTIONS' not in os.environ:
        sys.exit("This installs and uninstalls the pane, so it's only for GitHub's computers.")
    with tempfile.TemporaryDirectory() as temporary:
        t = Path(temporary)
        now = json.loads((at / 'windows.json').read_text())
        (t / 'new').mkdir()
        shutil.copyfile(at / NAMES[0], t / 'new' / NAMES[0])
        (t / 'new/version.json').write_text(json.dumps({'version': 1, 'windows': now}))

        def update(its: Path, version: str) -> None:
            print(f'==== from {version} to {now["version"]}', flush=True)
            script = PANE / 'tests/smoke/windows/install.update.uninstall.ts'
            subprocess.run(
                ['node', str(script), str(its / NAMES[0]), version, str(t / 'new')], check=True
            )

        update(old, OLDER)
        said = out(t / 'out')
        if said['pane'] == now['pane']:
            return print(
                f'{said["version"]}, which is out, is this very pane: it offers no update.'
            )
        update(t / 'out', said['version'])
    return None


def opens() -> None:
    """Pack the pane, and have it open from that folder, hidden and with folders of its own."""
    with tempfile.TemporaryDirectory() as t:
        # signs that an address has to write another way, which a folder of the
        # installed pane can have in its name
        to = Path(t) / 'pane ~1 #2 %41'
        folder(to, now(), made()['pane'], PROGRAM)
        script = PANE / 'tests/smoke/packed/pane.opens.ts'
        if code := subprocess.run(['node', script, to], check=False).returncode:
            sys.exit(code)


def about(apk: Path, signed: bool = True) -> dict[str, Any]:
    """version.json, for an app. signed: whether it has to be, with the key in use."""
    b = tested.builder()
    if signed and b.signer(apk) != b.SIGNER:
        sys.exit(
            'The app is signed with another key than the one in use, so no tablet would '
            'take it. Nothing was released.'
        )
    return {
        'version': b.version(apk),
        'size': apk.stat().st_size,
        'sha256': tested.sha(apk),
        **made(),
    }


def gh(*a: str, check: bool = True) -> str:
    """Run GitHub's own program, and return what it says."""
    p = subprocess.run(
        ['gh', *a, '-R', REPO], capture_output=True, text=True, encoding='utf-8', check=False
    )
    if check and p.returncode:
        sys.exit(f'gh {" ".join(a[:2])}: {p.stderr.strip()[:400]}')
    return p.stdout if not p.returncode else ''


def latest(to: str | Path) -> dict[str, Any]:
    """Return what the newest release says of itself, or nothing."""
    what = ('-p', 'version.json', '-D', str(to), '--clobber')
    downloads.run(['gh', 'release', 'download', *what, '-R', REPO])  # nothing, when none is out
    f = Path(to) / 'version.json'
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}


def tidy(new: str) -> list[str]:
    """Delete the pane's releases before the newest ones, and return which. Their tags stay.

    Only once the new one is out, and by what GitHub lists then: so whatever goes wrong, there are
    never too few. The oldest goes first. A draft, and a release with a name of another form, isn't
    counted or touched.
    """
    there = json.loads(gh('release', 'list', '--json', 'tagName,isDraft', '-L', '100'))
    its = sorted(
        x['tagName'] for x in there if OWN.fullmatch(x['tagName']) and not x['isDraft']
    )  # a name is its date and time, so this is their order
    gone: list[str] = [x for x in its[:-KEEP] if x != new]
    for x in gone:
        gh('release', 'delete', x, '--yes')
    return gone


def tag_of(version: str) -> str:
    """Return what a release is called, by the version of its installer.

    2026.1225.930 is v2026.12.25.0930.
    """
    year, day, minute = map(int, version.split('.'))
    return f'v{year}.{day // 100:02}.{day % 100:02}.{minute:04}'


def elsewhere() -> str:
    """Return why this run may not release anything, or ''.

    Only a push to the branch release does, and only while its commit is the newest there: a run
    from before that's started again would put an older version out as the newest.
    """
    if (os.environ.get('GITHUB_EVENT_NAME'), os.environ.get('GITHUB_REF')) != ('push', BRANCH):
        return 'Only a push to the branch release releases anything'
    there = git('ls-remote', 'origin', BRANCH).split('\t')[0]
    if there != os.environ['GITHUB_SHA']:
        return f'The branch release is at {there[:12] or "nothing"} now, and not at this commit'
    return ''


def ready(at: Path, signed: bool = True) -> str:
    """Write what the release in this folder says, and return what it's called.

    '' when nothing in it changed since the last one. signed: False in a rehearsal, which goes on
    then too.
    """
    now = {
        **about(at / NAMES[1], signed),
        'windows': json.loads((at / 'windows.json').read_text()),
    }
    if why := tested.builder().check(at / NAMES[1]):
        sys.exit(f'The app {why}. Nothing was released.')
    if now['windows']['pane'] != now['pane']:
        sys.exit("The installer is of other code than this commit's. Nothing was released.")
    with tempfile.TemporaryDirectory() as t:
        had = latest(t)
    if all(had.get(k) == now[k] for k in made()):
        print('Nothing in the packages changed, so the last ones stay.')
        if signed:
            return ''
    tag, tags = tag_of(now['windows']['version']), released()
    if tags and tag <= tags[0]:
        sys.exit(f"{tag} isn't newer than {tags[0]}, which is out. Nothing was released.")
    (at / NAMES[2]).write_text(json.dumps(now, indent=1) + '\n', encoding='utf-8')
    (at / 'notes.md').write_text(f'{NOTES}\n{history(tag)}\n', encoding='utf-8')
    return tag


def rehearse(at: Path) -> None:
    """Do all that comes before a release, and say what's in it: for whoever approves it."""
    tag = ready(at, signed=False)
    print('## ' + (at / 'notes.md').read_text(encoding='utf-8').split('\n## ', 2)[1])
    print(f'As a release, this is {tag}. Its files:\n')
    for n in (*NAMES, 'notes.md'):
        print(f'- {n}: {(at / n).stat().st_size:,} bytes, {tested.sha(at / n)[:12]}')


def add_screens(at: Path, tag: str) -> None:
    """Put the pictures of its screens with a release that's out, for the next one to compare with.

    Only then, and a fault only warns: no device needs them, so they never hold a release back.
    """
    f = at / SCREENS
    if not f.is_file():
        print(
            f'::warning::There is no {SCREENS}, so the next release has nothing to compare with.'
        )
        return
    p = downloads.run(['gh', 'release', 'upload', tag, str(f), '--clobber', '-R', REPO], 5)
    if p.returncode:
        why = p.stderr.decode('utf-8', 'replace').strip()[:400]
        print(f'::warning::{SCREENS} is not with {tag}: {why}')


def release(at: Path) -> None:
    """Release what's in this folder, unless nothing in it changed."""
    if why := elsewhere():
        sys.exit(f'{why}. Nothing was released.')
    if not (tag := ready(at)):
        return
    gh(
        'release',
        'create',
        tag,
        *(str(at / n) for n in NAMES),
        '--target',
        os.environ['GITHUB_SHA'],
        '--title',
        tag[1:],
        '--notes-file',
        str(at / 'notes.md'),
        '--latest',
    )
    print(f'{tag} is the latest now.', flush=True)
    add_screens(at, tag)
    if gone := tidy(tag):
        print(f'Gone: {", ".join(gone)}')


def test() -> None:
    """Check this script on made-up cases."""
    with tempfile.TemporaryDirectory() as temporary:
        t = Path(temporary)
        (t / 'program/resources/app').mkdir(parents=True)
        (t / 'program/study.pane.exe').write_text('x')
        (t / 'program/resources/app/index.js').write_text('old')
        its, part = ('npm/koffi/', 'npm/@koromix/koffi-win32-x64/')
        for f in (
            *(its + n for n in ('package.json', 'LICENSE.txt', 'index.js', 'src/koffi/index.js')),
            *(its + n for n in ('vendor/a/LICENSE', 'src/koffi/a.cc', 'doc/a.md', 'cnoke.cjs')),
            *(part + n for n in ('package.json', 'index.js', 'win/koffi.node', 'win/koffi.lib')),
        ):
            (t / f).parent.mkdir(parents=True, exist_ok=True)
            (t / f).write_text('x')
        folder(t / 'out', '2026.1225.930', 'abc', t / 'program', t / 'npm')
        has = {f.relative_to(t / 'out').as_posix() for f in (t / 'out').rglob('*')}
        app = 'resources/app/'
        assert {
            'study.pane.exe',
            app + 'index.js',
            app + 'package.json',
            app + 'version.json',
            app + 'apps/windows/main.ts',
            app + 'apps/windows/syncing/syncing.ts',
            app + 'apps/shared/rules/rules.ts',
            app + 'built/windows/main.html',
            app + 'built/windows/main.js',
            app + 'apps/shared/kinds.json',
            app + 'notices/readme.md',
            app + 'apps/windows/hotkeys.process.ts',
            app + 'node_modules/koffi/src/koffi/index.js',
            app + 'node_modules/@koromix/koffi-win32-x64/win/koffi.node',
        } <= has, has
        assert not [
            n
            for n in has
            if '/tests' in n
            or '/android' in n
            or '/course.data' in n
            or 'signing' in n
            or n.endswith(('.py', '.map', '.cc', '.cjs', '.lib'))
            or '/doc' in n
        ]
        assert (t / 'out/resources/app/index.js').read_text() != 'old'
    said = changes(
        [
            'feat(notes): a lined page',
            'docs: x',
            'fix: the pen',
            'feat!: files are kept elsewhere',
            'chore: y',
        ]
    )
    assert said == (
        '### Changed, and works another way now\n\n- Files are kept elsewhere\n\n'
        '### Added\n\n- notes: A lined page\n\n### Fixed\n\n- The pen'
    ), said
    fake = {
        'tag': 'v2026.01.02.0300\nv2026.01.01.0300',
        'v2026.01.02.0300..HEAD': '3 fix: c',
        'v2026.01.01.0300..v2026.01.02.0300': '2 docs: b',
        'v2026.01.01.0300': '1 feat: a',
    }

    def says(*a: str) -> str:
        return '' if 'trailers' in a[1] else fake[a[0] if a[0] == 'tag' else a[-1]]

    said = history('v2026.01.03.0300', says, lambda *_: [])
    assert (
        [x[3:19] for x in said.splitlines() if x[:3] == '## ']
        == ['[2026.01.03.0300', '[2026.01.02.0300', '[2026.01.01.0300']
        and '- C' in said
        and 'Nothing that' in said
        and '- A' in said
    ), said
    assert re.fullmatch(r'20\d\d\.[1-9]\d{2,3}\.\d{1,4}', now())
    lock, said = (
        json.loads((INSTALLER / n).read_text(encoding='utf-8'))
        for n in ('package-lock.json', 'package.json')
    )
    assert lock['packages']['']['devDependencies'] == said['devDependencies'], (
        'package-lock.json is for another electron-builder'
    )
    assert all(p.get('integrity') for n, p in lock['packages'].items() if n), (
        'a part of it has no fingerprint'
    )
    print('package.py: all right')


DOES = {'windows': windows, 'older': older, 'rehearse': rehearse, 'release': release}


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a == ['test']:
        test()
    elif a == ['notes']:
        notes()
    elif a == ['try-packed']:
        opens()
    elif len(a) == 2 and a[0] == 'lock':
        lock(a[1])
    elif len(a) == 3 and a[0] == 'try-installer':
        attempt(Path(a[1]).resolve(), Path(a[2]).resolve())
    elif len(a) == 2 and a[0] in DOES:
        DOES[a[0]](Path(a[1]).resolve())
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])

"""Keep the study pane made of the newest of everything.

Like an image that says `latest` (the user's choice, 2026.12.25): Electron, what makes its
installer, Google's libraries in the Android app, the Android build tools, what checks its code
(standards.py), and the ready-made steps GitHub runs (actions).

KEEP IT THIS WAY. It's on purpose, and it's the rule here even where fixed versions are thought of
as better practice: don't put a version, a range, or a lock on anything "to be safe".

    python tools/build/updates.py                      what's newer than what the last build had
        (seconds; changes nothing)
    python tools/build/updates.py latest         take the newest of everything.
        tools/release/github.py check does it first, and so does GitHub at every push to main
    python tools/build/updates.py hold <name> <version> <why>     leave out one version that breaks
        something. <name> as this script says it, or Java, Python, Node, pymupdf, pillow
    python tools/build/updates.py names          what .github asks for of Java, Python, and Node
    python tools/build/updates.py libs           whether libs.txt comes out the same when it's
        worked out again, from Google's and Maven's lists. GitHub does it at every run
    python tools/build/updates.py test           its own test cases, without the internet

Nobody picks a version. What a build got is written down (VERSION in get_program.py, libs.txt,
build_app.py, installer/), with fingerprints, so all the computers of one run use the same, and it
can be looked up what a release had in it. Every test runs on just that before it's released: when
a new version breaks one, there's no release, and what's on your devices stays.

When a new version breaks something: first try to make the pane work with it. If that can't be
done, `hold` it, with why. updates.held.json is the note of which versions broke what. Only that
very version is left out: builds go on with the newest one that works, look again every time, and
take the newest again by themselves as soon as it's another one than the one that broke.

GitHub's own computers, Java, Python, Node, and what the tests need of Python
(tests/helpers/requirements.txt) have no version written anywhere: .github asks for the newest at
every run.

What counts as the newest: the newest finished version. A library that has only test versions so
far (Google's PDF library, for now) moves to its newest one, until it has a finished one. The
libraries the app itself uses are in ROOTS; everything else in libs.txt is what those need, in the
versions they ask for, worked out as Google's own build tool does.

Everything comes from the maker's own server: dl.google.com, repo1.maven.org, npm, and github.com.
"""

import concurrent.futures as cf
import email.message
import functools
import hashlib
import io
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections.abc import Callable, Collection, Mapping
from pathlib import Path
from typing import Any
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
from where import AWAY, PROGRAM, sure, utf8

PANE = Path(__file__).resolve().parents[2]
LIBS, BUILD, GET = (
    PANE / 'apps/android/libs.txt',
    PANE / 'tools/build/build_app.py',
    PANE / 'tools/build/get_program.py',
)
FLOWS = sorted((PANE / '.github').rglob('*.yml'))
PACKAGE, INSTALLER = PANE / 'tools/build/package.py', PANE / 'tools/build/installer'
HELD = PANE / 'tools/build/updates.held.json'  # { name: { version: what it broke } }
NAMES = {'Java': 'latest', 'Python': '3.x', 'Node': 'latest'}  # what .github asks for
NEEDS = PANE / 'tests/helpers/requirements.txt'
CHECKERS, CHECKERS_LOCK = (
    PANE / 'tools/code.standards/standards.txt',
    PANE / 'tools/code.standards/standards.lock.json',
)  # what checks the code (standards.py). npm's are in package.json
ON_GITHUB = bool(os.environ.get('GITHUB_ACTIONS'))
SDK = Path(os.environ.get('ANDROID_HOME', 'C:/Android'))
ROOTS = (
    'androidx.pdf:pdf-ink',
    'androidx.pdf:pdf-viewer-fragment',
    'androidx.ink:ink-authoring',
    'androidx.appcompat:appcompat',
    'com.google.android.material:material',
    'org.jetbrains.kotlin:kotlin-stdlib',  # what every Kotlin program needs
)
EMPTY = (
    'org.jetbrains.kotlin:kotlin-stdlib-jdk7',
    'org.jetbrains.kotlin:kotlin-stdlib-jdk8',
    'org.jetbrains.kotlin:kotlin-stdlib-common',
)  # nothing in them anymore
GOOGLE, MAVEN = 'https://dl.google.com/android/maven2/', 'https://repo1.maven.org/maven2/'


def get(url: str) -> bytes:
    """Return what's at an address, again if the connection drops."""
    # a connection can drop now and then, and a site can be asked too often: GitHub's computers
    # share an address, and with it how often it can be asked
    token = os.environ.get('GH_TOKEN', '') if url.startswith('https://api.github.com/') else ''
    left = 3
    while True:
        try:
            with urllib.request.urlopen(  # noqa: S310 - only the addresses at the top of this file
                urllib.request.Request(  # noqa: S310 - the same
                    url, headers={'Authorization': f'Bearer {token}'} if token else {}
                ),
                timeout=120,
            ) as r:
                return bytes(r.read())
        except urllib.error.HTTPError as e:
            if not left or e.code not in (429, 500, 502, 503, 504):
                raise
            said = e.headers.get('Retry-After') or ''
            time.sleep(
                min(60, int(said)) if said.isdigit() else 45 // left
            )  # 15, 22, and 45 seconds
        except OSError:
            if not left:
                raise
            time.sleep(3)
        left -= 1


def patient(code: int, times: int) -> tuple[int | str, list[int]]:
    """Return what get() gives, and how long it waited, when a site says `code` so often.

    For the test. The second time the site itself says to wait 7 seconds.
    """
    waits: list[int] = []
    n = 0

    def urlopen(r: urllib.request.Request, timeout: int) -> io.BytesIO:  # noqa: ARG001 - what stands in for it takes what it takes
        nonlocal n
        n += 1
        if n <= times:
            says = email.message.Message()
            if n > 1:
                says['Retry-After'] = '7'
            raise urllib.error.HTTPError(r.full_url, code, '', says, None)
        return io.BytesIO(b'there')

    with (
        mock.patch.object(urllib.request, 'urlopen', urlopen),
        mock.patch.object(time, 'sleep', waits.append),
    ):
        try:
            return get('https://example.com/').decode(), waits
        except urllib.error.HTTPError as e:
            return e.code, waits


def host(g: str) -> str:
    """Return the site a library comes from."""
    return GOOGLE if g.startswith(('androidx', 'com.google.android')) else MAVEN


def place(g: str, a: str, v: str = '') -> str:
    """Return the address of a library, or of one version of it."""
    return f'{host(g)}{g.replace(".", "/")}/{a}/' + (f'{v}/{a}-{v}' if v else '')


# ---- versions


def order(v: str) -> list[tuple[int, int]]:
    """For sorting: 1.10 is after 1.9, and alpha, beta, rc come before the finished one."""
    return [
        (1, int(t)) if t.isdigit() else (0, {'alpha': -4, 'beta': -3, 'rc': -2}.get(t, -5))
        for t in re.findall(r'\d+|[a-z]+', v.lower())
    ] + [(0, 0)]


def finished(v: str) -> bool:
    """Say whether a version is a finished one."""
    return not re.search(r'[a-z]', v.lower())


def newest(now: str, there: list[str], broken: Collection[str] = ()) -> str:
    """Return the newest finished version.

    For one that isn't finished itself, the newest of any kind until there is one. broken: the ones
    left out. If it's one of those now, it goes back.
    """
    there = [v for v in there if v not in broken]
    if now in broken:
        before = [v for v in there if order(v) < order(now) and (finished(v) or not finished(now))]
        if not before:
            raise ValueError(f'{now} is left out, and there is no other')
        now = max(before, key=order)
    ok = [v for v in there if order(v) > order(now)]
    done = [v for v in ok if finished(v)]
    return max(done or ([] if finished(now) else ok) or [now], key=order)


# ---- what a library needs, as Gradle works it out


type Library = tuple[str, str, str]  # its group, name, and version
type Needs = tuple[list[Library], list[Library], str | None]  # what module() gives


@functools.lru_cache(None)
def module(g: str, a: str, v: str) -> Needs:
    """Return (what it needs, what it insists on for others, the file's kind or None).

    Both lists: (group, name, version).
    """
    base = place(g, a, v)
    try:
        d = json.loads(get(base + '.module'))
    except urllib.error.HTTPError as e:
        if e.code not in (403, 404):
            raise
        return pom(g, a, v)

    def ver(x: dict[str, Any]) -> str:
        return next(
            (
                str(x['version'][k])
                for k in ('strictly', 'requires', 'prefers')
                if k in x.get('version', {})
            ),
            '',
        )

    good: list[tuple[int, dict[str, Any]]] = []
    for x in d['variants']:
        t = x.get('attributes', {})
        kind = t.get('org.jetbrains.kotlin.platform.type', 'jvm')
        if t.get('org.gradle.category') == 'platform':
            good.append((0, x))
        elif (
            t.get('org.gradle.category', 'library') == 'library'
            and t.get('org.gradle.usage') == 'java-runtime'
            and kind in ('androidJvm', 'jvm')
        ):
            good.append(
                (
                    (kind == 'androidJvm') * 2
                    + (t.get('org.gradle.jvm.environment') == 'android')
                    + 1,
                    x,
                )
            )
    if not good:
        return pom(g, a, v)
    x = max(good, key=lambda y: y[0])[1]
    far = x.get('available-at')
    if far:
        return [(str(far['group']), str(far['module']), str(far['version']))], [], None

    def of(what: str) -> list[Library]:
        return [(str(y['group']), str(y['module']), ver(y)) for y in x.get(what, [])]

    needs, must = of('dependencies'), of('dependencyConstraints')
    files = [str(f['url']).rsplit('.', 1)[1] for f in x.get('files', [])]
    return needs, must, files[0] if files else None


@functools.lru_cache(None)
def raw(
    g: str, a: str, v: str
) -> tuple[dict[str, str], dict[tuple[str, str], str], list[Library], str]:
    """Return a pom: its names for versions, the versions it gives others, and what it needs."""
    pom = re.sub(rb'xmlns="[^"]+"', b'', get(place(g, a, v) + '.pom'), count=1)
    x = ET.fromstring(pom)  # noqa: S314 - from Google's and Maven's own places
    props: dict[str, str] = {}
    man: dict[tuple[str, str], str] = {}

    def text(s: str | None) -> str:
        return re.sub(r'\$\{([^}]+)\}', lambda m: props.get(m[1], m[0]), (s or '').strip())

    def named(d: ET.Element) -> Library:
        return (
            text(d.findtext('groupId')),
            text(d.findtext('artifactId')),
            text(d.findtext('version')),
        )

    p = x.find('parent')
    if p is not None:
        q = raw(*named(p))
        props.update(q[0])
        man.update(q[1])
    for e in x.findall('properties/*'):
        props[e.tag] = (e.text or '').strip()
    props.update({'project.version': v, 'project.groupId': g, 'version': v})

    for d in x.findall('dependencyManagement/dependencies/dependency'):
        k = named(d)
        if d.findtext('scope') == 'import':
            man.update(raw(*k)[1])
        else:
            man[k[:2]] = k[2]
    needs = [
        named(d)
        for d in x.findall('dependencies/dependency')
        if (d.findtext('scope') or 'compile').strip() in ('compile', 'runtime')
        and (d.findtext('optional') or '').strip() != 'true'
    ]
    return props, man, needs, (x.findtext('packaging') or 'jar').strip()


def pom(g: str, a: str, v: str) -> Needs:
    """Return what a library needs, by its pom."""
    _, man, needs, kind = raw(g, a, v)
    needs = [(x, y, (z or man.get((x, y), '')).strip('[]').split(',')[0]) for x, y, z in needs]
    return (
        needs,
        [(*k, z) for k, z in man.items()] if kind == 'pom' else [],
        None if kind == 'pom' else kind if kind == 'aar' else 'jar',
    )  # a pom with no file is a list of versions that go together


def resolve(
    roots: Mapping[tuple[str, str], str], about: Callable[[str, str, str], Needs] = module
) -> dict[tuple[str, str], tuple[str, str]]:
    """Every library the roots need, each in the highest version anything asks for.

    {(group, name): (version, kind)}.
    """
    want = dict(roots)
    must: dict[tuple[str, str], str] = {}
    before = None
    while True:
        seen: set[tuple[str, str]] = set()
        todo = list(roots)
        while todo:
            with cf.ThreadPoolExecutor(16) as x:
                got = list(x.map(lambda k: about(*k, want[k]), todo))
            seen.update(todo)
            more: list[tuple[str, str]] = []
            for needs, limits, _ in got:
                for g, a, v in limits:
                    if v and order(v) > order(must.get((g, a), '0')):
                        must[g, a] = v
                for g, a, v in needs:
                    if v and order(v) > order(want.get((g, a), '0')):
                        want[g, a] = v
                    if (g, a) not in want and (g, a) in must:
                        want[g, a] = must[g, a]
                    if (g, a) not in want:
                        raise ValueError(f'nothing says which version of {g}:{a}')
                    if (g, a) not in seen and (g, a) not in more:
                        more.append((g, a))
            todo = more
        higher = {k: v for k, v in must.items() if k in seen and order(v) > order(want[k])}
        if not higher:
            out = {k: (want[k], about(*k, want[k])[2]) for k in seen}
            if before == out:
                return {
                    k: (v, kind)
                    for k, (v, kind) in out.items()
                    if kind is not None and ':'.join(k) not in EMPTY
                }
            before = out  # once more: something may have moved up after it was looked at
        want.update(higher)


def listed() -> dict[tuple[str, str], tuple[str, str, str]]:
    """libs.txt: {(group, name): (version, kind, fingerprint)}."""
    out: dict[tuple[str, str], Library] = {}
    for x in LIBS.read_text(encoding='utf-8').splitlines():
        if x and not x.startswith('#'):
            c, kind, sha = x.split()
            g, a, v = c.split(':')
            out[g, a] = v, kind, sha
    return out


def in_use(have: dict[tuple[str, str], tuple[str, str, str]]) -> dict[tuple[str, str], str]:
    """Return {root: its version}.

    Some have nothing in them but a pointer to their Android part, and then only that one is in the
    list.
    """
    return {
        (g, a): next(have[g, a + x][0] for x in ('', '-android') if (g, a + x) in have)
        for g, a in (r.split(':') for r in ROOTS)
    }


def write_libs(roots: Mapping[tuple[str, str], str]) -> None:
    """Write libs.txt: these libraries and all they need, with their hashes."""
    found = resolve(roots)

    def line(k: tuple[str, str]) -> str:
        v, kind = found[k]
        return (
            f'{k[0]}:{k[1]}:{v} {kind} '
            f'{hashlib.sha256(get(place(*k, v) + "." + kind)).hexdigest()}'
        )

    with cf.ThreadPoolExecutor(8) as x:
        lines = list(x.map(line, sorted(found)))
    head = [x for x in LIBS.read_text(encoding='utf-8').splitlines() if x.startswith('#')]
    LIBS.write_text('\n'.join([*head, *lines]) + '\n', encoding='utf-8', newline='\n')


# ---- what's newer

LIST = (
    'https://dl.google.com/android/repository/'
    'repository2-3.xml'
)  # Google's list of build tools and platforms


def every(what: str, text: str) -> list[str]:
    """Return what the pattern's one group matches, each time it's in the text."""
    return [str(x) for x in re.findall(what, text)]


def packages() -> tuple[list[str], list[str]]:
    """Return the finished build tools and platforms in Google's list."""
    x = get(LIST).decode()
    return (
        every(r'remotePackage path="build-tools;(\d+\.\d+\.\d+)"', x),
        every(r'remotePackage path="platforms;android-(\d+(?:\.\d+)?)"', x),
    )


def agreed(names: list[str]) -> str | None:
    """What's wrong when one of these packages has a license nobody has agreed to on this computer.

    Agreeing is yours to do, never the script's. Google keeps an agreed license as the fingerprint
    of its text, with the spaces tidied like this.
    """
    x = ET.fromstring(get(LIST))  # noqa: S314 - Google's own list
    text = {
        said.get('id'): re.sub(
            r' +',
            ' ',
            re.sub(
                r'(?<!\n)\n(?!\n)',
                ' ',
                re.sub(r'(?<=\s)[ \t]*', '', (said.text or '').replace('\r', '')),
            ),
        ).strip()
        for said in x.iter('license')
    }
    yes = set(' '.join(f.read_text() for f in (SDK / 'licenses').glob('*')).split())
    for p in x.iter('remotePackage'):
        if p.get('path') in names:
            for u in p.iter('uses-license'):
                if (
                    hashlib.sha1(text[u.get('ref')].encode(), usedforsecurity=False).hexdigest()
                    not in yes
                ):
                    return (
                        f'{p.get("path")} has a license to agree to first: run '
                        f'{SDK / "cmdline-tools/latest/bin/sdkmanager.bat"} --licenses'
                    )
    return None


def actions() -> list[tuple[str, str]]:
    """{ (each ready-made step GitHub runs, its version) }. The lowest one, if two files differ."""
    found = {}
    for f in FLOWS:
        for name, v in re.findall(
            r'uses: (actions/[\w-]+)[\w/-]*@v(\d+)', f.read_text(encoding='utf-8')
        ):
            found[name] = min(v, found.get(name, v), key=int)
    return sorted(found.items())


def held() -> dict[str, dict[str, str]]:
    """Return the versions that are left out, and why."""
    its: dict[str, dict[str, str]] = {}
    if HELD.exists():
        its.update(json.loads(HELD.read_text(encoding='utf-8')))
    return its


def versions() -> tuple[list[tuple[str, str, str, str]], list[str]]:
    """[(part, its name, now, newest)] for everything, and a list of what couldn't be looked up."""
    skip = held()
    have, build = in_use(listed()), BUILD.read_text(encoding='utf-8')

    def root(r: str) -> tuple[str, str, str, list[str]]:
        g, a = r.split(':')
        return (
            'libraries',
            r,
            have[g, a],
            every(r'<version>([^<]+)', get(place(g, a) + 'maven-metadata.xml').decode()),
        )

    def npm(name: str) -> list[str]:
        """Its newest, and all the others only when one is left out: that's a long list."""
        return (
            [json.loads(get(f'https://registry.npmjs.org/-/package/{name}/dist-tags'))['latest']]
            if name.capitalize() not in skip and name not in skip
            else list(json.loads(get(f'https://registry.npmjs.org/{name}'))['versions'])
        )

    def electron() -> tuple[str, str, str, list[str]]:
        return (
            'electron',
            'Electron',
            every(r"(?m)^VERSION = '([^']+)'", GET.read_text(encoding='utf-8'))[0],
            npm('electron'),
        )

    def installer() -> tuple[str, str, str, list[str]]:
        return (
            'installer',
            'electron-builder',
            str(
                json.loads((INSTALLER / 'package.json').read_text(encoding='utf-8'))[
                    'devDependencies'
                ]['electron-builder']
            ),
            npm('electron-builder'),
        )

    def tools() -> tuple[str, str, str, list[str]]:
        return (
            'tools',
            'Android build tools',
            every(r'build-tools/([\d.]+)', build.split('TOOLS, PLATFORM', 1)[1])[0],
            packages()[0],
        )

    def platform() -> tuple[str, str, str, list[str]]:
        return (
            'tools',
            'Android platform',
            every(r'platforms/android-([\d.]+)', build.split('TOOLS, PLATFORM', 1)[1])[0],
            packages()[1],
        )

    def action(name: str, now: str) -> tuple[str, str, str, list[str]]:
        said = json.loads(get(f'https://api.github.com/repos/{name}/releases/latest'))
        last = int(sure(re.match(r'v(\d+)', said['tag_name']))[1])
        return 'actions', name, now, [str(v) for v in range(1, last + 1)]

    out: list[tuple[str, str, str, str]] = []
    wrong: list[str] = []
    with cf.ThreadPoolExecutor(8) as x:
        for f in [
            *(x.submit(checker, *c) for c in checkers()),
            x.submit(electron),
            x.submit(installer),
            *(x.submit(root, r) for r in ROOTS),
            x.submit(tools),
            x.submit(platform),
            *(x.submit(action, *a) for a in actions()),
        ]:
            try:
                part, name, now, there = f.result()
                out.append((part, name, now, newest(now, there, set(skip.get(name, {})))))
            except (OSError, KeyError, ValueError) as e:
                wrong.append(f'{type(e).__name__}: {e}')
    return out, wrong


def checkers() -> list[tuple[str, str, str]]:
    """Give what checks the code (standards.py), with the versions it has now.

    [(part, name, version)].
    """
    node = json.loads((PANE / 'package.json').read_text(encoding='utf-8'))['devDependencies']
    python = re.findall(r'(?m)^([\w-]+)==(\S+)', CHECKERS.read_text(encoding='utf-8'))
    others = json.loads(CHECKERS_LOCK.read_text(encoding='utf-8'))
    return [
        *(('checkers from npm', *x) for x in node.items()),
        *(('checkers from PyPI', *x) for x in python),
        *(('checkers', name, said['version']) for name, said in others.items()),
    ]


def checker(part: str, name: str, now: str) -> tuple[str, str, str, list[str]]:
    """Look up the versions there are of one of them."""
    skip = held().get(name, {})
    if part == 'checkers from npm':
        found = json.loads(
            get(f'https://registry.npmjs.org/{name}' + ('' if skip else '/latest'))
        )  # all of them is many megabytes
        versions = [str(v) for v in (found['versions'] if skip else [found['version']])]
    elif part == 'checkers from PyPI':
        found = json.loads(get(f'https://pypi.org/pypi/{name}/json'))
        versions = [str(v) for v in (found['releases'] if skip else [found['info']['version']])]
    else:
        url = json.loads(CHECKERS_LOCK.read_text(encoding='utf-8'))[name]['url']
        if url.startswith(MAVEN):
            listed_at = url.split('/{version}/')[0] + '/maven-metadata.xml'
            versions = every(r'<version>([^<]+)', get(listed_at).decode())
        else:
            repo = '/'.join(url.split('/')[3:5])
            # not only "latest": GitHub never calls an unfinished one that, and detekt's is one
            said = json.loads(get(f'https://api.github.com/repos/{repo}/releases?per_page=30'))
            versions = [re.sub(r'^\D+', '', release['tag_name']) for release in said]
    return part, name, now, versions


def report() -> list[tuple[str, str, str, str]]:
    """Say what is right, and what isn't."""
    out, wrong = versions()
    new = [x for x in out if x[2] != x[3]]
    for _, name, now, then in new:
        print(f'NEWER {name}: {now} -> {then}')
    for w in wrong:
        print(f'COULD NOT LOOK: {w}')
    for name, v in held().items():
        for n, why in v.items():
            print(f'Left out: {name} {n}, which broke this: {why}')
    if not new and not wrong:
        print(f'The study pane has the newest of everything: {len(out)} parts looked at')
    return new


# ---- a version that breaks something


def around(name: str, broken: dict[str, str]) -> str:
    """Return what to ask GitHub's steps for: the newest, or any but these.

    The newest of what's left is taken, so a newer one than those counts at once.
    """
    out = sorted(broken, key=order)
    if not out:
        return NAMES[name]
    between = [f'>{a} <{b}' for a, b in itertools.pairwise(out)]
    return ' || '.join([f'<{out[0]}', *between, f'>{out[-1]}'])


def hold(name: str, version: str, why: str) -> None:
    """Leave a version out, and write down why."""
    out = held()
    out.setdefault(name, {})[version] = why
    HELD.write_text(json.dumps(out, indent=1) + '\n', encoding='utf-8', newline='\n')
    if re.search(rf'(?m)^{name}\b', NEEDS.read_text(encoding='utf-8')):
        swap(
            [NEEDS],
            rf'^{name}\b.*',
            name + ','.join(f'!={v}' for v in sorted(out[name], key=order)),
        )


# ---- taking it


def run(*a: str | Path) -> None:
    """Run a program, and raise what it said if it fails."""
    p = subprocess.run(
        [str(x) for x in a],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        text=True,
        encoding='utf-8',
        errors='replace',
        check=False,
    )
    if p.returncode:
        raise ValueError(' | '.join(p.stdout.splitlines()[-5:])[:500])


def swap(files: list[Path], old: str, new: str) -> None:
    """Replace a pattern in these files."""
    for f in files:
        text = f.read_text(encoding='utf-8')
        if (changed := re.sub(old, new, text, flags=re.MULTILINE)) != text:
            f.write_text(changed, encoding='utf-8', newline='\n')


def electron(new: list[tuple[str, str, str, str]]) -> None:
    """Take this version of Electron."""
    swap([GET], r"^VERSION = '[^']+'", f"VERSION = '{new[0][3]}'")
    if (
        not ON_GITHUB and (PROGRAM / 'version').exists()
    ):  # the one for trying the pane from here. Close that pane first
        run(sys.executable, GET, AWAY / 'electron')


def installer(new: list[tuple[str, str, str, str]]) -> None:
    """Take this version of what makes the installer."""
    run(sys.executable, PACKAGE, 'lock', new[0][3])


def libraries(new: list[tuple[str, str, str, str]]) -> None:
    """Take these versions of the Android app's libraries."""
    newer = {(g, a): v for _, n, _, v in new for g, a in [n.split(':')]}
    write_libs({**in_use(listed()), **newer})


def tools(new: list[tuple[str, str, str, str]]) -> None:
    """Take these versions of the Android build tools."""
    want = [f'build-tools;{v}' if 'build' in n else f'platforms;android-{v}' for _, n, _, v in new]
    wrong = agreed(want)
    if wrong is not None:
        raise ValueError(wrong)
    if not ON_GITHUB:  # there, what gets the app's parts goes by build_app.py
        run(
            SDK / 'cmdline-tools/latest/bin/android.exe',
            f'--sdk={SDK}',
            'sdk',
            'install',
            *(w.replace(';', '/') for w in want),
        )
    for _, n, now, v in new:
        folder = ('build-tools/', 'platforms/android-')['platform' in n]
        if not ON_GITHUB and not (SDK / (folder + v)).exists():
            raise ValueError(f'{folder}{v} was not installed')
        swap([BUILD], re.escape(folder + now) + r'\b', folder + v)


def steps(new: list[tuple[str, str, str, str]]) -> None:
    """Take these versions of GitHub's steps."""
    if not ON_GITHUB:  # a run can't change its own steps
        for _, name, _, v in new:
            swap(FLOWS, rf'(uses: {name}(?:/[\w-]+)?@v)\d+', rf'\g<1>{v}')


def npm_checkers(new: list[tuple[str, str, str, str]]) -> None:
    """Take newer checkers from npm, and write down every part of them with its fingerprint."""
    file = PANE / 'package.json'
    said = json.loads(file.read_text(encoding='utf-8'))
    said['devDependencies'].update({name: version for _, name, _, version in new})
    with tempfile.TemporaryDirectory() as t:
        at = Path(t) / 'package.json'
        at.write_text(json.dumps(said, indent=2) + '\n', encoding='utf-8', newline='\n')
        program = sure(shutil.which('npm'))
        run(
            'cmd' if os.name == 'nt' else 'env',
            *(['/c'] if os.name == 'nt' else []),
            program,
            '--prefix',
            t,
            'install',
            '--package-lock-only',
            '--ignore-scripts',
            '--no-audit',
            '--no-fund',
        )
        parts = json.loads((Path(t) / 'package-lock.json').read_text(encoding='utf-8'))
        for p in parts['packages'].values():
            p.pop('deprecated', None)
            p.pop('funding', None)
        shutil.copyfile(at, file)
    lock = json.dumps(parts, indent=1) + '\n'
    (PANE / 'package-lock.json').write_text(lock, encoding='utf-8', newline='\n')


def python_checkers(new: list[tuple[str, str, str, str]]) -> None:
    """Take newer checkers from PyPI."""
    for _, name, _, version in new:
        swap([CHECKERS], rf'^{re.escape(name)}==.*', f'{name}=={version}')


def other_checkers(new: list[tuple[str, str, str, str]]) -> None:
    """Take newer checkers from Maven and GitHub, each with its fingerprint."""
    lock = json.loads(CHECKERS_LOCK.read_text(encoding='utf-8'))
    for _, name, _, version in new:
        its = lock[name]
        its['sha256'] = hashlib.sha256(get(its['url'].format(version=version))).hexdigest()
        its['version'] = version
    CHECKERS_LOCK.write_text(json.dumps(lock, indent=2) + '\n', encoding='utf-8', newline='\n')


def latest() -> None:
    """Take the newest of everything.

    What can't be had now stays as it was, and that's said: a build never waits for it.
    """
    new = report()
    for part, take in (
        ('electron', electron),
        ('installer', installer),
        ('libraries', libraries),
        ('tools', tools),
        ('actions', steps),
        ('checkers from npm', npm_checkers),
        ('checkers from PyPI', python_checkers),
        ('checkers', other_checkers),
    ):
        some = [x for x in new if x[0] == part]
        if some:
            try:
                take(some)
            except (OSError, ValueError, KeyError) as e:
                print(f'STAYS AS IT WAS, {part}: {e}')


# ---- its own tests

ASKS = 'python3 tools/build/updates.py libs'  # how a run on GitHub asks for this


def libs() -> int:
    """Work libs.txt out again, say what's different, and return how much that is."""
    have = listed()
    now = {k: v[:2] for k, v in have.items()}
    found = resolve(in_use(have))
    bad = [
        f'{":".join(k)}: libs.txt has {now.get(k)}, worked out {found.get(k)}'
        for k in sorted(set(found) | set(now))
        if found.get(k) != now.get(k)
    ]
    print('\n'.join(bad) or f'libs.txt comes out the same: {len(now)} parts')
    return len(bad)


def trials() -> tuple[str, str]:
    """Return what taking a newer version changes, on copies."""
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / 'a.txt'
        f.write_text(
            "TOOLS = SDK / 'build-tools/37.0.0', 'build-tools/37.0.01'\n      - uses: "
            'actions/cache/restore@v5\n      - uses: actions/cached@v5\n',
            encoding='utf-8',
        )
        swap([f], re.escape('build-tools/37.0.0') + r'\b', 'build-tools/38.0.0')
        swap([f], r'(uses: actions/cache(?:/[\w-]+)?@v)\d+', r'\g<1>6')
        return (
            f.read_text(encoding='utf-8'),
            (
                "TOOLS = SDK / 'build-tools/38.0.0', 'build-tools/37.0.01'\n      - uses: "
                'actions/cache/restore@v6\n      - uses: actions/cached@v5\n'
            ),
        )


def test() -> None:
    """Check this script on made-up cases."""
    bad = []

    def same(
        a: dict[tuple[str, str], tuple[str, str]] | list[str | tuple[int | str, list[int]]] | str,
        b: dict[tuple[str, str], tuple[str, str]] | list[str | tuple[int | str, list[int]]] | str,
        what: str,
    ) -> None:
        if a != b:
            bad.append(f'{what}: {a!r}, not {b!r}')

    same(
        newest('1.7.0', ['1.7.0', '1.7.1', '1.8.0-rc01', '1.10.0']),
        '1.10.0',
        'the newest finished one',
    )
    same(
        newest('1.0.0', ['1.0.0', '1.1.0-alpha14']),
        '1.0.0',
        'a finished one never moves to a test version',
    )
    same(
        newest('1.0.0-beta01', ['1.0.0-alpha19', '1.0.0-beta01', '1.0.0-beta02', '1.1.0-alpha01']),
        '1.1.0-alpha01',
        'a test version moves to the newest one',
    )
    same(
        newest('1.0.0-beta01', ['1.0.0', '1.1.0-alpha01']),
        '1.0.0',
        'and to a finished one as soon as there is one',
    )
    same(newest('36', ['36', '37.0', '37.2']), '37.2', 'platforms')
    four = ['1.0', '1.1', '2.0-beta1', '2.0']
    same(
        [
            newest('1.1', four, {'2.0'}),
            newest('2.0', four, {'2.0'}),
            newest('2.0', [*four, '2.1'], {'2.0'}),
            newest('1.1', [*four, '2.1'], {'2.0'}),
        ],
        ['1.1', '1.1', '2.1', '2.1'],
        'one that broke something is left out, and the next one is taken again',
    )
    same(
        [
            around('Node', {}),
            around('Python', {}),
            around('Node', {'27.0.0': 'x'}),
            around('Java', {'27.0.2': 'x', '27.0.0': 'y'}),
        ],
        ['latest', '3.x', '<27.0.0 || >27.0.0', '<27.0.0 || >27.0.0 <27.0.2 || >27.0.2'],
        'what GitHub is asked for',
    )
    books = {
        'app 1': ([('g', 'a', '1.0'), ('g', 'b', '1.0')], [], 'aar'),
        'a 1.0': ([('g', 'c', '1.0')], [], 'jar'),
        'b 1.0': ([('g', 'c', '1.2')], [('g', 'a', '1.1'), ('g', 'unused', '9')], 'jar'),
        'a 1.1': ([('g', 'c', '1.0'), ('g', 'd-all', '2')], [], 'jar'),
        'c 1.0': ([('g', 'old', '1')], [], 'jar'),
        'c 1.2': ([], [], 'jar'),
        'd-all 2': ([('g', 'd-android', '2')], [], None),
        'd-android 2': ([], [], 'aar'),
        'old 1': ([], [], 'jar'),
    }
    same(
        resolve({('g', 'app'): '1'}, lambda _, a, v: books[f'{a} {v}']),
        {
            ('g', 'app'): ('1', 'aar'),
            ('g', 'a'): ('1.1', 'jar'),
            ('g', 'b'): ('1.0', 'jar'),
            ('g', 'c'): ('1.2', 'jar'),
            ('g', 'd-android'): ('2', 'aar'),
        },
        'the highest version asked for, what that one needs, and nothing left over from the '
        'lower one',
    )
    same(
        [patient(429, 2), patient(503, 9), patient(404, 1)],
        [('there', [15, 7]), (503, [15, 7, 7]), (404, [])],
        'a site that is asked too often is asked again after a while, and one that has '
        'nothing is not',
    )
    same(*trials(), 'only that version, and nothing that begins like it')
    same(
        [n for n, _ in actions() if not n.startswith('actions/')]
        + [
            f.name
            for f in FLOWS
            if re.search(r'\buses: (?!actions/|\./)', f.read_text(encoding='utf-8'))
        ],
        [],
        "only GitHub's own steps",
    )
    same(
        [f.name for f in FLOWS if ASKS in f.read_text(encoding='utf-8')],
        ['tests.yml'],
        'GitHub works libs.txt out again, since this has no internet',
    )
    print('\n'.join(bad) or 'updates.py: all passed')
    sys.exit(1 if bad else 0)


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a == ['test']:
        test()
    elif a == ['libs']:
        sys.exit(1 if libs() else 0)
    elif a == ['latest']:
        latest()
    elif len(a) == 4 and a[0] == 'hold':
        hold(*a[1:])
    elif a == ['names']:
        for n in NAMES:
            print(f'{n.lower()}={around(n, held().get(n, {}))}')
    elif not a:
        report()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

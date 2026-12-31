"""Keep the study pane made of the newest of everything that has been out for 3 days.

Nobody picks a version: every build looks for the newest of Electron, what makes its installer,
Google's libraries in the Android app, the Android build tools, what checks its code
(standards.py), what the tests need of Python, the Java, Python, and Node that GitHub sets up, and
the ready-made steps it runs (actions). It takes the newest one that's been out for 3 days
(the human developer's choice, 2026.12.29). A version that was tampered with, or that breaks what
uses it, is mostly found and taken away within days.

KEEP IT THIS WAY. It's on purpose: don't put a version, a range, or a lock on anything "to be
safe", and don't make the wait longer or shorter.

    python tools/build/updates.py                      what's newer than what the last build had,
        what waits, and what has a known security flaw (seconds; changes nothing)
    python tools/build/updates.py latest         take the newest of everything that has waited.
        tools/release/github.py check does it first, and so does GitHub each night
    python tools/build/updates.py flaws          only the known security flaws in what's used
    python tools/build/updates.py let-in <name> <version> <why> <yes>     take one version without
        the wait, such as one that corrects a security flaw. <yes> is what the human developer
        said, and when: without their yes, it waits
    python tools/build/updates.py hold <name> <version> <why>     leave out one version that breaks
        something. <name> as this script says it
    python tools/build/updates.py set-up         only the Java, Python, Node, and Android Lint that
        GitHub sets up. A run's first job does it, before it sets them up
    python tools/build/updates.py names          which ones those are now
    python tools/build/updates.py libs           whether libs.txt comes out the same when it's
        worked out again, from Google's and Maven's lists. GitHub does it at every run
    python tools/build/updates.py test           its own test cases, without the internet

What a build got is written down (VERSION in get_program.py, libs.txt, build_app.py, installer/,
set.up.json), with fingerprints where there are any, so all the computers of one run use the same,
and it can be looked up what a release had in it. Every test runs on just that before it's
released: when a new version breaks one, there's no release, and what's on your devices stays.

The wait:
- The day a version came out is what its maker's own server says. If that says none, the version
  waits until it's let in. It's never guessed. Google's list of Android tools has no days, so
  there it's when the file was put on its server. pip and npm wait by themselves.
- The time now comes from a server too, so a wrong clock on this computer changes nothing.
- What's in use stays, also when it's younger than 3 days: a version never goes back by itself.
  One that its maker has taken away since is said.
- updates.let.in.json keeps each version that was let in, with why, and the yes.

When a new version breaks something: first try to make the pane work with it. If that can't be
done, `hold` it, with why. updates.held.json is the note of which versions broke what. Only that
very version is left out: builds go on with the newest one that works, look again every time, and
take the newest again by themselves as soon as it's another one than the one that broke. One that's
held is never let in.

A tool can ask for an older line of another part, whose known security flaws are only corrected in
a newer line. `overrides` in its package.json then has npm take the newer one, from the corrected
version on, and it goes up and waits 3 days like everything else (the human developer, 2026.12.30:
"Always the newest"). Those lines COME OUT AGAIN once the tool asks for a corrected version itself:
electron-builder for the ones in installer/package.json, c8's parts for the ones in package.json.
Each report looks, and says NOT NEEDED ANYMORE.

What can't wait: GitHub's own computers, with what they have on them and get from Ubuntu, the
virtual tablet and its tools, which Google offers only as the newest, and the corrections within
one version of GitHub's steps: v7 is always the newest 7.

What counts as the newest: the newest finished version. A library that has only test versions so
far (Google's PDF library, for now) moves to its newest one, until it has a finished one. The
libraries the app itself uses are in ROOTS; everything else in libs.txt is what those need, in the
versions they ask for, worked out as Google's own build tool does.

Everything comes from the maker's own server: dl.google.com, repo1.maven.org, npm, PyPI,
nodejs.org, adoptium.net, and github.com.
"""

import concurrent.futures as cf
import dataclasses
import datetime as dt
import email.message
import email.utils
import functools
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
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
LET_IN = PANE / 'tools/build/updates.let.in.json'  # { name: { version: { why, yes } } }
BAD = ('critical', 'high', 'medium', 'low')  # how bad a security flaw is, the worst first
SET_UP = PANE / 'tools/build/set.up.json'  # what .github sets up on each computer
WAIT = dt.timedelta(days=3)  # how long a version has been out before it's taken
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
NPM, GITHUB = 'https://registry.npmjs.org', 'https://api.github.com'
NODE = 'https://nodejs.org/dist/index.json'
PYTHON = 'https://raw.githubusercontent.com/actions/python-versions/main/versions-manifest.json'
JAVA = (
    'https://api.adoptium.net/v3/assets/version/%5B{},100.0%5D?project=jdk&vendor=eclipse'
    '&heap_size=normal&os=linux&architecture=x64&image_type=jdk&release_type=ga&jvm_impl=hotspot'
    '&sort_method=DEFAULT&sort_order=DESC&page_size=20'
)  # what actions/setup-java asks


def ask[T](url: str, take: Callable[[Any], T], method: str = 'GET', packed: bool = False) -> T:
    """Return what `take` makes of a site's answer, again if the connection drops.

    packed: the site may send it compressed.
    """
    # a connection can drop now and then, and a site can be asked too often: GitHub's computers
    # share an address, and with it how often it can be asked
    token = os.environ.get('GH_TOKEN', '') if url.startswith(f'{GITHUB}/') else ''
    left = 3
    while True:
        try:
            with urllib.request.urlopen(  # noqa: S310 - only the addresses at the top of this file
                urllib.request.Request(  # noqa: S310 - the same
                    url,
                    headers={
                        'User-Agent': 'updates.py',  # Java's site refuses Python's own name
                        **({'Accept-Encoding': 'gzip'} if packed else {}),
                        **({'Authorization': f'Bearer {token}'} if token else {}),
                    },
                    method=method,
                ),
                timeout=120,
            ) as r:
                return take(r)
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


def get(url: str) -> bytes:
    """Return what's at an address."""
    return ask(url, lambda r: bytes(r.read()))


def answer(url: str) -> Any:  # noqa: ANN401 - whatever a site's list has in it
    """Return a list that's at an address. Some are many megabytes, so they come compressed."""
    text = ask(url, lambda r: bytes(r.read()), packed=True)
    return json.loads(gzip.decompress(text) if text.startswith(b'\x1f\x8b') else text)


def said_time(url: str, name: str) -> dt.datetime | None:
    """Return a time that a site says about an address, without getting what's there."""
    text = ask(url, lambda r: r.headers.get(name), 'HEAD')
    return email.utils.parsedate_to_datetime(text) if text else None


@functools.lru_cache(None)
def today() -> dt.datetime:
    """Return the time now, by Maven's server. This computer's own clock can be wrong."""
    now = said_time(MAVEN, 'Date')
    if now is None:
        raise ValueError(f'{MAVEN} does not say what time it is')
    return now


def moment(text: str) -> dt.datetime:
    """Return the time that a list has as text, such as 2026-12-29T10:00:00Z."""
    return dt.datetime.fromisoformat(text)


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
    return not re.search(r'[a-z]', v.lower().removesuffix('.lts'))  # Java's LTS is finished too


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


type Day = Callable[[str], dt.datetime | None]  # when a version came out, or None if nobody says


@dataclasses.dataclass(frozen=True)
class Part:
    """Something the pane is made of, built with, or tested with."""

    kind: str  # which of latest()'s ways takes it
    name: str
    now: str  # the version in use
    there: list[str]  # the versions there are, without what was taken away
    day: Day


def old_enough(day: dt.datetime | None) -> bool:
    """Say whether what came out then has been out long enough."""
    return day is not None and today() - day >= WAIT


def choose(
    its: Part, broken: Collection[str] = (), let: Collection[str] = ()
) -> tuple[str, list[tuple[str, dt.datetime | None]]]:
    """Return the version to use, and the newer ones that wait, with their day.

    broken: the ones left out. let: the ones that needn't wait.
    """
    there, waits = its.there, list[tuple[str, dt.datetime | None]]()
    while (then := newest(its.now, there, broken)) != its.now and then not in let:
        day = its.day(then)
        if old_enough(day):
            break
        waits.append((then, day))
        # only what's before it: else a library would go to the next test version while its
        # finished one waits, and never come back to that
        there = [v for v in there if order(v) < order(then)]
    return then, waits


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


def packages(what: str) -> tuple[list[str], Day]:
    """Return the finished versions of a part of Google's list, and since when each is there.

    The list has no days, so it's when the newest of a version's files was put on the server.
    what: as in the list, up to the number, such as build-tools;
    """
    x = ET.fromstring(get(LIST))  # noqa: S314 - Google's own list
    files: dict[str, list[str]] = {}
    for p in x.iter('remotePackage'):
        path = p.get('path') or ''
        if re.fullmatch(re.escape(what) + r'\d+(\.\d+)*', path):
            files[path.removeprefix(what)] = [
                u.text or ''
                for a in p.iter('archive')
                if a.findtext('host-os') in (None, 'linux', 'windows')
                for u in a.findall('complete/url')
            ]

    def day(v: str) -> dt.datetime | None:
        days = [said_time(LIST.rsplit('/', 1)[0] + '/' + u, 'Last-Modified') for u in files[v]]
        known = [d for d in days if d is not None]
        return max(known) if known and len(known) == len(days) else None

    return list(files), day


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


def noted[T](file: Path, _: type[T]) -> dict[str, dict[str, T]]:
    """Return what a note says of versions: {name: {version: what}}."""
    its: dict[str, dict[str, T]] = {}
    if file.exists():
        its.update(json.loads(file.read_text(encoding='utf-8')))
    return its


def held() -> dict[str, dict[str, str]]:
    """Return the versions that are left out, and why."""
    return noted(HELD, str)


def let_in() -> dict[str, dict[str, dict[str, str]]]:
    """Return the versions that needn't wait, with why, and the human developer's yes."""
    return noted(LET_IN, dict[str, str])


def about(note: Mapping[str, Collection[str]], name: str) -> set[str]:
    """Return the versions that a note has of this name. Electron is electron in npm's lists."""
    return {v for n, its in note.items() if n.lower() == name.lower() for v in its}


# ---- which versions there are, and since when, by each maker's own server


@functools.lru_cache(None)
def npm_all(name: str) -> tuple[list[str], dict[str, str]]:
    """Return npm's versions of something, without what was taken away, and when each came.

    Many megabytes for some, so only when there's something new.
    """
    said = answer(f'{NPM}/{name}')
    good = [str(v) for v, its in said['versions'].items() if not its.get('deprecated')]
    return good, {str(v): str(day) for v, day in said['time'].items()}


def npm_day(name: str, version: str) -> dt.datetime | None:
    """Return when a version came to npm."""
    text = npm_all(name)[1].get(version)
    return None if text is None else moment(text)


def npm_part(kind: str, name: str, now: str, package: str = '') -> Part:
    """Look up something from npm.

    Never one after what its maker calls the latest, unless it was let in: that can be another
    line, or one that was called back.
    """
    package = package or name
    last = answer(f'{NPM}/-/package/{package}/dist-tags')['latest']
    let = about(let_in(), name)
    if last == now and not let and now not in about(held(), name):
        return Part(kind, name, now, [now], lambda _: None)
    there = [v for v in npm_all(package)[0] if order(v) <= order(last) or v in let]
    return Part(kind, name, now, there, functools.partial(npm_day, package))


@functools.lru_cache(None)
def pip_finds(file: Path) -> dict[str, str]:
    """Return what pip would install now of a list, and of all it needs: {name: version}.

    pip does the waiting, by when each file came to PyPI. It leaves out what was taken back, and
    what has no file for this Python yet. Nothing is installed, and no code of a package is run.
    """
    skip = held()
    asks = [
        name + ','.join(f'!={v}' for v in sorted(about(skip, name))) for name in first_names(file)
    ]
    report = run(
        *(sys.executable, '-m', 'pip', 'install', '--dry-run', '--ignore-installed', '--quiet'),
        *('--disable-pip-version-check', '--only-binary=:all:', '--report=-'),
        f'--uploaded-prior-to={today() - WAIT:%Y-%m-%dT%H:%M:%SZ}',
        *asks,
    )
    return {
        re.sub(r'[-_.]+', '-', its['metadata']['name']).lower(): str(its['metadata']['version'])
        for its in json.loads(report[report.index('{') :])['install']
    }


ONE_PIP = threading.Lock()  # so that it's asked once for a list, and not once for each name in it


def pypi_part(kind: str, name: str, now: str) -> Part:
    """Look up something from PyPI. What pip finds has waited."""
    with ONE_PIP:
        found = pip_finds(PYTHON_LISTS[kind]()).get(name, now)
    return Part(kind, name, now, [now, found, *about(let_in(), name)], lambda _: today() - WAIT)


def maven_part(kind: str, name: str, now: str, g: str, a: str) -> Part:
    """Look up a library from Google or Maven. A version's day is when its pom was put there."""
    there = every(r'<version>([^<]+)', get(place(g, a) + 'maven-metadata.xml').decode())
    return Part(
        kind, name, now, there, lambda v: said_time(place(g, a, v) + '.pom', 'Last-Modified')
    )


def releases(repo: str) -> list[dict[str, Any]]:
    """Return a repo's last releases on GitHub that are out."""
    said = answer(f'{GITHUB}/repos/{repo}/releases?per_page=100')
    return [r for r in said if not r.get('draft')]


def github_part(kind: str, name: str, now: str, url: str) -> Part:
    """Look up a file of a repo's releases. Its day is the file's, or the release's if later."""
    days = {}
    for r in releases('/'.join(url.split('/')[3:5])):
        v = re.sub(r'^\D+', '', r['tag_name'])
        file = url.format(version=v).rsplit('/', 1)[1]
        for a in r['assets']:
            if a['name'] == file:
                days[v] = max(moment(r['published_at']), moment(a['updated_at']))
    return Part(kind, name, now, list(days), days.get)


def action_part(name: str, now: str) -> Part:
    """Look up a step of GitHub's. v7 came out with the first release that begins with 7."""
    days: dict[str, dt.datetime] = {}
    for r in releases(name):
        m = re.match(r'v(\d+)\b', r['tag_name'])
        if m and not r.get('prerelease'):
            day = moment(r['published_at'])
            days[m[1]] = min(day, days.get(m[1], day))
    return Part('actions', name, now, list(days), days.get)


def java_part(now: str) -> Part:
    """Look up Java, as actions/setup-java does."""
    days = {
        r['version_data']['semver']: moment(r['binaries'][0]['updated_at'])
        for r in answer(JAVA.format(now.split('.', 1)[0]))
        if r['binaries']
    }
    return Part('set up', 'Java', now, list(days), days.get)


def python_part(now: str) -> Part:
    """Look up the Python that actions/setup-python has, and since when."""
    tags = {
        r['version']: r['release_url'].rsplit('/', 1)[1] for r in answer(PYTHON) if r['stable']
    }
    came = {r['tag_name']: moment(r['published_at']) for r in releases('actions/python-versions')}
    return Part('set up', 'Python', now, list(tags), lambda v: came.get(tags[v]))


def node_part(now: str) -> Part:
    """Look up Node. Its list has only the day, so that day counts from its end."""
    days = {
        n['version'].removeprefix('v'): moment(n['date'] + 'T00:00:00Z') + dt.timedelta(days=1)
        for n in answer(NODE)
    }
    return Part('set up', 'Node', now, list(days), days.get)


def sdk_part(kind: str, name: str, now: str, what: str) -> Part:
    """Look up a part of Android's tools."""
    return Part(kind, name, now, *packages(what))


def set_up() -> dict[str, str]:
    """Return what .github sets up on each computer: {name: version}."""
    return dict(json.loads(SET_UP.read_text(encoding='utf-8')))


def lookups() -> list[tuple[str, str, Callable[[], Part]]]:
    """Return everything there is to look up: (kind, name, how)."""
    have, build = in_use(listed()), BUILD.read_text(encoding='utf-8')
    build = build.split('TOOLS, PLATFORM', 1)[1]
    part = functools.partial
    program = every(r"(?m)^VERSION = '([^']+)'", GET.read_text(encoding='utf-8'))[0]
    maker = builder_now()
    tool = every(r'build-tools/([\d.]+)', build)[0]
    platform = every(r'platforms/android-([\d.]+)', build)[0]
    ours = set_up()
    return [
        *((kind, name, part(checker, kind, name, now)) for kind, name, now in checkers()),
        ('electron', 'Electron', part(npm_part, 'electron', 'Electron', program, 'electron')),
        ('installer', 'electron-builder', part(npm_part, 'installer', 'electron-builder', maker)),
        *(
            (kind, name, part(npm_part, kind, name, now))
            for kind in (INSTALLS, CHECKS)
            for name, now in raised(kind)
        ),
        *(('libraries', r, part(maven_part, 'libraries', r, have[k], *k)) for r, k in rooted()),
        ('tools', TOOL, part(sdk_part, 'tools', TOOL, tool, 'build-tools;')),
        ('tools', SYSTEM, part(sdk_part, 'tools', SYSTEM, platform, 'platforms;android-')),
        *(('actions', name, part(action_part, name, now)) for name, now in actions()),
        ('set up', 'Java', part(java_part, ours['Java'])),
        ('set up', 'Python', part(python_part, ours['Python'])),
        ('set up', 'Node', part(node_part, ours['Node'])),
        ('set up', LINT, part(sdk_part, 'set up', LINT, ours[LINT], 'cmdline-tools;')),
    ]


TOOL, SYSTEM, LINT = 'Android build tools', 'Android platform', 'Android Lint'


def rooted() -> list[tuple[str, tuple[str, str]]]:
    """Return the app's own libraries: (its name, (group, name))."""
    return [(r, (g, a)) for r in ROOTS for g, a in [r.split(':')]]


INSTALLS, CHECKS = 'installer', 'checkers from npm'  # the two kinds with a list of npm's


def of_npm(kind: str) -> tuple[Path, Path]:
    """Return the package.json of a kind, and the list of every part of it."""
    at = INSTALLER if kind == INSTALLS else PANE
    return at / 'package.json', at / 'package-lock.json'


def builder_now() -> str:
    """Return the electron-builder in use."""
    its = json.loads(of_npm(INSTALLS)[0].read_text(encoding='utf-8'))
    return str(its['devDependencies']['electron-builder'])


def overridden(asks: str) -> dict[str, tuple[str, str, str]]:
    """Return what a package.json has npm raise: {its key: (name, only for what, from when on)}.

    "semver@~7.7.3": ">=7.8.6" is one, for those that ask for ~7.7.3 of it.
    """
    out: dict[str, tuple[str, str, str]] = {}
    for key, range_ in json.loads(asks).get('overrides', {}).items():
        name, _, which = str(key).partition('@')
        out[str(key)] = name, which, str(range_).removeprefix('>=')
    return out


def raised(kind: str) -> list[tuple[str, str]]:
    """Return the parts of a kind that npm is told to raise, with the version in use."""
    package_, lock = of_npm(kind)
    there = parts_of(lock)
    names = {name for name, _, _ in overridden(package_.read_text(encoding='utf-8')).values()}
    return [(name, max(there[name], key=order)) for name in sorted(names & there.keys())]


def reaches(which: str, corrected: str) -> bool:
    """Say whether what a tool asks for can be the corrected version, or a later one.

    A form that isn't known here can't, so the line that raises it stays.
    """
    for one in which.split('||'):
        m = re.fullmatch(r'\s*(\^|~|>=|)\s*(\d+(?:\.\d+)*)\s*', one)
        if m is None:
            continue
        its, than = m[2].split('.'), corrected.split('.')
        same = {'^': 1 if its[0] != '0' else 2, '~': 2}.get(m[1], 3)
        if m[1] == '>=' or order(m[2]) >= order(corrected) or its[:same] == than[:same]:
            return True
    return False


def needless(kind: str) -> list[str]:
    """Return the lines of `overrides` that can come out: nobody asks for less anymore."""
    package_, lock = of_npm(kind)
    its = overridden(package_.read_text(encoding='utf-8'))
    if not its or not lock.exists():
        return []
    asked = asked_by(json.loads(lock.read_text(encoding='utf-8')))

    def line(text: str) -> str:
        return re.sub(r'\D*(\d+).*', r'\1', text)  # 7 for ~7.7.3

    return [
        key
        for key, (name, only, corrected) in its.items()
        if all(
            reaches(which, corrected)
            for _, _, n, which in asked
            if n == name and (not only or line(which) == line(only))
        )
    ]


@dataclasses.dataclass
class Found:
    """What came of looking everything up."""

    parts: list[tuple[str, str, str, str]]  # (kind, name, now, the version to use)
    waits: list[tuple[str, str, dt.datetime | None]]  # (name, version, since when it's out)
    gone: list[tuple[str, str]]  # (name, version): in use, and taken away by its maker
    wrong: list[str]  # what couldn't be looked up


def versions(only: str = '') -> Found:
    """Look everything up, or only one kind."""
    out = Found([], [], [], [])
    skip, let = held(), let_in()
    with cf.ThreadPoolExecutor(8) as x:
        for name, f in [(n, x.submit(how)) for kind, n, how in lookups() if only in ('', kind)]:
            try:
                its = f.result()
                then, waits = choose(its, about(skip, name), about(let, name))
            except (OSError, KeyError, ValueError) as e:
                out.wrong.append(f'{name}: {type(e).__name__}: {e}')
                continue
            out.parts.append((its.kind, name, its.now, then))
            out.waits += [(name, v, day) for v, day in waits]
            if its.now not in its.there:
                out.gone.append((name, its.now))
    return out


def checkers() -> list[tuple[str, str, str]]:
    """Give what checks the code (standards.py), and what the tests need, with their versions.

    [(part, name, version)].
    """
    node = json.loads((PANE / 'package.json').read_text(encoding='utf-8'))['devDependencies']
    others = json.loads(CHECKERS_LOCK.read_text(encoding='utf-8'))
    return [
        *(('checkers from npm', *x) for x in node.items()),
        *(('checkers from PyPI', *x) for x in python_list(CHECKERS)),
        *(('needs of the tests', *x) for x in python_list(NEEDS)),
        *(('checkers', name, said['version']) for name, said in others.items()),
    ]


THEIRS = '# what those need, by pip'  # in a list for pip, before what nobody here chose


def python_list(file: Path) -> list[tuple[str, str]]:
    """Return what a list for pip has: (name, version)."""
    found = re.finditer(r'(?m)^([\w.-]+)==(\S+)', file.read_text(encoding='utf-8'))
    return [(str(m[1]), str(m[2])) for m in found]


def first_names(file: Path) -> list[str]:
    """Return the names in a list for pip that were chosen, without what those need."""
    chosen = file.read_text(encoding='utf-8').split(THEIRS, maxsplit=1)[0]
    return every(r'(?m)^([\w.-]+)==', chosen)


# by the kind of part. Looked up when it's asked, since the tests have lists of their own
PYTHON_LISTS: dict[str, Callable[[], Path]] = {
    'checkers from PyPI': lambda: CHECKERS,
    'needs of the tests': lambda: NEEDS,
}


def checker(kind: str, name: str, now: str) -> Part:
    """Look up the versions there are of one of them."""
    if kind == 'checkers from npm':
        return npm_part(kind, name, now)
    if kind in PYTHON_LISTS:
        return pypi_part(kind, name, now)
    url = json.loads(CHECKERS_LOCK.read_text(encoding='utf-8'))[name]['url']
    if url.startswith(MAVEN):
        *group, a = url.removeprefix(MAVEN).split('/{version}/')[0].split('/')
        return maven_part(kind, name, now, '.'.join(group), a)
    return github_part(kind, name, now, url)


def report(only: str = '') -> list[tuple[str, str, str, str]]:
    """Say what is right, and what isn't. Return what to take."""
    found = versions(only)
    new = [x for x in found.parts if x[2] != x[3]]
    for _, name, now, then in new:
        print(f'NEWER {name}: {now} -> {then}')
    for name, v, day in found.waits:
        if day is None:
            print(f"WAITS {name}: {v}. Nobody says since when it's out, so only let-in takes it")
        else:
            print(f'WAITS {name}: {v}, until {day + WAIT:%Y.%m.%d %H:%M} UTC')
    for name, v in found.gone:
        print(f'TAKEN AWAY {name}: {v} is in use, and its maker has taken it back. Look why')
    for w in found.wrong:
        print(f'COULD NOT LOOK: {w}')
    for name, its in held().items():
        for n, why in its.items():
            print(f'Left out: {name} {n}, which broke this: {why}')
    for kind in (INSTALLS, CHECKS):
        for key in needless(kind):
            where = of_npm(kind)[0].relative_to(PANE).as_posix()
            print(
                f'NOT NEEDED ANYMORE: {key} in the overrides of {where}. '
                'What uses it asks for a corrected version itself, so take that line out'
            )
    if not new and not found.wrong:
        print(
            f'The study pane has the newest of everything that has been out for {WAIT.days} days: '
            f'{len(found.parts)} parts looked at'
        )
    return new


# ---- a version with a known security flaw


def parts_of(lock: Path) -> dict[str, set[str]]:
    """Return everything in one of npm's locks, also what the parts need: {name: versions}."""
    out: dict[str, set[str]] = {}
    if lock.exists():
        for at, its in json.loads(lock.read_text(encoding='utf-8'))['packages'].items():
            if 'node_modules/' in at and its.get('version'):
                name = its.get('name') or at.rsplit('node_modules/', 1)[1]
                out.setdefault(name, set()).add(its['version'])
    return out


def used() -> dict[str, dict[str, set[str]]]:
    """Return everything in use that GitHub's list of flaws can know: {kind: {name: versions}}."""
    npm: dict[str, set[str]] = {}
    for its in (parts_of(PANE / 'package-lock.json'), parts_of(INSTALLER / 'package-lock.json')):
        for name, there in its.items():
            npm.setdefault(name, set()).update(there)
    program = every(r"(?m)^VERSION = '([^']+)'", GET.read_text(encoding='utf-8'))
    npm.setdefault('electron', set()).update(program)
    return {
        'npm': npm,
        'pip': {n: {v} for n, v in (*python_list(CHECKERS), *python_list(NEEDS))},
        'maven': {f'{g}:{a}': {v} for (g, a), (v, _, _) in listed().items()},
    }


def within(v: str, limits: str) -> bool:
    """Say whether a version is in a range as GitHub's list has it, such as >= 7.0.0, < 7.8.6."""
    holds = {
        '<': lambda a, b: a < b,
        '<=': lambda a, b: a <= b,
        '>': lambda a, b: a > b,
        '>=': lambda a, b: a >= b,
        '=': lambda a, b: a == b,
    }
    return all(
        holds[sign](order(v), order(than))
        for sign, than in (x.split() for x in limits.split(',') if x.strip())
    )


def said_flaws(kind: str, asked: list[str]) -> list[dict[str, Any]]:
    """Return what GitHub's list has about these: name@version. Everyone can ask it, for free."""
    out: list[dict[str, Any]] = []
    for sort in ('reviewed', 'malware'):
        these = urllib.parse.quote(','.join(asked), safe=',')
        url = f'{GITHUB}/advisories?ecosystem={kind}&type={sort}&per_page=100&affects={these}'
        said = answer(url)
        if len(said) == 100 and len(asked) > 1:  # as many as one answer can have
            half = len(asked) // 2
            return said_flaws(kind, asked[:half]) + said_flaws(kind, asked[half:])
        out += said
    return out


def listed_flaws(kind: str, its: dict[str, set[str]]) -> dict[tuple[str, str], list[list[str]]]:
    """Return GitHub's known flaws: {(name, version): [[how bad, corrected in, address]]}."""
    out: dict[tuple[str, str], list[list[str]]] = {}
    asked = [f'{n}@{v}' for n in sorted(its) for v in sorted(its[n])]
    at_once = 200  # an address can't be much longer
    said = [
        a
        for i in range(0, len(asked), at_once)
        for a in said_flaws(kind, asked[i : i + at_once])
        if not a['withdrawn_at']
    ]
    for a in said:
        for flaw in a['vulnerabilities']:
            name = flaw['package']['name']
            for v in its.get(name, ()):
                if within(v, flaw['vulnerable_version_range']):
                    corrected = flaw['first_patched_version'] or ''
                    out.setdefault((name, v), []).append([a['severity'], corrected, a['html_url']])
    return out


def flaws() -> list[str]:
    """Return what's used that has a known security flaw, by GitHub's list and Node's own."""
    out = []
    for kind, its in used().items():
        for (name, v), known in sorted(listed_flaws(kind, its).items()):
            worst = min(known, key=lambda x: (*BAD, x[0]).index(x[0]))
            ends = [x[1] for x in known if x[1]]
            then = f'the last of them corrected in {max(ends, key=order)}' if ends else ''
            if len(ends) < len(known):
                open_ = f'{len(known) - len(ends)} not corrected yet'
                then = f'{then}, {open_}' if then else open_
            out.append(
                f'{name} {v}: {len(known)} known, {then}. The worst: {worst[0]}, {worst[2]}'
            )
    now = set_up()['Node']
    out += [
        f'Node {now}: {v} corrects one. https://nodejs.org/en/blog/vulnerability'
        for n in answer(NODE)
        if n['security']
        and order(v := n['version'].removeprefix('v')) > order(now)
        and finished(v)
    ]
    return out


def say_flaws() -> int:
    """Say which flaws are known, and return how many. -1: it couldn't be looked up."""
    try:
        found = flaws()
    except (OSError, KeyError, ValueError) as e:
        print(f'COULD NOT LOOK for security flaws: {type(e).__name__}: {e}')
        return -1
    for x in found:
        print(f'SECURITY {x}')
    if found:
        print(
            "Tell the human developer. With their yes, `let-in` takes a correction that's waiting"
        )
    else:
        print('No known security flaw in what the study pane uses')
    return len(found)


# ---- a version that breaks something


def hold(name: str, version: str, why: str) -> None:
    """Leave a version out, and write down why."""
    out = held()
    out.setdefault(name, {})[version] = why
    HELD.write_text(json.dumps(out, indent=1) + '\n', encoding='utf-8', newline='\n')


def let(name: str, version: str, why: str, yes: str) -> None:
    """Let a version in without the wait, and write down why, and the human developer's yes."""
    known = {n for _, n, _ in lookups()} | set(used()['npm'])
    if name not in known:
        sys.exit(f"{name} isn't something that gets a version here. These do: {sorted(known)}")
    if not why.strip() or not yes.strip():
        sys.exit("Say why, and what the human developer's yes was, and when")
    if version in about(held(), name):
        sys.exit(f'{name} {version} is left out, since it broke something')
    out = let_in()
    out.setdefault(name, {})[version] = {'why': why, 'yes': yes}
    text = json.dumps(out, indent=2, ensure_ascii=False) + '\n'
    LET_IN.write_text(text, encoding='utf-8', newline='\n')


# ---- taking it


def run(*a: str | Path) -> str:
    """Run a program, and return what it said, or raise that if it fails."""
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
    return p.stdout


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
    its = {name: version for _, name, _, version in new}  # or only a part of it is newer
    run(sys.executable, PACKAGE, 'lock', its.get('electron-builder', builder_now()))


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


def setting_up(new: list[tuple[str, str, str, str]]) -> None:
    """Take these versions of what .github sets up."""
    its = {**set_up(), **{name: version for _, name, _, version in new}}
    SET_UP.write_text(json.dumps(its, indent=2) + '\n', encoding='utf-8', newline='\n')


def npm_program() -> list[str | Path]:
    """Return how to start the npm that came with Node: another one here can be too old to wait."""
    node = Path(sure(shutil.which('node'))).resolve()
    for at in (node.parent, node.parent.parent / 'lib'):  # Windows, and everything else
        file = at / 'node_modules/npm/bin/npm-cli.js'
        if file.exists():
            return [node, file]
    raise ValueError(f'{node} has no npm beside it')


def asked_by(parts: dict[str, Any]) -> list[tuple[str, str, str, str]]:
    """Return what the parts of a lock ask for: (name, version, what it asks for, which one)."""
    out = []
    for at, its in parts['packages'].items():
        by = str(its.get('name') or at.rsplit('node_modules/', 1)[-1])
        for name, which in {
            **its.get('dependencies', {}),
            **its.get('optionalDependencies', {}),
        }.items():
            asked = str(name), str(which)
            if asked[1].startswith('npm:'):  # another one, under this name: npm:<its own>@<which>
                own, _, which_one = asked[1].removeprefix('npm:').rpartition('@')
                asked = own, which_one
            out.append((by, str(its.get('version')), *asked))
    return out


def without_held(asks: str) -> str:
    """Return a package.json that raises no part to a version that's left out.

    Only for npm to go by: the file itself says from when on, and nothing else.
    """
    said, skip = json.loads(asks), held()
    for key, (name, _, corrected) in overridden(asks).items():
        range_ = f'>={corrected}'
        for v in sorted(about(skip, name), key=order):
            if order(v) >= order(corrected):
                *before, last = range_.split(' || ')
                range_ = ' || '.join([*before, f'{last} <{v}', f'>{v}'])
        said['overrides'][key] = range_
    return json.dumps(said, indent=2) + '\n'


def npm_lock(asks: str, old: Path) -> dict[str, Any]:
    """Return npm's list of every part of what a package.json asks for, with fingerprints.

    Nothing is installed. What those parts need waits 3 days too, and doesn't go back. npm does
    the waiting, and every part that's new is looked at here once more. old: the list as it was.
    """
    asks = without_held(asks)
    before, let = parts_of(old), let_in()
    was = {name: max(there, key=order) for name, there in before.items()}
    program = npm_program()
    names: set[str] = set()
    more = {str(n) for n in (*json.loads(asks)['devDependencies'], *let)}  # chosen already
    while True:
        names |= more
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / 'package.json').write_text(asks, encoding='utf-8', newline='\n')
            run(
                *program,
                *('--prefix', t, 'install', '--package-lock-only', '--ignore-scripts'),
                *('--no-audit', '--no-fund', f'--before={today() - WAIT:%Y-%m-%dT%H:%M:%SZ}'),
                *(f'--min-release-age-exclude={n}' for n in sorted(names)),
            )
            lock = Path(t) / 'package-lock.json'
            now, parts = parts_of(lock), json.loads(lock.read_text(encoding='utf-8'))
        asked = asked_by(parts)
        # younger than 3 days, but in use: npm went back. Or npm left it out without a word, as it
        # does with the programs of one part for each kind of computer
        more = {n for n, v in was.items() if n in now and order(max(now[n], key=order)) < order(v)}
        more = (more | {n for _, _, n, _ in asked if n not in now}) - names
        if not more:
            break
    with_it = {(n, v) for by, its, n, v in asked if its in about(let, by)}
    for name, there in now.items():
        for v in there - before.get(name, set()) - about(let, name):
            if (name, v) not in with_it and not old_enough(npm_day(name, v)):
                raise ValueError(f"{name} {v}, which one of these needs, hasn't been out 3 days")
    for p in parts['packages'].values():
        p.pop('deprecated', None)
        p.pop('funding', None)
    return dict(parts)


def npm_checkers(new: list[tuple[str, str, str, str]]) -> None:
    """Take newer checkers from npm, and write down every part of them with its fingerprint."""
    file = PANE / 'package.json'
    said = json.loads(file.read_text(encoding='utf-8'))
    ours = said['devDependencies']  # the others are raised by `overrides`
    ours.update({name: version for _, name, _, version in new if name in ours})
    text = json.dumps(said, indent=2) + '\n'
    lock = json.dumps(npm_lock(text, PANE / 'package-lock.json'), indent=1) + '\n'
    file.write_text(text, encoding='utf-8', newline='\n')
    (PANE / 'package-lock.json').write_text(lock, encoding='utf-8', newline='\n')


def python_checkers(new: list[tuple[str, str, str, str]]) -> None:
    """Take newer ones from PyPI, of what checks the code or what the tests need."""
    file = PYTHON_LISTS[new[0][0]]()
    text = file.read_text(encoding='utf-8')
    chosen, found = first_names(file), pip_finds(file)
    its = {**found, **dict(python_list(file)), **{name: v for _, name, _, v in new}}
    lines = [x for x in text.split(THEIRS, maxsplit=1)[0].splitlines() if x.startswith('#')]
    lines += [f'{name}=={its[name]}' for name in chosen]
    others = sorted(set(found) - set(chosen))  # also one that's needed since now
    lines += [THEIRS, *(f'{name}=={its[name]}' for name in others)] if others else []
    file.write_text('\n'.join(lines) + '\n', encoding='utf-8', newline='\n')


def other_checkers(new: list[tuple[str, str, str, str]]) -> None:
    """Take newer checkers from Maven and GitHub, each with its fingerprint."""
    lock = json.loads(CHECKERS_LOCK.read_text(encoding='utf-8'))
    for _, name, _, version in new:
        its = lock[name]
        its['sha256'] = hashlib.sha256(get(its['url'].format(version=version))).hexdigest()
        its['version'] = version
    CHECKERS_LOCK.write_text(json.dumps(lock, indent=2) + '\n', encoding='utf-8', newline='\n')


def latest(only: str = '') -> None:
    """Take the newest of everything that has waited, or of one kind.

    What can't be had now stays as it was, and that's said: a build never waits for it. A run on
    GitHub has its Java, Python, and Node by then, so those are taken before it sets them up.
    """
    new = report(only)
    for part, take in (
        ('electron', electron),
        ('installer', installer),
        ('libraries', libraries),
        ('tools', tools),
        ('actions', steps),
        ('checkers from npm', npm_checkers),
        ('checkers from PyPI', python_checkers),
        ('needs of the tests', python_checkers),
        ('checkers', other_checkers),
        *([] if ON_GITHUB and not only else [('set up', setting_up)]),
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
    now = dt.datetime(2026, 12, 29, 12, tzinfo=dt.UTC)
    days = {'1.1': now - WAIT, '1.2': now - WAIT + dt.timedelta(seconds=1), '1.3': None}
    with mock.patch(f'{__name__}.today', lambda: now):
        same(
            [
                choose(Part('', '', '1.0', ['1.0', *days], days.get), *a)[0]
                for a in ((), ((), {'1.2'}), ({'1.1'}, ()))
            ],
            ['1.1', '1.2', '1.0'],
            'only what has been out for 3 days, or was let in',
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
    elif a == ['set-up']:
        latest('set up')
    elif a == ['flaws']:
        sys.exit(1 if say_flaws() else 0)
    elif len(a) == 4 and a[0] == 'hold':
        hold(*a[1:])
    elif len(a) == 5 and a[0] == 'let-in':
        let(*a[1:])
    elif a == ['names']:
        for n, v in set_up().items():
            print(f'{n.split()[-1].lower()}={v}')
    elif not a:
        report()
        say_flaws()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

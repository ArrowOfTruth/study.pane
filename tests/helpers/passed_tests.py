"""Keep what the study pane's tests passed on.

So only a tested pane, and only the very app that was tested, is put in use (2026.12.24).

The rule (the user's, 2026.12.25): every test has to have passed on the very app and code that go
out. Not all in one run: when a few fail because of the tests themselves, only those run again, and
so does any test whose own code, or a helper it uses, changed since. A change to the app or the
pane makes them all due again. A test that failed and then passed with nothing changed counts, but
it's named each time, since it can be a fault that shows only now and then.

windows.ts and tablet.py (tests/helpers/) write down each test in pane.trial/tested.json, in the
folder for what is tried (AWAY in tools/common/where.py), as soon as it has ended, so a run that's
stopped loses nothing:

    { "windows": { "app": a hash of the pane's code, "passed": { test: a hash of what it's made of
        }, "failed": the same, "again": [the ones that failed, and then passed unchanged] },
      "tablet":  { the same, with "apk": the hash of what's in the app (contents in build_app.py),
                 which is APK here },
      "inside":  { the same as windows, for the tests that run inside the app. They run in another
                 build of the same code, with them in it (build_app.py --measured) } }

On GitHub's computers (.github/workflows/tests.yml) each test is written in the file PANE_RESULTS
names instead, and `tools/release/github.py check` takes that up here. It's the same rule, wherever
a test ran.

    python tests/helpers/passed_tests.py                  what has passed on the code as it is
        now, and what is left
    python tests/helpers/passed_tests.py before windows   what is to be tested, and what's left of
        it, for windows.ts to ask before it starts
    python tests/helpers/passed_tests.py went windows     and how it went, on the standard input:
        { before, went: { test: whether it passed } }
    python tests/helpers/passed_tests.py test
"""

import hashlib
import importlib.util
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from types import ModuleType
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/build'))
import build_pages
from repo import DEV, PANE, SYNC, TRIAL
from where import sure

PARTS = (
    'apps/android',
    'apps/shared',
    'apps/windows',
    'course.data',
    'tests',
    'tools/build/build_app.py',
    'tools/build/get_program.py',
    'tools/common/where.py',
)  # the folders with the pane's code, and the scripts elsewhere that it's made with
PANE_ONLY = (
    'apps/shared',
    'apps/windows',
    'course.data',
    'tools/build/get_program.py',  # it names the Electron that they run in
    'tools/common/where.py',
)  # what the windows are tested on
APK = SYNC / 'tablet/study.pane.apk'  # the app that the tests have been running on
YOURS = 'tests/unit/pane/courses.ts'  # what the pane needs of a course's files
RECORD = TRIAL / 'tested.json'
KEY = 'hotkeys'  # it presses a real key, so it only counts where nobody works: on GitHub
ON = {'windows': 'the pane as it is', 'tablet': 'this app', 'inside': "the app's code as it is"}
RESULTS = os.environ.get('PANE_RESULTS', '')
RUN = {
    'windows': 'python tests/run.py local windows --left',
    'tablet': 'python tests/run.py local tablet --left',
    'inside': 'python tests/run.py integration android --apk <the app of build_app.py --measured>',
}


def load(name: str, at: Path) -> ModuleType:
    """Return a script of that copy's pane, by its path."""
    s = sure(importlib.util.spec_from_file_location(Path(name).stem, at / name))
    m = importlib.util.module_from_spec(s)
    sure(s.loader).exec_module(m)
    return m


def builder(at: Path = PANE) -> ModuleType:
    """Return that copy's build_app.py."""
    return load('tools/build/build_app.py', at)


def sha(f: Path) -> str:
    """Return a file's SHA-256."""
    return hashlib.sha256(Path(f).read_bytes()).hexdigest()


def pane(at: Path = PANE, parts: tuple[str, ...] = PARTS) -> str:
    """One hash of all the pane's code, the app's and the tests' too, or only of these.

    Line endings don't count: git can change them. Nor does a folder's readme.md, which only says
    what belongs there.
    """
    h = hashlib.sha256()
    for f in sorted(
        (p for d in parts for p in (at / d, *(at / d).rglob('*')) if p.is_file()),
        key=lambda p: p.relative_to(at).as_posix(),
    ):  # the same order on every computer
        n = f.relative_to(at)
        if n.name != 'readme.md' and not {'signing', '__pycache__'} & set(n.parts):
            h.update(f'{n.as_posix()}\n'.encode() + f.read_bytes().replace(b'\r\n', b'\n'))
    h.update(build_pages.how(at).encode())
    return h.hexdigest()


def code(kind: str, at: Path = PANE) -> dict[str, Any]:
    """What's to be tested, as it is now.

    { app: a hash of it, tests: { test: a hash of what it's made of } }.
    """
    its = load('tests/helpers/covers.py', at).tests(kind)
    if kind != 'windows':
        return {'app': builder(at).fingerprint(), 'tests': its}
    around = b''.join(
        (at / 'tests/helpers' / f).read_bytes().replace(b'\r\n', b'\n')
        for f in ('inside.the.pane.ts', 'windows.ts')
    )
    its = {
        t: hashlib.sha256(h.encode() + around).hexdigest() for t, h in its.items() if t != KEY
    }  # that one presses a real key, so it runs only when it's named
    return {
        'app': pane(at, PANE_ONLY),
        'tests': {**its, 'unit': pane(at)},
    }  # the unit tests are one: they take a second, and read the tests and the Android app too


def read(record: Path = RECORD) -> dict[str, dict[str, Any]]:
    """Return what has passed."""
    its: dict[str, dict[str, Any]] = {}
    if record.exists():
        its.update(json.loads(record.read_text(encoding='utf-8')))
    return its


def write(what: str, entry: dict[str, Any] | None, record: Path = RECORD) -> None:
    """Write down what has passed for the pane or the app."""
    r = read(record)
    r.pop(what, None)
    if entry is not None:
        r[what] = {**entry, 'when': time.strftime('%Y.%m.%d %H:%M')}
    record.parent.mkdir(parents=True, exist_ok=True)
    new = record.with_suffix('.new')
    new.write_text(json.dumps(r, indent=1) + '\n', encoding='utf-8')
    new.replace(record)


def went(
    kind: str,
    before: dict[str, Any],
    how: dict[str, bool],
    record: Path = RECORD,
    now: dict[str, Any] | None = None,
    apk: str | None = None,
) -> bool:
    """Write down how some tests went.

    before: code() when they began. how: { test: whether it passed }. apk: the hash of the app's
    file they ran on. What changed while they ran isn't written down. False when that's the app
    itself.
    """
    now = now or code(kind)
    if now['app'] != before['app']:
        return False
    r: dict[str, Any] = read(record).get(kind, {})
    if r.get('app') != before['app'] or r.get('apk') != apk:
        r = {
            'app': before['app'],
            **({} if apk is None else {'apk': apk}),
            'passed': {},
            'failed': {},
            'again': [],
        }  # another app: nothing has passed on it yet
    for t, ok in how.items():
        h = before['tests'].get(t)
        if not h or now['tests'].get(t) != h:
            continue
        if ok:
            if r['failed'].pop(t, None) == h and t not in r['again']:
                r['again'].append(t)
            r['passed'][t] = h
        else:
            r['passed'].pop(t, None)
            r['failed'][t] = h
    write(kind, r, record)
    return True


def tell(
    kind: str,
    before: dict[str, Any],
    how: dict[str, bool],
    apk: str | None = None,
    took: dict[str, float] | None = None,
) -> bool:
    """How some tests went, just now: into the record here, or into GitHub's results.

    False when the code changed meanwhile.
    """
    if RESULTS:
        with Path(RESULTS).open('a', encoding='utf-8') as f:
            f.write(
                json.dumps(
                    {'kind': kind, 'before': before, 'how': how, 'apk': apk, 'took': took or {}}
                )
                + '\n'
            )
        return True
    return went(kind, before, how, apk=apk)


def take(
    lines: list[str], record: Path = RECORD, now: dict[str, dict[str, Any]] | None = None
) -> list[str]:
    """Take up results from GitHub, in the order they came.

    Which of them are of other code than what's here now: they don't count.
    """
    now = now or {k: code(k) for k in RUN}
    other: list[str] = []
    for x in map(json.loads, lines):
        if not went(x['kind'], x['before'], x['how'], record, now[x['kind']], x['apk']):
            other += x['how']
    return other


def left(
    kind: str, r: dict[str, Any] | None = None, now: dict[str, Any] | None = None
) -> list[str]:
    """Return the tests that haven't passed on the app and the code as they are."""
    r, now = read().get(kind, {}) if r is None else r, now or code(kind)
    had = r.get('passed', {}) if r.get('app') == now['app'] else {}
    return [t for t, h in now['tests'].items() if had.get(t) != h]


def contents() -> str | None:
    """Return the hash of what's in the app that's here, or None."""
    return str(builder().contents(APK)) if APK.exists() else None


def kept() -> Path | None:
    """Return that app, if it's still the one the code makes.

    The rest of the tests run on the same one.
    """
    r = read().get('tablet', {})
    return (
        APK
        if r.get('apk') and r.get('app') == builder().fingerprint() and contents() == r['apk']
        else None
    )


def say(kind: str, r: dict[str, Any] | None = None, now: dict[str, Any] | None = None) -> str:
    """Where it stands, in a line or two."""
    r, now = read().get(kind, {}) if r is None else r, now or code(kind)
    rest = left(kind, r, now)
    out = (
        f'For a release, {len(now["tests"]) - len(rest)} of {len(now["tests"])} have passed '
        f'on {ON[kind]}.'
    ) + (f' Left: {", ".join(rest)}' if rest else '')
    return out + ('\n' + again(r) if r.get('app') == now['app'] and r.get('again') else '')


def again(r: dict[str, Any]) -> str:
    """Return a line that names the tests that passed only the second time."""
    return (
        f'FAILED ONCE, then passed with nothing changed: {", ".join(r["again"])}. Look '
        'at why: it can be a fault that shows only now and then.'
    )


def report() -> None:
    """Say what is right, and what isn't."""
    if not DEV:
        sys.exit(
            'The tests are only recorded in a copy for working on the code '
            '(tools/common/where.py).'
        )
    for k, run in RUN.items():
        r = read().get(k, {}) if k != 'tablet' or kept() else {}
        print(f'{run}\n    {say(k, r)}')


def test() -> None:
    """Check this script on made-up cases."""
    now: dict[str, dict[str, Any]] = {
        'windows': {'app': 'w', 'tests': {'a': '1', 'b': '2'}},
        'tablet': {'app': 't', 'tests': {'c': '3', 'd': '4'}},
        'inside': {'app': 't', 'tests': {'e': '5'}},
    }
    passed = {'app': 't', 'passed': {'c': '3', 'd': '4'}}
    assert left('tablet', passed, now['tablet']) == [] and left(
        'tablet', {**passed, 'app': 'old'}, now['tablet']
    ) == left('tablet', {}, now['tablet']) == ['c', 'd'], 'the app changed since: all of them'
    assert left('tablet', {**passed, 'passed': {'c': '3', 'd': 'old'}}, now['tablet']) == ['d'], (
        'only that test changed since'
    )
    with tempfile.TemporaryDirectory() as temporary:
        t = Path(temporary)
        r = t / 'r.json'
        n = now['tablet']

        def go(
            how: dict[str, bool],
            before: dict[str, Any] = n,
            after: dict[str, Any] = n,
            apk: str = 'x',
        ) -> bool:
            return went('tablet', before, how, r, after, apk)

        def rest(after: dict[str, Any] = n) -> list[str]:
            return left('tablet', read(r).get('tablet', {}), after)

        assert not go({'c': True}, after={**n, 'app': 'new'}) and not r.exists(), (
            'the app changed while they ran'
        )
        assert go({'c': True, 'd': False}) and rest() == ['d'] and read(r)['tablet']['again'] == []
        assert go({'d': True}) and rest() == [] and read(r)['tablet']['again'] == ['d'], (
            'failed, then passed with nothing changed: told'
        )
        assert 'd' in say('tablet', read(r)['tablet'], n) and '2 of 2' in say(
            'tablet', read(r)['tablet'], n
        )
        assert go({'c': False}) and rest() == ['c'], 'a failure takes back what passed before'
        fixed = {**n, 'tests': {**n['tests'], 'c': '3b'}}
        assert (
            rest(fixed) == ['c']
            and go({'c': True}, fixed, fixed)
            and rest(fixed) == []
            and read(r)['tablet']['again'] == ['d']
        ), 'that test was put right, so it is not told'
        assert go({'c': True}, n, fixed) and rest(fixed) == [], (
            'a test that changed while it ran is not written down'
        )
        assert go({'c': True}, apk='y') and rest() == ['d'], (
            'another file of the app: from the start'
        )
        assert went(
            'windows', now['windows'], {'a': True, 'hotkeys': True}, r, now['windows']
        ) and list(read(r)['windows']['passed']) == ['a']
        write('tablet', None, r)
        assert list(read(r)) == ['windows']
        x = {'kind': 'inside', 'before': now['inside'], 'how': {'e': True, 'c': True}, 'apk': None}
        assert take([json.dumps(x)], r, now) == [] and set(read(r)) == {'windows', 'inside'}
        assert left('inside', read(r)['inside'], now['inside']) == [], (
            'one that ran inside the app'
        )
        assert list(read(r)['inside']['passed']) == ['e'], 'and no other that ran beside it'
        lines = [
            json.dumps(
                {
                    'kind': 'tablet',
                    'before': n if x != 'old' else {**n, 'app': 'old'},
                    'how': {t_: x is True},
                    'apk': 'z',
                }
            )
            for t_, x in (('c', False), ('d', True), ('c', True), ('d', 'old'))
        ]
        assert (
            take(lines, r, now) == ['d'] and rest() == [] and read(r)['tablet']['again'] == ['c']
        ), "GitHub's results, in order, without the ones of other code"
        for n, s in (
            ('apps/shared/a.js', 'a\n'),
            ('apps/windows/b.js', 'b'),
            ('apps/android/signing/k', 'k'),
            ('tools/build/updates.held.json', '{}'),
        ):
            f = t / n
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(s.encode())
        was = pane(t)
        (t / 'apps/shared/a.js').write_bytes(b'a\r\n')
        (t / 'apps/android/signing/k').write_bytes(b'k2')
        (t / 'tools/build/updates.held.json').write_bytes(b'{"x": 1}')
        assert pane(t) == was, 'line endings, the key, and what failed before are not the code'
        (t / 'apps/shared/a.js').write_bytes(b'b\n')
        only = pane(t, ('apps/windows',))
        assert pane(t) != was and only == pane(t, ('apps/windows', 'tests')) != pane(t)
    print('passed_tests.py: all right')


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a == ['test']:
        test()
    elif a == ['before', 'windows']:
        print(json.dumps({**(c := code('windows')), 'left': left('windows', None, c)}))
    elif a == ['went', 'windows']:
        x = json.load(sys.stdin)
        if DEV or RESULTS:
            ok = all(tell('windows', x['before'], {k: v}) for k, v in x['went'].items())
            print(
                ''
                if RESULTS
                else say('windows')
                if ok
                else (
                    'The code changed while the tests ran, so this run does not count '
                    'for a release.'
                )
            )
    elif not a:
        report()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])

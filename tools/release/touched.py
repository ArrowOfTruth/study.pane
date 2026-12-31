"""Which tests a change touches: the ones that main asks for before it takes a commit.

    python tools/release/touched.py [<commit>]     since that commit. Left out: since main

It goes by what's in the files, on both sides: covers.py knows which tests each file of the pane
and the app can break. A file it doesn't know is one that everything can use, so it touches every
test, and so does one that no line below names. Leave it out when in doubt: a release asks for
every test anyway, on the very commit that goes out, and so does each night.

The checks of the code and the tools' own tests are always run, so a change they see all of
touches no other test.
"""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tests/helpers'))
import passed_tests as tested
import repo
from repo import PANE, git
from where import AWAY, utf8

KINDS = ('windows', 'tablet', 'inside')
# only words, and what GitHub alone reads. No test looks at these
WORDS = (
    'license.txt',
    '.gitignore',
    '.git-blame-ignore-revs',
    '.github/seconds.per.test.json',
    '.github/lines.without.a.test.json',
)
# the tools' own tests, which always run, have all of these
TOOLS = (
    'tools/release/',
    'tools/environments/',
    'tools/build/updates.py',
    'tools/build/updates.held.json',
    'tools/build/installed.py',
    'tests/unit/tools/',
    '.github/workflows/release.yml',
    '.github/workflows/night.yml',
    '.github/actions/ready/',
)
# the pane's unit tests, and the installer's test beside them on Windows
UNIT = (
    'tests/unit/pane/',
    'tests/helpers/kinds.json',
    'tools/build/package.py',
    'tools/build/installer/',
    'tools/build/release.notes.json',
    'notices/',
)
# the app's own rules, and the rounds of syncing, which run beside its build
APP = ('tests/unit/android/', 'tests/integration/syncing/')
# the tests that run inside the app, which covers.py looks at itself
INSIDE = 'tests/integration/android/'
# what it says, and which of these each test uses, is in what covers.py gives
BY_ITSELF = ('tests/helpers/covers.json', 'tests/helpers/kit.py', 'tests/helpers/device.py')


def of_app(name: str) -> bool:
    """Say whether a file goes in the Android app, so it has to be built again."""
    return name.startswith(('apps/android/', 'apps/shared/'))


def a_test(name: str) -> bool:
    """Say whether it's a test in a window, on a tablet, or in the app: covers.py has those."""
    if name.startswith(INSIDE):
        return True
    parts = name.split('/')
    folders = tuple(f'tests/{kind}' for kind in ('functional', 'performance', 'end.to.end'))
    return name.startswith(folders) and len(parts) == 4 and parts[2] in ('windows', 'android')


def made_of(at: Path) -> dict[str, dict[str, str]]:
    """Return each test, and the hash of all that can break it, in a copy of the code.

    None of a kind that the copy doesn't know yet, so each of those is as good as new.
    """
    out: dict[str, dict[str, str]] = {}
    known = json.loads((at / 'tests/helpers/covers.json').read_text(encoding='utf-8'))
    for kind in KINDS:
        if kind not in known:
            out[kind] = {}
            continue
        p = subprocess.run(
            [sys.executable, '-X', 'utf8', str(at / 'tests/helpers/covers.py'), 'now', kind],
            env={**os.environ, 'PANE_AWAY': str(AWAY)},
            capture_output=True,
            text=True,
            encoding='utf-8',
            check=False,
        )
        if p.returncode:
            sys.exit(f"What the tests are made of can't be told in {at}:\n{p.stderr[-600:]}")
        out[kind] = json.loads(p.stdout)['code']
    return out


def before(commit: str) -> dict[str, dict[str, str]]:
    """Return the same of a commit, from a copy of it that's thrown away."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        at = Path(temporary) / 'pane'
        for name, says in repo.of_commit(('-C', str(PANE)), commit, lambda _: True):
            f = at / name
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(says)
        return made_of(at)


def changed(commit: str) -> list[str]:
    """Return the files that differ from a commit, also those that are gone or have a new name."""
    said = git('-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames', '-z', commit)
    return [x for x in said.split('\0') if x]


def everything(names: list[str], known: set[str]) -> list[str]:
    """Return which of these files touch every test. known: the ones that covers.py goes by."""
    return [
        n
        for n in names
        if not n.endswith('.md')
        and n not in (*WORDS, *BY_ITSELF)
        and not n.startswith((*TOOLS, *UNIT, *APP))
        and n not in known
        and not a_test(n)
    ]


def tests(commit: str) -> dict[str, list[str]]:
    """Return the tests that what changed since a commit touches, of each kind.

    And whether the app has to be built, with its own rules and the rounds of syncing: app, which
    is empty when it doesn't.
    """
    names = changed(commit)
    code = {kind: [str(x) for x in tested.code(kind)['tests']] for kind in KINDS}
    mapped = {
        f for kind in KINDS for f in tested.load('tests/helpers/covers.py', PANE).table(kind)
    }
    gone = {n for n in names if not (PANE / n).is_file()}
    # one that's gone, or that covers.json has no line for, can be used by any
    if every := everything(names, mapped - gone):
        print(f'Every test, because of {", ".join(every[:6])}{" ..." if len(every) > 6 else ""}')
        return {**code, 'app': ['all']}
    seen = [n for n in names if not n.endswith('.md') and n not in WORDS]
    if not [n for n in seen if not n.startswith(TOOLS)]:
        return {**{kind: [] for kind in KINDS}, 'app': []}
    was, now = before(commit), made_of(PANE)
    out: dict[str, list[str]] = {
        kind: [t for t in code[kind] if t in now[kind] and was[kind].get(t) != now[kind][t]]
        for kind in KINDS
    }
    out['windows'].append('unit')
    app = [n for n in seen if of_app(n) or n.startswith(APP)]
    return {**out, 'app': app or out['tablet'][:1]}


def main(a: list[str]) -> None:
    """Say it."""
    if len(a) > 1 or a[:1] == ['--help']:
        sys.exit(__doc__)
    its = tests(a[0] if a else git('merge-base', 'HEAD', 'origin/main'))
    for kind in KINDS:
        print(f'{kind}: {", ".join(its[kind]) or "none"}')
    print(f'the app is built: {"yes" if its["app"] else "no"}')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

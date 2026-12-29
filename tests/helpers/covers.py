"""Which of the study pane's tests still have to run after a change (2026.12.25).

A test that passed is written down with a hash of everything that can break it, so only the ones
whose own files changed since are due again. It's by what's in the files, so it holds in any copy
of the code, and one that failed is due until it passes.

    python tests/run.py local windows --changed    the tests in windows that are due
    python tests/run.py local tablet --changed     the Android app's
    python tests/run.py due                        what is due, of both
    python tests/run.py due test

covers.json says which tests a file can break. A file it doesn't name is one that everything uses,
so it makes every test due. The unit tests take a second, so all of them always run. This is only
for the time in between. What a release asks for is every test, on the very app that goes out, and
passed_tests.py keeps that record. It asks here what each test is made of.
"""

import ast
import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/build'))
import build_pages
from where import AWAY, sure

HERE = Path(__file__).resolve().parent
TESTS, PANE = HERE.parent, HERE.parents[1]
TYPES = ('functional', 'performance', 'end.to.end')  # the folders with a test of a whole app
RECORD = AWAY / 'tests/passed.json'


def sha(b: bytes) -> str:
    """Return a hash. Line endings don't count."""
    return hashlib.sha256(b.replace(b'\r\n', b'\n')).hexdigest()


def table(kind: str) -> dict[str, set[str]]:
    """{ file: the tests it can break }, with the groups put in."""
    t = json.loads((HERE / 'covers.json').read_text(encoding='utf-8'))[kind]

    def flat(names: list[str]) -> set[str]:
        return {x for n in names for x in (flat(t['groups'][n[1:]]) if n[0] == '+' else {n})}

    return {f: flat(names) | set(t.get('always', [])) for f, names in t['files'].items()}


def files(kind: str) -> dict[str, str]:
    """Return what the pane, or the Android app, is made from, without its tests.

    { its name: its hash }.
    """
    if kind == 'tablet':
        s = sure(
            importlib.util.spec_from_file_location('build_app', PANE / 'tools/build/build_app.py')
        )
        b = importlib.util.module_from_spec(s)
        sure(s.loader).exec_module(b)
        its = [
            *b.SHARED,
            PANE / 'tools/build/build_app.py',
            *(
                p
                for p in (PANE / 'apps/android').rglob('*')
                if p.is_file()
                and p.name != 'readme.md'
                and not {'signing', '__pycache__'} & set(p.parts)
            ),
        ]
    else:
        its = [
            *(PANE / 'apps/windows').glob('*.ts'),
            *(
                p
                for d in (
                    'apps/windows/page',
                    'apps/windows/syncing',
                    'apps/shared/page',
                    'apps/shared/rules',
                )
                for p in (PANE / d).iterdir()
                if p.is_file()
            ),
            HERE / 'inside.the.pane.ts',
            HERE / 'own.folder.ts',
        ]
    return {p.relative_to(PANE).as_posix(): sha(p.read_bytes()) for p in its} | {
        'tools/build/build_pages.py': build_pages.how()
    }


def pieces(
    text: str,
    runs: tuple[str, str, str] = ('each', 'fresh', 'whole'),
    stop: tuple[str] = ('TESTS',),
) -> dict[str, str]:
    """Return { test: a hash of all the code it uses }, for a file with a list TESTS.

    That's its own code, every helper it uses, and what those use. What runs around every test
    (runs) counts for each. Imports don't.
    """
    tree, lines = ast.parse(text), text.split('\n')
    has, rest = (
        {},
        [],
    )  # what each name at the top of the file is made of, and what stands there without a name
    for n in tree.body:
        its = (
            [n.name]
            if isinstance(n, (ast.FunctionDef, ast.ClassDef))
            else [x.id for t in n.targets for x in ast.walk(t) if isinstance(x, ast.Name)]
            if isinstance(n, ast.Assign)
            else [n.target.id]
            if isinstance(n, ast.AnnAssign) and isinstance(n.target, ast.Name)
            else []
        )
        if its:
            for x in its:
                has.setdefault(x, []).append(n)
        elif not isinstance(n, (ast.Import, ast.ImportFrom, ast.If)) and not (
            isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)
        ):  # nor what a file says about itself
            rest.append(n)
    uses = {
        x: {y.id for n in all_ for y in ast.walk(n) if isinstance(y, ast.Name) and y.id in has}
        - {x, *stop}
        for x, all_ in has.items()
    }

    def closure(names: set[str]) -> set[str]:
        got: set[str] = set()
        new = {n for n in names if n in has}
        while new:
            got |= new
            new = {y for x in new for y in uses[x]} - got
        return got

    def code(n: ast.stmt) -> str:
        return '\n'.join(
            lines[
                min([n.lineno, *(d.lineno for d in getattr(n, 'decorator_list', []))])
                - 1 : n.end_lineno
            ]
        )

    listed = has['TESTS'][0].value.elts  # written with its type or without

    def named(t: str) -> str:
        return '_'.join(
            [
                *(
                    d.id
                    for d in getattr(has[t][0], 'decorator_list', [])
                    if isinstance(d, ast.Name) and not t.startswith(f'{d.id}_')
                ),
                t,
            ]
        )  # @phone makes it phone_..., if it isn't called that already

    tests = {named(e.id): {e.id} for e in listed if isinstance(e, ast.Name)}
    tests.update(
        {
            f'{e.value.args[0].id}_{x.id}': {x.id, e.value.args[0].id}
            for e in listed
            if isinstance(e, ast.Starred)
            for x in e.value.args[1].elts
        }
    )
    out = {}
    for t, names in tests.items():
        all_ = closure(
            {*names, *runs} | {y.id for n in rest for y in ast.walk(n) if isinstance(y, ast.Name)}
        )
        out[t] = sha(
            '\n'.join(
                [*(code(n) for n in rest), *(code(n) for x in sorted(all_) for n in has[x])]
            ).encode()
        )
    return out


def tests(kind: str) -> dict[str, str]:
    """Every test, and the hash of what it's made of.

    On windows its file, on a tablet its function and the helpers it uses (device.py, kit.py).
    """
    if kind == 'windows':
        its = [f for kind in TYPES for f in (TESTS / kind / 'windows').glob('*.ts')]
        return {f.stem: sha(f.read_bytes()) for f in its}
    return pieces(
        '\n'.join(
            f.read_text(encoding='utf-8')
            for f in [
                *(HERE / name for name in ('tablet.py', 'device.py', 'kit.py')),
                *sorted(f for kind in TYPES for f in (TESTS / kind / 'android').glob('*.py')),
                TESTS / 'integration/android/inside.py',
            ]
        )
    )


def now(
    kind: str,
    its: dict[str, str] | None = None,
    parts: dict[str, str] | None = None,
    by: dict[str, set[str]] | None = None,
) -> dict[str, str]:
    """{ test: the hash of all that can break it }."""
    its, parts, by = its or files(kind), parts or tests(kind), by or table(kind)
    return {
        t: sha(
            '\n'.join(
                [
                    own,
                    *(
                        f'{f} {h}'
                        for f, h in sorted(its.items())
                        if f not in by or t.removeprefix('phone_') in by[f]
                    ),
                ]
            ).encode()
        )
        for t, own in parts.items()
    }


def read() -> dict[str, Any]:
    """Return which tests have passed, and on what."""
    return json.loads(RECORD.read_text(encoding='utf-8')) if RECORD.exists() else {}


def due(
    kind: str, code: dict[str, str] | None = None, record: dict[str, dict[str, str]] | None = None
) -> list[str]:
    """Return the tests that haven't passed on the code as it is."""
    had = (read() if record is None else record).get(kind, {})
    return [t for t, h in (code or now(kind)).items() if had.get(t) != h]


def passed(kind: str, names: list[str], before: dict[str, str]) -> None:
    """Write down the ones that passed. before: now() when they began.

    A test whose code changed meanwhile isn't written down.
    """
    code, r = now(kind), read()
    r.setdefault(kind, {}).update(
        {t: code[t] for t in names if t in code and code[t] == before.get(t)}
    )
    r[kind] = {t: h for t, h in r[kind].items() if t in code}
    RECORD.parent.mkdir(parents=True, exist_ok=True)
    RECORD.write_text(json.dumps(r, indent=1, sort_keys=True) + '\n', encoding='utf-8')


def test() -> None:
    """Check this script on made-up cases."""
    for kind in ('windows', 'tablet'):
        its, parts, by = files(kind), tests(kind), table(kind)
        assert not [f for f in its if f.endswith('/readme.md')], f'{kind}: a readme breaks no test'
        gone = [f for f in by if f not in its]
        assert not gone, f'{kind}: covers.json names files that are not there: {gone}'
        plain = {t.removeprefix('phone_') for t in parts}
        assert not (wrong := {t for all_ in by.values() for t in all_} - plain), (
            f'{kind}: covers.json names tests that are not there: {wrong}'
        )
        was = now(kind, its, parts, by)
        r = {kind: dict(was)}
        assert not due(kind, was, r)
        for f in its:  # a change to one file makes just its own tests due
            new = due(kind, now(kind, {**its, f: 'x'}, parts, by), r)
            want = {t for t in parts if (f not in by or t.removeprefix('phone_') in by[f])}
            assert set(new) == want and new, f'{kind}: {f} makes {new} due'
        one = next(iter(parts))
        assert due(kind, now(kind, its, {**parts, one: 'x'}, by), r) == [one]
        assert due(kind, was, {}) == list(was)
    small = (
        'import os\nA = 1\ndef low():\n    return A\ndef help():\n    return low()\ndef '
        'fresh():\n    pass\ndef phone(f):\n    return f\ndef one():\n    help()\ndef '
        'two():\n    pass\n@phone\ndef three():\n    pass\nTESTS = [one, two, three, '
        '*map(phone, [two])]\n'
    )
    was = pieces(small)
    for old, new, want in (
        ('A = 1', 'A = 2', {'one'}),
        ('return low()', 'return low() + 1', {'one'}),
        ('def two():\n    pass', 'def two():\n    1', {'two', 'phone_two'}),
        ('return f', 'return f or 1', {'phone_two', 'phone_three'}),
        (
            'def fresh():\n    pass',
            'def fresh():\n    1',
            {'one', 'two', 'phone_two', 'phone_three'},
        ),
        ('import os', 'import re', set()),
        ('TESTS = [one, two,', 'TESTS = [two, one,', set()),
    ):
        assert (
            small.count(old) == 1
            and {t for t, h in pieces(small.replace(old, new)).items() if h != was[t]} == want
        ), f'{old}: a change to it is one for {want}'
    assert (
        len(tests('tablet')) > 55
        and 'phone_colors' in tests('tablet')
        and 'phone_pen' in tests('tablet')
    )
    print('all passed')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['test']:
        test()
    elif a[:1] == ['now']:  # for windows.ts, before it starts
        print(json.dumps({'code': (c := now(a[1])), 'due': due(a[1], c)}))
    elif a[:1] == [
        'passed'
    ]:  # and after: the tests' names, with what `now` said on the standard input
        passed(a[1], a[2:], json.load(sys.stdin)['code'])
    else:
        for kind in ('windows', 'tablet'):
            print(f'{kind}: {", ".join(due(kind)) or "nothing"}')

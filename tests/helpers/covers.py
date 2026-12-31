"""Which of the study pane's tests still have to run after a change (2026.12.25).

A test that passed is written down with a hash of everything that can break it, so only the ones
whose own files changed since are due again. It's by what's in the files, so it holds in any copy
of the code, and one that failed is due until it passes.

    python tests/run.py local windows --changed    the tests in windows that are due
    python tests/run.py local tablet --changed     the Android app's
    python tests/run.py due                        what is due, of all three
    python tests/run.py due test

There are three kinds: windows, tablet, and inside, the tests that run inside the Android app
(tests/integration/android/).

covers.json says which tests a file can break. A file it doesn't name is one that everything uses,
so it makes every test due. The unit tests take a second, so all of them always run. This is only
for the time in between. What a release asks for is every test, on the very app that goes out, and
passed_tests.py keeps that record. It asks here what each test is made of.
"""

import ast
import hashlib
import importlib.util
import json
import re
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/build'))
import build_pages
from where import AWAY, sure

HERE = Path(__file__).resolve().parent
TESTS, PANE = HERE.parent, HERE.parents[1]
TYPES = ('functional', 'performance', 'end.to.end')  # the folders with a test of a whole app
KINDS = ('windows', 'tablet', 'inside')
INSIDE = 'INSIDE'  # the list in inside.py of the tests that run inside the app
HELPS = ('tablet.py', 'device.py', 'kit.py')  # what every test on a tablet is run with
RECORD = AWAY / 'tests/passed.json'


def sha(b: bytes) -> str:
    """Return a hash. Line endings don't count."""
    return hashlib.sha256(b.replace(b'\r\n', b'\n')).hexdigest()


def table(kind: str) -> dict[str, set[str]]:
    """{ file: the tests it can break }, with the groups put in."""
    t = json.loads((HERE / 'covers.json').read_text(encoding='utf-8'))[kind]

    def flat(names: list[str]) -> set[str]:
        return {x for n in names for x in (flat(t['groups'][n[1:]]) if n[0] == '+' else {n})}

    any_file = set(t.get('always', []))
    if 'measured' in t:  # what a test that came later reaches isn't known
        any_file |= {n for n in tests(kind) if n not in t['measured']}
    return {f: flat(names) | any_file for f, names in t['files'].items()}


def files(kind: str) -> dict[str, str]:
    """Return what the pane, or the Android app, is made from, without its tests.

    { its name: its hash }.
    """
    if kind != 'windows':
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
    runs: tuple[str, ...] = ('each', 'fresh', 'whole'),
    stop: tuple[str, ...] = ('TESTS',),
    made_by: str = '',
) -> dict[str, str]:
    """Return { test: a hash of all the code it uses }, for a file with a list TESTS.

    That's its own code, every helper it uses, and what those use. What runs around every test
    (runs) counts for each. Imports don't. made_by: another list, whose tests are made and have no
    function of their own. Then it's one hash, by the list's name, of all that it uses.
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

    listed = [] if made_by else has['TESTS'][0].value.elts  # written with its type or without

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
    if made_by:
        tests = {made_by: uses[made_by]}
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


def in_kotlin(files: dict[str, str]) -> dict[str, str]:
    """Return { test: a hash of the Kotlin it uses }, of these files ({ name: text }).

    Inside.kt says which class runs each test. What that uses is found by the names of what's in
    the other files. One that no test is seen to use, such as what only Android starts, can be used
    by any.
    """
    line = re.compile(r'"(\w+)" to \{ on -> (\w+)\(on[,)][^\n]*')
    first = files['Inside']
    runs = {m[1]: (m[2], m[0]) for m in line.finditer(first)}
    files = {**files, 'Inside': line.sub('', first)}  # each test has only its own line of that
    made = (
        r'(?m)^(?:[\w@]+ )*(?:class|object|interface|typealias|fun|val|var) '
        r'(?:<.*?> )?(?:\w+\.)?(\w+)'
    )
    has = {n: {n, *re.findall(made, text)} for n, text in files.items()}
    uses = {
        n: {m for m in files if has[m] & set(re.findall(r'\w+', text))}
        for n, text in files.items()
    }

    def closure(name: str) -> set[str]:
        got: set[str] = set()
        new = {name, 'Inside'} & set(files)
        while new:
            got |= new
            new = {y for x in new for y in uses[x]} - got
        return got

    of = {t: closure(name) if name in files else set(files) for t, (name, _) in runs.items()}
    loose = set(files) - {n for its in of.values() for n in its}
    return {
        t: sha('\n'.join([runs[t][1], *(files[n] for n in sorted(its | loose))]).encode())
        for t, its in of.items()
    }


def in_the_list(text: str) -> list[str]:
    """Return the names in the list INSIDE of inside.py, which the tests there are called by."""
    listed = next(
        n.value
        for n in ast.parse(text).body
        if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == INSIDE
    )
    its = [n.value for n in ast.walk(listed) if isinstance(n, ast.Constant)]
    return [str(x) for x in its]


def inside() -> dict[str, str]:
    """Return every test that runs inside the app, and the hash of what it's made of."""
    at = TESTS / 'integration/android'
    own = (at / 'inside.py').read_text(encoding='utf-8')
    text = '\n'.join([*((HERE / n).read_text(encoding='utf-8') for n in HELPS), own])
    around = pieces(text, stop=('TESTS', INSIDE), made_by=INSIDE)[INSIDE]
    kotlin = in_kotlin({f.stem: f.read_text(encoding='utf-8') for f in at.rglob('*.kt')})
    return {f'inside_{n}': sha(f'{around} {kotlin.get(n)}'.encode()) for n in in_the_list(own)}


def tests(kind: str) -> dict[str, str]:
    """Every test, and the hash of what it's made of.

    On windows its file, on a tablet its function and the helpers it uses (device.py, kit.py), and
    inside the app its Kotlin and what starts it there.
    """
    if kind == 'inside':
        return inside()
    if kind == 'windows':
        its = [f for kind in TYPES for f in (TESTS / kind / 'windows').glob('*.ts')]
        return {f.stem: sha(f.read_bytes()) for f in its}
    return pieces(
        '\n'.join(
            f.read_text(encoding='utf-8')
            for f in [
                *(HERE / name for name in HELPS),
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
    for kind in KINDS:
        its, parts, by = files(kind), tests(kind), table(kind)
        assert not [f for f in its if f.endswith('/readme.md')], f'{kind}: a readme breaks no test'
        gone = [f for f in by if f not in its]
        assert not gone, f'{kind}: covers.json names files that are not there: {gone}'
        plain = {t.removeprefix('phone_') for t in parts}
        assert not (wrong := {t for all_ in by.values() for t in all_} - plain), (
            f'{kind}: covers.json names tests that are not there: {wrong}'
        )
        listed = json.loads((HERE / 'covers.json').read_text(encoding='utf-8'))[kind]
        assert not (gone := set(listed.get('measured', [])) - plain), f'{kind}: not there: {gone}'
        new_ones = plain - set(listed.get('measured', plain))
        assert all(new_ones <= all_ for all_ in by.values()), f'{kind}: every file can break these'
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
    made = 'def low():\n    1\ndef test():\n    low()\ndef other():\n    1\nINSIDE = [test()]\n'
    of = {'runs': (), 'stop': (INSIDE,), 'made_by': INSIDE}
    for old, new, same in (
        ('    1\ndef test', '    2\ndef test', False),
        ('1\nINS', '2\nINS', True),
    ):
        assert (pieces(made, **of) == pieces(made.replace(old, new), **of)) == same, old
    kotlin = {
        'Inside': 'class Inside {\n  "a" to { on -> A(on).run() },\n'
        '  "b" to { on -> A(on).b() },\n  "c" to { on -> C(on, C.D).run() },\n}\n',
        'A': 'internal class A(on: Inside) {\n  Its(on)\n}\n',
        'C': 'class C {}\n',
        'Its': 'internal class Its {}\nfun more() = 1\n',
        'Odd': 'class Odd : ContentProvider() {}\n',
    }
    was = in_kotlin(kotlin)
    for file, old, new, want in (
        ('A', 'Its(on)', 'Its(on) ', {'a', 'b'}),
        ('Its', '= 1', '= 2', {'a', 'b'}),
        ('C', '{}', '{ }', {'c'}),
        ('C', '{}', '{ more() }', {'c'}),
        ('Odd', '{}', '{ }', {'a', 'b', 'c'}),  # nothing names it, so any can use it
        ('Inside', '{\n', '{ \n', {'a', 'b', 'c'}),
        ('Inside', 'A(on).b()', 'A(on).c()', {'b'}),
    ):
        now_ = in_kotlin({**kotlin, file: kotlin[file].replace(old, new, 1)})
        assert {t for t, h in now_.items() if h != was[t]} == want, f'{file}: {old}'
    assert set(in_kotlin({**kotlin, 'D': 'class D { more() }'})) == set(was)
    real = {
        f.stem: f.read_text(encoding='utf-8') for f in TESTS.glob('integration/android/**/*.kt')
    }
    assert {f'inside_{t}' for t in in_kotlin(real)} == set(tests('inside')), (
        'inside.py and Inside.kt name other tests'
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
        for kind in KINDS:
            print(f'{kind}: {", ".join(due(kind)) or "nothing"}')

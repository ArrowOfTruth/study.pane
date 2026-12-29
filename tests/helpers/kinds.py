"""What each test is: its type, what it needs, and what else it's for.

The type (unit, integration, functional ...) is the folder it's in. What it needs (linux, windows,
tablet, clean windows) says where it can run. kinds.json has that, and its other purposes
(security, accessibility ...).

    python tests/run.py kinds              a table of how many there are of each, and where nothing
                                           is
    python tests/run.py kinds security     the tests for that purpose, that need that, or of that
                                           type
    python tests/run.py kinds test

A new test gets a line in kinds.json, or the unit tests fail. So does a test in the folder of
another type, or a need or a purpose that isn't in its lists.
"""

import ast
import json
import re
import sys
from pathlib import Path
from typing import cast

import covers

HERE = Path(__file__).resolve().parent
AT = HERE.parent
ALL = json.loads((HERE / 'kinds.json').read_text(encoding='utf-8'))
TYPES, NEEDS, PURPOSES = list(ALL['types']), list(ALL['needs']), list(ALL['purposes'])
# { type/part: { test: what it needs, and what it's for } }
TESTS = cast('dict[str, dict[str, list[str]]]', ALL['tests'])
NONE = 'acceptance'  # the one type that no program does
SEVERAL = {  # a program with more than one test in it
    'integration/syncing/sync': ('rounds', 'rules'),
    'smoke/android/install_update_uninstall': (
        'a new install opens',
        'an update keeps what was written',
        'it is uninstalled',
    ),
    'smoke/windows/install.update.uninstall': (
        'install, update, uninstall',
        'the released pane updates to this one, and keeps everything',
        'the installed pane opens',
    ),
}


def parts(kind: str) -> list[str]:
    """Return the parts that a type has tests of: the folders in its own."""
    return sorted(d.name for d in (AT / kind).glob('*/') if d.name != '__pycache__')


def on_a_tablet(folder: str) -> set[str]:
    """Return the tests in a folder that run on a virtual tablet, a phone's too."""
    its = {
        name
        for file in (AT / folder).glob('*.py')
        for name in re.findall(r'(?m)^def (\w+)\(', file.read_text(encoding='utf-8'))
    }
    return {t for t in covers.tests('tablet') if t in its or t.removeprefix('phone_') in its}


def inside() -> set[str]:
    """Return the tests that run inside the app: the names in the list in inside.py."""
    tree = ast.parse((AT / 'integration/android/inside.py').read_text(encoding='utf-8'))
    listed = next(
        n.value
        for n in tree.body
        if isinstance(n, ast.Assign) and ast.unparse(n.targets[0]) == 'INSIDE'
    )
    its = [n.value for n in ast.walk(listed) if isinstance(n, ast.Constant)]
    return {f'inside_{name}' for name in its}


def names(folder: str) -> set[str]:
    """Return the tests there really are in a folder, such as functional/android."""
    kind, part = folder.split('/')
    if folder == 'unit/android':
        return {f.stem.removesuffix('Test') for f in (AT / folder).rglob('*Test.kt')}
    if folder == 'unit/tools':  # and what each tool tests of itself, which its list has
        own = {n for n in TESTS[folder] if '/' in n and (AT.parent / n).is_file()}
        return own | {f.stem.removeprefix('test_') for f in (AT / folder).glob('test_*.py')}
    if part == 'android' and kind != 'smoke':
        return inside() if kind == 'integration' else on_a_tablet(folder)
    its = {f.stem for f in (AT / folder).glob('*.py' if part == 'android' else '*.ts')}
    several = {k.rsplit('/', 1)[1]: v for k, v in SEVERAL.items() if k.startswith(f'{folder}/')}
    return (its - set(several)) | {name for more in several.values() for name in more}


def there() -> dict[str, set[str]]:
    """Return the tests there really are, in each folder. A phone's count with the tablet's."""
    out = {}
    for folder in (f'{kind}/{part}' for kind in TYPES for part in parts(kind)):
        its = names(folder)
        out[folder] = {n for n in its if n.removeprefix('phone_') not in its - {n}}
    return out


def words(its: list[str], part: str) -> str:
    """Return what to give run.py for these tests of windows or android, whatever their type."""
    said = []
    for folder in TESTS:
        kind, its_part = folder.split('/')
        if its_part == part and kind in covers.TYPES:
            here = names(folder)
            if chosen := [n for n in its if n in here]:
                said += [kind, part, *chosen]
    known = set(said)
    return ' '.join([*said, *(n for n in its if n not in known)])


def test() -> None:
    """Check that kinds.json has every test once, as it is."""
    real = there()
    assert set(real) == set(TESTS), (
        f'kinds.json and tests/ have other folders: {sorted(set(real) ^ set(TESTS))}'
    )
    for folder, its in real.items():
        listed = set(TESTS[folder])
        assert not its - listed, (
            f'{folder}: these have no line in kinds.json, which says what each test needs and '
            f"what it's for: {sorted(its - listed)}"
        )
        assert not listed - its, (
            f'{folder}: kinds.json names tests that are not there: {sorted(listed - its)}'
        )
    for folder, its in TESTS.items():
        for n, (need, *purposes) in its.items():
            assert need in NEEDS and set(purposes) <= set(PURPOSES), (
                f'{folder} {n}: {need}, {purposes}'
            )
    for part in ('windows', 'android'):  # one run has them all, so a name says which one is meant
        every = [n for kind in covers.TYPES for n in names(f'{kind}/{part}')]
        assert len(every) == len(set(every)), f'{part}: two tests have the same name'
        assert set(every) == set(covers.tests('tablet' if part == 'android' else part)), part
        assert not set(every) & set(TYPES), f'{part}: a test is called as a type is'
    used = {p for its in TESTS.values() for _, *ps in its.values() for p in ps}
    assert used == set(PURPOSES), f'nothing tests this: {set(PURPOSES) - used}'
    assert {need for its in TESTS.values() for need, *_ in its.values()} == set(NEEDS)
    assert {folder.split('/')[0] for folder in TESTS} == set(TYPES) - {NONE}
    assert words(['semester', 'long', 'notes', '--times', '2'], 'windows') == (
        'functional windows notes end.to.end windows semester performance windows long --times 2'
    )
    print('Every test has its type and what it needs, and every purpose has a test.')


def table() -> None:
    """Print how many tests there are of each type, by what they need and what they're for."""
    every = [(folder.split('/')[0], x) for folder, its in TESTS.items() for x in its.values()]
    types = [kind for kind in TYPES if kind != NONE]
    wide = max(map(len, [*PURPOSES, *NEEDS])) + 2
    print(' ' * wide + ''.join(f'{kind:>13}' for kind in types))
    for listed in (NEEDS, PURPOSES):
        for label in listed:
            counts = [sum(kind == k and label in x for k, x in every) for kind in types]
            print(f'{label:{wide}}' + ''.join(f'{n or "-":>13}' for n in counts))
        print()


if __name__ == '__main__':
    asked = ' '.join(sys.argv[1:])
    if asked == 'test':
        test()
    elif asked:
        for folder, its in TESTS.items():
            if found := [n for n, x in its.items() if asked in x or asked == folder.split('/')[0]]:
                print(f'{folder}: {", ".join(found)}')
    else:
        table()

"""What each test is for.

Its level (unit, integration, system, acceptance) and its purposes (functional, security,
performance ...), from kinds.json.

    python tests/run.py kinds              a table of how many there are of each, and where nothing
                                           is
    python tests/run.py kinds security     the tests for that purpose, or of that level
    python tests/run.py kinds test

A new test gets a line in kinds.json, or the unit tests fail. So does a level or a purpose that
isn't in its lists.
"""

import json
import sys
from pathlib import Path

import covers

HERE = Path(__file__).resolve().parent
ALL = json.loads((HERE / 'kinds.json').read_text(encoding='utf-8'))
LEVELS, PURPOSES, TESTS = list(ALL['levels']), list(ALL['purposes']), ALL['tests']


def there() -> dict[str, set[str]]:
    """Return the tests there really are."""
    tablet = list(covers.tests('tablet'))
    return {
        'unit': {
            f.stem
            for at in ('unit/pane', 'integration/syncing', 'performance/pane')
            for f in (HERE.parent / at).glob('*.js')
        },
        'app': {
            f.stem.removesuffix('Test') for f in (HERE.parent / 'unit/android').rglob('*Test.kt')
        },
        'python': {
            f.stem.removeprefix('test_') for f in (HERE.parent / 'unit/tools').glob('test_*')
        },
        'windows': set(covers.tests('windows')),
        'tablet': {
            t
            for t in tablet
            if not (t.startswith('phone_') and t.removeprefix('phone_') in tablet)
        },
    }


def test() -> None:
    """Check this script on made-up cases."""
    for where, names in there().items():
        its = set(TESTS[where])
        assert not names - its, (
            f'{where}: these have no line in kinds.json, which says what each test is for: '
            f'{sorted(names - its)}'
        )
        assert not its - names, (
            f'{where}: kinds.json names tests that are not there: {sorted(its - names)}'
        )
    for where, its in TESTS.items():
        for n, (level, *purposes) in its.items():
            assert level in LEVELS and purposes and set(purposes) <= set(PURPOSES), (
                f'{where} {n}: {level}, {purposes}'
            )
    used = {p for its in TESTS.values() for _, *ps in its.values() for p in ps}
    assert used == set(PURPOSES), f'nothing tests this: {set(PURPOSES) - used}'
    assert {level for its in TESTS.values() for level, *_ in its.values()} == set(LEVELS)
    print('Every test has its level and its purposes, and every purpose has a test.')


def table() -> None:
    """Print how many tests there are of each level and purpose."""
    every = [(level, p) for its in TESTS.values() for level, *ps in its.values() for p in ps]
    wide = max(map(len, PURPOSES)) + 2
    print(' ' * wide + ''.join(f'{x:>13}' for x in LEVELS))
    for p in PURPOSES:
        print(f'{p:{wide}}' + ''.join(f'{every.count((x, p)) or "-":>13}' for x in LEVELS))


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['test']:
        test()
    elif a:
        for where, its in TESTS.items():
            if names := [n for n, its_ in its.items() if a[0] in its_]:
                print(f'{where}: {", ".join(names)}')
    else:
        table()

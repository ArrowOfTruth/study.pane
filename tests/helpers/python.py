"""The tests of the tools that are written in Python, from tests/unit/tools/.

    python tests/run.py unit tools                every one, and each tool's own test
                                                  (github.py own)
    python tests/run.py unit tools <names>        only these files, such as updates
    python tests/helpers/python.py --part 2/8     the second of eight parts, which github.py own
                                                  runs side by side: every eighth test

Each file tests the script it's named for, with the internet, GitHub, and every program made up.
What each tool can test of itself, on the real files, is its own command `test`.
"""

import itertools
import json
import os
import sys
import unittest
from collections.abc import Iterator
from pathlib import Path

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'tests/unit/tools'
RAN = os.environ.get('PANE_RAN', '')  # where to write down which passed (every_test.py)
TOOLS = (
    'tools/build',
    'tools/code.standards',
    'tools/common',
    'tools/environments',
    'tools/release',
    'course.data',
    'tests/helpers',
    'tests',
)


def each(tests: unittest.TestSuite) -> Iterator[unittest.TestCase]:
    """Give every test by itself, in the order they'd run."""
    for its in tests:
        if isinstance(its, unittest.TestSuite):
            yield from each(its)
        else:
            yield its


def chosen(a: list[str]) -> unittest.TestSuite:
    """Return the tests that are asked for: of these files, of one part, or all of them.

    The parts take turns, test by test, so the long ones of one file don't all end up in one.
    """
    names = [] if a[:1] == ['--part'] else a
    its = [f'test_{n}' for n in names] or sorted(f.stem for f in HERE.glob('test_*.py'))
    tests = unittest.defaultTestLoader.loadTestsFromNames(its)
    if names == a:
        return tests
    part, parts = map(int, a[1].split('/'))
    if not 1 <= part <= parts:
        sys.exit(f'There is no part {a[1]}')
    return unittest.TestSuite(itertools.islice(each(tests), part - 1, None, parts))


def main(a: list[str]) -> bool:
    """Run them, and return whether all passed."""
    sys.path[:0] = [str(HERE), *(str(PANE / d) for d in TOOLS)]
    its = chosen(a)
    names = [x.id() for x in each(its)]  # asked first: a suite lets go of each that has run
    went = unittest.TextTestRunner(stream=sys.stdout, buffer=False).run(its)
    if RAN:
        not_passed = {
            x.id().split(' ')[0] for x, _ in [*went.failures, *went.errors, *went.skipped]
        }
        passed = [n for n in names if n not in not_passed]
        name = f'tools.{"-".join(a).strip("-").replace("/", ".of.") or "all"}.json'
        (Path(RAN) / name).write_text(json.dumps(passed, indent=1) + '\n', encoding='utf-8')
    return went.wasSuccessful()


if __name__ == '__main__':
    sys.exit(0 if main(sys.argv[1:]) else 1)

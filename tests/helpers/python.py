"""The tests of the tools that are written in Python, from tests/unit/tools/.

    python tests/run.py unit tools                every one, and each tool's own test
                                                  (github.py own)
    python tests/run.py unit tools <names>        only these files, such as updates

Each file tests the script it's named for, with the internet, GitHub, and every program made up.
What each tool can test of itself, on the real files, is its own command `test`.
"""

import sys
import unittest
from pathlib import Path

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'tests/unit/tools'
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


def main(names: list[str]) -> bool:
    """Run them, and return whether all passed."""
    sys.path[:0] = [str(HERE), *(str(PANE / d) for d in TOOLS)]
    its = [f'test_{n}' for n in names] or sorted(f.stem for f in HERE.glob('test_*.py'))
    tests = unittest.defaultTestLoader.loadTestsFromNames(its)
    return unittest.TextTestRunner(stream=sys.stdout, buffer=False).run(tests).wasSuccessful()


if __name__ == '__main__':
    sys.exit(0 if main(sys.argv[1:]) else 1)

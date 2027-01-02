"""A program that ends with the one that started it, however that one ends (goes_too.py)."""

import subprocess
import sys
import time
import unittest

from standins import PANE, Case

# Each has a file open as long as it runs. The first ends once the test is over, or by itself
NOT_GIVEN = """
import os, time
f = open('not.given', 'w')
print('up', flush=True)
end_by = time.time() + 20
while not os.path.exists('over') and time.time() < end_by:
    time.sleep(0.1)
"""
GIVEN = """
import subprocess, sys
f = open('given', 'w')
sys.stdin.readline()
subprocess.run([sys.executable, '-c', sys.argv[1]])
"""
RUN = """
import subprocess, sys
sys.path.insert(0, sys.argv[1])
from goes_too import goes_too
its = subprocess.Popen(
    [sys.executable, '-c', *sys.argv[2:]], stdin=subprocess.PIPE, stdout=subprocess.PIPE
)
goes_too(its.pid)
its.stdin.write(bytes([10]))
its.stdin.flush()
its.stdout.readline()
print('up', flush=True)
its.wait()
"""


@unittest.skipUnless(sys.platform == 'win32', 'only Windows has a job for it')
class GoesToo(Case):
    """With programs that only wait, in a folder of their own."""

    def is_open(self, name: str) -> bool:
        """Say whether a program has this file open. Windows deletes none that is."""
        try:
            (self.folder / name).unlink(missing_ok=True)
        except PermissionError:
            return True
        return False

    def stays_open(self, name: str) -> bool:
        """Say whether a program still has this file open after 5 seconds, or sooner if not."""
        end_by = time.time() + 5
        while (on := self.is_open(name)) and time.time() < end_by:
            time.sleep(0.1)
        return on

    def test_it_ends_with_the_one_that_started_it(self) -> None:
        """Also when that's killed. What it started itself goes on: others may need it."""
        its = subprocess.Popen(
            [sys.executable, '-c', RUN, str(PANE / 'tests/helpers'), GIVEN, NOT_GIVEN],
            stdout=subprocess.PIPE,
            text=True,
            cwd=self.folder,
        )
        with its:
            self.assertEqual(its.stdout.readline().strip() if its.stdout else '', 'up')
            self.assertTrue(self.is_open('given'))
            its.kill()
        self.assertFalse(self.stays_open('given'), 'it went on without it')
        self.assertTrue(self.is_open('not.given'))
        self.put('over')
        self.assertFalse(self.stays_open('not.given'), 'nothing of the test goes on after it')

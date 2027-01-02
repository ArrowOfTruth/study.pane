"""Tests of tests/helpers/tablet.py: the port of a virtual tablet, and what it's set to."""

import socket
import subprocess
import sys
import unittest
from pathlib import Path
from typing import override
from unittest import mock

import tablet
from standins import PANE, Case, Programs

# A run of one test, up to where its virtual tablet would start: the emulator is made up
RUN = """
import sys
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0, sys.argv[1])
import tablet
tablet.SDK = Path(sys.argv[2])
tablet.TIMES = tablet.tablet.out = Path(sys.argv[3])
tablet.TIMES = tablet.TIMES / 'times.json'
tablet.args = SimpleNamespace(slow=False)
tablet.adb = lambda *_, **__: b''
tablet.ends_with_run = lambda *_: None
tablet.left_on = lambda _: []
tablet.subprocess = SimpleNamespace(
    Popen=lambda *_, **__: SimpleNamespace(wait=lambda _: 0, pid=0), STDOUT=0,
    TimeoutExpired=TimeoutError,
)
def closed(*_):
    raise ConnectionRefusedError
tablet.socket.create_connection = closed

def ready():
    port = tablet.tablet.device.removeprefix('emulator-')
    print(port, flush=True)
    sys.stdin.readline()
    print((tablet.SDK / f'pane.avd/pane.{port}.avd/config.ini').is_file(), flush=True)
    sys.exit(0)

tablet.share([ready], 1, ready, print)
"""


class Port(Case):
    """Which one a run gets, beside others that run or have ended."""

    @override
    def setUp(self) -> None:
        """Make a folder in place of Android's tools, with a system image."""
        super().setUp()
        (self.folder / 'system-images/android-36/google_apis/x86_64').mkdir(parents=True)
        self.instead(tablet, SDK=self.folder, HELD={})
        self.instead(socket, create_connection=mock.Mock(side_effect=ConnectionRefusedError))
        self.addCleanup(self.let_go)

    @staticmethod
    def let_go() -> None:
        """Give back the ports this test took itself."""
        for f in tablet.HELD.values():
            f.close()

    def run_one(self, name: str) -> subprocess.Popen[str]:
        """Start another run of the tests, which goes on until it's given a line."""
        (self.folder / name).mkdir()
        its = subprocess.Popen(
            [
                sys.executable,
                '-c',
                RUN,
                str(PANE / 'tests/helpers'),
                str(self.folder),
                str(self.folder / name),
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
        )
        self.addCleanup(its.communicate)
        self.addCleanup(its.kill)
        return its

    def test_two_at_the_same_moment_have_one_each(self) -> None:
        """Neither removes the other's disk, and an ended run's port can be had again."""
        runs = [self.run_one('one'), self.run_one('two')]
        ports = [its.stdout.readline().strip() for its in runs if its.stdout]
        kept = [its.communicate('\n')[0].strip() for its in runs]
        self.assertEqual(kept, ['True', 'True'])
        self.assertEqual(sorted(ports), ['5580', '5582'])
        self.assertEqual(tablet.take_port(), 5580)

    def test_a_run_that_was_killed_leaves_its_port_free(self) -> None:
        """The system lets go of it, and what it left is cleared away."""
        its = self.run_one('one')
        self.assertEqual(its.stdout.readline().strip() if its.stdout else '', '5580')
        disk = self.folder / 'pane.avd/pane.5580.avd'
        self.assertTrue(disk.is_dir())
        its.kill()
        its.wait()
        self.assertEqual(tablet.take_port(), 5580)
        self.assertFalse(disk.exists())

    def test_one_that_is_used_is_passed_over(self) -> None:
        """By a virtual tablet that runs, by a disk in use, or by this run before."""
        for port in (5580, 5582):
            self.put(f'pane.avd/pane.{port}.avd/config.ini', 'x')
        taken = mock.MagicMock()
        self.instead(
            socket, create_connection=lambda at, _: taken if at[1] == 5580 else self.refused()
        )
        moves = Path.rename

        def rename(old: Path, new: Path) -> Path:
            if '5582' in old.name:
                raise PermissionError
            return moves(old, new)

        self.instead(Path, rename=rename)
        self.assertEqual([tablet.take_port(), tablet.take_port()], [5584, 5586])
        self.assertEqual(
            sorted(f.name for f in (self.folder / 'pane.avd').iterdir()),
            ['pane.5580.avd', 'pane.5582.avd'],
        )

    def runs_on(self, port: int, ours: bool = True) -> list[int]:
        """Have a virtual tablet run on this port. Return the ones that were stopped."""
        its, stopped = {41: ours, 42: ours}, list[int]()
        where = self.folder / 'emulator' if ours else self.folder / 'another.sdk'
        args_ = f'-avd pane.{port} -port {port} -no-window'

        def program(words: list[str]) -> str:
            if words[0] == 'taskkill':
                stopped.append(int(words[-1]))
                its.pop(stopped[-1])
                return ''
            return ''.join(f'{n}|{where / "emulator.exe"}|emulator.exe {args_}\n' for n in its)

        self.instead(tablet.subprocess, run=Programs(program).run)
        answers = mock.MagicMock()

        def connects(at: tuple[str, int], _: float) -> object:
            return answers if at[1] == port and its else self.refused()

        self.instead(socket, create_connection=connects)
        return stopped

    @unittest.skipUnless(sys.platform == 'win32', 'only there a run is on a computer that stays')
    def test_one_that_outlived_its_run_is_stopped(self) -> None:
        """Both its programs, since no run has that port's lock."""
        stopped = self.runs_on(5580)
        self.assertEqual(tablet.take_port(), 5580)
        self.assertEqual(stopped, [41, 42])

    @unittest.skipUnless(sys.platform == 'win32', 'only Windows has a job for it')
    def test_both_its_programs_end_with_the_run(self) -> None:
        """The emulator, and the tablet that it starts a moment later."""
        there, given = iter([[7], [7], [7, 8]]), list[int]()
        self.instead(tablet, left_on=lambda _: next(there), goes_too=given.append)
        self.instead(tablet.time, sleep=lambda _: None)
        tablet.ends_with_run(7, 5580)
        self.assertEqual(given, [7, 8])
        self.assertEqual(self.printed.getvalue(), '')

    @unittest.skipUnless(sys.platform == 'win32', 'only Windows has a job for it')
    def test_one_that_can_not_end_with_the_run_is_said(self) -> None:
        """The run goes on all the same: its own end still stops it."""
        self.instead(tablet, goes_too=mock.Mock(side_effect=OSError('refused')))
        tablet.ends_with_run(7, 5580)
        self.assertIn('if its run is stopped from outside: refused', self.printed.getvalue())

    def test_another_runs_is_never_stopped(self) -> None:
        """A run that goes on has the lock of its port."""
        stopped = self.runs_on(5580)
        locks = self.folder / 'pane.ports'
        locks.mkdir()
        with (locks / '5580').open('ab') as f:
            self.assertTrue(tablet.lock(f))
            self.assertEqual(tablet.take_port(), 5582)
        self.assertEqual(stopped, [])

    def test_another_programs_is_never_stopped(self) -> None:
        """One that isn't from this SDK, or that has another disk or port."""
        stopped = self.runs_on(5580, ours=False)
        self.assertEqual(tablet.take_port(), 5582)
        self.runs_on(5580)
        self.assertEqual(tablet.left_on(558), [])
        self.assertEqual(tablet.left_on(5582), [])
        self.assertEqual(stopped, [])

    @staticmethod
    def refused() -> None:
        """Answer as a port that nothing uses."""
        raise ConnectionRefusedError

    def test_without_a_free_one_it_says_so(self) -> None:
        """It stops before anything is started."""
        self.instead(tablet, PORTS=range(5580, 5582, 2))
        tablet.take_port()
        with self.assertRaisesRegex(SystemExit, 'No port is free'):
            tablet.take_port()


class Prepared(Case):
    """What a virtual tablet is set to before the first test."""

    def test_android_slides_no_screen_in(self) -> None:
        """A tap while a screen slides in lands beside what was tapped: "Sign out" once."""
        asked: list[str] = []
        self.instead(
            tablet,
            sh=lambda c: asked.append(c) or '',
            adb=lambda *_, **__: b'',
            until=lambda *_: '',
            eyes=lambda: '',
            rested=lambda: None,
        )
        tablet.prepare()
        for what in ('window', 'transition'):
            self.assertIn(f'settings put global {what}_animation_scale 0', '; '.join(asked))

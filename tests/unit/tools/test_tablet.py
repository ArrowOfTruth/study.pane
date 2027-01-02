"""Tests of tests/helpers/tablet.py: the port of a virtual tablet, and what it's set to."""

import os
import shutil
import socket
import subprocess
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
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
tablet.programs_on = lambda _: {}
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

    def runs_on(self, port: int, ours: bool = True, run: int = 0) -> list[int]:
        """Have a virtual tablet run on this port. Return the ones that were stopped.

        run: the number of the run that started it, if that goes on.
        """
        its, stopped = {41: run, 42: 41}, list[int]()
        where = self.folder / 'emulator' if ours else self.folder / 'another.sdk'
        args_ = f'-avd pane.{port} -port {port} -no-window'

        def program(words: list[str]) -> str:
            if words[0] == 'taskkill':
                stopped.append(int(words[-1]))
                its.pop(stopped[-1])
                return ''
            return ''.join(
                f'{n}|{by}|{where / "emulator.exe"}|emulator.exe {args_}\n'
                for n, by in its.items()
            )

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
        there, given = iter([{7: 1}, {7: 1}, {7: 1, 8: 7}]), list[int]()
        self.instead(tablet, programs_on=lambda _: next(there), goes_too=given.append)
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

    def test_one_whose_run_goes_on_without_a_lock_is_never_stopped(self) -> None:
        """Code from before 2026.12.31 takes a port without one."""
        stopped = self.runs_on(5580, run=40)
        self.assertEqual(tablet.take_port(), 5582)
        self.assertEqual(stopped, [])

    @unittest.skipUnless(sys.platform == 'win32', 'only there a run is on a computer that stays')
    def test_windows_says_whether_its_run_goes_on(self) -> None:
        """A made-up emulator, in an SDK of its own, before and after its run is killed."""
        program = self.folder / 'emulator/emulator.exe'
        program.parent.mkdir()
        shutil.copyfile(Path(os.environ['COMSPEC']), program)  # it waits for what's typed
        words = [str(program), '/k', 'rem', *['-avd', 'pane.5580', '-port', '5580', '-no-window']]
        code = (
            'import subprocess, sys\n'
            'its = subprocess.Popen(sys.argv[1:], stdin=sys.stdin, stdout=subprocess.DEVNULL)\n'
            'print(its.pid, flush=True)\n'
            'its.wait()\n'
        )
        run = subprocess.Popen(
            [sys.executable, '-c', code, *words], stdin=subprocess.PIPE, stdout=subprocess.PIPE
        )
        self.addCleanup(run.communicate)
        number = int(run.stdout.readline()) if run.stdout else 0
        by = tablet.programs_on(5580)
        self.assertEqual(list(by), [number])
        self.assertNotEqual(by[number], 0)
        self.assertFalse(tablet.stop_left(5580))
        self.assertEqual(list(tablet.programs_on(5580)), [number])
        run.kill()
        run.wait()
        self.assertEqual(tablet.programs_on(5580), {number: 0})
        self.assertTrue(tablet.stop_left(5580))
        self.assertEqual(tablet.programs_on(5580), {})

    @unittest.skipUnless(sys.platform == 'win32', 'only there a run is on a computer that stays')
    def test_what_windows_can_not_say_counts_as_a_run_that_goes_on(self) -> None:
        """PowerShell's own answer, from a made-up list of processes."""
        program = self.folder / 'emulator/emulator.exe'
        listed: list[str] = []

        def one(number: int, by: int, name: str, began: int | None) -> None:
            when = '$null' if began is None else f"[datetime]'2027-01-02 10:00:{began:02}'"
            listed.append(
                f'[pscustomobject]@{{ProcessId = {number}; ParentProcessId = {by};'
                f" Name = '{name}'; CreationDate = {when}; ExecutablePath = '{program}';"
                " CommandLine = 'emulator.exe -avd pane.5580 -port 5580 -no-window'}"
            )

        # a number, when that one began, and when the emulator began that it started
        for n, starter, its in (
            (1, 10, 20),
            (2, 20, 20),
            (3, 30, 20),  # its number was used again
            (4, None, 20),
            (5, 10, None),
            (6, None, None),
        ):
            one(n, 0, 'python.exe', starter)
            one(10 + n, n, 'emulator.exe', its)
        one(17, 7, 'emulator.exe', 20)  # what started it is over
        made_up = f'function Get-CimInstance {{ {"; ".join(listed)} }}; '
        runs = subprocess.run

        self.instead(
            tablet.subprocess, run=lambda a, **how: runs([*a[:-1], made_up + a[-1]], **how)
        )
        self.assertEqual(
            tablet.programs_on(5580), {11: 1, 12: 2, 13: 0, 14: 4, 15: 5, 16: 6, 17: 0}
        )

    def booted(self, **more: object) -> mock.Mock:
        """Start a made-up virtual tablet on port 5580, and return what starts programs."""
        starts = mock.Mock()
        starts.return_value.pid = 7
        self.instead(tablet.subprocess, Popen=starts)
        self.instead(tablet.tablet, out=self.folder, device='')
        self.instead(tablet, adb=lambda *_, **__: b'', **more)
        return starts

    def test_each_one_that_starts_ends_with_the_run(self) -> None:
        """It's asked for right as it starts."""
        given = mock.Mock()
        self.booted(ends_with_run=given)
        tablet.boot(5580)
        given.assert_called_once_with(7, 5580)

    def test_its_disk_goes_once_the_tablet_itself_is_gone(self) -> None:
        """It ends after the emulator, and Windows deletes no file that it has open."""
        disk = self.put('pane.avd/pane.5580.avd/userdata.img', 'x')
        seen: list[bool] = []

        def there(_: int) -> dict[int, int]:
            seen.append(disk.exists())
            return {} if len(seen) > 2 else {8: 0}

        self.instead(tablet.time, sleep=lambda _: None)
        starts = self.booted(programs_on=there)
        tablet.end(starts.return_value, 5580)
        self.assertEqual(seen, [True] * 3)
        self.assertFalse(disk.exists())

    @unittest.skipUnless(sys.platform == 'win32', 'elsewhere it is ended another way')
    def test_one_that_froze_is_ended_without_what_it_started(self) -> None:
        """Never /T: netsimd serves the tablets of every run, and one emulator started it."""
        ended = Programs(lambda _: '')
        there = iter([{7: 1, 8: 7}, {}])
        starts = self.booted(programs_on=lambda _: next(there))
        self.instead(tablet.subprocess, run=ended.run)
        starts.return_value.wait.side_effect = [subprocess.TimeoutExpired('emulator', 60), 0]
        tablet.end(starts.return_value, 5580)
        self.assertEqual(ended.ran, [['taskkill', '/F', '/PID', n] for n in ('7', '8')])

    def test_each_tablet_of_a_run_has_a_folder_in_the_runs(self) -> None:
        """So the run clears what its tablets made, also when one of them was killed."""
        starts = self.booted(
            ends_with_run=mock.Mock(),
            programs_on=lambda _: {},
            started=mock.Mock(),
            eyes=lambda: '',
            args=SimpleNamespace(slow=False),
            TIMES=self.folder / 'times.json',
        )
        starts.return_value.returncode = 0
        tablet.share([self.refused], 1, lambda: 'app', mock.Mock())
        its = Path(starts.call_args.kwargs['env']['PANE_RUN'])
        self.assertEqual(its, self.folder / 'tablet.5580')
        ran = mock.Mock()
        self.instead(tablet, each=ran)
        os.environ['PANE_RUN'] = str(its)
        self.instead(sys, argv=['tablet.py', '--device', 'emulator-5580', 'lasso'])
        tablet.main()
        ran.assert_called_once()
        self.assertEqual(tablet.tablet.out, its)
        self.assertTrue(its.is_dir())

    def test_another_programs_is_never_stopped(self) -> None:
        """One that isn't from this SDK, or that has another disk or port."""
        stopped = self.runs_on(5580, ours=False)
        self.assertEqual(tablet.take_port(), 5582)
        self.runs_on(5580)
        self.assertEqual(tablet.programs_on(558), {})
        self.assertEqual(tablet.programs_on(5582), {})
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

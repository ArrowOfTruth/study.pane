"""One folder for what the tests make for a while: whose it is, and what may go (temporary.py)."""

import os
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from pathlib import Path
from unittest import mock

import clear
import run
import standards
import temporary
from standins import Case, at_once


class Temporary(Case):
    """Each in a Temp folder of its own."""

    def old(self, name: str, days: float = 2) -> Path:
        """Make a folder in which nothing has changed for so many days."""
        file = self.put(f'{name}/in/a.txt', 'x')
        at = self.folder / name
        then = time.time() - days * temporary.A_DAY
        for each in (file, file.parent, at):
            os.utime(each, (then, then))
        return at

    def test_a_run_leaves_nothing(self) -> None:
        """What a program makes in its Temp folder is in the run's, and goes with it."""
        code = "import tempfile; print(tempfile.mkdtemp('.made'))"
        with temporary.own(self.folder) as env:
            made = subprocess.run(
                [sys.executable, '-c', code], env=env, check=True, capture_output=True, text=True
            ).stdout.strip()
            self.assertTrue(Path(made).is_dir())
            self.assertEqual(Path(made).parents[2], self.folder / temporary.ALL)
            self.instead(tempfile, tempdir=env['TMP'])
            with temporary.own() as inner:
                self.assertEqual(inner, {**os.environ}, 'one that is started in it has the same')
        self.assertEqual(list((self.folder / temporary.ALL).iterdir()), [])

    def test_only_what_is_old_goes(self) -> None:
        """A run from today stays, and so does all that isn't in the tests' own folder."""
        goes = self.old(f'{temporary.ALL}/windows.a')
        stays = [
            self.old(f'{temporary.ALL}/windows.b', 0.9),
            self.old('tmpa1b2c3d4'),
            self.old('pane.aB3xY9'),
        ]
        self.assertEqual(temporary.clear_old(self.folder), [goes])
        self.assertEqual([d.exists() for d in (goes, *stays)], [False, True, True, True])

    def test_a_run_that_goes_on_stays(self) -> None:
        """However long nothing changed in it: it has in.use open."""
        at = self.old(f'{temporary.ALL}/windows.a')
        in_use = at / temporary.IN_USE
        in_use.write_text(str(os.getpid()), encoding='ascii')
        with in_use.open('r+'):
            soon = time.time() + 2 * temporary.A_DAY
            self.assertEqual(temporary.clear_old(self.folder, soon), [])
            its = clear.clear(self.folder, self.folder, self.folder, now=soon, everyone=True)
            self.assertEqual(its, ([], 0, [at]))
            self.assertTrue((at / 'in/a.txt').exists())
        in_use.unlink()
        self.assertEqual(temporary.clear_old(self.folder, soon), [at])

    def test_what_a_link_leads_to_stays(self) -> None:
        """Only the link goes: it can lead to the tools of every copy."""
        at = self.old(f'{temporary.ALL}/windows.a')
        tools = self.put('tools/a.js', 'shared')
        standards.link(at / 'node_modules', tools.parent)
        link = self.folder / temporary.ALL / 'windows.b'
        standards.link(link, tools.parent)
        soon = time.time() + 2 * temporary.A_DAY
        self.assertEqual(temporary.clear_old(self.folder, soon), [at])
        self.assertFalse(at.exists())
        self.assertEqual(tools.read_text(), 'shared')
        self.assertTrue(link.is_dir(), 'it is no run, so it is left alone')

    def test_what_a_link_leads_to_does_not_count(self) -> None:
        """A run that links to the tools gets old, whatever changes in them."""
        at = self.old(f'{temporary.ALL}/windows.a')
        tools = self.put('tools/a.js', 'changed later than all else')
        soon = time.time() + 600
        os.utime(tools, (soon, soon))
        standards.link(at / 'node_modules', tools.parent)
        standards.link(at / 'up', at)
        its, last = temporary.size(at)
        self.assertEqual(its, 1)
        self.assertLess(last, soon)

    def test_the_one_folder_is_a_link_itself(self) -> None:
        """Nothing is cleared through it: that can be anyone's."""
        at = self.old('another/windows.a')
        standards.link(self.folder / temporary.ALL, at.parent)
        self.assertEqual(temporary.clear_old(self.folder), [])
        self.assertTrue((at / 'in/a.txt').exists())

    def test_two_runs_clear_at_once(self) -> None:
        """What another run takes away while this one looks doesn't stop it."""
        goes = [self.old(f'{temporary.ALL}/windows.{x}') for x in 'ab']
        size = temporary.size

        def gone(d: Path) -> tuple[int, float]:
            if d == goes[0]:
                shutil.rmtree(d)
            return size(d)

        self.instead(temporary, size=gone)
        self.assertEqual(temporary.clear_old(self.folder), goes)
        self.assertFalse(any(d.exists() for d in goes))

        def halfway(at: Path) -> Iterator[Path]:
            yield at / 'gone'

        at = self.old(f'{temporary.ALL}/windows.c')
        self.instead(Path, iterdir=halfway)
        self.assertEqual(size(at), (0, at.stat().st_mtime), 'a file in it is gone')

    def test_two_at_the_very_same_time(self) -> None:
        """Both go on, and all of it is gone."""
        for n in range(20):
            self.old(f'{temporary.ALL}/windows.{n}')
        at_once(lambda: temporary.clear_old(self.folder))
        self.assertEqual(temporary.runs(self.folder), [])

    def test_what_can_only_be_read_goes_too(self) -> None:
        """Git's own files are like that."""
        at = self.old(f'{temporary.ALL}/windows.a')
        (at / 'in/a.txt').chmod(stat.S_IREAD)
        self.assertEqual(temporary.clear_old(self.folder), [at])
        self.assertEqual(list(at.parent.iterdir()), [])

    def test_whether_a_run_goes_on_elsewhere(self) -> None:
        """Only Windows refuses to give a folder in use another name. Elsewhere it's asked."""
        at = self.old(f'{temporary.ALL}/windows.a')
        (at / temporary.IN_USE).write_text('77', encoding='ascii')
        self.instead(temporary.sys, platform='linux')
        asked = mock.Mock(side_effect=[None, PermissionError, ProcessLookupError])
        self.instead(temporary.os, kill=asked)
        self.assertIsNone(temporary.set_aside(at))
        self.assertIsNone(temporary.set_aside(at), "another one's, and it goes on")
        self.assertIsNotNone(temporary.set_aside(at))
        self.assertEqual(asked.call_args.args, (77, 0))

    def test_run_gives_its_programs_the_folder(self) -> None:
        """All but what makes its own, and each run first takes away what is old."""
        self.instead(temporary, ALL='runs')  # this test itself can be in a run's folder
        self.instead(tempfile, tempdir=str(self.folder))
        goes = self.old(f'{temporary.ALL}/windows.a')
        seen: list[str] = []

        def started(_: list[str], *, check: bool, env: dict[str, str] | None) -> mock.Mock:
            self.assertFalse(check)
            self.assertFalse(goes.exists())
            seen.append('' if env is None else env['TMP'])
            return mock.Mock(returncode=0)

        self.instead(run.subprocess, run=started)
        self.assertEqual(run.start([['python', 'app.py'], ['python', 'tablet.py']]), [])
        self.assertTrue(seen[0].startswith(str(self.folder / temporary.ALL)), seen)
        self.assertEqual(seen[1], '', "a tablet's programs go on after the run")

"""Tests of tools/build/get_program.py: getting Electron, and swapping it for the old one."""

import sys
from collections.abc import Callable
from pathlib import Path
from typing import override
from unittest import mock

import get_program
from standins import Case, Programs


class Getting(Case):
    """All of it, in a folder of its own, with nothing downloaded."""

    @override
    def setUp(self) -> None:
        super().setUp()
        f = self.folder

        def does(words: list[str]) -> None:
            if 'node_modules/electron/install.js' in words:
                at = 'work/electron.download/node_modules/electron/dist'
                self.put(f'{at}/version', '46.0.0')
                self.put(f'{at}/electron.exe')
                self.put(f'{at}/resources/default_app.asar')

        self.programs = Programs(does)
        self.instead(get_program.downloads.subprocess, run=self.programs.run)
        self.instead(get_program.shutil, which=lambda _: 'npm')
        self.instead(
            get_program,
            NEW=f / 'trial/program.new',
            NOW=f / 'program',
            OLD=f / 'trial/program.old',
            __file__=str(self.put('get_program.py', "VERSION = '45.0.0'\n")),
        )

    def go(self, *a: str) -> None:
        """Run it with these words."""
        with mock.patch.object(sys, 'argv', ['get_program.py', *a]):
            get_program.main()

    def test_it_takes_the_place_of_the_old_one(self) -> None:
        """It takes the place of the old one."""
        self.put('program/version', '45.0.0')
        self.go(str(self.folder / 'work'))
        self.assertTrue(self.programs.with_(f'electron@{get_program.VERSION}'))
        self.assertEqual((self.folder / 'program/version').read_text(), '46.0.0')
        self.assertTrue((self.folder / 'program/study.pane.exe').exists())
        self.assertTrue((self.folder / 'program/resources/app/index.js').exists())
        self.assertFalse((self.folder / 'program/resources/default_app.asar').exists())
        self.assertFalse((self.folder / 'trial/program.old').exists())
        self.assertEqual((self.folder / 'get_program.py').read_text(), "VERSION = '46.0.0'\n")

    def test_one_that_is_only_tried_can_be_used_later(self) -> None:
        """One that is only tried can be used later."""
        work = str(self.folder / 'work')
        self.go(work, '46.0.0', '--try')
        self.assertFalse((self.folder / 'program').exists())
        self.stops('does not hold Electron 47.0.0', self.go, work, '47.0.0', '--swap')
        self.go(work, '46.0.0', '--swap')
        self.assertTrue((self.folder / 'program/study.pane.exe').exists())

    def test_the_old_one_comes_back_when_the_new_one_cannot_be_moved(self) -> None:
        """The old one comes back when the new one cannot be moved."""
        self.put('program/version', '45.0.0')
        self.put('trial/program.new/version', '46.0.0')
        with self.moving(lambda at: at == get_program.NEW), self.assertRaises(OSError):
            get_program.swap()
        self.assertEqual((self.folder / 'program/version').read_text(), '45.0.0')

    def test_with_no_old_one_nothing_comes_back(self) -> None:
        """With no old one nothing comes back."""
        self.put('trial/program.new/version', '46.0.0')
        with self.moving(lambda at: at == get_program.NEW), self.assertRaises(OSError):
            get_program.swap()
        self.assertFalse((self.folder / 'program').exists())

    @staticmethod
    def moving(fails: Callable[[Path], bool]) -> mock._patch[object]:
        """Have some folders that can't be moved."""
        real = Path.rename

        def rename(at: Path, to: Path) -> Path:
            if fails(at):
                raise PermissionError('in use')
            return real(at, to)

        return mock.patch.object(Path, 'rename', rename)

    def test_it_names_only_a_file_that_is_there(self) -> None:
        """It names only a file that is there."""
        (self.folder / 'program/resources').mkdir(parents=True)
        its = self.folder / 'program/resources/app/index.js'
        self.instead(get_program, PANE=self.folder)
        self.stops('apps/windows/main.ts is not in', self.go, '--start')
        self.assertFalse(its.exists())
        self.put('apps/windows/main.ts')
        self.go('--start')
        self.assertIn('apps/windows/main.ts', its.read_text())

    def test_commands(self) -> None:
        """Commands."""
        (self.folder / 'program/resources').mkdir(parents=True)
        self.go('--start')
        self.assertTrue((self.folder / 'program/resources/app/package.json').exists())
        self.stops('python tools/build/get_program.py', self.go)
        self.instead(get_program.shutil, which=lambda _: None)
        self.stops('Node.js is not installed', self.go, str(self.folder))

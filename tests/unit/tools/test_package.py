"""Tests of tools/build/package.py: the installer, and releases on GitHub."""

import hashlib
import io
import json
import os
import re
from pathlib import Path
from types import SimpleNamespace
from typing import override
from unittest import mock

import package
from standins import Case, Programs

SETUP, APP, SAYS = package.NAMES


class Installer(Case):
    """Making the installer, with made-up programs."""

    programs: Programs
    program: Path

    @override
    def setUp(self) -> None:
        super().setUp()
        self.program = self.put('program/version', 'v45.0.0\n').parent
        for name in ('package.json', 'package-lock.json'):
            self.put(f'installer/{name}', '{"build": {}, "electron-builder": "1.0.0"}')
        self.put('installer/uninstall.nsh')

        def does(words: list[str]) -> None:
            if '--prepackaged' in words:
                self.put(f'out/{SETUP}', b'the installer')

        self.programs = Programs(does)
        self.instead(package.subprocess, run=self.programs.run)
        self.instead(package.shutil, which=lambda _: 'npm')
        self.instead(
            package,
            INSTALLER=self.folder / 'installer',
            PROGRAM=self.program,
            made=lambda: {'pane': 'p', 'app': 'a'},
            folder=lambda *_: None,
        )

    def test_it_says_what_it_made(self) -> None:
        """It says what it made."""
        package.main(['windows', str(self.folder / 'out')])
        said = json.loads((self.folder / 'out/windows.json').read_text())
        self.assertEqual((said['pane'], said['size']), ('p', len(b'the installer')))
        self.assertRegex(said['version'], r'^20\d\d\.\d+\.\d+$')
        self.assertTrue(self.programs.with_('ci', '--ignore-scripts'))

    def test_an_older_one_is_only_to_update_from(self) -> None:
        """An older one is only to update from."""
        package.main(['older', str(self.folder / 'out')])
        self.assertIn('2020.101.1', self.printed.getvalue())
        self.assertFalse((self.folder / 'out/windows.json').exists())

    def test_it_needs_the_program(self) -> None:
        """It needs the program."""
        self.enterContext(mock.patch.object(package, 'folder', wraps=REAL_FOLDER))
        self.stops('has no program in it', package.folder, self.folder, '1', 'p', self.program)

    def test_another_electron_builder(self) -> None:
        """Another electron builder."""

        def does(words: list[str]) -> None:
            self.assertIn('--package-lock-only', words)
            parts = {'x': {'integrity': 'y', 'deprecated': 'z', 'funding': 'z'}}
            file = Path(where[0]) / 'package-lock.json'
            file.write_text(json.dumps({'packages': parts}))

        where: list[str] = []

        def run(a: list[str], cwd: str, check: bool) -> None:
            where.append(cwd)
            Programs(does).run(a, check=check)

        self.instead(package.subprocess, run=run)
        package.main(['lock', '2.0.0'])
        its = self.folder / 'installer'
        self.assertIn('"electron-builder": "2.0.0"', (its / 'package.json').read_text())
        self.assertEqual(
            json.loads((its / 'package-lock.json').read_text()),
            {'packages': {'x': {'integrity': 'y'}}},
        )

    def test_it_is_tried_only_on_githubs_computers(self) -> None:
        """It is tried only on GitHubs computers."""
        self.put(f'new/{SETUP}')
        self.put('new/windows.json', '{"version": "2.0.0", "pane": "p"}')
        self.instead(package, out=lambda _: {'version': '1.0.0', 'pane': 'before'})
        a = ['try-installer', str(self.folder / 'new'), str(self.folder / 'old')]
        with mock.patch.dict(os.environ):
            os.environ.pop('GITHUB_ACTIONS', None)
            self.stops('only for GitHub', package.main, a)
            self.assertEqual(self.programs.ran, [])
            os.environ['GITHUB_ACTIONS'] = 'true'
            package.main(a)
            tried = [x[2:4] for x in self.programs.with_('install.update.uninstall.ts')]
            self.assertEqual([version for _, version in tried], ['2020.101.1', '1.0.0'])
            self.assertEqual(tried[0][0], str(self.folder / 'old' / SETUP))
            self.assertEqual(Path(tried[1][0]).parent.name, 'out')

            self.programs.ran.clear()
            self.instead(package, out=lambda _: {'version': '1.0.0', 'pane': 'p'})
            package.main(a)
        self.assertEqual(len(self.programs.ran), 1)
        self.assertIn('is this very pane', self.printed.getvalue())

    def test_the_one_that_is_out(self) -> None:
        """The one that's out is only used when it's what its version.json tells of."""
        setup = b'the released installer'
        its = {'version': '1.0.0', 'pane': 'p', 'size': len(setup)}
        its['sha256'] = hashlib.sha256(setup).hexdigest()
        there = {SETUP: setup, SAYS: json.dumps({'windows': its}).encode()}

        def urlopen(address: str, timeout: int) -> io.BytesIO:
            self.assertEqual(timeout, 60)
            start = 'https://github.com/ArrowOfTruth/study.pane/releases/latest/download/'
            self.assertTrue(address.startswith(start), address)
            return io.BytesIO(there[address.removeprefix(start)])

        self.instead(package.urllib.request, urlopen=urlopen)
        self.assertEqual(package.out(self.folder / 'out'), its)
        self.assertEqual((self.folder / 'out' / SETUP).read_bytes(), setup)
        there[SETUP] = b'the released installeR'
        self.stops("isn't the one", package.out, self.folder / 'again')


REAL_FOLDER = package.folder


class Release(Case):
    """Releasing, on a made-up GitHub."""

    programs: Programs
    last: dict[str, object]

    @override
    def setUp(self) -> None:
        super().setUp()
        self.last = {}

        def does(words: list[str]) -> str | int:
            if words[1:3] == ['release', 'download']:
                if not self.last:
                    return 1
                Path(words[words.index('-D') + 1], SAYS).write_text(json.dumps(self.last))
            if words[1:3] == ['release', 'list']:
                return '[{"tagName": "v1"}]' if self.last else ''
            return ''

        self.programs = Programs(does)
        self.put(APP, b'the app')
        self.put('windows.json', '{"version": "1.2.3"}')
        self.instead(package.subprocess, run=self.programs.run)
        self.instead(package, made=lambda: {'pane': 'p', 'app': 'a'}, history=lambda _: 'what')
        self.instead(
            package.tested,
            builder=lambda: SimpleNamespace(signer=lambda _: 'k', SIGNER='k', version=lambda _: 7),
        )
        self.enterContext(mock.patch.dict(os.environ, GITHUB_SHA='abc'))

    def test_the_first_one(self) -> None:
        """The first one."""
        package.main(['release', str(self.folder)])
        said = json.loads((self.folder / SAYS).read_text())
        self.assertEqual((said['version'], said['windows']), (7, {'version': '1.2.3'}))
        self.assertEqual(len(self.programs.with_('create', '--latest')), 1)
        self.assertTrue(re.search(r'is the latest now\.$', self.printed.getvalue().strip()))

    def test_the_one_before_goes(self) -> None:
        """The one before goes."""
        self.last = {'pane': 'older', 'app': 'a'}
        package.main(['release', str(self.folder)])
        self.assertEqual(len(self.programs.with_('delete', 'v1')), 1)
        self.assertIn('Gone: v1', self.printed.getvalue())

    def test_nothing_changed(self) -> None:
        """Nothing changed."""
        self.last = {'pane': 'p', 'app': 'a'}
        package.main(['release', str(self.folder)])
        self.assertFalse(self.programs.with_('create'))

    def test_an_app_with_another_key_is_never_released(self) -> None:
        """An app with another key is never released."""
        its = SimpleNamespace(signer=lambda _: 'another', SIGNER='k')
        self.instead(package.tested, builder=lambda: its)
        self.stops('Nothing was released', package.main, ['release', str(self.folder)])
        self.assertEqual(self.programs.ran, [])

    def test_github_says_no(self) -> None:
        """Github says no."""
        self.programs.does = lambda _: 1
        self.stops('gh release create: it failed', package.gh, 'release', 'create')


class Words(Case):
    """What the release says, and the commands."""

    def test_a_title_that_is_no_commit_of_ours_is_left_out(self) -> None:
        """A title that is no commit of ours is left out."""
        self.assertEqual(package.changes(['Merge x', 'fix: y']), '### Fixed\n\n- Y')

    def test_commands(self) -> None:
        """Commands."""
        self.stops('python tools/build/package.py', package.main, ['release'])
        self.assertEqual(set(package.made()), {'pane', 'app'})

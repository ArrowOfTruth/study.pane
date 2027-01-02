"""Tests of tools/build/package.py: the installer, and releases on GitHub."""

import hashlib
import io
import json
import os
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

    def test_the_library_has_to_be_there(self) -> None:
        """Without its part for Windows there's no installer, or its hotkeys would be poorer."""
        for f in ('package.json', 'LICENSE.txt', 'vendor/a/LICENSE', 'index.js', 'src/a.js'):
            self.put(f'npm/koffi/{f}')
        self.stops(
            'koffi-win32-x64 has no package.json',
            package.library,
            self.folder / 'app',
            self.folder / 'npm',
        )

    def test_another_electron_builder(self) -> None:
        """Another electron builder."""
        parts, asked = {'packages': {'x': {'integrity': 'y'}}}, list[str]()
        self.instead(package.updates, npm_lock=lambda asks, _: asked.append(asks) or parts)
        package.main(['lock', '2.0.0'])
        its = self.folder / 'installer'
        self.assertIn('"electron-builder": "2.0.0"', (its / 'package.json').read_text())
        self.assertEqual(asked, [(its / 'package.json').read_text()])
        self.assertEqual(json.loads((its / 'package-lock.json').read_text()), parts)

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
            self.assertEqual(timeout, package.downloads.STILL)
            start = 'https://github.com/ArrowOfTruth/study.pane/releases/latest/download/'
            self.assertTrue(address.startswith(start), address)
            return io.BytesIO(there[address.removeprefix(start)])

        self.instead(package.downloads.urllib.request, urlopen=urlopen)
        self.assertEqual(package.out(self.folder / 'out'), its)
        self.assertEqual((self.folder / 'out' / SETUP).read_bytes(), setup)
        there[SETUP] = b'the released installeR'
        self.stops("isn't the one", package.out, self.folder / 'again')


REAL_FOLDER = package.folder


class Release(Case):
    """Releasing, on a made-up GitHub."""

    programs: Programs
    last: dict[str, object]
    there: list[dict[str, object]]  # the releases, as GitHub lists them
    fails: str  # what GitHub says no to

    @override
    def setUp(self) -> None:
        super().setUp()
        self.last = {}
        self.there = []
        self.fails = ''

        def does(words: list[str]) -> str | int:
            if self.fails and self.fails in words:
                return 1
            if words[1:3] == ['release', 'create']:
                self.there.insert(0, {'tagName': words[3], 'isDraft': False})
            if words[1:3] == ['release', 'delete']:
                self.there = [x for x in self.there if x['tagName'] != words[3]]
            if words[1:3] == ['release', 'download']:
                if not self.last:
                    return 1
                Path(words[words.index('-D') + 1], SAYS).write_text(json.dumps(self.last))
            if words[1:3] == ['release', 'list']:
                return json.dumps(self.there)
            return ''

        self.programs = Programs(does)
        self.put(APP, b'the app')
        self.put('windows.json', '{"version": "2026.1206.917", "pane": "p"}')
        self.instead(package.subprocess, run=self.programs.run)
        self.instead(
            package,
            made=lambda: {'pane': 'p', 'app': 'a'},
            history=lambda x: f'## {x}\n\nwhat\n\n## before\n\nmore',
            released=lambda: self.tags,
            git=lambda *_: f'{self.tip}\trefs/heads/release',
        )
        self.tags = ['v2026.12.05.1200']
        self.tip = 'abc'
        self.signer, self.lacks = 'k', ''
        its = SimpleNamespace(
            signer=lambda _: self.signer,
            SIGNER='k',
            version=lambda _: 7,
            check=lambda _: self.lacks,
        )
        self.instead(package.tested, builder=lambda: its)
        self.enterContext(
            mock.patch.dict(
                os.environ,
                GITHUB_SHA='abc',
                GITHUB_REF='refs/heads/release',
                GITHUB_EVENT_NAME='push',
            )
        )

    def test_the_first_one(self) -> None:
        """The first one."""
        package.main(['release', str(self.folder)])
        said = json.loads((self.folder / SAYS).read_text())
        self.assertEqual((said['version'], said['windows']['version']), (7, '2026.1206.917'))
        made = self.programs.with_('create', '--latest')
        self.assertEqual([x[3] for x in made], ['v2026.12.06.0917'], 'as its installer')
        self.assertIn('what', (self.folder / 'notes.md').read_text())
        self.assertRegex(self.printed.getvalue(), r'is the latest now\.\n')

    def test_the_pictures_of_its_screens_come_last(self) -> None:
        """They're put with the release once it's out, for the next one to compare with."""
        f = self.put(package.SCREENS)
        self.release()
        ran = [x[1:4] for x in self.programs.ran if x[1:3] != ['release', 'list']]
        self.assertEqual(
            ran[-2:], [['release', x, 'v2026.12.06.0917'] for x in ('create', 'upload')]
        )
        self.assertIn(str(f), self.programs.ran[-2])
        self.assertNotIn('::warning::', self.printed.getvalue())

    def test_a_release_is_out_without_its_pictures_too(self) -> None:
        """None there, or GitHub doesn't take them: that's said, and the release stays."""
        for there in (False, True):
            with self.subTest(there):
                if there:
                    self.put(package.SCREENS)
                self.fails = 'upload'
                self.release()
                self.assertIn(
                    f'::warning::{package.SCREENS if there else "There is no"}',
                    self.printed.getvalue(),
                )
                self.assertEqual(self.there[0]['tagName'], 'v2026.12.06.0917')

    def release(self, *there: str) -> list[str]:
        """Release with these there already, and return which of them are gone."""
        self.last = {'pane': 'older', 'app': 'a'}
        self.there = [{'tagName': x, 'isDraft': False} for x in there]
        package.main(['release', str(self.folder)])
        left = [x['tagName'] for x in self.there]
        return [x for x in there if x not in left]

    def test_the_five_newest_stay(self) -> None:
        """The five newest stay, the new one counted, whatever order they're listed in."""
        four = [f'v2026.12.0{n}.1200' for n in (4, 1, 3, 2)]
        self.assertEqual(self.release(*four[:1]), [])
        self.assertEqual(self.release(*four), [])
        self.assertNotIn('Gone', self.printed.getvalue())
        self.assertEqual(self.release('v2026.12.05.0900', *four), ['v2026.12.01.1200'])
        self.assertIn('Gone: v2026.12.01.1200', self.printed.getvalue())
        self.assertEqual(len(self.there), 5)
        six = [f'v2026.11.0{n}.1200' for n in range(1, 7)]
        self.assertEqual(self.release(*six), six[:2])

    def test_only_releases_of_the_panes_own_form_count_and_go(self) -> None:
        """Another release, or a draft, is never touched, and doesn't count as one of the five."""
        four = [f'v2026.12.0{n}.1200' for n in range(1, 5)]
        others = ['v1', 'v2026.12.01', 'tools-2026', 'v2026.12.01.1200-try']
        self.assertEqual(self.release(*others, *four), [])
        self.last = {'pane': 'older', 'app': 'a'}
        self.there = [{'tagName': x, 'isDraft': x == four[0]} for x in four]
        package.main(['release', str(self.folder)])
        self.assertEqual(len(self.there), 5)

    def test_an_error_leaves_enough_of_them(self) -> None:
        """An error at any step never leaves fewer than five."""
        six = [f'v2026.12.0{n}.1200' for n in range(1, 7)]
        for self.fails in ('create', 'list', 'delete', six[0]):
            with self.subTest(self.fails), self.assertRaises(SystemExit):
                self.release(*six)
            self.assertGreaterEqual(len(self.there), 6)

    def test_nothing_changed(self) -> None:
        """Nothing changed."""
        self.last = {'pane': 'p', 'app': 'a'}
        package.main(['release', str(self.folder)])
        self.assertFalse(self.programs.with_('create'))

    def test_an_app_with_another_key_is_never_released(self) -> None:
        """An app with another key is never released."""
        self.signer = 'another'
        self.stops('Nothing was released', package.main, ['release', str(self.folder)])
        self.assertEqual(self.programs.ran, [])

    def refused(self, says: str, **how: str) -> None:
        """Check that nothing goes out, and that it says why."""
        with mock.patch.dict(os.environ, how):
            self.stops(says, package.main, ['release', str(self.folder)])
        self.assertFalse(self.programs.with_('create'))

    def test_only_a_push_to_release_releases(self) -> None:
        """Not main, another branch, a tag, a person, a schedule, or this computer."""
        only = 'Only a push to the branch release'
        for ref in (
            'refs/heads/main',
            'refs/heads/feat/release-by-itself-sfa3nnec',
            'refs/heads/release/2026.12.06',
            'refs/tags/release',
            'refs/pull/1/merge',
            '',
        ):
            self.refused(only, GITHUB_REF=ref)
        for event in ('workflow_dispatch', 'schedule', 'pull_request', 'workflow_run', ''):
            self.refused(only, GITHUB_EVENT_NAME=event)

    def test_an_old_run_that_is_started_again(self) -> None:
        """Release has moved on, or is gone: the older version doesn't go out as the newest."""
        self.tip = 'def4567890123'
        self.refused('The branch release is at def456789012 now')
        self.instead(package, git=lambda *_: '')
        self.refused('is at nothing now')

    def test_other_packages_than_this_commits(self) -> None:
        """What was made of other code, and what's older than what's out, never goes out."""
        self.lacks = 'is of other code'
        self.refused('The app is of other code')
        self.lacks = ''
        self.tags = ['v2026.12.06.0917', 'v2026.12.05.1200']
        self.refused("v2026.12.06.0917 isn't newer than v2026.12.06.0917")
        self.put('windows.json', '{"version": "2026.1207.1", "pane": "another"}')
        self.refused("The installer is of other code than this commit's")

    def test_a_rehearsal_ends_before_it_goes_out(self) -> None:
        """It looks at everything, wherever it runs, and says what would go out."""
        self.signer = 'nobody'
        self.put(SETUP, b'the installer')
        lasts: tuple[dict[str, object], ...] = ({}, {'pane': 'p', 'app': 'a'})
        for last in lasts:
            self.last = last
            with mock.patch.dict(os.environ, GITHUB_REF='refs/heads/a', GITHUB_EVENT_NAME='x'):
                package.main(['rehearse', str(self.folder)])
        said = self.printed.getvalue()
        self.assertEqual(said.count('As a release, this is v2026.12.06.0917.'), 2)
        self.assertIn('v2026.12.06.0917\n\nwhat\n', said)
        self.assertLess(said.index('what\n'), said.index(SETUP), "first what's in it")
        self.assertNotIn('more', said)
        self.assertIn('Nothing in the packages changed', said)
        self.assertEqual({x[2] for x in self.programs.ran}, {'download'})
        self.lacks = 'is of other code'
        self.stops('Nothing was released', package.main, ['rehearse', str(self.folder)])

    def test_github_says_no(self) -> None:
        """Github says no."""
        self.programs.does = lambda _: 1
        self.stops('gh release create: it failed', package.gh, 'release', 'create')


class Words(Case):
    """What the release says, and the commands."""

    def test_a_title_that_is_no_commit_of_ours_is_left_out(self) -> None:
        """A title that is no commit of ours is left out."""
        self.assertEqual(package.changes(['Merge x', 'fix: y']), '### Fixed\n\n- Y')

    def test_what_nobody_who_uses_it_would_notice_is_left_out(self) -> None:
        """A change in how it's made is left out, also one that breaks something."""
        its = ['fix(build): a', 'feat(tests)!: b', 'fix(android): c']
        self.assertEqual(package.changes(its), '### Fixed\n\n- android: C')

    def test_words_for_one_commit(self) -> None:
        """A commit has other words in the notes, or none, and stays what it is."""
        words = {
            'a1': {'says': 'the pen writes again', 'why': 'plainer'},
            'b2': {'says': None, 'why': 'no released version had it'},
        }
        self.instead(package, WORDS=self.put('words.json', json.dumps(words)))
        log = 'a1 fix(android)!: x: y\nb2 fix: z\nc3 feat: as it is: here\nd4 Merge q\n'
        its = ['fix(android)!: the pen writes again', 'feat: as it is: here', 'Merge q']
        self.assertEqual(package.titles(log), its)

        def git(*a: str) -> str:
            return '' if a[0] == 'tag' else 'a1\n' if a[1] == '--format=%H' else log

        self.instead(package, git=git, history=lambda _: 'what changed')
        self.stops('words for no commit of this branch: b2', package.main, ['notes'])
        self.assertIn('what changed', self.printed.getvalue())

    def test_the_words_that_are_kept(self) -> None:
        """Each names a whole commit, and says why. None has a scope: the title's stays."""
        for commit, its in json.loads(package.WORDS.read_text(encoding='utf-8')).items():
            self.assertRegex(commit, r'^[0-9a-f]{40}$')
            self.assertEqual(set(its), {'says', 'why'})
            self.assertTrue(its['why'])
            self.assertNotRegex(its['says'] or '', r'^\w+: ')

    def test_commands(self) -> None:
        """Commands."""
        self.stops('python tools/build/package.py', package.main, ['release'])
        self.assertEqual(set(package.made()), {'pane', 'app'})

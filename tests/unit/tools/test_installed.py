"""Tests of tools/build/installed.py: what's installed at a commit, and what changed in it."""

import json
from typing import override

import installed
from standins import Commits

PROGRAM = 'tools/build/get_program.py'
BUILD = 'tools/build/build_app.py'
LIBS = 'apps/android/libs.txt'
LOCK = 'package-lock.json'
KOTLIN = 'org.jetbrains.kotlin:kotlin-stdlib'


class Installed(Commits):
    """A small pane, with one commit after another."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.instead(installed, PANE=self.at, git=self.git)
        self.instead(installed.repo, PANE=self.at, git=self.git)
        self.write(PROGRAM, "VERSION = '45.0.0'\n")
        self.write(BUILD, "A = 'build-tools/37.0.0', 'platforms/android-37'\n")
        self.write(LIBS, f'{KOTLIN}:2.1.0 abc\nandroidx.core:core:1.0.0 def\n')
        self.lock('0.25.0')
        self.write('apps/windows/main.ts', 'one')
        self.first = self.commit('feat: a', 'v2026.12.01.1200')

    def lock(self, version: str | None) -> None:
        """Write npm's list of parts."""
        its = {} if version is None else {'node_modules/esbuild': {'version': version}}
        self.write(LOCK, json.dumps({'packages': its}))

    def test_the_parts_and_their_versions(self) -> None:
        """Each part is known by the file that names its version."""
        self.assertEqual(
            installed.parts('HEAD'),
            {
                'Electron': '45.0.0',
                'esbuild': '0.25.0',
                "Android's build tools": '37.0.0',
                "Android's platform": '37',
                KOTLIN: '2.1.0',
                'androidx.core:core': '1.0.0',
            },
        )
        self.lock(None)
        self.write('tests/libs.txt', 'a.b:c:9 x\n')
        self.assertNotIn('esbuild', installed.parts(None))
        self.assertNotIn('a.b:c', installed.parts(None), 'nothing of a test is installed')

    def test_the_library_in_the_pane(self) -> None:
        """A newer koffi is a newer part, and no code of ours."""
        for version in ('3.6.0', '3.6.1'):
            its = {'node_modules/koffi': {'version': version}}
            self.write(LOCK, json.dumps({'packages': its}))
            self.commit('build: koffi')
        self.assertEqual(installed.newer('HEAD^', 'HEAD'), [('koffi', '3.6.0', '3.6.1')])
        self.assertEqual(installed.code('HEAD^'), installed.code('HEAD'))

    def test_a_newer_part_is_not_our_own_code(self) -> None:
        """A newer part changes no code of ours, whether it's committed yet or not."""
        self.write(PROGRAM, "VERSION = '45.0.1'\n")
        self.write(BUILD, "A = 'build-tools/37.0.1', 'platforms/android-38'\n")
        self.write(LIBS, f'{KOTLIN}:2.2.0 abc\nandroidx.new:new:1.0.0 def\n')
        its = [
            ("Android's build tools", '37.0.0', '37.0.1'),
            ("Android's platform", '37', '38'),
            ('Electron', '45.0.0', '45.0.1'),
            (KOTLIN, '2.1.0', '2.2.0'),
        ]
        self.assertEqual(sorted(installed.newer(self.first, None)), its)
        self.assertEqual(installed.code(None), installed.code(self.first))
        self.commit('build: newer')
        self.assertEqual(sorted(installed.newer(self.first, 'HEAD')), its)
        installed.main([])
        self.assertIn('Our own code: the same\n', self.printed.getvalue())
        self.assertIn('Electron: 45.0.0 -> 45.0.1', self.printed.getvalue())

    def test_what_is_our_own_code(self) -> None:
        """The pane, the app, and what puts them together. No test, word, or other tool."""
        for name, counts in (
            ('tests/unit/tools/test_a.py', False),
            ('tools/release/github.py', False),
            ('apps/windows/readme.md', False),
            ('apps/android/signing/a.txt', False),
            ('readme.md', False),
            ('apps/shared/page/page.ts', True),
            ('tools/build/build_pages.py', True),
        ):
            with self.subTest(name):
                was = installed.code(None)
                self.write(name, 'new')
                self.assertEqual(installed.code(None) != was, counts)
        self.write('apps/windows/main.ts', 'one\r\ntwo')
        was = installed.code(None)
        self.write('apps/windows/main.ts', 'one\ntwo')
        self.assertEqual(installed.code(None), was, "how a line ends doesn't count")
        self.commit('feat: b')
        installed.main([self.first, 'HEAD'])
        self.assertIn('Our own code: changed', self.printed.getvalue())

    def test_the_last_release(self) -> None:
        """The newest release that a commit has in it, and not one of another branch."""
        self.assertEqual(installed.last(), 'v2026.12.01.1200')
        self.git('checkout', '-q', '-b', 'other')
        self.commit('fix: c', 'v2026.12.02.1200')
        self.assertEqual(installed.last(), 'v2026.12.02.1200')
        self.assertEqual(installed.last('main'), 'v2026.12.01.1200')
        self.git('tag', '-d', 'v2026.12.01.1200')
        self.assertEqual(installed.last('main'), '')

    def test_commands(self) -> None:
        """Commands."""
        self.stops('python tools/build/installed.py', installed.main, ['a', 'b', 'c'])

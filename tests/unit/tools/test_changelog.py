"""Tests of tools/release/changelog.py, and of what the notes of a release say (package.py)."""

import functools
import os
from typing import override
from unittest import mock

import changelog
import package
from standins import PANE, Commits

ELECTRON = ('Electron', '45.0.0', '45.0.1')
CORE = ('androidx.core:core', '1.0.0', '1.1.0')
KOTLIN = ('org.jetbrains.kotlin:kotlin-stdlib', '2.1.0', '2.2.0')
ESBUILD = ('esbuild', '0.25.0', '0.26.0')
SAFER = 'Electron, from 45.0.0 to 45.0.1: it corrects a security fault: CVE-2026-1'


class Changelog(Commits):
    """A repo with two releases, and what came after them."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.parts: dict[str, list[tuple[str, str, str]]] = {}
        released = package.released
        self.instead(
            package,
            WORDS=self.put('words.json', '{}'),
            released=lambda git=self.git: released(git),
            history=functools.partial(
                package.history, git=self.git, newer=lambda _, new: self.parts.get(new, [])
            ),
        )
        self.instead(changelog, FILE=self.at / 'changelog.md')
        self.commit('feat: the pane', 'v2026.12.01.1200')
        self.commit('fix(android): the pen writes\n\nUrgent: a stroke', 'v2026.12.02.0905')

    def test_every_version_with_what_is_not_released_on_top(self) -> None:
        """Every version so far is there, the newest first, by its day, and with a link."""
        self.commit('feat(notes)!: other pages')
        changelog.main([])
        said = changelog.FILE.read_text(encoding='utf-8')
        heads = [x for x in said.splitlines() if x.startswith('## ')]
        self.assertEqual(
            heads,
            [
                '## [Unreleased]',
                '## [2026.12.02.0905] - 2026-12-02',
                '## [2026.12.01.1200] - 2026-12-01',
            ],
        )
        for x in (
            'Reason: the pane itself changed.\n\n### Changed, and works another way now\n\n',
            '- notes: Other pages\n',
            'Reason: it corrects what could be lost: a stroke.\n\n### Fixed\n\n- android: The pen',
            '/compare/v2026.12.02.0905...main\n',
            '[2026.12.02.0905]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.01.',
            '1200...v2026.12.02.0905\n',
            '/tree/v2026.12.01.1200\n',
        ):
            self.assertIn(x, said)
        changelog.main(['check'])

    def test_newer_parts_have_both_versions(self) -> None:
        """A newer part is named with both versions, where it said that nothing changed."""
        self.commit('docs: words')
        self.assertIn('## [Unreleased]\n\nNothing that you would notice.\n', changelog.text())
        self.parts['HEAD'] = [KOTLIN, ELECTRON, ESBUILD, CORE]
        said = changelog.text()
        self.assertNotIn('Nothing that you would notice', said.split('\n## ')[1])
        for x in (
            'Reason: it has newer parts.\n\n### Changed\n\n- Electron, from 45.0.0 to 45.0.1\n',
            "- The Android app's libraries: org.jetbrains.kotlin:kotlin-stdlib, from 2.1.0 to 2",
            'to 2.2.0; androidx.core:core, from 1.0.0 to 1.1.0\n',
            '- What makes the packages: esbuild, from 0.25.0 to 0.26.0\n',
        ):
            self.assertIn(x, said)

    def test_a_security_fault_is_the_reason(self) -> None:
        """What a footer says of security is the reason, and each is there once."""
        for _ in range(2):
            self.commit(f'build: the newest versions\n\nSecurity: {SAFER}\nRefs: feat/a-b-c')
        self.parts['HEAD'] = [ELECTRON]
        said = changelog.text().split('\n## ')[1]
        self.assertIn('Reason: it corrects a security fault.', said)
        self.assertEqual(said.count(f'### Security\n\n- {SAFER}\n'), 1)
        self.assertEqual(said.count('CVE-2026-1'), 1)

    def test_a_wrong_one_is_found(self) -> None:
        """A word that no commit has, one that's missing, and no changelog at all."""
        self.stops("isn't what the commits say", changelog.main, ['check'])
        changelog.main([])
        self.assertEqual(changelog.wrong(), '')
        said = changelog.FILE.read_text(encoding='utf-8')
        for other in (said.replace('The pen', 'A pen'), said + '- One more\n', ''):
            changelog.FILE.write_text(other, encoding='utf-8')
            self.assertIn('A program writes it', changelog.wrong())
        changelog.FILE.write_text(said, encoding='utf-8')
        self.commit('fix: one more')
        self.assertIn('A program writes it', changelog.wrong(), 'a commit it lacks')

    def test_right_after_a_release(self) -> None:
        """A release gets its tag once its commit is there, so its own changelog can't have it."""
        self.commit('feat: more')
        changelog.main([])
        self.commit('docs: write in the changelog what changed', 'v2026.12.03.1200')
        self.assertEqual(changelog.wrong(), '')
        self.commit('fix: after it')
        self.assertIn('A program writes it', changelog.wrong())
        changelog.main([])
        self.assertIn('## [2026.12.03.1200]', changelog.FILE.read_text(encoding='utf-8'))
        self.assertEqual(changelog.wrong(), '')

    def test_both_sides_of_a_merge_changed_it(self) -> None:
        """Git doesn't stop at it, and its program then writes what both sides did.

        Git puts this side's lines first, and the program the newer side's. So the times are given:
        in one second, or by how fast the computer is, what Git made could be right by chance.
        """
        its = (PANE / '.gitattributes').read_text(encoding='utf-8')
        changelog.main([])
        self.commit('docs: the changelog', **{'.gitattributes': its})
        self.git('branch', 'before')
        for work, main, is_right in ((1, 2, False), (2, 1, True)):  # at which hour each was made
            with self.subTest(work=work, main=main):
                self.changes('work', 'one kite', work)
                self.changes('main', 'other tides', main)
                self.git('switch', '-q', 'work')
                # it would stop at a conflict
                self.git('merge', '-q', 'main', '-m', 'chore: bring in main')
                self.assertEqual(changelog.wrong() == '', is_right, 'what Git put together')
                changelog.main([])
                said = changelog.FILE.read_text(encoding='utf-8')
                self.assertIn('- One kite\n', said)
                self.assertIn('- Other tides\n', said)
                self.assertEqual(changelog.wrong(), '')
                self.git('restore', 'changelog.md')

    def changes(self, branch: str, words: str, hour: int) -> None:
        """Begin a branch anew with a change and its changelog, both made at this hour."""
        self.git('switch', '-q', '-C', branch, 'before')
        when = f'2026-12-03T{hour:02}:00:00+0000'
        with mock.patch.dict(os.environ, GIT_AUTHOR_DATE=when, GIT_COMMITTER_DATE=when):
            self.commit(f'feat: {words}')
            changelog.main([])
            self.commit('docs: the changelog')

    def test_before_the_first_release(self) -> None:
        """With no release yet there's nothing to compare with."""
        for tag in self.git('tag').split():
            self.git('tag', '-d', tag)
        said = changelog.text()
        self.assertIn('## [Unreleased]', said)
        self.assertNotIn('/compare/', said)

    def test_commands(self) -> None:
        """Commands."""
        self.commit('fix: only this')
        changelog.main(['next'])
        self.assertIn('- Only this', self.printed.getvalue())
        self.assertNotIn('The pen', self.printed.getvalue())
        self.stops('python tools/release/changelog.py', changelog.main, ['a'])

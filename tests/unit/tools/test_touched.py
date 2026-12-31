"""Tests of tools/release/touched.py: which tests main asks for, by what changed."""

import json
from pathlib import Path
from types import SimpleNamespace
from typing import override

import touched
from standins import PANE, Commits, Programs

ALL = {
    'windows': ['notes', 'speed'],
    'tablet': ['rub', 'front'],
    'inside': ['inside_film'],
    'app': ['all'],
}
NONE: dict[str, list[str]] = {'windows': [], 'tablet': [], 'inside': [], 'app': []}
INSIDE = 'tests/integration/android/kotlin/Film.kt'
PAGE = 'apps/shared/page/notes.ts'
CLOUD = 'apps/windows/cloud.ts'


class Touched(Commits):
    """A small repo, in which each test is made of the files that it names."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.uses = {
            'windows': {'notes': [PAGE], 'speed': [CLOUD]},
            'tablet': {'rub': ['apps/android/Ink.kt'], 'front': [PAGE]},
            'inside': {'inside_film': [INSIDE, 'apps/android/Ink.kt']},
        }
        self.instead(touched, PANE=self.at, git=self.git)
        self.instead(touched.repo, PANE=self.at, git=self.git)
        self.instead(
            touched.tested,
            code=lambda kind: {'tests': dict.fromkeys(self.uses[kind], '')},
            load=lambda *_: SimpleNamespace(
                table=lambda kind: {f for its in self.uses[kind].values() for f in its}
            ),
        )
        self.instead(touched, made_of=self.made_of)
        for name in (PAGE, CLOUD, 'apps/android/Ink.kt', 'tests/helpers/kit.py', 'readme.md'):
            self.write(name, 'one')
        self.write(INSIDE, 'one')
        self.first = self.commit('feat: the pane')

    def made_of(self, at: Path) -> dict[str, dict[str, str]]:
        """Say what each test is made of: here, what's in its files."""
        return {
            kind: {t: ''.join((at / f).read_text('utf-8') for f in its) for t, its in of.items()}
            for kind, of in self.uses.items()
        }

    def after(self, *names: str) -> dict[str, list[str]]:
        """Return what's touched once these files changed."""
        self.git('checkout', '-q', '.')
        for name in names:
            self.write(name, 'two')
        self.git('add', '-A')
        its = touched.tests(self.first)
        self.git('reset', '-q', '--hard', self.first)
        return its

    def test_the_tests_that_use_a_file(self) -> None:
        """Only those, on the computer and on the tablet, and the app when it's in there."""
        self.assertEqual(
            self.after(PAGE),
            {**NONE, 'windows': ['notes', 'unit'], 'tablet': ['front'], 'app': [PAGE]},
        )
        self.assertEqual(self.after(CLOUD), {**NONE, 'windows': ['speed', 'unit']})
        its = self.after('apps/android/Ink.kt')
        self.assertEqual((its['tablet'], its['inside']), (['rub'], ['inside_film']))
        self.assertEqual(
            self.after(INSIDE), {**NONE, 'windows': ['unit'], 'inside': ['inside_film']}
        )

    def test_words_and_tools_touch_none(self) -> None:
        """The checks of the code and the tools' own tests always run, and are enough for these."""
        for name in (
            'readme.md',
            'changelog.md',
            'license.txt',
            'tools/release/github.py',
            'tests/unit/tools/test_a.py',
            '.github/workflows/release.yml',
            '.github/actions/ready/action.yml',
        ):
            self.assertEqual(self.after(name), NONE, name)
        self.assertEqual(self.after(), NONE)

    def test_a_file_that_everything_can_use(self) -> None:
        """One that nothing here knows touches every test, and so does one that's gone."""
        for name in ('tests/helpers/start.py', '.github/workflows/tests.yml', 'apps/shared/a.css'):
            self.assertEqual(self.after(name), ALL, name)
        self.assertIn('Every test, because of', self.printed.getvalue())
        (self.at / CLOUD).unlink()
        self.assertEqual(touched.tests(self.first), ALL)

    def test_a_new_file_of_the_tests_inside_the_app(self) -> None:
        """No test is made of it yet, and it isn't one that everything can use."""
        its = self.after('tests/integration/android/kotlin/New.kt')
        self.assertEqual({**its, 'app': []}, {**NONE, 'windows': ['unit']})

    def test_the_unit_tests_and_the_app(self) -> None:
        """What only those have to do with."""
        unit = {**NONE, 'windows': ['unit']}
        self.assertEqual(self.after('tests/unit/pane/a.ts'), unit)
        self.assertEqual(self.after('tools/build/package.py'), unit)
        rounds = 'tests/integration/syncing/rounds.ts'
        self.assertEqual(self.after(rounds), {**unit, 'app': [rounds]})
        self.assertEqual(
            self.after('tests/functional/windows/notes.ts', 'tests/helpers/kit.py'), unit
        )

    def test_a_name_that_is_not_plain(self) -> None:
        """A file whose name Git would write in another way is still that file."""
        self.assertEqual(self.after('apps/shared/é.ts'), ALL)

    def test_commands(self) -> None:
        """It says them, since main when no commit is given."""
        self.git('update-ref', 'refs/remotes/origin/main', self.first)
        self.write(PAGE, 'two')
        for a in ([], [self.first]):
            touched.main(a)
        self.assertEqual(self.printed.getvalue().count('windows: notes, unit\n'), 2)
        self.assertIn('the app is built: yes', self.printed.getvalue())
        self.stops('python tools/release/touched.py', touched.main, ['a', 'b'])


class Real(Commits):
    """What covers.py says, as it's asked."""

    def test_covers_is_asked_for_every_kind(self) -> None:
        """It's asked in the copy itself, and an error in it stops everything."""
        self.write('tests/helpers/covers.json', '{"windows": {}, "tablet": {}, "inside": {}}')
        programs = Programs(lambda _: json.dumps({'code': {'a': '1'}, 'due': []}))
        self.instead(touched.subprocess, run=programs.run)
        kinds = ['windows', 'tablet', 'inside']
        self.assertEqual(touched.made_of(self.at), {key: {'a': '1'} for key in kinds})
        self.assertEqual([x[-1] for x in programs.ran], kinds)
        self.write('tests/helpers/covers.json', '{"windows": {}, "tablet": {}}')
        self.assertEqual(touched.made_of(self.at)['inside'], {}, 'older code, without that kind')
        self.assertIn(str(self.at), programs.ran[0][3])
        programs.does = lambda _: 1
        self.stops("can't be told", touched.made_of, self.at)

    def test_every_name_is_of_a_file_that_is_there(self) -> None:
        """A folder or file that has another name now would let a change through."""
        later = {'tools/build/updates.held.json'}  # only there while a version is left out
        for name in (*touched.WORDS, *touched.TOOLS, *touched.UNIT, *touched.APP):
            self.assertTrue((PANE / name).exists() or name in later, name)

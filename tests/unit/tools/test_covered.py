"""Tests of tests/helpers/covered.py: putting together what the tests reach, and saying it."""

import os
import sys
from pathlib import Path, PurePath
from types import SimpleNamespace
from typing import override
from unittest import mock

import covered
from standins import PANE, Case, Programs

REACHED = {
    'JavaScript': {'apps/windows/a.js': covered.Reached({1: True, 2: False}, {1: (1, 2)})},
    'Python': {'tools/b.py': covered.Reached({1: True}, {1: (2, 2)})},
}
LCOV = 'SF:{}\nDA:1,3\nBRDA:1,0,jump to the function exit, or not,3\nend_of_record\n'
JACOCO = """<report name="x"><package name="study/pane/app"><sourcefile name="Vid.kt">
<line nr="4" mi="0" ci="3" mb="1" cb="3"/></sourcefile></package></report>"""


class Covered(Case):
    """All of it, with made-up tools."""

    said: str

    @override
    def setUp(self) -> None:
        super().setUp()
        self.enterContext(mock.patch.dict(os.environ, PANE_MEASURED=str(self.folder / 'ran')))
        (self.folder / 'made').mkdir()
        self.said = ''
        self.programs = Programs(self.does)
        self.instead(covered.subprocess, run=self.programs.run)
        self.got: list[str] = []
        self.instead(covered.standards, get_python=lambda: self.got.append('coverage.py'))

    def does(self, words: list[str]) -> str:
        """Do what c8, coverage.py, and JaCoCo do."""
        made = self.folder / 'made'
        if 'lcovonly' in words:
            (made / 'lcov.info').write_text(LCOV.format('apps\\windows\\a.js'))
        if 'lcov' in words:
            (made / 'python.info').write_text(LCOV.format(PANE / 'tools/b.py'))
        if '--xml' in words:
            (made / 'jacoco.xml').write_text(JACOCO)
        return self.said

    def go(self, *a: str) -> None:
        """Run it with these words."""
        with mock.patch.object(sys, 'argv', ['covered.py', *a]):
            covered.main()

    def test_what_nothing_ran_of_is_left_out(self) -> None:
        """What nothing ran of is left out."""
        self.assertEqual(covered.measured(), {})

    def test_a_script_of_types_has_nothing_to_reach(self) -> None:
        """C8 says every line of one is unreached, and that isn't kept."""
        self.put('ran/javascript/coverage-1.json')
        self.instead(covered, only_types=lambda names, _: names)
        its = covered.javascript(covered.where(), self.folder / 'made')
        self.assertEqual(its, {'apps/windows/a.js': covered.Reached()})

    def test_each_language(self) -> None:
        """Each language."""
        ran, made = covered.where(), self.folder / 'made'
        for name in ('javascript/coverage-1.json', 'python/.coverage.1', 'kotlin/a.exec'):
            self.put(f'ran/{name}')
        self.assertEqual(list(covered.javascript(ran, made)), ['apps/windows/a.js'])
        its = covered.python(ran, made, PANE)
        self.assertEqual(its['tools/b.py'].branches, {1: (1, 1)}, 'its words have a comma')
        for name in ('R', 'R$id', 'Rules'):
            self.put(f'classes/{name}.class')
        its_app = SimpleNamespace(compiled=lambda: [self.folder / 'classes'])
        self.instead(covered.standards, builder=lambda: its_app, get_other=lambda _: None)
        self.said = 'Execution data for class study/pane/app/Drive$Live does not match'
        self.assertEqual(
            list(covered.kotlin(ran, made)), ['apps/android/kotlin/study/pane/app/Vid.kt']
        )
        self.assertEqual([f.name for f in (made / 'classes').iterdir()], ['Rules.class'])

    def test_a_container_calls_the_repo_otherwise(self) -> None:
        """A container calls the repo otherwise, and its numbers count all the same."""
        ran, made = covered.where(), self.folder / 'made'
        self.put('ran/python/container/.coverage.1')
        self.instead(covered, lcov=lambda *_: {})
        covered.python(ran, made, PANE)
        self.assertIn('    */sources/study.pane\n', (made / 'coverage.ini').read_text())
        covered.python(ran, made, self.folder)
        self.assertNotIn('study.pane', (made / 'coverage.ini').read_text())

    def test_numbers_of_another_app_do_not_count(self) -> None:
        """Numbers of another app do not count."""
        self.put('ran/kotlin/a.exec')
        self.put('classes/A.class')
        its_app = SimpleNamespace(compiled=lambda: [self.folder / 'classes'])
        self.instead(covered.standards, builder=lambda: its_app, get_other=lambda _: None)
        self.said = 'Execution data for class study/pane/app/PageView does not match'
        self.stops('PageView', covered.kotlin, covered.where(), self.folder / 'made')

    def test_the_report_only_says_it(self) -> None:
        """The report says how much is reached, and leaves judging it to standards.py."""
        self.instead(covered, measured=lambda _=PANE: REACHED)
        self.go('report')
        said = self.printed.getvalue()
        self.assertIn('JavaScript: 50.00% of 2 branches, 1 not reached', said)
        self.assertIn('Python: 100.00% of 2 branches, 0 not reached', said)
        # two of three is 66.66, as standards.py says it too: never rounded up
        thirds = {'Python': {'a.py': covered.Reached({}, {1: (2, 3)})}}
        self.instead(covered, measured=lambda _=PANE: thirds)
        self.go('report', str(self.folder))
        self.assertIn('Python: 66.66% of 3 branches', self.printed.getvalue())

    def test_what_counts_here(self) -> None:
        """What counts in this repo: our code, and not what only tests it."""
        ending = PurePath(covered.SCRIPTS[0]).suffix  # what our scripts are written in
        for name, language in (
            (f'apps/shared/rules/cards{ending}', 'JavaScript'),
            ('apps/shared/rules/cards.mjs', ''),  # only the endings that SCRIPTS names
            (f'apps/android/page/tablet{ending}', 'JavaScript'),
            ('apps/android/kotlin/study/pane/app/Ink.kt', 'Kotlin'),
            ('tools/release/github.py', 'Python'),
            ('tests/helpers/covered.py', 'Python'),
            ('tests/helpers/kit.py', ''),
            (f'tests/unit/pane/cards{ending}', ''),
            ('tools/new.folder/a.py', ''),
            ('apps/shared/rules/cards.d.ts', ''),
            ('apps/shared/page/style.css', ''),
        ):
            self.assertEqual(covered.counted(PANE, name), language, name)

    def test_what_counts_in_another_repo(self) -> None:
        """In another repo a test is a script with the one it tests beside it."""
        for name in ('a.py', 'a_tests.py', 'b_tests.py', 'b_tests_tests.py', 'made_up_course.py'):
            self.put(name)
        counted = [
            f.name
            for f in sorted(self.folder.glob('*.py'))
            if covered.counted(self.folder, f.name)
        ]
        self.assertEqual(counted, ['a.py', 'b_tests.py'], 'b_tests.py has no b.py: it is a tool')
        self.assertEqual(
            [Path(f).name for f in covered.left_out(self.folder)],
            ['a_tests.py', 'b_tests_tests.py', 'made_up_course.py'],
        )
        # the script of a page has dots in its name, where its test has underscores
        for name in ('page.tool.js', 'page_tool_tests.py'):
            self.put(name)
        self.assertEqual(covered.counted(self.folder, 'page_tool_tests.py'), '')
        self.assertEqual(covered.counted(self.folder, 'page.tool.js'), 'JavaScript')

    def test_another_repos_scripts_are_counted(self) -> None:
        """Each of its scripts is named to c8, which takes its numbers from one folder."""
        repo = self.folder / 'repo'
        written = ('.claude/a.js', '.claude/a.d.ts')
        self.instead(covered.standards, top=lambda at: at)
        self.instead(covered.standards, ours=lambda at, _: [at / name for name in written])
        self.put('ran/javascript/coverage-1.json', '{}')
        self.put('ran/javascript/container/coverage-1.json', '{}')
        covered.javascript(covered.where(), self.folder / 'made', repo)
        ((*words,),) = self.programs.with_('lcovonly')
        included = [words[i + 1] for i, word in enumerate(words) if word == '--include']
        self.assertEqual(included, ['.claude/a.js'])
        self.assertEqual(words[words.index('--src') + 1], str(repo))
        self.assertEqual(len(list((self.folder / 'made/v8').iterdir())), 2, 'none over another')

    def test_another_repo_without_scripts(self) -> None:
        """What ran of the pane's scripts in its tests is no number of a repo that has none."""
        self.instead(covered.standards, top=lambda at: at, ours=lambda *_: [])
        self.put('ran/javascript/coverage-1.json', '{}')
        ran, made = covered.where(), self.folder / 'made'
        self.assertEqual(covered.javascript(ran, made, self.folder / 'repo'), {})
        self.assertEqual(self.programs.ran, [])

    def test_each_repo_has_its_own_numbers(self) -> None:
        """Each repo has its own numbers."""
        with mock.patch.dict(os.environ):
            del os.environ['PANE_MEASURED']
            self.assertEqual(covered.where().name, 'covered')
            self.assertEqual(covered.where(self.folder).name, f'covered.{self.folder.name}')

    def test_however_many_files_of_numbers_there_are(self) -> None:
        """Windows takes a command only so long, so coverage.py is given their folders."""
        ran = covered.where()
        for name in ('.coverage.1', '.coverage.2', 'container/.coverage.3'):
            self.put(f'ran/python/{name}')
        covered.python(ran, self.folder / 'made', PANE)
        folders = [str(ran / 'python'), str(ran / 'python/container')]
        self.assertEqual(self.programs.ran[0][-2:], folders)

    def test_another_python_says_nothing_of_its_own(self) -> None:
        """The tools for pictures run on their own Python, and their tests read what they print."""
        self.instead(covered, note_code=lambda _: None)
        covered.measuring(self.folder)
        settings = (covered.where(self.folder) / 'coverage.ini').read_text(encoding='utf-8')
        self.assertIn('disable_warnings = no-ctracer', settings)

    def test_a_language_without_branches(self) -> None:
        """A language without branches."""
        self.assertEqual(covered.share([]), (0, 0, 100))

    def test_what_nothing_reaches_is_shown(self) -> None:
        """What nothing reaches is shown."""
        self.put('apps/windows/a.js', 'if (a) b();\nc();\nd();\n')
        self.instead(covered, measured=lambda: REACHED, PANE=self.folder)
        self.go('missing', 'a.js')
        lines = self.printed.getvalue().splitlines()
        self.assertEqual(
            [x.split() for x in lines[1:]],
            [
                ['1', '1/2', 'if', '(a)', 'b();'],
                ['2', 'never', 'c();'],
            ],
        )

    def test_a_tool_that_fails_stops_it(self) -> None:
        """A tool that fails stops it."""
        self.programs.does = lambda _: 1
        self.stops('c8 report:\nit failed', covered.quiet, 'c8', 'report')

    def test_every_test_that_this_computer_can_run(self) -> None:
        """Every test that this computer can run."""
        its = SimpleNamespace(compiled=lambda: None)
        self.instead(covered.standards, builder=lambda: its)
        ends = iter([0, 0, 1, 0, 0, 0, 0])
        started: list[list[str]] = []

        def start(command: list[str], **_: object) -> SimpleNamespace:
            started.append(command)
            return SimpleNamespace(wait=lambda: next(ends))

        self.instead(covered.subprocess, Popen=start)
        self.stops('1', self.go, 'here')
        self.assertEqual(len(started), 5)
        self.assertIn(
            f'ERROR {covered.where() / "logs/run.integration.txt"}', self.printed.getvalue()
        )

    def test_numbers_of_other_computers(self) -> None:
        """What was measured on others is added, and none of it replaces another's."""
        for name in ('javascript/coverage-1.json', 'python/.coverage.1', 'kotlin/a.exec'):
            self.put(f'ran/{name}', 'first')
        self.put('ran/made/lcov.info')
        self.go('pack', str(self.folder / 'tablet.1.tar.gz'))
        self.put('ran/kotlin/a.exec', 'second')
        self.go('pack', str(self.folder / 'tablet.2.tar.gz'))
        both = [str(self.folder / f'tablet.{n}.tar.gz') for n in (1, 2)]
        with mock.patch.dict(os.environ, PANE_MEASURED=str(self.folder / 'all')):
            self.go('unpack', *both)
            self.go('unpack', *both)
        there = self.folder / 'all'
        self.assertEqual((there / 'kotlin/tablet.1/a.exec').read_text(), 'first')
        self.assertEqual((there / 'kotlin/tablet.2/a.exec').read_text(), 'second')
        self.assertEqual(len([f for f in there.rglob('*') if f.is_file()]), 6)
        self.assertTrue((there / 'python/tablet.1/.coverage.1').is_file())

    def test_commands(self) -> None:
        """Commands."""
        self.stops('0', self.go, 'run', 'python', 'a.py')
        self.assertEqual(self.programs.ran[-1], [sys.executable, 'a.py'])
        self.assertEqual(self.got, ['coverage.py'], 'got first, if it is missing')
        self.stops('0', self.go, 'run', 'node', 'a.js')
        ran: list[tuple[list[str], Path]] = []
        with mock.patch.object(covered, 'run', lambda *a: ran.append(a) or 0):
            self.stops('0', self.go, 'run', '--in', str(self.folder), 'python', 'b.py')
        self.assertEqual(ran, [(['python', 'b.py'], self.folder.resolve())], 'another repo')
        self.assertTrue(Path(self.folder, 'ran').exists())
        self.go('clear')
        self.assertFalse(Path(self.folder, 'ran').exists())
        did: list[str] = []
        self.instead(covered, test=lambda: did.append('test'))
        self.go('test')
        self.assertEqual(did, ['test'])

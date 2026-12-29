"""Tests of tools/environments/container.py: what a container is given, and what it may do.

Docker is made up here. That the tools in it give the same results is seen by running a task.
"""

import os
import re
import sqlite3
import subprocess
import sys
import tarfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any, override
from unittest import mock

import container
import kinds
import run
import standards
from standins import Case, Programs

if TYPE_CHECKING:
    from collections.abc import Callable

RUN, POPEN = subprocess.run, subprocess.Popen  # the real ones, for the tests that need Git
PUBLIC = ('readme.md', 'apps/a.js', 'tools/build/b.py')
PRIVATE = (
    'keys/password.txt',
    'keys/a.txt',
    'apps/android/signing/a.txt',
    'cloud.sync/progress.json',
    'study.pane/keys/key.json',
    'tools/build/study.pane.jks',
    'apps/id.pem',
    '.git/config',
    'node_modules/x/index.js',
    'built/windows/main.js',
)
CHECKED = ('a.py', 'agent/course/course.json', 'maps/a.html', 'in.it.anyway.py')
LIMITS = (
    'network_mode: none',
    'user: worker',
    'cap_drop: [ALL]',
    "security_opt: ['no-new-privileges:true']",
    "cpus: '${PROCESSORS}'",
    'mem_limit: 12g',
    'memswap_limit: 12g',
    'pids_limit: 4096',
    'init: true',
)


def git(words: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    """Run the real Git, also while no other program is."""
    with mock.patch.object(subprocess, 'Popen', POPEN):
        return RUN(words, capture_output=True, text=True, encoding='utf-8', check=check)


class Made(Case):
    """A repo of a few files, and a Docker that only writes down what it's asked."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.away = self.folder / 'away/containers'
        for name in container.LISTS:
            self.put(f'repo/{name}', 'a list')
        self.put('repo/tools/build/build_app.py', "'build-tools/1.0.0', 'platforms/android-1'")
        self.put('repo/tests/helpers/kinds.json', '{"tests": {"unit/a": {"b": ["linux"]}}}')
        for name in (*PUBLIC, *PRIVATE):
            self.put(f'repo/{name}', name)
        self.instead(container, PANE=self.folder / 'repo', OUTSIDE=self.away)
        self.instead(container.shutil, which=lambda name: name)
        self.has = {'images': 'an-id\n', 'ps': ''}
        self.programs = Programs(lambda words: self.has.get(words[1], ''))
        self.instead(container.subprocess, run=self.programs.run, Popen=self.started)
        self.composed: list[list[str]] = []
        self.handed: dict[str, str] = {}
        self.given: set[str] = set()
        self.out: set[str] = set()
        self.ends = 0

    def started(self, command: list[str], env: dict[str, str], **_: object) -> SimpleNamespace:
        """Do what docker compose does."""
        self.composed.append(command)
        self.handed = {k: env[k] for k in ('IMAGE', 'CODE', 'OUT', 'RECIPE', 'PROCESSORS')}
        code = Path(env['CODE'])
        self.given = {f.relative_to(code).as_posix() for f in code.rglob('*') if f.is_file()}
        self.out = {f.name for f in Path(env['OUT']).iterdir()}
        return SimpleNamespace(stdout=['it says this\n'], wait=lambda: self.ends)

    def go(self, *a: str) -> None:
        """Run it with these words."""
        with mock.patch.object(sys, 'argv', ['container.py', *a]):
            sys.exit(container.main())


class Tasks(Made):
    """What a task is, and how it's run."""

    def test_a_task_is_a_name_and_never_a_command(self) -> None:
        """A task is a name and never a command."""
        for words in (
            ['python', 'tests/run.py', 'unit'],
            ['bash'],
            ['checks;', 'id'],
            ['tests/run.py', 'unit'],
            ['build', 'windows', 'id'],
            ['build'],
            ['Checks'],
        ):
            self.stops('There is no task', self.go, *words)
        self.assertEqual((self.composed, self.programs.ran), ([], []))

    def test_a_task_gets_nothing_but_its_own_command(self) -> None:
        """A task gets nothing but its own command."""
        self.instead(container, put_in=lambda *_: 0, another=lambda _: None)
        self.instead(container, add_numbers=lambda _: None)
        self.instead(container, hand_over_judged=lambda *_: 'c0ffee')
        for task, its in container.TASKS.items():
            since = ['--since', 'v1'] if task == 'judge' else []
            self.stops('0', self.go, *task.split(), *since)
            name = f'study-pane-{task.replace(" ", "-")}'
            # the made-up list has none of the other types
            tests = 'unit a' if task == 'unit' else ''
            more = {'fix': container.KNOWN, 'judge': container.SINCE}.get(task, '')
            command = (container.READY + more + its).format(
                tests=tests,
                at='.',
                name='study.pane',
                every='unit a  ',
                since='c0ffee',
                released='',
            )
            self.assertEqual(
                self.composed[-1],
                [
                    *('docker', 'compose', '-f', str(container.LINUX / 'compose.yaml')),
                    *('run', '--rm', '-T', '--name', name, 'tools'),
                    *('timeout', container.LONGEST, 'bash', '-c', command),
                ],
            )
            out = self.away / task.replace(' ', '.')
            self.assertEqual(self.handed['OUT'], str(out))
            self.assertEqual((out / 'log.txt').read_text(), 'it says this\n')

    def test_what_each_task_is_for(self) -> None:
        """What each task is for: the script it starts, and with which words."""
        for task, starts in (
            ('checks', 'standards.py check .'),
            ('fix', 'standards.py fix .'),
            ('tools', 'standards.py test'),
            ('unit', 'run.py unit a'),
            ('coverage', 'covered.py run python tests/run.py unit a'),
            ('build windows', 'build_pages.py'),
            ('build android', 'build_app.py --unsigned --out /out'),
            ('build android measured', 'build_app.py --measured --out /out'),
        ):
            self.instead(container, put_in=lambda *_: 0, another=lambda _: None)
            self.instead(container, add_numbers=lambda _: None)
            self.stops('0', self.go, *task.split())
            self.assertIn(f'{starts} ', f'{self.composed[-1][-1]} ', task)

    def test_it_is_gone_afterwards(self) -> None:
        """It's gone afterwards, also when it failed or was stopped."""
        self.ends = 3
        self.stops('3', self.go, 'checks')
        gone = ['docker', 'rm', '-f', 'study-pane-checks']
        self.assertEqual(self.programs.ran[-1], gone)
        self.assertEqual([f.name for f in self.away.iterdir()], ['checks'])
        self.instead(container, told=mock.Mock(side_effect=KeyboardInterrupt))
        with self.assertRaises(KeyboardInterrupt):
            self.go('unit')
        self.assertEqual(self.programs.ran[-1], [*gone[:-1], 'study-pane-unit'])
        self.assertEqual(list(self.away.glob('code.*')), [])

    def test_what_stops_it(self) -> None:
        """What stops it."""
        self.has['ps'] = 'an-id'
        self.stops('is running already', self.go, 'checks')
        self.has['images'] = ''
        self.stops('no image for these lists yet', self.go, 'checks')
        self.programs.does = lambda _: 1
        self.stops('docker images: it failed', self.go, 'checks')
        self.instead(container.shutil, which=lambda _: None)
        self.stops('Docker is missing', self.go, 'checks')
        self.assertEqual(self.composed, [])


class Tests(Case):
    """Which tests each task runs, by the real list."""

    def test_every_test_that_needs_only_the_tools_is_in_a_task(self) -> None:
        """Every test that needs only the tools is in a task, and no other."""
        runs: list[str] = []
        for task, command in container.TASKS.items():
            if '{tests}' not in command:
                continue
            for kind, part, names in run.read(container.tests(task).split()):
                self.assertEqual(kind, task)
                folder = f'{kind}/{part}'
                runs += [f'{folder} {name}' for name in names or kinds.TESTS[folder]]
        wanted = [
            f'{folder} {name}'
            for folder, its in kinds.TESTS.items()
            for name, (need, *_) in its.items()
            if need == 'linux'
        ]
        self.assertEqual(sorted(runs), sorted(wanted))

    def test_a_part_or_a_name_can_be_asked_for(self) -> None:
        """A part or a name can be asked for, and for syncing certain rounds."""
        for asked, gets in (
            ('unit pane', 'unit pane ' + ' '.join(self.linux('unit/pane'))),
            ('unit tools', 'unit tools'),
            ('unit container updates', 'unit tools container updates'),
            ('unit Ink calendar', 'unit pane calendar unit android Ink'),
            ('unit tools course.data/cards.py', 'unit tools course.data/cards.py'),
            ('integration syncing', 'integration syncing'),
            ('integration syncing 4000 300', 'integration syncing 4000 300'),
            ('integration cloud', 'integration syncing cloud'),
            ('performance large', 'performance pane large'),
        ):
            kind, *more = asked.split()
            self.assertEqual(container.tests(kind, more), gets)
            run.commands(run.folders(run.read(gets.split()), []), [])  # it takes them all

    def linux(self, folder: str) -> list[str]:
        """Return the tests of a folder that need only the tools."""
        return [name for name, (need, *_) in kinds.TESTS[folder].items() if need == 'linux']

    def test_a_name_that_is_not_in_the_list_gets_nowhere(self) -> None:
        """A name that isn't in the list gets nowhere, whatever is in it."""
        for kind, *more in (
            ('unit', '; rm -rf /'),
            ('unit', 'container; rm'),
            ('unit', '$(id)'),
            ('unit', '`id`'),
            ('unit', '../../etc'),
            ('unit', 'tools', '../release/github.py'),
            ('unit', 'container\nid'),
            ('unit', 'container', '&&', 'id'),
            ('unit', ''),
            ('unit', '4000'),
            ('unit', 'update'),  # it needs a Windows
            ('unit', 'tools', 'calendar'),  # it's in another part
            ('integration', 'android'),
            ('integration', '4000;id'),
            ('integration', '-1'),
            ('integration', '\u0664\u0660'),  # digits, but not ours
            ('integration', '1234567890'),
            ('performance', 'speed'),
        ):
            self.stops('that a container can run is called', container.tests, kind, more)
        self.stops('how many', container.tests, 'integration', ['1', '2', '3'])

    def test_no_name_in_the_list_is_more_than_a_name(self) -> None:
        """No name in the list is more than a name, for a shell too."""
        for folder in kinds.TESTS:
            for name in self.linux(folder):
                self.assertRegex(name, r'^\w[\w./]*$')


class Coverage(Made):
    """What the tests reach, measured in a container."""

    def test_it_is_every_test_of_the_tasks(self) -> None:
        """It's every test of the tasks: all that need nothing but the tools."""
        self.instead(container, tests=lambda kind: f'<{kind}>', add_numbers=lambda _: None)
        self.stops('0', self.go, 'coverage')
        said = self.composed[-1][-1]
        self.assertIn('run python tests/run.py <unit> <integration> <performance> &&', said)

    def test_its_numbers_join_the_ones_here(self) -> None:
        """Its numbers join the ones here, in place of the last ones from a container."""
        for language in ('javascript', 'kotlin', 'python'):
            self.put(f'out/{language}/new')
        self.put('here/kotlin/tablet.exec')
        self.put('here/kotlin/container/old.exec')
        with mock.patch.dict(os.environ, PANE_MEASURED=str(self.folder / 'here')):
            container.add_numbers(self.folder / 'out')
        here = {
            f.relative_to(self.folder / 'here').as_posix()
            for f in (self.folder / 'here').rglob('*')
            if f.is_file()
        }
        its = {f'{language}/container/new' for language in ('javascript', 'kotlin', 'python')}
        self.assertEqual(here, {*its, 'kotlin/tablet.exec'})
        # and it says what judges them
        self.assertIn('container.py judge --since <commit>', self.printed.getvalue())

    def test_tests_that_failed_give_no_numbers(self) -> None:
        """Tests that failed give no numbers."""
        added = mock.Mock()
        self.instead(container, add_numbers=added)
        self.ends = 1
        self.stops('1', self.go, 'coverage')
        added.assert_not_called()


class Given(Made):
    """What is handed over, and what never is."""

    def test_nothing_private_is_handed_over(self) -> None:
        """Nothing private is handed over, from a repo or from an export of one."""
        every = {
            f.relative_to(container.PANE).as_posix()
            for f in container.PANE.rglob('*')
            if f.is_file()
        }
        wanted = {f'study.pane/{name}' for name in every - set(PRIVATE)}
        self.instead(container.repo, files=lambda: sorted(every))
        self.stops('0', self.go, 'checks')
        self.assertEqual(self.given, wanted)
        self.assertNotEqual(self.handed['CODE'], str(container.PANE))
        (container.PANE / '.git/config').unlink()
        (container.PANE / '.git').rmdir()
        self.given = set()
        self.stops('0', self.go, 'checks')
        self.assertEqual(self.given, wanted)

    def test_it_can_ask_for_fewer_processors_and_never_for_more(self) -> None:
        """It can ask for fewer processors, and never for more."""
        for asked, gets in (('', '6'), ('4', '4'), ('24', '6'), ('0', '1'), ('-1', '1')):
            with mock.patch.dict(os.environ, PANE_PROCESSORS=asked):
                self.stops('0', self.go, 'checks')
            self.assertEqual(self.handed['PROCESSORS'], gets, asked)

    def test_the_limits(self) -> None:
        """Every limit is there, and nothing that would lift one."""
        text = (container.LINUX / 'compose.yaml').read_text(encoding='utf-8')
        lines = [re.sub(r'(^|\s)#.*', '', line).strip() for line in text.splitlines()]
        for limit in LIMITS:
            self.assertEqual(lines.count(limit), 1, limit)
        sources = [line for line in lines if line.startswith('source:')]
        self.assertEqual(sources, ["source: '${CODE}'", "source: '${OUT}'"])
        self.assertEqual(lines.count('- type: bind'), len(sources))
        code = lines.index("source: '${CODE}'")
        self.assertEqual(lines[code + 1 : code + 3], ['target: /code', 'read_only: true'])
        keys = set(re.findall(r'(?m)^ {4}(\w+):', text))
        its = {line.split(':')[0] for line in LIMITS}
        self.assertEqual(keys, its | {'image', 'build', 'labels', 'volumes'})
        self.assertEqual(re.findall(r'(?m)^ {2}(\w+):', text), ['tools'])


class Course(Made):
    """Another repo, private, with its history in another folder than its files."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.programs.does = self.does
        (container.PANE / '.git/config').unlink()
        (container.PANE / '.git').rmdir()
        self.course = self.folder / 'course'
        self.history = self.folder / 'sources/course'
        for name in CHECKED:
            self.put(f'course/{name}', 'x = 1\n')
        for name in (*PRIVATE[:-3], 'notes/a.md', 'pictures/a.png', 'book.pdf', 'left.out.py'):
            self.put(f'course/{name}', 'nobody else sees this')
        self.put('course/.gitignore', 'left.out.py\nin.it.anyway.py\n')
        self.history.mkdir(parents=True)
        self.git('init', '-q')
        self.git('config', 'core.worktree', self.course.as_posix())
        self.git('add', '-f', 'in.it.anyway.py')
        self.git('add', '-A')

    def git(self, *a: str) -> str:
        """Do something with the course's history, which isn't in its folder."""
        where = (f'--git-dir={self.history / ".git"}', f'--work-tree={self.course}')
        words = ['git', '-C', str(self.course), *where, *a]
        if a[0] in {'init', 'config'}:
            words = ['git', '-C', str(self.history), *a]
        return git(words).stdout

    def does(self, words: list[str]) -> str | int:
        """Do what Docker does, and have the real Git do the rest."""
        if words[0] != 'git':
            return self.has.get(words[1], '')
        ended = git(words, check=False)
        return ended.returncode or ended.stdout


class Another(Course):
    """Another repo: what of it is handed over, and that nothing of it stays."""

    def of_it(self) -> set[str]:
        """Return what of the course was handed over."""
        return {name[8:] for name in self.given if name.startswith('another/')}

    def test_only_what_a_check_reads_is_handed_over(self) -> None:
        """Only what a check reads is handed over, and what Git has or would take."""
        self.stops('0', self.go, 'checks', str(self.history))
        self.assertEqual(self.of_it(), set(CHECKED))
        self.assertIn('study.pane/apps/a.js', self.given)
        command = self.composed[-1][-1]
        self.assertTrue(command.endswith('standards.py check ../another'), command)
        self.assertNotIn('course', ' '.join(self.composed[-1][5:]))
        self.assertIn('study-pane-checks-another', self.composed[-1])

    def test_nothing_of_it_stays(self) -> None:
        """Nothing of it stays, and it changes nothing of what is kept of this repo."""
        kept = self.put('away/containers/checks/log.txt', 'of this repo')
        self.stops('0', self.go, 'checks', str(self.history))
        self.assertIn('it says this', self.printed.getvalue())
        self.assertEqual(kept.read_text(), 'of this repo')
        self.assertEqual([f.name for f in self.away.iterdir()], ['checks'])
        self.assertEqual(self.programs.ran[-1][-1], 'study-pane-checks-another')

    def test_the_scripts_that_every_repo_uses_come_along(self) -> None:
        """The scripts that every repo uses come along, and nothing else of that repo."""
        for name in ('.claude/scripts/home.py', '.claude/scripts/list.json', 'mine.py'):
            self.put(f'shared/{name}')
        git(['git', 'init', '-q', str(self.folder / 'shared')])
        self.stops('0', self.go, 'checks', str(self.history))
        its = {name for name in self.given if name.startswith('shared')}
        self.assertEqual(its, {'shared.0/.claude/scripts/home.py'})

    def test_which_folder_is_meant(self) -> None:
        """Which folder is meant: a repo, and only one."""
        self.stops('One folder at a time', self.go, 'checks', 'a', 'b')
        self.stops('git -C', self.go, 'checks', str(self.folder / 'nowhere'))
        self.assertEqual(self.composed, [])
        git(['git', 'init', '-q', str(container.PANE)])
        self.instead(container.repo, files=lambda: ['readme.md'])
        self.stops('0', self.go, 'checks', str(container.PANE / 'apps'))
        self.assertEqual(self.given, {'study.pane/readme.md'}, 'this repo itself, as ever')

    def test_every_check_gets_its_files(self) -> None:
        """Every check gets its files: the planted faults have one of each kind."""
        planted = [*standards.TYPES, *(file for file, _ in standards.PLANTED.values())]
        for name in planted:
            self.assertRegex(name, container.READ)
        for check in standards.CHECKS:
            self.assertTrue(any(check.files.search(name) for name in planted), check.name)


class Judging(Course):
    """Whether what was measured is enough: the files as they were, and the numbers."""

    @override
    def setUp(self) -> None:
        super().setUp()
        for k, v in {
            'user.name': 'a',
            'user.email': 'a@a.invalid',
            'commit.gpgsign': 'false',
            'core.hooksPath': 'none',
        }.items():
            self.git('config', k, v)
        self.git('commit', '-qm', 'a')
        self.since = self.git('rev-parse', 'HEAD').strip()
        self.put('course/a.py', 'x = 2\n')
        self.git('add', 'a.py')
        self.git('commit', '-qm', 'b')
        self.put('course/new.py', 'x = 3\n')
        self.here = self.folder / 'away/covered.course'
        self.instead(container, AWAY=self.folder / 'away')
        measured = mock.patch.dict(os.environ)  # when these tests are themselves measured
        measured.start()
        self.addCleanup(measured.stop)
        os.environ.pop('PANE_MEASURED', None)
        self.instead(container.subprocess, run=self.real)
        self.tars: dict[str, dict[str, bytes]] = {}
        self.tracked = ''

    def real(self, words: list[str], **how: Any) -> subprocess.CompletedProcess[Any]:  # noqa: ANN401 - whatever run takes
        """Run the real Git, and only write down the rest."""
        if words[0] != 'git':
            return self.programs.run(words, **how)
        with mock.patch.object(subprocess, 'Popen', POPEN):
            return RUN(words, **how)

    @override
    def started(self, command: list[str], env: dict[str, str], **_: object) -> SimpleNamespace:
        """Look at what was handed over while it's there, and write a release's numbers."""
        judged = Path(env['CODE']) / container.JUDGED
        for name in ('was', 'measured'):
            with tarfile.open(judged / f'{name}.tar') as tar:
                files = {one.name: tar.extractfile(one) for one in tar}
                self.tars[name] = {n: f.read() for n, f in files.items() if f}
        self.tracked = (judged / 'tracked').read_text()
        (Path(env['OUT']) / 'coverage.at.last.release.json').write_text('{"Python": 90}\n')
        return super().started(command, env)

    def measured(self) -> None:
        """Make up what was measured here."""
        at = self.course.resolve()
        self.put('away/covered.course/javascript/coverage-1.json', f'{{"url": "{at.as_uri()}/a"}}')
        self.put('away/covered.course/python/code.1.txt', '{"a.py": "b"}')
        self.put('away/covered.course/made/lcov.info', 'only put together from the others')
        its = sqlite3.connect(self.here / 'python/.coverage.1')
        its.execute('create table file (id integer primary key, path text)')
        for path in (str(at / 'a.py'), '/work/sources/x/a.py'):
            its.execute('insert into file (path) values (?)', (path,))
        its.commit()
        its.close()

    def test_what_it_gets(self) -> None:
        """What it gets: the files as they were, which ones Git has, and the numbers."""
        self.measured()
        self.stops('0', self.go, 'judge', str(self.history), '--since', self.since)
        self.assertEqual(set(self.tars['was']), set(CHECKED), 'never what no check reads')
        self.assertEqual(self.tars['was']['a.py'], b'x = 1\n')
        self.assertEqual(set(self.tracked.split('\0')), set(CHECKED), 'and not new.py')
        self.assertIn('another/new.py', self.given)
        self.assertFalse([name for name in self.given if '.git/' in name])
        its = self.tars['measured']
        self.assertEqual(
            set(its), {'javascript/coverage-1.json', 'python/code.1.txt', 'python/.coverage.1'}
        )
        self.assertEqual(
            its['javascript/coverage-1.json'], b'{"url": "file:///work/sources/another/a"}'
        )
        file = self.put('numbers', its['python/.coverage.1'])
        read = sqlite3.connect(file)
        self.addCleanup(read.close)
        self.assertEqual(
            [path for (path,) in read.execute('select path from file')],
            ['/work/sources/another/a.py', '/work/sources/x/a.py'],
        )
        said = self.composed[-1][-1]
        judges = f'coverage ../another --since {self.since[:12]}'
        self.assertTrue(said.endswith(judges), said)
        self.assertFalse((self.course / container.KEPT).exists(), 'only for a release')
        self.assertEqual([f.name for f in self.away.iterdir()], [], 'and nothing of it stays')

    def test_the_numbers_of_a_release_come_back(self) -> None:
        """The numbers of a release come back into the repo, but not when it failed."""
        self.measured()
        asked = ('judge', str(self.history), '--since', self.since, '--released')
        self.ends = 1
        self.stops('1', self.go, *asked)
        self.assertFalse((self.course / container.KEPT).exists())
        self.ends = 0
        self.stops('0', self.go, *asked)
        self.assertEqual((self.course / container.KEPT).read_text(), '{"Python": 90}\n')
        self.assertIn(' --released && cp ../another/.github/', self.composed[-1][-1])
        # it's the one of that commit that says what may not go down
        self.git('add', '-f', container.KEPT)
        self.git('commit', '-qm', 'c')
        self.stops('0', self.go, 'judge', str(self.history), '--since', 'HEAD')
        self.assertEqual(self.tars['was'][container.KEPT], b'{"Python": 90}\n')

    def test_what_it_cannot_judge(self) -> None:
        """What it can't judge: nothing measured, no such commit, and words that aren't its own."""
        at = str(self.history)
        self.stops('Nothing was measured yet', self.go, 'judge', at, '--since', 'HEAD')
        self.measured()
        self.stops('No commit is called v9; id', self.go, 'judge', at, '--since', 'v9; id')
        with mock.patch('sys.stderr'):
            self.stops('2', self.go, 'judge', at)
            self.stops('2', self.go, 'checks', at, '--since', 'HEAD')
            self.stops('2', self.go, 'checks', '--released')
        self.assertEqual(self.composed, [])

    @unittest.skipIf(os.name == 'nt', 'it is for the shell of the container')
    def test_the_history_it_makes(self) -> None:
        """The history it makes has the files as they were, and then as they are."""
        self.measured()
        self.stops('0', self.go, 'judge', str(self.history), '--since', self.since)
        for name, content in self.tars['was'].items():
            self.put(f'was/{name}', content)
        self.put('inside/judged/tracked', self.tracked)
        container.shutil.copytree(self.course, self.folder / 'inside/another')
        for name in ('was', 'measured'):
            with tarfile.open(self.folder / f'inside/judged/{name}.tar', 'w') as tar:
                tar.add(self.folder / 'was', '.')
        said = container.SINCE.format(at='../another', since='c0ffee')
        said = said.replace(container.NUMBERS, '../numbers')
        there = self.folder / 'inside/study.pane'
        there.mkdir()
        with mock.patch.object(subprocess, 'Popen', POPEN):
            RUN(['bash', '-ec', f'{said} true'], cwd=there, check=True)
        self.assertTrue((self.folder / 'inside/numbers/a.py').is_file())
        made = ('git', '-C', str(self.folder / 'inside/another'))
        changed = git([*made, 'diff', '--name-only', 'c0ffee']).stdout.split()
        self.assertEqual(changed, ['a.py'])
        new = git([*made, 'ls-files', '--others', '--exclude-standard']).stdout.split()
        self.assertIn('new.py', new)


class Fixing(Course):
    """What a tool corrects: a container gives out a patch, and it's put in here."""

    @override
    def setUp(self) -> None:
        super().setUp()
        git(['git', 'init', '-q', str(container.PANE)])
        self.instead(container.repo, files=lambda: list(PUBLIC))
        self.corrects: Callable[[Path], object] = lambda _: None
        self.meanwhile: Callable[[], object] = lambda: None

    @override
    def started(self, command: list[str], env: dict[str, str], **_: object) -> SimpleNamespace:
        """Do what the container does: correct a copy, and give out what changed."""
        its = super().started(command, env)
        name = 'another' if 'study-pane-fix-another' in command else 'study.pane'
        copy = self.folder / f'inside.{len(self.composed)}'
        container.shutil.copytree(Path(env['CODE']) / name, copy)
        git(['git', 'init', '-q', str(copy)])
        git(['git', '-C', str(copy), 'add', '-Af', '.'])
        self.corrects(copy)
        git(['git', '-C', str(copy), 'add', '-fN', '--ignore-removal', '.'])
        says = git(['git', '-C', str(copy), 'diff', '--no-renames']).stdout
        (Path(env['OUT']) / 'fix.patch').write_text(says, encoding='utf-8', newline='\n')
        self.meanwhile()
        return its

    def test_it_is_put_in_here(self) -> None:
        """It's put in here, and it says which files changed."""
        self.corrects = lambda at: (at / 'apps/a.js').write_text('corrected\n')
        self.stops('0', self.go, 'fix')
        self.assertEqual((container.PANE / 'apps/a.js').read_text(), 'corrected\n')
        self.assertIn('corrected apps/a.js\n', self.printed.getvalue())
        self.assertNotIn('readme.md', self.printed.getvalue())
        self.assertIn('git -C . diff', self.composed[-1][-1])

    def test_of_another_repo_too(self) -> None:
        """Of another repo too, and then the patch is gone."""
        self.corrects = lambda at: (at / 'maps/a.html').write_text('corrected\n')
        self.stops('0', self.go, 'fix', str(self.history))
        self.assertEqual((self.course / 'maps/a.html').read_text(), 'corrected\n')
        self.assertEqual(self.git('diff', '--name-only').split(), ['maps/a.html'])
        self.assertEqual(list(self.away.iterdir()), [])

    def test_nothing_to_correct(self) -> None:
        """Nothing to correct, or it failed: nothing is put in."""
        self.stops('0', self.go, 'fix')
        self.assertIn('Nothing to correct', self.printed.getvalue())
        self.corrects = lambda at: (at / 'apps/a.js').write_text('half of it')
        self.ends = 1
        self.stops('1', self.go, 'fix')
        self.assertEqual((container.PANE / 'apps/a.js').read_text(), 'apps/a.js')

    def test_a_file_that_changed_meanwhile(self) -> None:
        """With a file that changed meanwhile, nothing is put in, in the others neither."""

        def corrects(at: Path) -> None:
            for name in PUBLIC:
                (at / name).write_text('corrected\n')

        self.corrects = corrects
        self.meanwhile = lambda: self.put('repo/readme.md', 'mine')
        self.stops('These changed meanwhile, so run it again: readme.md', self.go, 'fix')
        self.assertEqual((container.PANE / 'readme.md').read_text(), 'mine')
        self.assertEqual((container.PANE / 'apps/a.js').read_text(), 'apps/a.js')

    def test_only_files_that_it_was_given_are_changed(self) -> None:
        """Only files that it was given are changed: none is new, and none is gone."""
        for corrects in (
            lambda at: (at / 'new.py').write_text('x = 1\n'),
            lambda at: (at / 'apps/a.js').unlink(),
        ):
            self.corrects = corrects
            self.stops('It does more than change the files', self.go, 'fix')
        self.put('repo/mine.txt', 'never handed over\n')
        one = '--- a/mine.txt\n+++ b/mine.txt\n@@ -1 +1 @@\n-never handed over\n+x\n'
        patch, was = self.put('patch', one), self.folder / 'was'
        its = container.another(container.PANE)
        self.stops('It does more than change', container.put_in, patch, was, its)
        was.mkdir()
        self.put('patch', one.replace('mine.txt', '../repo/mine.txt'))
        self.stops('git -C', container.put_in, patch, was, its)
        self.assertEqual((container.PANE / 'mine.txt').read_text(), 'never handed over\n')
        self.assertFalse((container.PANE / 'new.py').exists())
        self.assertTrue((container.PANE / 'apps/a.js').exists())


class Image(Made):
    """The image, which is named after what it's made from."""

    def test_its_name_changes_when_a_list_does(self) -> None:
        """Its name changes when a list does, and only then."""
        was = container.image()
        self.assertRegex(was, r'^study-pane-tools:[0-9a-f]{12}$')
        self.put('repo/apps/a.js', 'other code')
        builder = "# more\n'build-tools/1.0.0', 'platforms/android-1'"
        self.put('repo/tools/build/build_app.py', builder)
        self.put(f'repo/{container.LISTS[0]}', 'a list')
        self.assertEqual(container.image(), was)
        names = {was}
        for name in container.LISTS:
            self.put(f'repo/{name}', 'another list')
            names.add(container.image())
        for text in (builder.replace('1.0.0', '1.0.1'), builder.replace('android-1', 'android-2')):
            self.put('repo/tools/build/build_app.py', text)
            names.add(container.image())
        recipe = (container.LINUX / 'Dockerfile').read_text(encoding='utf-8')
        self.put('linux/Dockerfile', recipe + '# more\n')
        self.instead(container, LINUX=self.folder / 'linux')
        names.add(container.image())
        self.assertEqual(len(names), len(container.LISTS) + 4)

    def test_it_has_no_version_of_its_own(self) -> None:
        """It has no version of its own, and gets every list there is."""
        recipe = (container.LINUX / 'Dockerfile').read_text(encoding='utf-8')
        self.assertIn('FROM ubuntu:latest\n', recipe)
        code = re.sub(r'(?m)^#.*$', '', recipe)
        self.assertIsNone(re.search(r'openjdk-\d|\d+\.\d+\.\d+', code))
        allowed = (container.LINUX / 'Dockerfile.dockerignore').read_text(encoding='utf-8')
        lists = set(re.findall(r'(?m)^!(.+(?<!\.py))$', allowed)) - {'package.json'}
        self.assertEqual(lists, set(container.LISTS), 'and its name goes by each of them')
        for name in lists:
            self.assertIn(name, recipe)

    def test_making_it_removes_only_our_older_ones(self) -> None:
        """Making it removes only our older ones."""

        def does(words: list[str]) -> str:
            if words[1] != 'images':
                return ''
            return 'new old older' if f'label={container.LABEL}' in words else 'new'

        self.programs.does = does
        self.stops('0', self.go, 'image')
        self.assertEqual(self.composed[-1][4:], ['build', '--pull', 'tools'])
        self.assertEqual(self.programs.ran[-1], ['docker', 'rmi', '-f', 'old', 'older'])
        ran = len(self.programs.ran)
        self.ends = 1
        self.stops('1', self.go, 'image')
        self.assertEqual(len(self.programs.ran), ran, 'the old one stays when it failed')

    def test_clearing_removes_only_what_is_ours(self) -> None:
        """Clearing removes only what's ours."""
        self.has = {'images': 'an-id', 'ps': 'one two'}
        self.put('away/containers/code.7/a.js')
        self.put('away/containers/checks/log.txt')
        self.stops('0', self.go, 'clear')
        asked = self.programs.with_('ps')[0]
        self.assertIn(f'label={container.LABEL}', asked)
        self.assertEqual(self.programs.with_('rm'), [['docker', 'rm', '-f', 'one', 'two']])
        self.assertEqual([f.name for f in self.away.iterdir()], ['checks'])
        self.assertIn('removed 0 old images', self.printed.getvalue())


class Real(Case):
    """What only the real thing can show."""

    def test_what_a_program_says_is_kept(self) -> None:
        """What a program says is kept, and how it ended is passed on."""
        script = 'import sys; print("one"); print("two", file=sys.stderr); sys.exit(4)'
        p = subprocess.Popen(
            [sys.executable, '-c', script],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        self.assertEqual(container.told(p, self.folder / 'log.txt'), 4)
        self.assertEqual(sorted((self.folder / 'log.txt').read_text().split()), ['one', 'two'])

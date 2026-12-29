"""Tests of tools/environments/container.py: what a container is given, and what it may do.

Docker is made up here. That the tools in it give the same results is seen by running a task.
"""

import os
import re
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import override
from unittest import mock

import container
import kinds
import run
from standins import Case, Programs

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
        self.ends = 0

    def started(self, command: list[str], env: dict[str, str], **_: object) -> SimpleNamespace:
        """Do what docker compose does."""
        self.composed.append(command)
        self.handed = {k: env[k] for k in ('IMAGE', 'CODE', 'OUT', 'RECIPE', 'PROCESSORS')}
        code = Path(env['CODE'])
        self.given = {f.relative_to(code).as_posix() for f in code.rglob('*') if f.is_file()}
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
        for task, its in container.TASKS.items():
            self.stops('0', self.go, *task.split())
            name = f'study-pane-{task.replace(" ", "-")}'
            command = container.READY + its.format(tests='unit a')
            if task in {'integration', 'performance'}:  # the made-up list has none of those
                command = container.READY + its.format(tests='')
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


class Given(Made):
    """What is handed over, and what never is."""

    def test_nothing_private_is_handed_over(self) -> None:
        """Nothing private is handed over, from a repo or from an export of one."""
        every = {
            f.relative_to(container.PANE).as_posix()
            for f in container.PANE.rglob('*')
            if f.is_file()
        }
        wanted = every - set(PRIVATE)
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

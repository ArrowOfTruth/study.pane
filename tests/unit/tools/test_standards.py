"""Tests of tools/code.standards/standards.py: getting the tools, and what it says of theirs.

Whether each tool finds a fault is in its own test (standards.py test), which starts them all.
What coverage reports is tried with the real tools, at the end.
"""

import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request
import zipfile
from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import override
from unittest import mock

import covered
import standards
from standins import PANE, Case, Programs, Site, at_once


def packed(*names: str) -> bytes:
    """Return a .zip with these files."""
    its = io.BytesIO()
    with zipfile.ZipFile(its, 'w') as z:
        for name in names:
            z.writestr(name, 'x')
    return its.getvalue()


class Getting(Case):
    """Installing the tools, with nothing downloaded."""

    @override
    def setUp(self) -> None:
        super().setUp()
        tar = io.BytesIO()
        with tarfile.open(fileobj=tar, mode='w:gz') as t:
            for name in ('actionlint', 'actionlint.exe'):
                t.add(self.put(f'packed/{name}', 'x'), name)
        self.files = {
            'tool': ('https://x/{version}/tool.jar', b'a tool'),
            'kotlin-compiler': ('https://x/{version}/kotlin.zip', packed('kotlinc/lib/a.jar')),
            'actionlint-windows': ('https://x/a.zip', packed('actionlint.exe', 'actionlint')),
            'actionlint-linux': ('https://x/a.tar.gz', tar.getvalue()),
        }
        self.site = Site({u.format(version='1'): b for u, b in self.files.values()})
        self.waits: list[float] = []
        self.programs = Programs(lambda _: 'fine')
        self.locks({name: hashlib.sha256(b).hexdigest() for name, (_, b) in self.files.items()})
        for name in ('modules', 'environment'):
            (self.folder / name).mkdir()
        self.instead(urllib.request, urlopen=self.site.urlopen)
        self.instead(standards.downloads, sleep=self.waits.append)
        self.instead(standards.subprocess, run=self.programs.run)
        self.instead(standards.shutil, which=lambda _: 'npm')
        self.instead(
            standards,
            OTHERS=self.folder / 'others',
            MODULES=self.folder / 'modules',
            ENVIRONMENT=self.folder / 'environment',
        )

    def locks(self, prints: dict[str, str]) -> None:
        """Write the list of where the tools come from."""
        said = {
            name: {'version': '1', 'url': self.files[name][0], 'sha256': its}
            for name, its in prints.items()
        }
        self.instead(standards, LOCK=self.put('lock.json', json.dumps(said)))

    def test_each_is_got_once(self) -> None:
        """Each is got once."""
        standards.get()
        self.assertEqual((self.folder / 'others/tool.jar').read_bytes(), b'a tool')
        self.assertTrue((self.folder / 'others/kotlin/lib/a.jar').exists())
        self.assertTrue(standards.actionlint().exists())
        self.assertEqual(len(self.programs.ran), 4, "npm's, and Python's in three steps")
        asked = len(self.site.asked)
        standards.get()
        self.assertEqual((len(self.site.asked), len(self.programs.ran)), (asked, 4))
        self.assertTrue(self.programs.with_('install', '--no-deps'), 'only what the list names')

    def test_without_what_only_kotlin_needs(self) -> None:
        """Without what only Kotlin's checks need, which is large."""
        standards.get(kotlin=False)
        self.assertEqual(len(self.site.asked), 1)
        self.assertIn('actionlint', self.site.asked[0].full_url + standards.actionlint().name)
        self.assertFalse((self.folder / 'others/tool.jar').exists())

    def test_a_check_gets_only_what_it_uses(self) -> None:
        """What only the measuring uses isn't got for a check, and so can't stop one."""
        self.files['jacoco-cli'] = ('https://x/{version}/cli.jar', b'measures')
        self.site.has['https://x/1/cli.jar'] = b'measures'
        self.locks({name: hashlib.sha256(b).hexdigest() for name, (_, b) in self.files.items()})
        standards.get(checking=True)
        self.assertTrue((self.folder / 'others/tool.jar').exists())
        self.assertFalse((self.folder / 'others/cli.jar').exists())
        standards.get()
        self.assertTrue((self.folder / 'others/cli.jar').exists())

    def test_the_copy_of_maven_passes_the_same_check(self) -> None:
        """A file from Google's copy of Maven Central is checked as one from Maven itself is."""
        central = f'{standards.downloads.MAVEN}t/1/tool.jar'
        copy = f'{standards.downloads.MIRROR}t/1/tool.jar'
        self.files = {'tool': (central.replace('/1/', '/{version}/'), b'a tool')}
        self.locks({'tool': hashlib.sha256(b'a tool').hexdigest()})
        self.instead(standards.downloads, refusing=threading.Event())
        self.site.has = {central: OSError('refused'), copy: b'another tool'}
        self.stops("isn't the file", standards.get_other, 'tool')
        self.assertFalse((self.folder / 'others/tool.jar').exists())
        self.assertEqual([x.full_url for x in self.site.asked].count(copy), 1)
        self.site.has[copy] = b'a tool'
        standards.get_other('tool')
        self.assertEqual((self.folder / 'others/tool.jar').read_bytes(), b'a tool')

    def test_on_linux(self) -> None:
        """On linux."""
        self.instead(standards, WINDOWS=False)
        standards.get()
        self.assertEqual((self.folder / 'others/actionlint').read_text(), 'x')

    def test_another_file_than_the_one_that_is_named(self) -> None:
        """Another file than the one that is named."""
        self.locks({'tool': '0'})
        self.stops("isn't the file", standards.get_other, 'tool')
        self.assertFalse((self.folder / 'others/tool.jar').exists())

    def test_a_dropped_connection(self) -> None:
        """A dropped connection."""
        self.site.has['https://x/'] = OSError('gone')
        with self.assertRaises(OSError):
            standards.downloads.get('https://x/')
        self.assertEqual(self.waits, [10, 20, 45])

    def test_what_cannot_be_installed_stops_it(self) -> None:
        """What cannot be installed stops it."""
        self.programs.does = lambda _: 1
        self.stops('The tools from npm could not be installed', standards.get_npm)
        self.instead(standards.shutil, which=lambda _: None)
        self.stops('npm is missing', standards.get_npm)

    def test_a_program_that_is_right_is_left_alone(self) -> None:
        """Another repo's check can be running it, and Windows then refuses to have it written."""
        standards.get()
        program = standards.actionlint()
        program.chmod(0o444)  # writing it would fail now
        self.addCleanup(program.chmod, 0o644)
        standards.get()
        program.chmod(0o644)
        program.write_text('an older one')
        standards.get()
        self.assertEqual(program.read_text(), 'x')

    def test_two_at_once_install_what_comes_from_npm_once(self) -> None:
        """The second waits for the first, and then has nothing left to do."""
        self.two_at_once(standards.get_npm, steps=1)

    def test_two_at_once_install_pythons_once(self) -> None:
        """The same for the tools' environment, which is made, filled, and then looked over."""
        self.two_at_once(standards.get_python, steps=3)

    def test_two_at_once_get_kotlins_compiler_once(self) -> None:
        """Two tests can begin with it at once: it's downloaded and unpacked by one of them."""
        gives = self.site.urlopen

        def slowly(what: str, **more: object) -> io.BytesIO:
            answer = gives(what, **more)
            threading.Event().wait(0.3)  # so the other one is there too
            return answer

        self.instead(urllib.request, urlopen=slowly)
        at_once(lambda: standards.get_other('kotlin-compiler'))
        self.assertEqual(len(self.site.asked), 1)
        self.assertTrue((self.folder / 'others/kotlin/lib/a.jar').exists())

    def two_at_once(self, getting: Callable[[], None], steps: int) -> None:
        """Have two get the same at once: it's done once, in so many steps."""
        both, at_work, most = threading.Barrier(2), [0], [0]

        def install(_: object) -> str:
            at_work[0] += 1
            most[0] = max(most[0], at_work[0])
            threading.Event().wait(0.3)  # so the other one is there too
            at_work[0] -= 1
            return 'fine'

        def get() -> None:
            both.wait()
            getting()

        self.programs.does = install
        two = [threading.Thread(target=get) for _ in range(2)]
        for one in two:
            one.start()
        for one in two:
            one.join()
        self.assertEqual((most[0], len(self.programs.ran)), (1, steps))

    def test_measuring_only_when_it_is_asked_for(self) -> None:
        """Measuring only when it is asked for."""
        with mock.patch.dict(standards.os.environ):
            standards.os.environ.pop('PANE_MEASURED', None)
            self.assertEqual(standards.measuring('sync'), [])


class Checking(Case):
    """What it says of what the tools find, with made-up tools."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.faults = {'one'}
        self.fixed: list[str] = []
        self.text = 'fine'
        standards.run(['git', 'init', '-q'], self.folder)
        self.put('a.py', 'x = 1\n')

        def command(name: str) -> standards.Check:
            return standards.Check(
                name,
                'a standard',
                standards.re.compile(r'\.py$' if name != 'none' else r'\.none$'),
                lambda _, files: [[name, *files]],
                (lambda _, files: [[f'fix {name}', *files]]) if name != 'two' else None,
            )

        real = standards.run

        def run(command: list[str], at: Path) -> tuple[int, str]:
            if command[0] == 'git':
                return real(command, at)
            self.fixed.append(command[0])
            return int(command[0] in self.faults), 'a fault\nand why'

        self.instead(
            standards,
            CHECKS=tuple(map(command, ('one', 'two', 'none'))),
            run=run,
            get=lambda **_: None,
        )

    def go(self, *a: str) -> None:
        """Run it with these words."""
        with mock.patch.object(sys, 'argv', ['standards.py', *a]):
            standards.main()

    def test_a_fault_is_told(self) -> None:
        """A fault is told."""
        self.stops('1', self.go, 'check', str(self.folder))
        said = self.printed.getvalue()
        self.assertIn('ERROR one: a standard\n    a fault\n    and why\n', said)
        self.assertIn('ok    two', said)
        self.assertIn('ok    none', said, 'it has no file for that one')
        self.assertIn('ok    reasons', said)

    def test_only_some(self) -> None:
        """Only some."""
        self.go('check', str(self.folder), '--only', 'two')
        self.assertEqual(self.printed.getvalue(), 'ok    two: a standard\n')

    def test_an_exception_without_its_reason(self) -> None:
        """An exception without its reason."""
        self.put('a.py', 'x = 1  # no' + 'qa: E501\ny = 1  # no' + 'qa: E501 - a long address\n')
        self.stops('1', self.go, 'check', str(self.folder), '--only', 'reasons')
        self.assertIn('a.py:1: an exception without', self.printed.getvalue())
        self.assertNotIn('a.py:2', self.printed.getvalue())

    def test_an_exception_for_android_without_its_reason(self) -> None:
        """An exception for Android Lint says why too: in Kotlin after it, in XML right above."""
        at, tools = '@', 'tools'  # apart, or the check finds them in here
        for bad in (
            f'{at}SuppressLint("NewApi")\nclass A',
            f'{at}SuppressLint("NewApi", "SetTextI18n")\nclass A',
            f'{at}SuppressLint(\n  "NewApi",\n)\nclass A',
            f'{at}Suppress("DEPRECATION") val old = the.old(way)',
        ):
            self.put('A.kt', f'{bad}\n')
            self.assertIn('A.kt:1: an exception without', standards.unexplained(self.folder), bad)
        for good in (
            f'{at}SuppressLint("NewApi") // it closes where Android is too old',
            f'{at}SuppressLint(\n  "NewApi",\n) // it closes where Android is too old',
            'import android.annotation.SuppressLint',
        ):
            self.put('A.kt', f'{good}\nclass A\n')
            self.assertEqual(standards.unexplained(self.folder), '', good)
        its, why = (
            f'<uses-sdk\n  {tools}:ignore="OldTargetApi" />\n',
            '<!-- a newer one is wider -->',
        )
        self.put('a.xml', f'<manifest>\n{its}</manifest>\n')
        self.assertIn('a.xml:3: an exception without', standards.unexplained(self.folder))
        self.put('a.xml', f'<manifest>\n{why}\n<uses-feature />\n{its}</manifest>\n')
        self.assertIn('a.xml:5: an exception without', standards.unexplained(self.folder))
        self.put('a.xml', f'<manifest>\n<!-- sdk -->\n{its}</manifest>\n')
        self.assertIn('a.xml:4: an exception without', standards.unexplained(self.folder))
        self.put('a.xml', f'<manifest>\n{why}\n{its}</manifest>\n')
        self.assertEqual(standards.unexplained(self.folder), '')

    def test_the_rules_for_workflows(self) -> None:
        """A name by the scheme, few days for what's kept, and a review of others' actions."""
        commit = 'a' * 40
        remark = "# not GitHub's: by Reed, approved 2026.12.29"
        upload = '      - name: keep it\n        uses: actions/upload-artifact@v7\n        with:\n'
        good = (
            f"name: '{NAMED}' # said in full\njobs:\n  a:\n    steps:\n"
            '      - uses: actions/checkout@v7\n      - uses: ./.github/actions/latest\n'
            f'      - uses: reed/kite@{commit} {remark}\n'
            f"      - uses: 'reed/kite@{commit}' {remark}\n"
            f'{upload}          retention-days: 14 # as long as a run\n'
        )
        self.put(CALLED, good)
        self.assertEqual(standards.workflow_faults(self.folder), '')
        steps = '    steps:\n'
        for bad, why in (
            (good.replace(NAMED, 'Test the shared scripts'), 'has to be [Audience-'),
            (good.removeprefix(f"name: '{NAMED}' # said in full"), 'has to be [Audience-'),
            (good.replace('days: 14', 'days: 15'), f'{CALLED}:12: at most 14 days'),
            (good.replace('days: 14', 'days: ${{ inputs.days }}'), 'at most 14 days'),
            (f'{good}{upload}          path: a\n', 'for how many days'),
            (good.replace(steps, f'{steps}      - uses: reed/kite@v1 {remark}\n'), "isn't GitHub"),
            (
                good.replace(steps, f'{steps}      - uses: reed/kite@{commit}\n'),
                f'{CALLED}:5: reed/',
            ),
            (good.replace(', approved 2026.12.29\n', '\n', 1), "isn't GitHub"),
            (good.replace('by Reed', 'by ', 1), "isn't GitHub"),
        ):
            self.put(CALLED, bad)
            self.assertIn(why, standards.workflow_faults(self.folder), bad)
        self.stops('1', self.go, 'check', str(self.folder), '--only', 'workflows')
        self.put(CALLED, good)
        self.put('.github/actions/b/action.yml', 'runs:\n  steps:\n    - uses: reed/kite@v1\n')
        self.assertIn('actions/b/action.yml:3', standards.workflow_faults(self.folder))

    def test_what_a_workflow_is_called(self) -> None:
        """Its name has the four parts, in their values, and its file says the same."""
        for title, file in (
            (
                '[Audience-Agents][Branches-!Main !Release][When-Always][What-Baseline Tests]',
                'agents.not.main.not.release.always.baseline.tests.yml',
            ),
            (
                '[Audience-Mixed][Branches-All][When-JIT][What-All Tests]',
                'mixed.all.jit.all.tests.yml',
            ),
            (
                '[Audience-Humans][Branches-Feature Bug][When-Nightly][What-Measure 3 Things]',
                'humans.feature.bug.nightly.measure.3.things.yml',
            ),
            (
                '[Audience-T178][Branches-T178][When-JIT][What-Temp Container Timing]',
                't178.t178.jit.temp.container.timing.yml',
            ),
        ):
            self.assertEqual(standards.misnamed(file, title), '', title)
            self.assertIn(f'its file has to be {file}', standards.misnamed('a.yml', title))
        for wrong in (
            '',
            'Check each push',
            NAMED.replace('Agents', 'Robots'),
            NAMED.replace('Agents', 'T0'),
            NAMED.replace('Always', 'Release'),
            NAMED.replace('Always', 'Night'),
            NAMED.replace('Main', '-Main'),
            NAMED.replace('Main', 'main'),
            NAMED.replace('Main', 'All !Release'),
            NAMED.replace('Main', '!All'),
            NAMED.replace('Main', 'Main Main'),
            NAMED.replace('Main', ''),
            NAMED.replace('Script Tests', 'script tests'),
            NAMED.replace('Script Tests', ''),
            NAMED.replace('][', '] ['),
            NAMED.replace('[When-Always]', ''),
            f'{NAMED} ',
            # a ticket's own is only on its branch, and no other one is there
            NAMED.replace('Agents', 'T178'),
            NAMED.replace('Main', 'T178'),
            NAMED.replace('Agents', 'T178').replace('Main', 'T179'),
            NAMED.replace('Agents', 'T178').replace('Main', '!T178'),
        ):
            self.assertIn('has to be [Audience-', standards.misnamed('a.yml', wrong), wrong)

    def test_the_one_workflow_that_keeps_its_older_name(self) -> None:
        """Only that file with that name, and only while it is there."""
        flow = standards.PANE / '.github/workflows/tests.yml'
        says = flow.read_text(encoding='utf-8')
        self.assertIn("\nname: 'Test the study pane'\n", says, 'then the exception goes too')
        self.assertEqual(standards.misnamed('tests.yml', 'Test the study pane'), '')
        for file, title in (
            ('a.yml', 'Test the study pane'),
            ('tests.yml', 'Test the shared scripts'),
            ('tests.yml', NAMED),
        ):
            self.assertNotEqual(standards.misnamed(file, title), '', (file, title))

    def test_what_a_tool_can_correct_it_does(self) -> None:
        """What a tool can correct it does."""
        self.go('fix', str(self.folder))
        self.assertEqual(self.fixed, ['fix one'])
        self.go('get')

    def test_a_folder_that_is_no_repo(self) -> None:
        """A folder that is no repo."""
        self.instead(standards, run=lambda *_: (128, 'not a git repository'))
        self.stops('is not a repo', standards.top, self.folder)
        self.stops('is not a repo', standards.ours, self.folder, standards.re.compile('x'))

    def test_a_fault_that_no_tool_finds(self) -> None:
        """A fault that no tool finds."""
        self.assertIn('one found nothing', self.planted('one', well=True))
        self.assertEqual('', self.planted('one', well=False))
        self.assertIn('reasons found nothing', standards.planted('reasons', {'a.py': 'x = 1\n'}))
        self.instead(standards, run=lambda *_: (0, ''))
        self.assertIn('kotlin found nothing', standards.planted('kotlin', {'A.kt': ''}))

    def planted(self, name: str, well: bool) -> str:
        """Plant a fault, with a tool that finds it or doesn't."""
        with mock.patch.object(standards, 'look', lambda *_: (well, '')):
            return standards.planted(name, {'a.py': ''})

    def test_its_own_test_says_which_one_failed(self) -> None:
        """Its own test says which one failed."""
        its = SimpleNamespace(name='new')
        self.instead(standards, planted=lambda *_: '', CHECKS=(*standards.CHECKS, its))
        # not the real one: the tools aren't installed for this test
        self.instead(standards, planted_line=lambda: 'a line was not found')
        self.stops('1', standards.test)
        said = self.printed.getvalue()
        self.assertIn('no fault is planted for new', said)
        self.assertIn('a line was not found', said)


class Pushed(Case):
    """The files of a commit, before it's pushed, with real Git and a made-up tool."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.repo = self.folder / 'repo'
        self.seen: list[tuple[str, str]] = []
        self.kotlin: list[bool] = []
        real = standards.run

        def run(command: list[str], at: Path) -> tuple[int, str]:
            if command[0] == 'git':
                return real(command, at)
            for name in command[1:]:
                self.seen.append((f'{command[0]} {name}', (at / name).read_bytes().decode()))
            return int(any('fault' in (at / name).read_text() for name in command[1:])), 'a fault'

        def check(name: str, ending: str) -> standards.Check:
            return standards.Check(
                name, 'a standard', standards.re.compile(ending), lambda _, files: [[name, *files]]
            )

        its = (check('one', r'\.(py|ya?ml|json|html)$'), check('detekt', r'\.kt$'))
        got = self.kotlin.append
        self.instead(standards, run=run, CHECKS=its, AWAY=self.folder / 'away')
        self.instead(standards, get=lambda *, kotlin=True, **_: got(kotlin))
        self.put('repo/a.py', 'x = 1\n')
        self.git('init', '-q')
        self.commit()

    def git(self, *a: str) -> str:
        """Ask Git something of the made-up repo."""
        words = ['git', '-C', str(self.repo), '-c', 'core.autocrlf=false', *WHO, *a]
        return subprocess.run(words, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self) -> None:
        """Commit all there is."""
        self.git('add', '-Af', '.')
        self.git('commit', '-qm', 'a', '--allow-empty')

    def go(self, *more: str) -> str:
        """Check what's committed. Return how it ended."""
        self.seen.clear()
        words = ['standards.py', 'check', str(self.repo), '--pushed', 'HEAD', *more]
        with mock.patch.object(sys, 'argv', words), self.assertRaises(SystemExit) as why:
            standards.main()
        self.assertEqual([*(self.folder / 'away').iterdir()], [], 'nothing of it stays')
        return str(int(why.exception.code or 0))

    def test_only_what_is_committed_counts(self) -> None:
        """What isn't committed yet neither hides a fault nor makes one."""
        self.put('repo/a.py', 'a fault\n')
        self.put('repo/new.py', 'a fault\n')
        self.assertEqual(self.go(), '0')
        self.assertEqual(self.seen, [('one a.py', 'x = 1\n')])
        self.commit()
        self.put('repo/a.py', 'x = 1\n')
        self.assertEqual(self.go(), '1')
        self.assertIn('ERROR one', self.printed.getvalue())

    def test_line_ends_are_those_of_git(self) -> None:
        """A file's line ends are those Git has, not those of this computer's copy."""
        self.put('repo/.github/workflows/a.yml', 'on: push\n')
        self.commit()
        self.put('repo/.github/workflows/a.yml', 'on: push\r\n')
        self.go()
        self.assertIn(('one .github/workflows/a.yml', 'on: push\n'), self.seen)

    def test_kotlin_only_when_it_changes(self) -> None:
        """Kotlin's checks run only when a commit that GitHub doesn't have changes Kotlin."""
        self.put('repo/A.kt', 'class A\n')
        self.commit()
        self.go()
        self.assertIn('detekt A.kt', dict(self.seen))
        self.git('update-ref', 'refs/remotes/origin/fix/a', 'HEAD')
        self.put('repo/a.py', 'x = 2\n')
        self.commit()
        self.go()
        self.assertEqual([name for name, _ in self.seen], ['one a.py'])
        self.assertEqual(self.kotlin, [True, False])
        for name in ('apps/android/res/a.xml', 'tools/code.standards/settings/detekt.yml'):
            self.assertTrue(standards.KOTLIN.search(name), name)
        self.assertFalse(standards.KOTLIN.search('apps/android/page/a.ts'))

    def test_only_some(self) -> None:
        """Only some."""
        self.go('--only', 'reasons')
        self.assertEqual(self.seen, [])
        with (
            mock.patch('sys.stderr'),
            mock.patch.object(sys, 'argv', ['', 'get', '--pushed', 'a']),
        ):
            self.stops('2', standards.main)

    def test_a_commit_with_settings_of_its_own(self) -> None:
        """One with the checks themselves in it is checked by those, and not by the ones here."""
        self.put(
            'repo/tools/code.standards/standards.py',
            'import os, sys\nfrom pathlib import Path\n'
            "Path(os.environ['PANE_AWAY'], '../said').write_text(' '.join(sys.argv[1:]))\n"
            "sys.exit(3 if Path('node_modules/tool').exists() else 0)\n",
        )
        self.put('repo/package-lock.json', '{}')
        self.put('modules/node_modules/tool')
        self.instead(standards, MODULES=self.folder / 'modules/node_modules')
        self.commit()
        self.assertEqual(self.go(), '0', "it has other tools, so it doesn't get these")
        self.assertEqual(
            (self.folder / 'said').read_text(), 'check --only one detekt reasons workflows'
        )
        stamp = standards.stale(standards.MODULES, self.repo / 'package-lock.json')
        self.put(f'modules/node_modules/{standards.STAMP}', stamp)
        self.assertEqual(self.go(), '1', 'it has the same')
        self.assertTrue((self.folder / 'modules/node_modules/tool').exists(), 'and they stay')

    def test_shared_tools_stay_when_a_copy_gets_its_own(self) -> None:
        """Npm empties its folder first: never the one that a link leads to."""
        tool = self.put('shared/tool', 'x')
        at = self.folder / 'copy/node_modules'
        at.parent.mkdir()
        standards.link(at, tool.parent)
        self.instead(standards, MODULES=at)
        standards.own_modules()
        self.assertFalse(at.exists())
        self.assertTrue(tool.exists())
        standards.own_modules()  # and without one, nothing happens

        def npm(*_: object) -> tuple[int, str]:
            self.assertFalse(at.is_symlink() or at.is_junction(), 'npm got the shared one')
            at.mkdir()
            return 0, ''

        standards.link(at, tool.parent)
        self.put('package-lock.json', '{}')
        self.instead(standards, PANE=self.folder, getting=npm)
        self.instead(standards.shutil, which=lambda _: 'npm')
        standards.install_npm()
        self.assertTrue(tool.exists())

    def test_what_a_script_writes_into_a_course(self) -> None:
        """What a script writes into a course is left out, and what a person writes there isn't."""
        by_hand = [
            '.github/workflows/checks.yml',
            'agent/course/course.json',
            'agent/course/extract_chapter.py',
        ]
        by_a_script = [
            'agent/course/sources.json',
            'agent/course/slide.tests.json',
            'agent/lec/ch.03/wkshts/tide.102.ch.03.wksht.deps.json',
            'agent/lab/ex.27/wkshts/kite.101.ex.27.figures.json',
            'product/study.guides/lec/ch.03/tide.102.ch.03.study.guide.html',
        ]
        for name in (*by_hand, *by_a_script):
            self.put(f'repo/{name}', 'a fault\n')
        self.commit()
        self.assertEqual(self.go(), '1')
        wanted = sorted([*by_hand, 'a.py'])
        self.assertEqual([name for name, _ in self.seen], [f'one {name}' for name in wanted])


class Commands(Case):
    """How a tool is started."""

    def test_a_course_reaches_the_scripts_around_the_pane(self) -> None:
        """On GitHub the pane is in the folder with the shared scripts, and the course too."""
        self.put('.claude/scripts/home.py')
        self.instead(standards, PANE=self.folder / 'study.pane', ours=lambda *_: [])
        its = standards.places(self.folder / 'tide.102')
        self.assertIn(str(self.folder / '.claude/scripts'), its)

    def test_a_course_reaches_the_shared_scripts(self) -> None:
        """A course reaches the shared scripts."""
        self.instead(standards, ours=lambda *_: [self.folder / 'a.py'])
        self.assertIn(str(PANE / 'tools/common'), standards.places(self.folder))
        self.assertNotIn(str(PANE / 'tools/common'), standards.places(PANE))

    def test_types_of_another_repo_are_those_of_windows(self) -> None:
        """Types of another repo are those of Windows, whichever system checks them."""
        self.instead(standards, ours=lambda *_: [self.folder / 'a.py'])
        ty = next(its for its in standards.CHECKS if its.name == 'ty')
        for at, wanted in ((self.folder, True), (PANE, False)):
            [words] = ty.command(at, ['a.py'])
            self.assertEqual('--python-platform win32' in ' '.join(words), wanted, at)

    def test_detekt_knows_what_the_app_is_compiled_with(self) -> None:
        """Detekt knows what the app is compiled with."""
        its = SimpleNamespace(compiled=lambda: [Path('a.androidx.pdf.jar'), Path('classes')])
        self.instead(standards, builder=lambda: its)
        one, other = standards.detekt(
            PANE, ['apps/android/A.kt', 'tests/integration/syncing/device/B.kt']
        )
        self.assertIn('-Xfriend-paths=a.androidx.pdf.jar,classes', one)
        self.assertEqual(
            (one[-4], other[-4]), ('apps/android/A.kt', 'tests/integration/syncing/device/B.kt')
        )

    def test_detekt_reads_the_tests_with_their_own_stand_ins(self) -> None:
        """Detekt reads the tests with their own stand-ins, and nothing else with them."""
        self.instead(standards, builder=lambda: SimpleNamespace(compiled=list))
        stands = 'tests/helpers/android.stand.ins/android/A.kt'
        files = [
            'apps/android/B.kt',
            'tests/unit/android/C.kt',
            stands,
            'tests/integration/syncing/shared/D.kt',
            'tests/integration/android/study/pane/app/Its.kt',  # unit/android has a test of it
        ]
        its = [command[command.index('--input') + 1] for command in standards.detekt(PANE, files)]
        self.assertEqual([len(part.split(os.pathsep)) for part in its], [2, 3, 2])

    def test_a_check_that_had_to_guess_fails(self) -> None:
        """A check that had to guess what the code means fails, whatever it says at its end."""
        said = f'There were 2 {standards.GUESSED}.'
        self.instead(standards, top=lambda _: self.folder, ours=lambda *_: [self.folder / 'a.kt'])
        self.instead(standards, run=lambda *_: (0, said))
        check = next(its for its in standards.CHECKS if its.name == 'detekt')
        self.assertEqual(standards.look(check, self.folder), (False, said))


# ten ifs, so 20 branches: n of -1 goes past each of them, and n of 100 into each
TEN = 'def f(n):\n' + ''.join(f'    if n > {i}:\n        n += 1\n' for i in range(10))
SCRIPT = TEN + '    return n\n'
ONE_WAY_MORE = TEN + '    if n > 999:\n        n = 0\n    return n\n'  # 22 branches
# a workflow that's called as it should be, and its file
NAMED = '[Audience-Agents][Branches-Main][When-Always][What-Script Tests]'
CALLED = '.github/workflows/agents.main.always.script.tests.yml'
WHO = (
    *('-c', 'user.name=a', '-c', 'user.email=a@a.invalid'),
    *('-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=none'),
)


UNTESTED = '\n\ndef g():\n    return 1\n\n\ndef h():\n    return 1\n'


class Coverage(Case):
    """standards.py coverage, with real Git, coverage.py, and diff-cover on a made-up repo."""

    repo: Path

    @override
    def setUp(self) -> None:
        super().setUp()
        self.repo = self.folder / 'repo'
        self.repo.mkdir()
        self.enterContext(mock.patch.dict(os.environ, PANE_MEASURED=str(self.folder / 'ran')))
        self.git('init', '-q')

    def git(self, *a: str) -> None:
        """Ask Git something of the made-up repo."""
        subprocess.run(['git', '-C', str(self.repo), *WHO, *a], check=True, capture_output=True)

    def write(self, name: str, text: str) -> None:
        """Write a file of the made-up repo."""
        self.put(f'repo/{name}', text)

    def commit(self, days: int = 0, **files: str) -> None:
        """Commit these files: their names with _ for the dot. days: how long ago."""
        for name, text in files.items():
            self.write('.'.join(name.rsplit('_', 1)), text)
        when = f'{int(time.time()) - days * 86400} +0000'
        with mock.patch.dict(os.environ, GIT_COMMITTER_DATE=when):
            self.git('add', '-A')
            self.git('commit', '-qm', 'a')

    def measure(self, *numbers: int, also: str = '') -> None:
        """Measure from nothing a test that calls the script with these numbers.

        also: its other functions that are called, each by its letter.
        """
        shutil.rmtree(self.folder / 'ran', ignore_errors=True)
        more = ''.join(f'a.{name}()\n' for name in also)
        its = f'import a\nfrom a import f\n\nfor n in {numbers}:\n    f(n)\n{more}'
        self.write('a_tests.py', its)
        self.assertEqual(covered.run(['python', str(self.repo / 'a_tests.py')], self.repo), 0)

    def report(self, since: str = 'HEAD') -> str:
        """Give the report."""
        before = len(self.printed.getvalue())
        standards.coverage(self.repo, since)
        return self.printed.getvalue()[before:]

    def test_how_much_is_reached_of_each_folder(self) -> None:
        """Each folder's branches, however few they are, and nothing is an error."""
        self.commit(a_py=SCRIPT)
        self.measure(100)
        said = self.report()
        self.assertIn('- the top folder: 50.00% of 20 branches\n', said)
        self.assertIn('Every changed line is reached by a test.', said)
        self.assertNotIn('ERROR', said)

    def test_a_night_with_a_line_that_no_test_reaches(self) -> None:
        """It passes, and the report names the line. Committed or not."""
        self.commit(a_py=SCRIPT)
        self.write('a.py', SCRIPT + '\n\ndef g():\n    return 1\n')
        self.write('b.py', 'def h():\n    return 2\n')  # new, and nothing ran it
        self.measure(-1, 100)
        words = ['standards.py', 'coverage', str(self.repo), '--since', 'HEAD']
        self.instead(standards, get=lambda **_: None)
        with mock.patch.object(sys, 'argv', words):
            standards.main()  # it ends with no error
        self.assertIn('- a.py: 26\n- b.py: 1-2\n', self.printed.getvalue())
        self.git('add', 'a.py', 'b.py')
        self.git('commit', '-qm', 'more')
        self.assertIn('- a.py: 26\n- b.py: 1-2\n', self.report('HEAD~1'))
        self.assertNotIn('a.py: 26', self.report(), 'nothing is new since this commit')

    def test_what_changed_in_the_last_7_days(self) -> None:
        """Without a commit to count from: what changed in the last 7 days."""
        old = '\n\ndef g():\n    return 1\n'
        self.commit(30, a_py=SCRIPT + old)
        self.commit(1, a_py=SCRIPT + old + '\n\ndef h():\n    return 1\n')
        self.measure(-1, 100)
        said = self.report('')
        self.assertIn('Lines changed in the last 7 days that no test reaches', said)
        self.assertIn('- a.py: 30\n', said)
        self.assertNotIn('26', said.split('### ')[1], 'that one is 30 days old')

    def test_a_repo_younger_than_7_days(self) -> None:
        """Then since its first commit."""
        self.commit(a_py=SCRIPT)
        self.commit(a_py=SCRIPT + '\n\ndef g():\n    return 1\n')
        self.measure(-1, 100)
        self.assertIn('- a.py: 26\n', self.report(''))

    def test_numbers_of_older_code(self) -> None:
        """Numbers of older code say nothing about a line that changed since."""
        self.commit(a_py=SCRIPT)
        self.measure(-1, 100)
        self.write('a.py', SCRIPT.replace('n += 1', 'n += 2'))
        self.assertIn('a.py: the numbers are not of the code as it is now', self.report())

    def test_what_nothing_measures(self) -> None:
        """A language that nothing measures is not taken for reached."""
        self.commit(a_py=SCRIPT, b_js='export const b = 1;\n')
        self.measure(-1, 100)
        self.assertIn('- JavaScript: nothing was measured of it\n', self.report())

    def test_a_script_that_coverage_py_passes_over(self) -> None:
        """A new script that no number names, such as one with a dot in its name, is said."""
        self.commit(a_py=SCRIPT)
        self.write('c.d.py', 'x = 1\n')
        self.measure(-1, 100)
        self.assertIn('c.d.py: nothing was measured of it', self.report())

    def test_a_script_in_no_measured_folder(self) -> None:
        """A new script in a folder of the pane's that isn't measured is said."""
        self.put('tools/new.folder/a.py', 'x = 1\n')
        self.put('tests/new.py', 'x = 1\n')
        names = ['tools/new.folder/a.py', 'tests/new.py', 'tools/gone.py', 'readme.md']
        self.instead(standards, changed=lambda *_: names, diff_cover=lambda *_: {})
        self.instead(standards, top=lambda _: self.folder)
        self.instead(covered, PANE=self.folder)
        missed = standards.unreached(self.folder, 'HEAD', {})
        self.assertEqual(
            missed.said(),
            ['tools/new.folder/a.py: nothing measures it, so no test is seen to reach it'],
        )

    def test_a_tool_that_says_nothing(self) -> None:
        """Git or diff-cover failing stops it, with what was said."""
        self.stops('git log:', standards.git, self.repo, 'log')
        self.commit(a_py=SCRIPT)
        self.stops('diff-cover said nothing', standards.diff_cover, self.repo, 'nothing', '')

    def test_a_report_that_cannot_be_made(self) -> None:
        """It says so, and fails nothing."""
        self.commit(a_py=SCRIPT)
        self.assertIn(
            'No report could be made: No commit is called nothing', self.report('nothing')
        )

        def broken(*_: object) -> object:
            raise OSError('the disk is full')

        self.instead(covered, measured=broken)
        self.assertIn('No report could be made: the disk is full', self.report())

    def test_a_renamed_file_has_no_new_lines(self) -> None:
        """A file that's only renamed has no new line: nor one with lines only taken out."""
        self.commit(a_py=SCRIPT, c_py='x = 1\ny = 2\n', d_py='z = 1\n')
        self.git('mv', 'd.py', 'e.py')
        self.write('c.py', 'x = 1\n')
        self.write('f.py', 'new = 1\n')
        self.assertEqual(standards.changed(self.repo, 'HEAD'), ['f.py'])

    def test_line_numbers_in_few_words(self) -> None:
        """Line numbers in few words."""
        self.assertEqual(standards.spans([8, 3, 5, 6, 7, 10]), '3, 5-8, 10')

    def test_how_it_is_started(self) -> None:
        """How it is started: also without a commit to count from."""
        asked: list[tuple[Path, str]] = []
        self.instead(standards, get=lambda **_: None, coverage=lambda *a: asked.append(a))
        words = ['standards.py', 'coverage', str(self.repo)]
        for more in ([], ['--since', 'main']):
            with mock.patch.object(sys, 'argv', [*words, *more]):
                standards.main()
        self.assertEqual(asked, [(self.repo, ''), (self.repo, 'main')])

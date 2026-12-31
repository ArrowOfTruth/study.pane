"""Tests of tools/code.standards/standards.py: getting the tools, and what it says of theirs.

Whether each tool finds a fault is in its own test (standards.py test), which starts them all.
What coverage judges is tried with the real tools, at the end.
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
import urllib.request
import zipfile
from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import cast, override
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
        """A short name, few days for what's kept, and a review of others' actions."""
        commit = 'a' * 40
        remark = "# not GitHub's: by Reed, approved 2026.12.29"
        upload = '      - name: keep it\n        uses: actions/upload-artifact@v7\n        with:\n'
        good = (
            "name: 'Test the shared scripts' # said shortly\njobs:\n  a:\n    steps:\n"
            '      - uses: actions/checkout@v7\n      - uses: ./.github/actions/latest\n'
            f'      - uses: reed/kite@{commit} {remark}\n'
            f"      - uses: 'reed/kite@{commit}' {remark}\n"
            f'{upload}          retention-days: 14 # as long as a run\n'
        )
        self.put('.github/workflows/a.yml', good)
        self.assertEqual(standards.workflow_faults(self.folder), '')
        steps = '    steps:\n'
        for bad, why in (
            (good.replace('the shared', 'each one of the shared'), 'at most 6 words'),
            (good.removeprefix("name: 'Test the shared scripts' # said shortly"), 'at most 6'),
            (good.replace('days: 14', 'days: 15'), 'a.yml:12: at most 14 days'),
            (good.replace('days: 14', 'days: ${{ inputs.days }}'), 'at most 14 days'),
            (f'{good}{upload}          path: a\n', 'for how many days'),
            (good.replace(steps, f'{steps}      - uses: reed/kite@v1 {remark}\n'), "isn't GitHub"),
            (good.replace(steps, f'{steps}      - uses: reed/kite@{commit}\n'), 'a.yml:5: reed/'),
            (good.replace(', approved 2026.12.29\n', '\n', 1), "isn't GitHub"),
            (good.replace('by Reed', 'by ', 1), "isn't GitHub"),
        ):
            self.put('.github/workflows/a.yml', bad)
            self.assertIn(why, standards.workflow_faults(self.folder), bad)
        self.stops('1', self.go, 'check', str(self.folder), '--only', 'workflows')
        self.put('.github/workflows/a.yml', good)
        self.put('.github/actions/b/action.yml', 'runs:\n  steps:\n    - uses: reed/kite@v1\n')
        self.assertIn('actions/b/action.yml:3', standards.workflow_faults(self.folder))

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
        self.instead(standards, get=lambda *, kotlin=True: got(kotlin))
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
        ]
        its = [command[command.index('--input') + 1] for command in standards.detekt(PANE, files)]
        self.assertEqual([len(part.split(os.pathsep)) for part in its], [1, 2, 2])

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

    def commit(self, **files: str) -> None:
        """Commit these files: their names with _ for the dot."""
        for name, text in files.items():
            self.write('.'.join(name.rsplit('_', 1)), text)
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

    def judged(
        self, since: str = 'HEAD', *, release: bool = False, tonight: Path | None = None
    ) -> tuple[bool, str]:
        """Judge it. Give whether all is well, and what was said."""
        before = len(self.printed.getvalue())
        well = standards.coverage(self.repo, since, release=release, tonight=tonight)
        return well, self.printed.getvalue()[before:]

    def record(self) -> dict[str, float]:
        """Return what's kept as the last release's."""
        file = self.repo / standards.RECORD
        text = file.read_text(encoding='utf-8') if file.exists() else '{}'
        return cast('dict[str, float]', json.loads(text))

    def test_one_that_is_fine(self) -> None:
        """One that is fine: and a release keeps its numbers."""
        self.commit(a_py=SCRIPT)
        self.measure(-1, 100)
        well, said = self.judged()
        self.assertTrue(well, said)
        self.assertIn('ok    Python: 100.00% of 20 branches\n', said)
        self.assertIn('ok    every new and changed line since HEAD is reached by a test', said)
        self.assertIn('No release has kept its numbers yet', said)
        self.assertEqual(self.record(), {}, 'only a release writes it')
        self.assertTrue(self.judged(release=True)[0])
        self.assertEqual(self.record(), {'Python': 100.0})
        self.assertIn('(the last release had 100.00%)', self.judged()[1])

    def test_under_90(self) -> None:
        """Under 90: and no release keeps that."""
        self.commit(a_py=SCRIPT)
        self.measure(100)
        well, said = self.judged(release=True)
        self.assertFalse(well, said)
        self.assertIn(
            'ERROR Python: 50.00% of 20 branches, and 90% is the least: 8 more to reach', said
        )
        self.assertIn('Nothing was kept', said)
        self.assertEqual(self.record(), {})

    def test_lower_than_the_last_release(self) -> None:
        """Lower than the last release, though over 90."""
        self.commit(a_py=ONE_WAY_MORE)
        self.write(standards.RECORD, '{"Python": 100.0}\n')
        self.git('add', '-A')
        self.git('commit', '-qm', 'released')
        self.measure(-1, 100)
        well, said = self.judged()
        self.assertFalse(well, said)
        self.assertIn(
            'ERROR Python: 95.45% of 22 branches, and lower than the last release, '
            'which had 100.00%',
            said,
        )
        # and lowering what's kept doesn't get it through
        self.write(standards.RECORD, '{"Python": 90.0}\n')
        well, said = self.judged()
        self.assertFalse(well, said)
        self.assertIn('it had 100.0% for Python at HEAD, and now says 90.0%', said)

    def test_a_changed_line_that_no_test_reaches(self) -> None:
        """A changed line that no test reaches, committed or not."""
        self.commit(a_py=SCRIPT)
        self.write('a.py', SCRIPT + '\n\ndef g():\n    return 1\n')
        self.write('b.py', 'def h():\n    return 2\n')  # new, and nothing ran it
        self.measure(-1, 100)
        well, said = self.judged()
        self.assertFalse(well, said)
        self.assertIn('ok    Python: 100.00% of 20 branches\n', said)
        self.assertIn('    a.py: 26\n    b.py: 1-2\n', said)
        self.git('add', 'a.py', 'b.py')
        self.git('commit', '-qm', 'more')
        self.assertIn('    a.py: 26\n    b.py: 1-2\n', self.judged('HEAD~1')[1])
        self.assertTrue(self.judged('HEAD')[0], 'nothing is new since this commit')

    def test_numbers_of_older_code(self) -> None:
        """Numbers of older code say nothing about a line that changed since."""
        self.commit(a_py=SCRIPT)
        self.measure(-1, 100)
        self.write('a.py', SCRIPT.replace('n += 1', 'n += 2'))
        well, said = self.judged()
        self.assertFalse(well, said)
        self.assertIn('a.py: the numbers are not of the code as it is now', said)

    def test_what_nothing_measures(self) -> None:
        """A language that nothing measures is not taken for reached."""
        self.commit(a_py=SCRIPT, b_js='export const b = 1;\n')
        self.measure(-1, 100)
        well, said = self.judged()
        self.assertFalse(well, said)
        self.assertIn('ERROR JavaScript: nothing was measured of it', said)

    def test_a_script_that_coverage_py_passes_over(self) -> None:
        """A new script that no number names, such as one with a dot in its name, is said."""
        self.commit(a_py=SCRIPT)
        self.write('c.d.py', 'x = 1\n')
        self.measure(-1, 100)
        well, said = self.judged()
        self.assertFalse(well, said)
        self.assertIn('c.d.py: nothing was measured of it', said)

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

    def test_a_commit_that_is_not_there(self) -> None:
        """A commit that is not there."""
        self.commit(a_py=SCRIPT)
        self.stops('No commit is called nothing', standards.coverage, self.repo, 'nothing')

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

    # ---- the list of lines without a test, which counts for one release

    def listing(self) -> str:
        """Make a repo with two such lines, both listed. Return the commit the list counts for."""
        self.commit(a_py=SCRIPT)
        base = self.asked('rev-parse', 'HEAD')
        self.instead(standards, ONCE=base)
        self.write('a.py', SCRIPT + UNTESTED)
        self.measure(-1, 100)
        self.assertTrue(standards.write_list(self.repo, base))
        return base

    def asked(self, *a: str) -> str:
        """Ask Git something of the made-up repo. Return its answer."""
        return standards.git(self.repo, *a).strip()

    def its(self) -> dict[str, dict[str, dict[str, int]]]:
        """Return the files in the list."""
        text = (self.repo / standards.LISTED).read_text(encoding='utf-8')
        return cast('dict[str, dict[str, dict[str, int]]]', json.loads(text)['files'])

    def relist(self, base: str, **files: object) -> None:
        """Write a list by hand: the files' names with _ for the dot."""
        its = {name.replace('_', '.'): one for name, one in files.items()}
        self.write(standards.LISTED, json.dumps({'base': base, 'files': its}))

    def refused(self, says: str, since: str) -> None:
        """See that it's refused, and why."""
        well, said = self.judged(since)
        self.assertFalse(well, said)
        self.assertIn(says, said)

    def test_listed_lines_pass_for_one_release(self) -> None:
        """Lines in the list pass, wherever they stand, and no others."""
        base = self.listing()
        self.assertEqual(self.its(), {'a.py': {'lines': {'return 1': 2}}})
        well, said = self.judged(base)
        self.assertTrue(well, said)
        self.assertIn('2 new and changed lines that no test reaches are in', said)
        # an edit above them doesn't matter
        self.write('a.py', SCRIPT.replace('\n', '\n\n\n', 1) + UNTESTED)
        self.measure(-1, 100)
        self.assertTrue(self.judged(base)[0])
        # one more of the same, or another one
        for more in ('\n\ndef k():\n    return 1\n', '\n\ndef k():\n    return 3\n'):
            self.write('a.py', SCRIPT + UNTESTED + more)
            self.measure(-1, 100)
            self.refused('that no test is seen to reach:\n    a.py: ', base)

    def test_a_listed_line_that_is_reached_or_gone(self) -> None:
        """A listed line that a test reaches now, or that's gone, has to be taken out."""
        base = self.listing()
        self.write('a.py', SCRIPT + UNTESTED + '\n\ng()\n')
        self.measure(-1, 100)
        self.refused('a.py: return 1 (1 of 2)', base)
        self.write('a.py', SCRIPT)
        self.measure(-1, 100)
        self.refused('a.py: return 1 (2 of 2)', base)
        self.assertTrue(standards.write_list(self.repo, base))
        self.assertEqual(self.its(), {})
        self.assertTrue(self.judged(base)[0])

    def test_a_list_for_an_earlier_base(self) -> None:
        """Against any later base the list lets nothing through, and still may only shrink."""
        base = self.listing()
        self.git('add', '-A')
        self.git('commit', '-qm', 'released')
        self.assertTrue(self.judged('HEAD')[0], 'nothing changed since')
        self.write('a.py', SCRIPT + UNTESTED + '\n\ndef k():\n    return 1\n')
        self.measure(-1, 100)
        self.refused('that no test is seen to reach:\n    a.py: 34', 'HEAD')
        # nor does a list that names the later one
        self.relist(self.asked('rev-parse', 'HEAD'), a_py={'lines': {'return 1': 3}})
        self.refused(f'it only counts for {base}', 'HEAD')
        self.assertFalse(standards.write_list(self.repo, 'HEAD'), 'only for that one release')

    def test_a_list_that_grew(self) -> None:
        """A list with more in it than main's, once main has one."""
        base = self.listing()
        self.git('remote', 'add', 'origin', 'nowhere')
        self.refused("main isn't here to compare the list with", base)
        self.git('update-ref', 'refs/remotes/origin/main', base)
        self.assertTrue(self.judged(base)[0], 'main has none yet')
        self.git('add', '-A')
        self.git('commit', '-qm', 'listed')
        self.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
        self.assertTrue(self.judged(base)[0], 'as long as it was')
        self.write('a.py', SCRIPT + UNTESTED + '\n\ndef k():\n    return 1\n')
        self.measure(-1, 100)
        self.relist(base, a_py={'lines': {'return 1': 3}})
        self.refused("a.py: return 1 (3, and main's has 2)", base)
        # and writing it anew adds nothing either
        self.assertTrue(standards.write_list(self.repo, base))
        self.assertEqual(self.its(), {'a.py': {'lines': {'return 1': 2}}})
        self.refused('that no test is seen to reach:\n    a.py: ', base)

    def test_a_whole_file_in_the_list(self) -> None:
        """A file that nothing measures needs its reason in the list."""
        base = self.listing()
        self.write('c.d.py', 'x = 1\n')
        self.measure(-1, 100)
        self.refused('c.d.py: nothing was measured of it', base)
        self.assertTrue(standards.write_list(self.repo, base))
        self.refused('c.d.py: a whole file needs its reason', base)
        both = {'a_py': {'lines': {'return 1': 2}}}
        self.relist(base, **both, c_d_py={'whole': True, 'why': 'It only starts it'})
        well, said = self.judged(base)
        self.assertTrue(well, said)
        self.assertTrue(standards.write_list(self.repo, base))
        self.assertEqual(self.its()['c.d.py'], {'whole': True, 'why': 'It only starts it'})

    def test_a_list_does_not_help_the_90(self) -> None:
        """The list changes nothing about the 90%, nor about numbers of older code."""
        base = self.listing()
        self.measure(100)
        self.refused('ERROR Python: 50.00% of 20 branches', base)
        self.measure(-1, 100)
        self.write('a.py', SCRIPT.replace('n += 1', 'n += 2') + UNTESTED)
        self.refused('a.py: the numbers are not of the code as it is now', base)
        self.assertFalse(standards.write_list(self.repo, base), 'nor is a list made of those')
        self.assertIn('ERROR no list was written:', self.printed.getvalue())

    # ---- a listed line that's reached by chance: the last three nights that measured

    def released(self, *, real: bool = False) -> str:
        """Release what has two listed lines, g's and h's. Return that commit.

        real: each night measures. That takes seconds, so else it's only worked out what it'd miss.
        """
        self.nights: list[dict[str, object]] = []
        self.real, self.also = real, ''
        self.listing()
        if not real:
            its = covered.measured(self.repo)
            self.instead(covered, measured=lambda _: its, listed=lambda _: None)
            self.instead(standards, unreached=self.worked_out, too_few=lambda *_: [])
        self.git('add', '-A')
        self.git('commit', '-qm', 'released')
        return self.asked('rev-parse', 'HEAD')

    def worked_out(self, at: Path, since: str, _: object) -> standards.Missed:
        """Find each line that returns a number, in a new function that nothing calls."""
        had, name, lines = standards.git(at, 'show', f'{since}:a.py'), '', []
        text = (at / 'a.py').read_text(encoding='utf-8').splitlines()
        for number, line in enumerate(text, 1):
            if line.startswith('def '):
                name = line[4]
            elif line == '    return 1' and name not in self.also and f'def {name}(' not in had:
                lines.append(number)
        return standards.Missed([], {}, {'a.py': lines} if lines else {})

    def night(self, since: str, also: str = '') -> tuple[bool, str]:
        """Have a night measure and judge what's there, with these functions reached as well."""
        self.git('add', '-A')
        self.git('commit', '-qm', 'more', '--allow-empty')
        self.also = also
        if self.real:
            self.measure(-1, 100, also=also)
        self.earlier()
        tonight = self.folder / 'tonight.json'
        tonight.unlink(missing_ok=True)
        went = self.judged(since, tonight=tonight)
        its = json.loads(tonight.read_text(encoding='utf-8'))
        self.assertEqual(its['commit'], self.asked('rev-parse', 'HEAD'))
        self.nights.insert(0, {**its, 'url': f'night {len(self.nights) + 1}'})
        return went

    def earlier(self) -> None:
        """Put the earlier nights where judged.py puts them."""
        self.put(f'ran/{standards.NIGHTS}', json.dumps(self.nights))

    def fine(self, went: tuple[bool, str], *says: str) -> None:
        """See that nothing is wrong, and that this is said."""
        self.assertTrue(went[0], went[1])
        for one in says:
            self.assertIn(one, went[1])

    def wrong(self, went: tuple[bool, str], says: str) -> None:
        """See that it's an error, and why."""
        self.assertFalse(went[0], went[1])
        self.assertIn(says, went[1])

    def test_a_listed_line_reached_now_and_then(self) -> None:
        """Reached in one or two of the last three nights: it's named, and it's no error."""
        since = self.released()
        few = 'a.py: return 1 (1 of 2): now. Only 1 of the 3 nights it takes is known'
        self.fine(self.night(since, 'g'), 'reached by chance', few)
        self.assertNotIn('by chance', self.night(since)[1], 'both are missed, as listed')
        self.fine(self.night(since, 'g'), 'a.py: return 1 (1 of 2): now, and in night 1\n')
        self.fine(self.night(since, 'g'), 'a.py: return 1 (1 of 2): now, and in night 3\n')

    def test_a_listed_line_reached_three_nights_in_a_row(self) -> None:
        """Then it's covered, and an error until it's off the list."""
        since = self.released(real=True)
        self.fine(self.night(since, 'g'))
        self.fine(self.night(since, 'g'), 'Only 2 of the 3 nights')
        covered_now = 'a.py: return 1 (1 of 2) was reached in each of the last 3 nights'
        self.wrong(self.night(since, 'g'), covered_now)
        self.wrong(self.night(since, 'gh'), covered_now)
        self.earlier()
        self.assertTrue(standards.write_list(self.repo, standards.ONCE))
        self.assertEqual(self.its(), {'a.py': {'lines': {'return 1': 1}}}, "h's was by chance")
        self.fine(self.night(since, 'g'))

    def test_another_line_each_night(self) -> None:
        """Lines that say the same are told apart: none of them was reached each time."""
        since = self.released()
        for one in 'ghgh':
            self.fine(self.night(since, one), 'by chance')

    def test_a_line_that_is_not_listed_never_gets_through(self) -> None:
        """Not in the place of a listed one that's reached, nor for having been reached once."""
        since = self.released()
        self.fine(self.night(since, 'g'))
        self.write('a.py', SCRIPT + UNTESTED + '\n\ndef k():\n    return 1\n')
        new = 'that no test is seen to reach:\n    a.py: 34'
        self.wrong(self.night(since, 'g'), new)
        self.wrong(self.night(since, 'g'), new)
        self.fine(self.night(since, 'gk'))
        self.wrong(self.night(since, 'gh'), new)
        # nor by adding it to the list
        self.git('remote', 'add', 'origin', 'nowhere')
        self.git('update-ref', 'refs/remotes/origin/main', since)
        self.relist(standards.ONCE, a_py={'lines': {'return 1': 3}})
        for says in ('\n    a.py: 34\n', "a.py: return 1 (3, and main's has 2)"):
            self.wrong(self.night(since, 'g'), says)

    def test_the_nights_do_not_help_since_the_list_began(self) -> None:
        """Where the list lets lines through, one that's reached is an error at once, as ever."""
        since = self.released()
        self.fine(self.night(since, 'g'))
        self.write('a.py', SCRIPT + UNTESTED + '\n\ndef k():\n    return 1\n')
        self.wrong(self.night(standards.ONCE, 'gk'), 'a.py: return 1 (1 of 2) is reached now')

    def test_code_that_changed_between_the_nights(self) -> None:
        """A line is known again where it moved to. What can't be told isn't covered."""
        since = self.released()
        self.fine(self.night(since, 'g'))
        self.write('a.py', SCRIPT.replace('\n', '\n\n\n', 1) + UNTESTED)
        self.fine(self.night(since, 'g'))
        self.wrong(self.night(since, 'g'), 'each of the last 3 nights')

    def test_a_line_that_was_written_anew(self) -> None:
        """One of the same words in another place can be the one that was missed."""
        since = self.released()
        self.fine(self.night(since))
        others = ''.join(f'def {x}():\n    return 1\n\n\n' for x in 'km')
        self.write('a.py', SCRIPT.replace('def f', f'{others}def f', 1))
        for _ in range(2):
            self.fine(self.night(since, 'km'), 'a.py: return 1 (2 of 2): now')
        self.wrong(self.night(since, 'km'), '(2 of 2) was reached in each of the last 3 nights')

    def test_a_line_that_is_gone(self) -> None:
        """That's plain from the code itself, so it takes no other night."""
        since = self.released()
        self.write('a.py', SCRIPT + '\n\ndef g():\n    return 1\n')
        self.wrong(self.night(since), 'a.py: return 1 (1 of 2) is gone')

    def test_the_same_numbers_are_no_other_night(self) -> None:
        """Judging what an earlier night measured counts for nothing."""
        since = self.released()
        for _ in range(2):
            self.fine(self.night(since, 'g'))
        self.earlier()
        self.fine(self.judged(since), 'Only 2 of the 3 nights')

    def test_numbers_that_say_nothing_are_not_kept(self) -> None:
        """A night with numbers of other code, or of no code, would have reached every line."""
        since = self.released(real=True)
        tonight = self.folder / 'tonight.json'
        self.write('a.py', SCRIPT + UNTESTED + '\n\nx = 1\n')
        self.wrong(self.judged(since, tonight=tonight), 'not of the code as it is now')
        self.assertFalse(tonight.exists())
        shutil.rmtree(self.folder / 'ran')
        self.wrong(self.judged(since, tonight=tonight), 'nothing was measured of it')
        self.assertFalse(tonight.exists())

    def test_a_listed_file_that_is_measured_now(self) -> None:
        """A whole file counts as a line does."""
        since = self.released()
        lines = {'a_py': {'lines': {'return 1': 2}}}
        whole = {'whole': True, 'why': 'x'}
        self.relist(standards.ONCE, a_py={**lines['a_py'], **whole})
        self.fine(self.night(since), 'a.py: the whole file (1 of 1): now. Only 1')
        self.relist(standards.ONCE, **lines, b_py=whole)
        self.wrong(self.night(since), 'b.py: the whole file (1 of 1) is gone')

    def test_where_a_line_moved_to(self) -> None:
        """By Git's own words for what changed."""
        diff = '--- a/x\n+++ b/x\n@@ -2,0 +3,2 @@\n+a\n+b\n@@ -5,2 +7 @@\n-@@ -1 +9 @@\n-c\n+d\n'
        diff += '@@ -9 +9,0 @@\n-e\n'
        moved = {n: standards.moved(diff, n) for n in range(1, 11)}
        self.assertEqual(
            moved, {1: 1, 2: 2, 3: 5, 4: 6, 5: None, 6: None, 7: 8, 8: 9, 9: None, 10: 10}
        )
        self.assertEqual(standards.moved('', 7), 7)

    def test_how_it_is_started(self) -> None:
        """How it is started."""
        asked: list[tuple[Path, str, bool]] = []

        def judge(at: Path, since: str, *, release: bool, tonight: Path | None) -> bool:
            asked.append((at, since, release))
            self.assertIsNone(tonight)
            return not release

        self.instead(standards, get=lambda **_: None, coverage=judge)
        words = ['standards.py', 'coverage', str(self.repo), '--since', 'main']
        with mock.patch.object(sys, 'argv', words):
            standards.main()
        with mock.patch.object(sys, 'argv', [*words, '--released']):
            self.stops('1', standards.main)
        self.instead(standards, write_list=lambda _, since: since == 'main')
        with mock.patch.object(sys, 'argv', [*words, '--list']):
            self.stops('False', standards.main)  # nothing went wrong
        self.assertEqual(asked, [(self.repo, 'main', False), (self.repo, 'main', True)])
        with (
            mock.patch.object(sys, 'argv', words[:3]),
            mock.patch('sys.stderr', io.StringIO()) as said,
        ):
            self.stops('2', standards.main)
        self.assertIn('coverage needs --since', said.getvalue())

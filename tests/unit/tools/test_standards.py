"""Tests of tools/code.standards/standards.py: getting the tools, and what it says of theirs.

Whether each tool finds a fault is in its own test (standards.py test), which starts them all.
"""

import hashlib
import io
import json
import os
import sys
import tarfile
import threading
import urllib.request
import zipfile
from pathlib import Path
from types import SimpleNamespace
from typing import override
from unittest import mock

import standards
from standins import PANE, Case, Programs, Site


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
        self.instead(standards.time, sleep=self.waits.append)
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
        self.assertEqual(len(self.programs.ran), 3, "npm's, and Python's in two steps")
        asked = len(self.site.asked)
        standards.get()
        self.assertEqual((len(self.site.asked), len(self.programs.ran)), (asked, 3))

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
            standards.download('https://x/')
        self.assertEqual(self.waits, [5, 15, 45])

    def test_what_cannot_be_installed_stops_it(self) -> None:
        """What cannot be installed stops it."""
        self.programs.does = lambda _: 1
        self.stops('The tools from npm could not be installed', standards.get_npm)
        self.instead(standards.shutil, which=lambda _: None)
        self.stops('npm is missing', standards.get_npm)

    def test_two_at_once_install_what_comes_from_npm_once(self) -> None:
        """The second waits for the first, and then has nothing left to do."""
        both, at_work, most = threading.Barrier(2), [0], [0]

        def install(_: object) -> str:
            at_work[0] += 1
            most[0] = max(most[0], at_work[0])
            threading.Event().wait(0.3)  # so the other one is there too
            at_work[0] -= 1
            return 'fine'

        def get() -> None:
            both.wait()
            standards.get_npm()

        self.programs.does = install
        two = [threading.Thread(target=get) for _ in range(2)]
        for one in two:
            one.start()
        for one in two:
            one.join()
        self.assertEqual((most[0], len(self.programs.ran)), (1, 1))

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
            get=lambda: None,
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
        self.stops('1', standards.test)
        self.assertIn('no fault is planted for new', self.printed.getvalue())


class Commands(Case):
    """How a tool is started."""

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

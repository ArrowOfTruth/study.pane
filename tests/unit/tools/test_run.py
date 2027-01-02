"""What run.py starts for what is asked, and that local leaves out no test that can run here."""

import os
import re
import zipfile
from pathlib import Path
from unittest import mock

import kinds
import run
from standins import Case


class Run(Case):
    """Nothing is started: what would be is kept."""

    def started(self, *a: str) -> list[list[str]]:
        """Return what these words start, each by the name of its file and what it's given."""
        ran: list[list[str]] = []

        def start(them: list[list[str]]) -> list[str]:
            ran.extend([Path(x[1]).name, *x[2:]] for x in them)
            return []

        self.instead(run, start=start)
        self.assertEqual(run.main(list(a)), 0)
        return ran

    def test_what_one_program_runs_is_one_run(self) -> None:
        """What one program runs is one run."""
        its = self.started('functional', 'windows', 'notes', 'performance', 'windows', '--left')
        self.assertEqual(
            its, [['windows.ts', 'functional/windows/notes', 'performance/windows', '--left']]
        )
        its = self.started('functional', 'android', 'front', 'phone_front', '--times', '2')
        self.assertEqual(its, [['tablet.py', 'front', 'phone_front', '--times', '2']])

    def test_by_itself_every_unit_test(self) -> None:
        """By itself, every unit test."""
        its = self.started()
        self.assertEqual(its, [['windows.ts', 'unit/pane'], ['app.py'], ['github.py', 'own']])

    def test_syncing(self) -> None:
        """Syncing: numbers are only the random rounds."""
        names = ('backup', 'cloud', 'every.step', 'log', 'own', 'syncing')
        each = [f'integration/syncing/{name}' for name in names]
        its = self.started('integration', 'syncing')
        self.assertEqual(its, [['windows.ts', *each], ['sync.py', 'every', 'step'], ['sync.py']])
        its = self.started('integration', 'syncing', 'app.every.step')
        self.assertEqual(its, [['sync.py', 'every', 'step']])
        its = self.started('integration', 'syncing', '4000', '50')
        self.assertEqual(its, [['sync.py', '4000', '50']])

    def test_whether_the_app_installs_at_all(self) -> None:
        """Whether the app installs at all: before the slow ones, and with the app that's given."""
        self.enterContext(mock.patch.dict(os.environ))
        os.environ.pop('PANE_MEASURED', None)
        script = 'install_update_uninstall.py'
        its = self.started('smoke', 'android', '--apk', 'x.apk')
        self.assertEqual(its, [[script, '--apk', 'x.apk']])
        its = self.started('functional', 'android', 'front', 'smoke', 'android', '--tablets', '1')
        self.assertEqual(its, [[script], ['tablet.py', 'front', '--tablets', '1']])
        os.environ['PANE_MEASURED'] = 'x'
        self.stops('made for measuring', run.main, ['smoke', 'android'])

    def test_phone(self) -> None:
        """Every test at a phone's size."""
        ((_, *names),) = self.started('functional', 'android', 'phone')
        self.assertTrue(names and all(n.startswith('phone_') for n in names))

    def test_what_cannot_run(self) -> None:
        """What can't run says so, and a whole type goes on without it."""
        self.enterContext(mock.patch.dict(os.environ))
        for its in ('GITHUB_ACTIONS', 'PANE_MEASURED'):
            os.environ.pop(its, None)
        given = ['integration', 'android', 'inside_film', '--apk', str(self.folder / 'x.apk')]
        for name in ('assets/a', run.passed_tests.builder().MEASURES):
            self.stops('need the one with them in it', run.main, given)
            with zipfile.ZipFile(self.folder / 'x.apk', 'w') as z:
                z.writestr(name, 'x')
        self.assertEqual(self.started(*given), [['tablet.py', 'inside_film', *given[3:]]])
        self.stops('only for GitHub', run.main, ['smoke', 'windows', 'a', 'b'])
        self.stops('they run inside the app', run.main, ['integration', 'android'])
        self.stops('has no test nope', run.main, ['functional', 'windows', 'nope'])
        self.stops('has no part nope', run.main, ['unit', 'nope'])
        self.stops('Never here', run.main, ['local', 'clean', 'windows'])
        self.assertEqual(
            self.started('smoke'),
            [['install_update_uninstall.py'], ['package.py', 'try-packed']],
        )

    def test_local_names_every_test_that_can_run_here(self) -> None:
        """Local names every test but those for a clean Windows, and each once."""
        self.assertEqual(self.started('local', '--look'), [])
        named = [
            f'{folder} {name}'
            for folder, names in re.findall(r'(?m)^([\w.]+/\w+): (.+)$', self.printed.getvalue())
            for name in names.split(', ')
        ]
        every = [
            f'{folder} {name}'
            for folder in kinds.there()
            if folder != 'smoke/windows'
            for name in kinds.names(folder)
        ]
        self.assertEqual(sorted(named), sorted(every))

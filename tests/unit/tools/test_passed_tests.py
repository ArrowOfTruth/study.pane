"""Tests of tests/helpers/passed_tests.py: the record of which tests have passed, and on what."""

import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any, override
from unittest import mock

import passed_tests as tested
from standins import Case

NOW: dict[str, dict[str, Any]] = {
    'windows': {'app': 'w', 'tests': {'a': '1', 'b': '2'}},
    'tablet': {'app': 't', 'tests': {'c': '3'}},
    'inside': {'app': 't', 'tests': {'inside_d': '4'}},
}


class Record(Case):
    """The commands, on a record of its own."""

    @override
    def setUp(self) -> None:
        super().setUp()
        its = SimpleNamespace(contents=lambda _: 'x', fingerprint=lambda: 't')
        self.enterContext(mock.patch.object(tested, 'read', self.read))
        self.enterContext(mock.patch.object(tested, 'went', self.went))
        self.record: dict[str, Any] = {}
        self.took: list[object] = []
        self.same = True
        self.instead(
            tested,
            DEV=True,
            RESULTS=None,
            APK=self.folder / 'study.pane.apk',
            code=NOW.__getitem__,
            builder=lambda: its,
        )

    def read(self) -> dict[str, Any]:
        """Return this test's record."""
        return self.record

    def went(self, *a: object, apk: str | None) -> bool:
        """Take up how a test went, unless the code is another one by now."""
        self.took.append((*a, apk))
        return self.same

    def tell(self) -> str:
        """Tell how two window tests went, and return what's said."""
        said = json.dumps({'before': NOW['windows'], 'went': {'a': True, 'b': False}})
        with mock.patch.object(sys, 'stdin', io.StringIO(said)):
            tested.main(['went', 'windows'])
        return self.printed.getvalue()

    def test_a_readme_is_no_part_of_the_code(self) -> None:
        """A readme is no part of the code."""
        self.put('apps/windows/a.js')
        was = tested.pane(self.folder, ('apps/windows',))
        self.put('apps/windows/readme.md', 'what the folder is for')
        self.assertEqual(tested.pane(self.folder, ('apps/windows',)), was)

    def test_how_window_tests_went(self) -> None:
        """How window tests went."""
        self.assertIn('0 of 2 have passed', self.tell())
        self.assertEqual(len(self.took), 2)

    def test_the_code_changed_meanwhile(self) -> None:
        """The code changed meanwhile."""
        self.same = False
        self.assertIn('does not count for a release', self.tell())

    def test_on_github_it_goes_into_a_file(self) -> None:
        """On GitHub it goes into a file."""
        self.instead(tested, RESULTS=str(self.folder / 'results'), DEV=False)
        self.assertEqual(self.tell(), '\n')
        lines = [json.loads(x) for x in Path(self.folder, 'results').read_text().splitlines()]
        self.assertEqual([x['how'] for x in lines], [{'a': True}, {'b': False}])
        self.assertEqual(self.took, [])

    def test_a_copy_that_is_only_used_keeps_no_record(self) -> None:
        """A copy that is only used keeps no record."""
        self.instead(tested, DEV=False)
        self.assertEqual(self.tell(), '')
        self.stops('only recorded in a copy', tested.main, [])

    def test_what_is_left(self) -> None:
        """What is left."""
        tested.main(['before', 'windows'])
        self.assertEqual(json.loads(self.printed.getvalue())['left'], ['a', 'b'])
        self.record = {'tablet': {'app': 't', 'apk': 'x', 'passed': {'c': '3'}, 'again': ['c']}}
        tested.main([])
        self.assertIn('0 of 1 have passed on this app', self.printed.getvalue(), 'it has no app')
        self.assertIsNone(tested.kept())
        self.put('study.pane.apk')
        tested.main([])
        self.assertIn('1 of 1 have passed on this app', self.printed.getvalue())
        self.assertIn('FAILED ONCE', self.printed.getvalue())
        self.record['inside'] = {'app': 't', 'passed': {'inside_d': '4'}, 'again': []}
        tested.main([])
        said = self.printed.getvalue().rsplit('--apk <the app of', 1)[1]
        self.assertIn("1 of 1 have passed on the app's code as it is", said, 'in another build')

    def test_commands(self) -> None:
        """Commands."""
        self.stops('passed_tests.py', tested.main, ['what'])

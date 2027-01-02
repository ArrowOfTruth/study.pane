"""Tests of tests/helpers/kinds.py: what each test is and needs, by the folder it's in."""

from pathlib import Path

import kinds
from standins import Case


class Real(Case):
    """The tests there really are."""

    def test_every_type_and_every_need_has_a_test(self) -> None:
        """None is empty, but for what only a person can do."""
        there = kinds.there()
        self.assertEqual({f.split('/')[0] for f in there}, {*kinds.TYPES} - {kinds.NONE})
        self.assertEqual({x for its in there.values() for x in its.values()}, {*kinds.NEEDS})
        self.assertEqual([f for f, its in there.items() if not its], [])

    def test_what_a_test_needs(self) -> None:
        """Its folder says so, and never lets what installs the pane run on this computer."""
        for folder, name, need in (
            ('unit/pane', 'calendar', 'linux'),
            ('unit/pane', 'update', 'windows'),
            ('unit/android', 'Ink', 'linux'),
            ('integration/syncing', 'rounds', 'linux'),
            ('integration/android', 'inside_film', 'tablet'),
            ('functional/windows', 'hotkeys', 'windows'),
            ('functional/android', 'phone_front', 'tablet'),
        ):
            self.assertEqual(kinds.there()[folder][name], need, f'{folder} {name}')
        self.assertEqual(set(kinds.there()['smoke/windows'].values()), {'clean windows'})
        self.assertEqual(kinds.there()['smoke/packed'], {'pane.opens': 'windows'})

    def test_every_test_that_runs_a_whole_app(self) -> None:
        """tablet.py's list and the folders name the same ones, and each name is one test's."""
        import tablet  # noqa: PLC0415 - it brings in every test on a tablet, and only this needs it

        self.assertEqual(kinds.of('tablet'), sorted(t.__name__ for t in tablet.TESTS))
        self.assertIn('hotkeys', kinds.of('windows'))
        self.assertTrue(all(n.startswith('inside_') for n in kinds.of('inside')))

    def test_what_is_printed(self) -> None:
        """A table, or the tests of a type or a need."""
        kinds.main([])
        self.assertRegex(self.printed.getvalue(), r'(?m)^tablet +- +\d+ +\d+')
        kinds.main(['clean', 'windows'])
        self.assertIn('smoke/windows: install, update, uninstall', self.printed.getvalue())
        self.stops('No type, and nothing a test needs: kites', kinds.main, ['kites'])


class MadeUp(Case):
    """Lists of a made-up repo."""

    def test_a_tablets_list(self) -> None:
        """A test for a phone's size is another one, by its name."""
        self.instead(kinds, AT=self.folder, HERE=self.folder / 'helpers')
        text = '@phone\ndef fly():\n    1\n\n\ndef land():\n    1\n\n\ndef wind():\n    1\n'
        self.put('functional/android/kites.py', text)
        self.put('helpers/tablet.py', 'TESTS: list = [fly, land, *map(phone, [land])]\n')
        self.assertEqual(
            kinds.on_a_tablet(), {'functional/android': {'phone_fly', 'land', 'phone_land'}}
        )
        with self.assertRaises(LookupError):
            kinds.listed(Path(self.folder, 'helpers/tablet.py'), 'INSIDE')

    def test_two_with_one_name(self) -> None:
        """They're told apart by nothing, so that's refused."""
        for kind in ('functional', 'performance'):
            self.put(f'{kind}/windows/kites.ts')
        self.instead(kinds, AT=self.folder)
        with self.assertRaisesRegex(ValueError, 'the same name'):
            kinds.of('windows')

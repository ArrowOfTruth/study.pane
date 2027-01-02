"""Tests of tests/helpers/taken.py: the pictures of a tablet's screens that are kept."""

import itertools
import os
from pathlib import Path
from unittest import mock

import taken
from PIL import Image
from standins import Case

LISTS = (taken.SAME_DAY, taken.REAL_DAY, taken.NOT_KEPT)


class Taken(Case):
    """What's kept of a test that passed."""

    def kept(self, test: str, *, asked: bool = True) -> list[str]:
        """Return what's kept when this test takes a new picture."""
        old, new, failed = (self.put(f'{n}.png') for n in ('old', 'new', 'x.failed'))
        words = self.put('log.txt')
        now = {old: 1, new: 3, failed: 3, words: 3}
        to = self.folder / 'kept'
        with mock.patch.dict(os.environ, {taken.WHERE: str(to) if asked else ''}):
            taken.keep_screens(test, now, {old: 1, new: 2})
        return sorted(f.relative_to(to).as_posix() for f in to.rglob('*.png'))

    def test_only_its_own_new_pictures(self) -> None:
        """Only what the test itself took, and only when asked."""
        self.assertEqual(self.kept('front', asked=False), [])
        self.assertEqual(self.kept('front'), ['tablet/front/new.png'])

    def test_what_varies_is_painted_over(self) -> None:
        """Where a picture says the time it's one color. A browser isn't kept."""
        was, browser = self.folder / 'compare.png', self.folder / 'onedrive.browser.png'
        for f in (was, browser):
            Image.new('RGB', (1920, 1200), 'white').save(f)
        to = self.folder / 'kept'
        with mock.patch.dict(os.environ, {taken.WHERE: str(to)}):
            taken.keep_screens('syncs', {was: 1, browser: 1}, {})
        self.assertEqual([f.name for f in to.rglob('*.png')], ['compare.png'])
        with Image.open(to / 'tablet/syncs/compare.png') as i:
            [place] = taken.VARIES['compare']
            self.assertEqual(i.crop(place).getcolors(), [(225 * 42, (128, 128, 128))])
            self.assertEqual(i.getpixel((place[2], place[3])), (255, 255, 255))

    def test_what_varies_is_found_by_its_words(self) -> None:
        """Whether a wksht is saved is as wide as the longest of its words. Others are as wide."""
        its = (
            '<n text="Saved 6:01 AM" a="" bounds="[20,10][99,40]" /><n text="Free on this device: '
            '5.2 GB" bounds="[1,2][3,4]" /><n text="Vids: 1 KB" bounds="[5,6][7,8]" />'
            '<n text="" content-desc="Place in the vid, 15% watched" a="" bounds="[9,1][9,2]" />'
        )
        want = [(20, 10, 20 + 30 * taken.SAVED, 40), (1, 2, 3, 4), (9, 1, 9, 2)]
        self.assertEqual(taken.places(its), want)
        self.assertEqual(taken.places(its.replace('Saved 6:01 AM', 'Saving')), want)

    def test_what_was_found_is_painted_over(self) -> None:
        """A place that the screen itself named."""
        f, to = self.folder / 'folder.png', self.folder / 'kept'
        Image.new('RGB', (9, 9), 'white').save(f)
        with (
            mock.patch.dict(os.environ, {taken.WHERE: str(to)}),
            mock.patch.dict(taken.found, {f: [(1, 1, 3, 3)]}),
        ):
            taken.keep_screens('folder', {f: 1}, {})
        with Image.open(to / 'tablet/folder/folder.png') as i:
            self.assertEqual(i.getpixel((1, 1)), (128, 128, 128))
            self.assertEqual(i.getpixel((3, 3)), (255, 255, 255))

    def test_what_shows_the_real_day_is_not_kept(self) -> None:
        """What shows the real day isn't kept, also on a phone."""
        for test in ('midnight', 'phone_notes'):
            self.assertEqual(self.kept(test), [])

    def test_a_test_with_pictures_is_in_a_list(self) -> None:
        """One that takes pictures and is in no list stops, and says where it has to be."""
        f = Path('new.png')
        taken.listed('new_one', {f: 1}, {f: 1})
        taken.listed('phone_front', {f: 1}, {})
        with self.assertRaisesRegex(AssertionError, r'new_one takes pictures \(new\).*taken\.py'):
            taken.listed('new_one', {f: 1}, {})

    def test_each_is_in_one_list(self) -> None:
        """No test is in two of them."""
        every = [x for its in LISTS for x in its]
        self.assertEqual(len(every), len(set(every)))

    def test_which_begin_on_the_same_day(self) -> None:
        """The same morning is for these only: what's about time has the real day."""
        self.assertTrue(taken.same_day('front') and taken.same_day('phone_studies'))
        self.assertFalse(taken.same_day('midnight') or taken.same_day('syncs'))


class Still(Case):
    """A picture is kept once its screen stands still."""

    def screen(self, *box: int, color: str = 'black') -> Image.Image:
        """Return a screen with two lines at its end, and one box on it."""
        i = Image.new('RGB', (200, 100), 'white')
        i.paste('red', (0, 96, 90, 97))
        i.paste('blue', (0, 98, 90, 99))
        if box:
            i.paste(color, (box[0], box[1], box[2], box[3]))
        return i

    def kept(self, *screens: Image.Image) -> Image.Image:
        """Return what's kept when the screen looks like these, one after the other."""
        rest = iter(screens[1:])
        with mock.patch.object(taken.time, 'sleep'):
            return taken.steady(screens[0], lambda: next(rest, screens[-1]))

    def test_it_waits_until_nothing_moves(self) -> None:
        """A screen that is still coming isn't the one that's kept."""
        half, whole = self.screen(0, 0, 90, 90), self.screen(0, 0, 150, 90)
        self.assertEqual(self.kept(self.screen(), half, whole).tobytes(), whole.tobytes())

    def test_a_bar_at_the_edge_is_waited_for(self) -> None:
        """The bar for scrolling, which goes away by itself, is small and isn't a caret."""
        bar = self.screen(198, 10, 200, 30)
        self.assertEqual(self.kept(bar, bar, self.screen()).tobytes(), self.screen().tobytes())

    def test_an_empty_ground_is_waited_for(self) -> None:
        """An app that has just started stands still too, with nothing drawn."""
        ground, whole = Image.new('RGB', (200, 100), 'white'), self.screen(0, 0, 90, 90)
        self.assertEqual(self.kept(*[ground] * 6, whole).tobytes(), whole.tobytes())

    def test_a_letter_with_a_caret_is_waited_for(self) -> None:
        """What was typed last moves the caret, so the picture before has one in another place."""
        before, after = self.screen(50, 10, 52, 40), self.screen(50, 30, 64, 40)
        after.paste('black', (66, 10, 68, 40))
        self.assertEqual(self.kept(before, after).tobytes(), after.tobytes())

    def test_a_slow_picture_sees_the_caret_too(self) -> None:
        """Half a second apart, or 1.5 or 2.5: never a whole one, when it's always gone."""
        for takes in (0.1, 0.5, 0.7, 1.2, 1.9):
            now, at = [0.0], []

            def rest(seconds: float, now: list[float] = now) -> None:
                self.assertGreaterEqual(seconds, 0)
                now[0] += seconds

            def take(
                now: list[float] = now, at: list[float] = at, takes: float = takes
            ) -> Image.Image:
                at.append(now[0])
                now[0] += takes
                return self.screen()

            with (
                mock.patch.object(taken.time, 'sleep', rest),
                mock.patch.object(taken.time, 'monotonic', lambda now=now: now[0]),
            ):
                taken.steady(self.screen(), take)
            for a, b in itertools.pairwise(at):
                self.assertAlmostEqual((b - a) % 1, 0.5)

    def test_a_caret_is_always_there(self) -> None:
        """Whether it was there or not at the first moment, the picture is the same."""
        on, off = self.screen(50, 10, 52, 40), self.screen()
        for its in ((on, off, on), (off, on, off), (off, off, on)):
            self.assertEqual(self.kept(*its).tobytes(), on.tobytes())

    def test_what_never_stands_still_ends(self) -> None:
        """A vid that plays gives the last picture, and the test goes on."""
        end = taken.TRIES
        moves = [self.screen(0, 0, 40 + 5 * n, 90) for n in range(end + 5)]
        self.assertEqual(self.kept(*moves).tobytes(), moves[end].tobytes())

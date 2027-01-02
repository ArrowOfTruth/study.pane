"""Tests of tests/helpers/kit.py: reading the virtual tablet's screen, without a tablet."""

from types import SimpleNamespace
from typing import Any, override

import device
import kit
from standins import Case

NODE = '<node text="" content-desc="{}" bounds="[24,94][96,166]" />'
GONE = '[0,0][0,0]'


class Kit(Case):
    """A made-up screen, with a page on it, and a clock that's as quick as the test."""

    reads: list[str]  # what Android reads out
    shows: list[str]  # what the page itself shows
    hides: list[str]  # what the page shows, and leaves out for a screen reader
    stuck: bool  # Android keeps what it read first
    anew: int  # how often Chrome was made to tell the page anew
    now: float
    taps: list[tuple[int, int]]

    @override
    def setUp(self) -> None:
        super().setUp()
        self.reads, self.shows, self.hides, self.taps = [], [], [], []
        self.stuck, self.anew, self.now = True, 0, 0
        clock = SimpleNamespace(time=lambda: self.now, sleep=self.sleep)
        self.instead(device, time=clock)
        self.instead(
            kit,
            time=clock,
            look_now=self.look,
            ask_page=self.page,
            settle=self.sleep,
            tap_at=lambda x, y: self.taps.append((x, y)),
        )

    def sleep(self, seconds: float) -> None:
        """Go on at once, as if it had waited."""
        self.now += seconds

    def look(self) -> str:
        """Give what Android reads out."""
        if not self.stuck:
            self.reads = [x for x in self.shows if x not in self.hides]
        return '<hierarchy>' + ''.join(NODE.format(x) for x in self.reads)

    def page(self, question: list[Any]) -> list[dict[str, Any]]:
        """Answer as the page does, and tell it anew when that's what's asked."""
        asks = question[1]['expression']
        if 'aria-hidden' in asks:
            self.anew, self.stuck = self.anew + 1, False
            return [{'answers': [{'result': {'value': True}}]}]
        has = any(f'"{x}"' in asks for x in self.shows)
        return [{'answers': [{'result': {'value': has}}]}]

    def test_a_page_that_is_read_out_is_left_alone(self) -> None:
        """What Android reads out by itself is tapped, and nothing is told anew."""
        self.shows, self.stuck = ['Play'], False
        kit.tap('Play')
        self.assertEqual((self.taps, self.anew), ([(60, 130)], 0))

    def test_a_page_read_out_in_part_is_told_anew(self) -> None:
        """What only Android leaves out is found once Chrome tells it anew, and that's said."""
        self.shows = ['Play']
        kit.tap('Play')
        self.assertEqual((self.taps, self.anew), ([(60, 130)], 1))
        self.assertIn('only part of the page, without "Play"', self.printed.getvalue())

    def test_a_button_without_a_place_on_the_screen_fails(self) -> None:
        """Android names one that's off the screen too, with no size: it can't be pressed."""
        self.instead(kit, look_now=lambda: NODE.format('Play').replace('[24,94][96,166]', GONE))
        with self.assertRaisesRegex(AssertionError, 'never happened: "Play" on the screen'):
            kit.tap('Play')
        self.assertEqual(self.taps, [])

    def test_what_the_page_does_not_have_fails(self) -> None:
        """A button that isn't there is never helped along."""
        self.shows = ['Pause']
        with self.assertRaisesRegex(AssertionError, 'never happened: "Play" on the screen$'):
            kit.tap('Play')
        self.assertEqual((self.taps, self.anew), ([], 0))

    def test_what_the_page_keeps_from_a_screen_reader_fails(self) -> None:
        """A button that shows, and that no screen reader is told of, is a fault of the page."""
        self.shows, self.hides = ['Play'], ['Play']
        with self.assertRaisesRegex(AssertionError, 'though the page itself has it'):
            kit.tap('Play')
        self.assertEqual(self.taps, [])

    def test_a_page_that_never_answers_is_not_there(self) -> None:
        """An app without a page is only waited for."""

        def none(*_: object) -> list[dict[str, Any]]:
            raise RuntimeError('no page')

        self.instead(kit, ask_page=none)
        with self.assertRaisesRegex(AssertionError, 'never happened: "Play" on the screen$'):
            kit.says('Play')
        self.assertGreaterEqual(self.now, 30 * device.SLOW)

    def test_the_last_of_a_name_that_is_out_of_sight_is_not_tapped(self) -> None:
        """It fails then: the one before it is another box's, under this one."""
        done = '<node text="Done" bounds="{}" />'
        two = done.format('[10,10][30,30]') + done.format(GONE)
        self.instead(kit, look_now=lambda: two)
        with self.assertRaisesRegex(AssertionError, 'never happened: "Done" on the screen'):
            kit.tap_last('Done')
        self.assertEqual(self.taps, [])

    def typed_in(self, *places: str) -> list[int]:
        """Type in Hex, with the keyboard at 720. Each look finds the next place, then the last."""
        left = list(places)

        def look() -> str:
            now = left.pop(0) if len(left) > 1 else left[0]
            return NODE.format('Hex').replace('[24,94][96,166]', now)

        self.instead(
            kit,
            look_now=look,
            sh=lambda asks: (
                'touchable region=SkRegion((0,720,1920,1200))'
                if 'window' in asks
                else 'mInputShown=true'
            ),
        )
        return kit.type_in('Hex')

    def test_a_box_to_type_in_is_waited_for_until_it_is_at_rest(self) -> None:
        """It goes up for the keyboard, and then again: only the last place counts."""
        self.assertEqual(
            self.typed_in(*['[789,817][928,858]'] * 3, '[789,580][928,621]', '[789,442][928,483]'),
            [789, 442, 928, 483],
        )

    def test_a_box_to_type_in_that_stays_under_the_keyboard_fails(self) -> None:
        """What's typed there couldn't be seen."""
        with self.assertRaisesRegex(AssertionError, '"Hex" at rest above the keyboard'):
            self.typed_in('[789,817][928,858]')

    def test_a_box_to_type_in_that_is_out_of_sight_fails(self) -> None:
        """Android gives it a place without a size."""
        with self.assertRaisesRegex(AssertionError, '"Hex" at rest above the keyboard'):
            self.typed_in(*['[789,817][928,858]'] * 2, GONE)


class Options(Case):
    """A made-up WebView that says which options it runs with."""

    def run_with(self, *says: str | None) -> None:
        """Have it asked as often as this. None: no WebView runs at that moment."""
        answers = iter(says)

        def ask(*_: object, **__: object) -> list[dict[str, Any]]:
            its = next(answers)
            if its is None:
                raise RuntimeError
            return [{'answers': [{'commandLine': its}]}]

        self.instead(kit, ask_page=ask, checked=[])
        for _ in says:
            kit.whole_tiles()

    def test_it_is_asked_until_it_answers_and_that_is_said_once(self) -> None:
        """A wksht by itself has no page, and the next picture has one."""
        its = f'webview {kit.WHOLE_TILES} --enable-viewport'
        self.run_with(None, its, 'never asked')
        self.assertEqual(
            self.printed.getvalue(), f'  WebView says it runs with {kit.WHOLE_TILES}\n'
        )

    def test_without_the_option_no_picture_is_kept(self) -> None:
        """Then a strip of an old page could be in it."""
        with self.assertRaisesRegex(AssertionError, 'WebView has only these options: webview --x'):
            self.run_with('webview --x')

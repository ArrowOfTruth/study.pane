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

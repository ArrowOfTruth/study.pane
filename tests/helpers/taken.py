"""Keep the pictures of its screens that a test on a tablet took, and have them the same each time.

tools/release/screens.py compares them with the last release's, so they may differ only where a
screen changed. Only a test that passed has any, and only when PANE_SCREENS says where. taken.ts
and steady.ts do the same for the windows.
"""

import os
import shutil
import time
from collections.abc import Callable
from pathlib import Path

from PIL import Image, ImageChops

WHERE = 'PANE_SCREENS'
# A screen stands still when three pictures, this many seconds apart, are the same
BETWEEN = 0.5
TRIES = 10
CARET = 600  # dots: as large as a caret gets on a phone
# A morning with classes, and none yet: MMDDhhmmYYYY, as Android's date takes it
MORNING = '020206002027'
# Android's own bar at the top stays empty: the time, the battery, the network, and its notices are
# no part of a screen of ours, and differ each time
BAR = 'cmd statusbar send-disable-flag clock system-icons notification-icons'
# These begin on that morning each time, since a screen that they take a picture of shows the day,
# and they aren't about time. Every other test goes by the real clock: a fault that shows only on
# some days would stay hidden otherwise
SAME_DAY = frozenset(
    [
        'around',
        'bar_taps',
        'bars',
        'book',
        'button',
        'captions',
        'cards_damaged_drawn',
        'choice_drawn',
        'choice_late',
        'colors',
        'compare_late',
        'damaged_pages_drawn',
        'drops',
        'edge',
        'exam_drawn',
        'fits',
        'follows',
        'follows_book',
        'front',
        'guides',
        'hurried',
        'lasso',
        'map_drawn',
        'marked',
        'pages',
        'pencil',
        'phone_book',
        'phone_large',
        'phone_notices',
        'phone_pen',
        'phone_reads',
        'phone_vid',
        'phone_wksht',
        'pinches',
        'plays',
        'popped',
        'presses',
        'reads',
        'recolors',
        'room',
        'sections',
        'semester',
        'shading',
        'starts',
        'stays',
        'stays_late',
        'studies',
        'swatches',
        'theme',
        'vid',
        'wakes',
    ]
)
# These are about syncing and what's newer, and what they take a picture of shows no day
REAL_DAY = frozenset(
    [
        'downloads',
        'folder',
        'lives',
        'mobile',
        'onedrive',
        'replaces',
        'returns',
        'syncs',
        'troubles',
        'unsaved',
        'updates',
    ]
)
# These are about time, or what's newer, and their pictures show the real day. So they're never the
# same, and aren't kept: semester has the same screens
NOT_KEPT = frozenset(
    [
        'beside',
        'midnight',
        'notes',
        'notes_unsaved',
        'waits_beside_newer',
        'waits_note',
        'waits_once',
        'waits_rest',
    ]
)

# Where a picture says something else each time, as left, top, right, and bottom: that's painted
# over in what's kept. Without a place, none of it is a screen of ours, and it isn't kept
VARIES: dict[str, tuple[tuple[int, int, int, int], ...]] = {
    'compare': ((155, 88, 380, 130),),  # when it changed on this device
    'downloads': ((595, 940, 680, 990),),  # how much room the device has
    'onedrive.browser': (),  # the browser, where you sign in
    'phone.update.text.normal': ((695, 125, 925, 185), (85, 185, 225, 240)),  # the version
    'phone.update.text.twice.as.large': ((490, 245, 925, 345), (85, 355, 345, 455)),
    'replaces': ((1070, 88, 1300, 130),),  # when it was replaced
}


def differ(a: Image.Image, b: Image.Image) -> bool:
    """Say whether a screen is still moving between two pictures of it.

    A caret that blinks is no move. A bar for scrolling that goes away at the right edge is.
    """
    far = ImageChops.difference(a, b).convert('L').point([255 * (n > 0) for n in range(256)])
    box = far.getbbox()
    return bool(box) and (far.histogram()[255] > CARET or box[2] >= a.width - 1)


def blank(i: Image.Image) -> bool:
    """Say whether there's only a ground: an app that has just started, before it's drawn."""
    return i.crop((0, i.height // 10, *i.size)).getcolors(2) is not None


def steady(first: Image.Image, take: Callable[[], Image.Image]) -> Image.Image:
    """Return a picture of the screen once it stands still, or the last one if it never does.

    The darker of three in a row, since one of them has the caret.
    """
    last: list[Image.Image] = [first]
    for _ in range(TRIES):
        time.sleep(BETWEEN)
        last = [*last[-2:], take()]
        if blank(last[-1]):
            continue
        if len(last) == 3 and not any(differ(last[0], x) for x in last[1:]):
            return ImageChops.darker(ImageChops.darker(last[0], last[1]), last[2])
    return last[-1]


def same_day(test: str) -> bool:
    """Say whether this test begins on that morning. On a phone it's called phone_<test> too."""
    return bool({test, test.removeprefix('phone_')} & SAME_DAY)


def _taken(now: dict[Path, int], before: dict[Path, int]) -> list[Path]:
    """Return the pictures that are new: each file's time once the test ended, and as it began."""
    return [
        f
        for f, when in now.items()
        if f.suffix == '.png' and before.get(f) != when and 'failed' not in f.name
    ]


def listed(test: str, now: dict[Path, int], before: dict[Path, int]) -> None:
    """Stop when a test takes pictures and isn't in one of the three lists here."""
    its = {test, test.removeprefix('phone_')} & (SAME_DAY | REAL_DAY | NOT_KEPT)
    if not its and (new := _taken(now, before)):
        raise AssertionError(
            f'{test} takes pictures ({", ".join(f.stem for f in new)}), so it has to be in '
            'SAME_DAY, REAL_DAY, or NOT_KEPT in tests/helpers/taken.py'
        )


def keep_screens(test: str, now: dict[Path, int], before: dict[Path, int]) -> None:
    """Copy its pictures to <PANE_SCREENS>/tablet/<test>/. All tests on a tablet share a folder."""
    to = os.environ.get(WHERE, '')
    if not to or {test, test.removeprefix('phone_')} & NOT_KEPT:
        return
    at = Path(to) / 'tablet' / test
    for f in _taken(now, before):
        places = VARIES.get(f.stem)
        if places == ():
            continue
        at.mkdir(parents=True, exist_ok=True)
        if places is None:
            shutil.copyfile(f, at / f.name)
            continue
        with Image.open(f) as i:
            for place in places:
                i.paste('gray', place)
            i.save(at / f.name)

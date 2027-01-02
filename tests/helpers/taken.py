"""Keep the pictures of its screens that a test on a tablet took, and have them the same each time.

tools/release/screens.py compares them with the last release's, so they may differ only where a
screen changed. Only a test that passed has any, and only when PANE_SCREENS says where. taken.ts
and steady.ts do the same for the windows.
"""

import math
import os
import re
import shutil
import time
from collections.abc import Callable
from pathlib import Path

from PIL import Image, ImageChops

WHERE = 'PANE_SCREENS'
# A screen stands still when three pictures are the same. A caret is there this many seconds, and
# then gone as long. So they're this far apart, or 3 or 5 times as far when one takes longer
BETWEEN = 0.5
TRIES = 10
# What a caret can't be: this many dots wide, which a letter with one beside it is, or this many
WIDE = 12
CARET = 600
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
        'two_places_at_once',
        'two_places_beside',
        'two_places_cursor',
        'two_places_takes_out',
        'two_places_turns',
        'two_places_written',
        'waits_beside_newer',
        'waits_note',
        'waits_once',
        'waits_rest',
    ]
)

# Where a picture says something else each time, as left, top, right, and bottom: that's painted
# over in what's kept. Without a place it isn't kept at all. What a pen writes differs a little: it
# goes by how soon each of its places comes
VARIES: dict[str, tuple[tuple[int, int, int, int], ...]] = {
    'all_drawn': (),  # the pencil's grain, by the pressure of each moment. presses has the screen
    'compare': ((155, 88, 380, 130),),  # when it changed on this device
    'cards.answer': ((1175, 580, 1442, 653),),  # what the pen wrote on the card
    'cards.ink': ((1175, 580, 1442, 653),),
    'edge': (  # the corners that the pen wrote
        (0, 290, 60, 350),
        (0, 550, 60, 610),
        (1860, 290, 1920, 350),
        (1860, 550, 1920, 610),
    ),
    'follows': ((1860, 905, 1920, 998),),  # the handle for scrolling, which goes away by itself
    'lives.before': (),  # as far as a finger scrolled it. lives.after is the same page
    'onedrive.browser': (),  # the browser, where you sign in
    'phone.cards.answer': ((566, 1356, 743, 1412),),
    'phone.cards.ink': ((566, 1356, 743, 1412),),
    'phone.colors': ((0, 1640, 1080, 2400),),  # the keyboard, which Android leaves there or not
    'phone.onedrive.browser': (),
    'phone.update.text.normal': ((695, 125, 925, 185), (85, 185, 225, 240)),  # the version
    'phone.update.text.twice.as.large': ((490, 245, 925, 345), (85, 355, 345, 455)),
    'phone.vid.whole': ((55, 335, 1025, 405),),  # which part of the vid was watched
    'phone.vid.whole.wide': ((620, 210, 1840, 285),),
    'pinches.answers.after': ((1860, 100, 1920, 195),),
    'pinches.txtbk.after': ((1860, 490, 1920, 585),),  # as far as the fingers moved the page
    'pinches.wksht.after': ((1860, 100, 1920, 195),),
    'reads.search': ((0, 74, 1920, 600),),  # as far as a finger moved the page
    'replaces': ((1070, 88, 1300, 130),),  # when it was replaced
    'swatches.light': ((9, 1156, 260, 1192),),  # when it was saved, behind the box
    'vid.full': ((0, 0, 1920, 8),),  # which part of the vid was watched
    'vid.full.tab': ((0, 0, 1920, 8),),
    'vid.page.2': ((1186, 1128, 1845, 1200),),  # how far it came in the seconds it played
}
# What says something else each time wherever it is, by how it begins. Whether a wksht is saved is
# as wide as its words, so that's painted over as wide as the longest of them
ANYWHERE = re.compile(
    r' (?:text|content-desc)="(?P<saved>Saved \d|Saving|Not saved yet)?'
    r'(?(saved)|(?:Free on this device: |Version \d|Place in the vid))[^"]*"[^>]*'
    r' bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'
)
# Where Android's WebView looks for options as it starts, on a virtual device (Chromium's
# android_webview/docs/commandline-flags.md). With this one it draws a part of a page that changed
# as a whole, and not only the change over what was drawn there before. On GitHub, without a
# graphics card, a strip of the old page sometimes stayed, 33 dots high: in one to fourteen of
# about 260 pictures. Only where pictures are compared. A real device draws only the change
OPTIONS = '/data/local/tmp/webview-command-line'
WHOLE_TILES = '--disable-partial-raster'
SAVED = 6  # times as wide as it's high
found: dict[Path, list[tuple[int, int, int, int]]] = {}


def places(says: str) -> list[tuple[int, int, int, int]]:
    """Return where the screen says what's different each time, from what Android reads on it."""
    its = []
    for m in ANYWHERE.finditer(says):
        left, top, right, bottom = (int(n) for n in m.groups()[1:])
        its.append((left, top, left + SAVED * (bottom - top) if m['saved'] else right, bottom))
    return its


def differ(a: Image.Image, b: Image.Image) -> bool:
    """Say whether a screen is still moving between two pictures of it.

    A caret that blinks is no move. A bar for scrolling that goes away at the right edge is.
    """
    far = ImageChops.difference(a, b).convert('L').point([255 * (n > 0) for n in range(256)])
    box = far.getbbox()
    if not box:
        return False
    dots = far.histogram()[255]
    return dots > CARET or box[2] - box[0] > WIDE or box[2] >= a.width - 1


def blank(i: Image.Image) -> bool:
    """Say whether there's only a ground: an app that has just started, before it's drawn."""
    return i.crop((0, i.height // 10, *i.size)).getcolors(2) is not None


def steady(first: Image.Image, take: Callable[[], Image.Image]) -> Image.Image:
    """Return a picture of the screen once it stands still, or the last one if it never does.

    The darker of three in a row, since one of them has the caret.
    """
    last: list[Image.Image] = [first]
    began = time.monotonic()
    for _ in range(TRIES):
        late = time.monotonic() - began
        rest = BETWEEN * (1 + 2 * math.ceil(max(0, late - BETWEEN) / (2 * BETWEEN))) - late
        time.sleep(rest)
        began += late + rest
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
        named = VARIES.get(f.stem)
        if named == ():
            continue
        at.mkdir(parents=True, exist_ok=True)
        over = [*(named or ()), *found.get(f, [])]
        if not over:
            shutil.copyfile(f, at / f.name)
            continue
        with Image.open(f) as i:
            for place in over:
                i.paste('gray', place)
            i.save(at / f.name)

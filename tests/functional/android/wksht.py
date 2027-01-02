"""The rest of the wksht screen: its pages, answers, bars, colors, sizes, and the vid beside it.

Part of tablet.py, which runs it.
"""

import colorsys
import html
import json
import re
import time
from pathlib import PurePosixPath
from typing import Any

import pymupdf
from device import (
    APP,
    FILM,
    KEY,
    KEY2,
    PHONE,
    ROOT,
    SAID,
    WKSHT,
    phone,
    push,
    read,
    sh,
    shot,
    size,
    small,
    tablet,
    until,
)
from kit import (
    AT,
    LINE,
    ask_page,
    at_ten,
    blue,
    bounds,
    completed,
    drag,
    dump,
    favorite,
    fill,
    fits_in,
    here,
    ink,
    kept,
    leave,
    look,
    low,
    middle,
    more,
    movie,
    opened,
    page,
    paper,
    pen,
    pixel,
    pixels,
    press,
    purple,
    reach,
    red,
    rests,
    same,
    saved,
    says,
    screen,
    settle,
    sized,
    stamps,
    stamps_on,
    tap,
    tap_at,
    tap_first,
    tap_last,
    tap_like,
    tap_twice,
    top,
    type_,
    type_in,
)
from where import sure


def pages() -> None:
    """Check that the list of pages goes to one, and writing lands on it.

    The wksht opens there again.
    """
    opened()
    page(4)
    shot('pages')
    pen(('p=0.5', (300, 600), (700, 600)))
    page(5)
    page(4)
    d = leave()
    shown = [ink(look(p), (0, 300, tablet.w, 1100)) for p in d]
    assert [n > 100 for n in shown] == [False, False, False, True, False, False], shown
    sh(f'am force-stop {APP}')
    sh(f"am start -W -n {APP}/.WkshtActivity --es path {WKSHT} --es key '{KEY}'")
    time.sleep(4)
    pen(('p=0.5', (300, 700), (700, 700)))
    page(5)
    pen(('p=0.5', (300, 800), (700, 800)))
    d = leave()
    shown = [ink(look(p), (0, 300, tablet.w, 1100)) for p in d]
    assert shown[3] > 400 and shown[4] > 100 and stamps(d) == 3, shown


def answers() -> None:
    """Answers shows them over the wksht, on the same page, where the pen can't write.

    Again, it hides them.
    """
    opened()
    bar = (
        round(0.6 * tablet.w),
        tablet.top + round((75 + (720 if small() else 0)) * tablet.pt) + (19 if small() else 0),
    )  # on a phone, the first page's is under the pens, so the second's, after the gap
    more('Answers')
    r, g, b = until(
        lambda: p if (p := pixel(shot(), bar))[1] > p[2] + 30 else None,
        'the green page',
        10,
    )
    pen(('p=0.5', *LINE))
    more('Answers')
    settle(1)
    r, g, b = pixel(shot(), bar)
    assert b > g + 40, (r, g, b)
    assert stamps(leave()) == 0


def done() -> None:
    """Check that Completed, in the menu, marks the vid done.

    The main screen writes it down in this device's own progress file. Done (or Back) saves and
    closes.
    """
    opened()
    more('Completed')
    assert completed()
    pen(('p=0.5', *LINE))
    press('back')
    until(lambda: top() != 'WkshtActivity', 'Back closing the wksht')
    assert ink(look(saved()[0]), AT) > 200, 'Back should save first'
    opened()
    more('Completed')  # opened from outside, it doesn't know it was marked
    assert completed()
    pen(('p=0.5', (300, 700), (700, 700)))
    more('Done')
    until(lambda: top() != 'WkshtActivity', 'Done closing the wksht')
    assert ink(look(saved()[0]), (290, 680, 710, 720)) > 200, 'Done should save first'
    sh(f'am start -W -n {APP}/.MainActivity')
    f = f'{ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.json'
    d = json.loads(until(lambda: sh(f'cat {f} 2>/dev/null').strip(), 'the progress file'))
    assert d['items'][KEY.split('|')[1]]['done'], d


def colors() -> None:
    """Check that a color typed as a hex code is the pencil's from then on.

    It's taken with the keyboard's own Done, and is its favorite's too.
    """
    opened()
    favorite(3, change=True)
    tap('Any color')
    tap('Hex')
    fill('0B8043')
    until(lambda: 'mInputShown=true' not in sh('dumpsys input_method'), 'the keyboard gone')
    shot('colors')
    if 'Hex' in dump():
        raise AssertionError('Done did not take the color')
    tap('Done')  # the pen's own box
    pen(('p=0.8 t=66', (300, 600), (900, 600)))
    i = look(leave()[0]).crop(
        (
            round(314 / tablet.pt),
            round((600 - tablet.top) / tablet.pt) - 12,
            round(878 / tablet.pt),
            round((600 - tablet.top) / tablet.pt) + 13,
        )
    )
    r, g, b = (sum(p[k] for p in pixels(i)) / (i.width * i.height) for k in range(3))
    assert g > r + 15 and g > b + 8, (r, g, b)
    assert '#0B8043' in sh(f'cat /data/data/{APP}/shared_prefs/wksht.pens.xml').upper()


def mixes() -> None:
    """Check a pen of your own.

    Its width, how much pressing does, and a color from the numbers or the spectrum. The colors
    used last are offered again.
    """
    opened()
    favorite(1, change=True)
    was = kept('wksht.pens')
    tap('Width, more')
    tap('Pressure sensitivity, for every pen, more')
    tap('Any color')
    for name, n in (('Red', 20), ('Green', 160), ('Blue', 300)):
        tap(name)
        fill(str(n), enter=False)
    press('enter')
    assert 'Spectrum' in screen(), 'a number that is no color was taken'
    fill('90')
    until(lambda: 'Spectrum' not in screen(), 'Done on the keyboard taking the color')
    tap('Any color')
    assert 'Recently used' in screen()
    tap('Spectrum')
    a, d = (
        bounds('Hex'),
        next(
            tuple(map(int, m))
            for m in re.findall(
                r'text="Spectrum"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump()
            )
        ),
    )
    left, right = 2 * d[0] - d[2], d[2]  # it's the right one of two that are as wide
    tap_at(
        left + (right - left) // 3, d[3] + 40
    )  # a third of the way across is green, and near its top it's strong
    settle(0.7)
    g = until(
        lambda: re.search(r'text="#([0-9A-F]{6})"[^>]*content-desc="Hex"', dump()), 'its number'
    )[1]
    r, g, b = (int(g[i : i + 2], 16) for i in (0, 2, 4))
    assert a is not None and g > r + 60 and g > b + 60, (r, g, b)
    tap_last('Done')
    tap_last('Done')
    now = kept('wksht.pens')
    assert (
        now['favorites'].split('|')[0] != was['favorites'].split('|')[0]
        and now['favorites'].split('|')[1:] == was['favorites'].split('|')[1:]
    ), now['favorites']
    assert now['recent'].split()[1] == '#14A05A' and now['spectrum'] == 'true', now
    pen(('p=0.5', *LINE))
    mine, rest = now['favorites'].split('|')[0], now['favorites'].split('|')[1:]
    tap(
        sure(re.search(r'content-desc="(Favorite 1: [^"]*)"', dump()))[1]
    )  # the one in use opens, to be changed
    tap('Move ▶')
    assert kept('wksht.pens')['favorites'].split('|') == [rest[0], mine, *rest[1:]]
    favorite(2, change=True)
    tap('Remove')
    assert kept('wksht.pens')['favorites'].split('|') == rest
    favorite(4, change=True)
    tap('Any color')
    assert 'Recently used' in screen()
    tap_last('Cancel')
    tap_last('Cancel')
    assert kept('wksht.pens')['favorites'].split('|') == rest, 'Cancel changed something'
    assert ink(look(leave()[0]), AT) > 200


def swatches() -> None:
    """Check that a color picked by touch is the pen's: a swatch, how light it is, or a last one.

    A finger can slide over the swatches. The keyboard goes away once it lifts, and the color that
    was under the finger is the one.
    """

    def words() -> list[list[int]]:
        """Return where Swatches and Spectrum are, to press."""
        return [
            [int(v) for v in m]
            for w in ('Swatches', 'Spectrum')
            for m in re.findall(rf'text="{w}"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump())
        ]

    def place() -> tuple[int, int, int, int]:
        """Return where the swatches are, or the spectrum: under the two words, and as wide.

        Not while the keyboard is up: the words can be out of sight then, and have no place.
        """
        a, b = words()
        dp = (a[3] - a[1]) / 40  # they're 40 high
        assert dp > 0, 'the two words are out of sight'
        return a[0], round(a[3] + 14 * dp), b[2], round(a[3] + (14 + 284) * dp)

    def cell(across: int, down: int) -> tuple[int, int]:
        x1, y1, x2, y2 = place()
        return (
            x1 + (2 * across + 1) * (x2 - x1) // 26,
            y1 + (2 * down + 1) * (y2 - y1) // 26,
        )

    def number(name: str) -> str:
        return str(sure(re.search(rf'text="([^"]*)"[^>]*content-desc="{name}"', dump()))[1])

    def code() -> tuple[int, int, int]:
        """Return the color that shows now. Its code and its three numbers say the same."""
        c = number('Hex').lstrip('#')
        its = int(c[:2], 16), int(c[2:4], 16), int(c[4:], 16)
        assert its == tuple(int(number(n)) for n in ('Red', 'Green', 'Blue')), its
        return its

    def like(hue: float, strength: float, light: float, most: int = 2) -> bool:
        """Say whether it's this color, but for rounding."""
        want = colorsys.hsv_to_rgb(hue / 360, strength, light)
        return all(abs(a - 255 * b) <= most for a, b in zip(code(), want, strict=True))

    def write(y: int) -> None:
        tap_last('Done')  # the color
        tap_last('Done')  # the pen's own box
        pen(('p=0.8', (300, y), (700, y)))

    def typing() -> bool:
        return 'mInputShown=true' in sh('dumpsys input_method')

    def finger(*places: tuple[int, int]) -> None:
        """Touch these places with one finger, while the keyboard is up.

        It stays on the first until nothing moves. If the keyboard went before the finger lifts,
        the box would move under it.
        """
        (x, y), (to_x, to_y) = places[0], places[-1]
        sh(f'input motionevent DOWN {x} {y}')
        settle(0.7)
        # a real finger is never quite still
        sh('; '.join(f'input motionevent MOVE {a} {b}' for a, b in [*places, (to_x + 1, to_y)]))
        sh(f'input motionevent UP {to_x + 1} {to_y}')
        until(lambda: not typing(), 'the keyboard gone, once the finger lifts')
        settle(0.7)

    def held(*places: tuple[int, int], scrolled: bool = False) -> None:
        """Type in the number, and touch these places. They're where they were before that.

        The box moves for the keyboard, and can scroll, with the two words out of sight. All in it
        goes along with the number. On a slow tablet it scrolls now and then: scrolled says that it
        has to have.
        """
        before = sure(bounds('Hex'))[1]
        up = type_in('Hex')[1] - before
        assert not scrolled or not any(map(sized, words())), 'the box has not scrolled'
        its = [(x, y + up) for x, y in places]
        assert min(y for _, y in its) > 0, 'out of sight'
        finger(*its)

    def pressed(which: int) -> None:
        """Type in the number, and press one of the two words, on a tablet held upright.

        There's room for all of the box over the keyboard there. Without it, the words can be out
        of sight, and no finger brings them back while the keyboard is up.
        """
        type_in('Hex')
        at = sized(words()[which])
        assert at is not None, 'the word is out of sight, though there is room for it'
        finger(((at[0] + at[2]) // 2, (at[1] + at[3]) // 2))

    opened()
    favorite(2, change=True)
    tap('Any color')
    tap_at(*cell(6, 6))
    settle(0.7)
    assert like(145, 1, 1), ('a swatch', code())
    shot('swatches')
    drag(*cell(6, 6), *cell(9, 10))
    assert like(230, 0.96, 0.57), ('the one a finger slid to', code())
    drag(*cell(11, 11), place()[2] + 9, cell(12, 12)[1])
    assert like(338, 0.96, 0.24), ('past the edge, the last one', code())
    tap_at(*cell(0, 3))
    settle(0.7)
    assert like(0, 0, 0.75), ('a gray', code())
    held(cell(8, 6))
    assert like(210, 1, 1), ('the swatch touched while typing', code())
    held(cell(8, 6), cell(6, 9))
    assert like(145, 0.96, 0.7), ('the one a finger slid to while typing', code())
    size(1920, 900)  # too low for all of the box over the keyboard, so it has to scroll
    held(cell(8, 6), scrolled=True)
    assert like(210, 1, 1), ('the swatch touched while typing, in a scrolled box', code())
    size()
    first = code()
    write(500)

    favorite(2, change=True)
    tap('Any color')
    tap('Spectrum')
    x1, _, x2, y2 = place()
    round_ = (y2 - place()[1]) * 17 / 284  # the bar is 34 high, and its ends are round
    y = round(y2 - round_)

    def light(share: float) -> tuple[int, int]:
        return round(x1 + round_ + share * (x2 - x1 - 2 * round_)), y

    tap_at(*light(0.5))
    settle(0.7)
    assert like(210, 1, 0.5, most=4), ('half as light', code())
    drag(*light(0.5), x1 + 2, y)
    assert code() == (0, 0, 0), ('the dark end', code())
    drag(*light(0.1), *light(0.6))
    assert like(210, 1, 0.6, most=4), ('back from black, the same color', code())
    shot('swatches.light')
    second = code()
    across, top_ = (x1 + x2) // 2, place()[1]
    middle_ = top_ + (y2 - top_) * 118 // 284  # the spectrum is 236 high
    held((across - 100, middle_), (across, middle_))
    assert like(180, 0.5, 0.6, most=4), ('the spectrum touched while typing', code())
    held(light(0.3), light(0.8))
    assert like(180, 0.5, 0.8, most=4), ('how light, while typing', code())
    was = place()
    size(1200, 1920)
    pressed(0)
    tap_at(*cell(0, 3))
    settle(0.7)
    assert like(0, 0, 0.75), ('Swatches pressed while typing, and a gray', code())
    pressed(1)
    size()
    until(lambda: place() == was, 'the box where it was, on its side again')
    tap('#{:02X}{:02X}{:02X}'.format(*first))
    drag(*light(0.1), *light(0.6))
    assert code() == second, ('the same as before', code(), second)
    write(600)

    favorite(2, change=True)
    tap('Any color')
    type_in('Hex')
    tap('#{:02X}{:02X}{:02X}'.format(*first))  # one of the last ones used
    settle(0.7)
    assert code() == first, ('the last one before', code())
    until(lambda: not typing(), 'the keyboard gone, once one of the last ones is touched')
    write(700)
    page_ = look(leave()[0])
    for y, want in ((500, first), (600, second), (700, first)):
        its = page_.crop(
            (
                round(320 / tablet.pt),
                round((y - tablet.top) / tablet.pt) - 6,
                round(680 / tablet.pt),
                round((y - tablet.top) / tablet.pt) + 7,
            )
        )
        there = sum(
            1 for p in pixels(its) if all(abs(a - b) < 12 for a, b in zip(p, want, strict=True))
        )
        assert there > 100, ('the color it writes with', y, want, there)


def goes() -> None:
    """Check that Pages lists the wksht's slides, and goes to the one you pick.

    It says which have writing and where you are.
    """
    opened()
    page(2)
    pen(('p=0.5', *LINE))
    tap('Pages')
    s = says('written on')
    assert (
        "you're here" in s
        and s.count('written on') == 1
        and all(f'Slide {n}' in s for n in range(2, 7))
    ), s
    tap_first('Slide 5')
    until(lambda: 'Go to' not in screen(), 'the list closing')
    pen(('p=0.5', *LINE))
    assert [stamps_on(p) for p in leave()] == [0, 1, 0, 0, 1, 0]


def tries() -> None:
    """Try the pen, in Settings: what's written goes on a copy, never on a wksht."""
    sh(f'rm -rf /data/data/{APP}/files/pen.test; am start -W -n {APP}/.DriveActivity')
    was = here()
    reach('Try the pen')
    until(
        lambda: top() == 'WkshtActivity' and purple(),
        'the copy',
    )
    settle(1)
    pen(('p=0.5', *LINE))
    press('back')
    until(lambda: top() != 'WkshtActivity', 'leaving it')
    d = pymupdf.open(
        stream=read(f'/data/data/{APP}/files/pen.test/pen.test.wksht.pdf'),
        filetype='pdf',
    )
    assert stamps(d) == 1 and {k: v for k, v in here().items() if k.endswith('.pdf')} == {
        k: v for k, v in was.items() if k.endswith('.pdf')
    }, 'a real wksht changed'


def bar_taps() -> None:
    """Check that the second half of a double tap presses nothing on the bar of a vid.

    In full screen a tap on the tab brings the bar, and the page is kept busy right after it. So
    the second one is handled late, as on a busy tablet. The computer's pane has the same test:
    this one is about what Android says of a finger, and when it says that it was there.
    """
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', '').replace('\\/', '/'), 'the list of vids')
    sh(f"am start -W -n {APP}/.VidActivity --es key '{KEY}'")

    def asked(what: str) -> object:
        """Return what the vid's page answers, or None when it isn't there."""
        question = ['Runtime.evaluate', {'expression': what, 'returnByValue': True}]
        its = [x for x in ask_page(question) if 'vid.html' in x['url']]
        return its[0]['answers'][0]['result'].get('value') if its else None

    # the main screen has a button of that name too
    until(lambda: top() == 'VidActivity' and asked("!!document.querySelector('.pull')"), 'the vid')
    tap('Full screen')
    until(lambda: asked("document.documentElement.classList.contains('full')"), 'full screen')
    asked(
        """heard = []; addEventListener('click', e => heard.push(e.detail), true);
        addEventListener('click', e => {  // once the tab has heard it
          if (e.target.closest('.pull'))
            for (const end = performance.now() + 700; performance.now() < end;);
        }); 1"""
    )
    where = """(({x, y, width, height}) => [x + width / 2, y + height / 2].map(
      n => Math.round(n * devicePixelRatio)
    ).join(' '))(document.querySelector('.pull').getBoundingClientRect())"""
    for _ in range(5):  # a slow tablet can take too long between the two, and then it's no double
        x, y = str(asked(where)).split()
        tap_twice(int(x), int(y))
        until(lambda: asked('heard.length > 1'), 'both taps')
        if asked('heard[1] > 1'):
            break
        asked(
            """document.querySelector('#done:checked')?.click();
            document.querySelector('.down .pull')?.click();
            heard.length = 0; 1"""
        )
    shot('bar.taps')
    assert asked('heard[1]') == 2, 'the tablet is too slow for a double tap'
    assert asked("document.documentElement.classList.contains('down')"), 'the bar is gone again'
    assert not asked("document.getElementById('done').checked"), 'it marked the vid done'


def captions() -> None:
    """Return what a vid says.

    Captions straight on the picture, white with a black edge, as large as you choose or off, and
    the transcript beside it, where a tap goes to that line and the search finds one.
    """
    lines = [
        [1, 9, 'The flyer holds the reel, and the wind', 1],
        [9, 19, 'does the rest.'],
        [21, 30, 'The bridle sets the angle', 1],
        [30, 39, 'of the whole kite.'],
    ]
    push(json.dumps({'format': 1, 'captions': lines}), f'{ROOT}/{SAID}')
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: SAID in kept('vids').get('all', '').replace('\\/', '/'), 'the list of vids')
    sh(f"am start -W -n {APP}/.VidActivity --es key '{KEY}'")

    def at() -> int:
        return int(until(lambda: re.search(r'0:(\d\d) / 0:40', screen()), 'where it is')[1])

    until(lambda: red(pixel(shot(), (tablet.w // 2, low()))), 'the vid')
    tap('+10 seconds')  # it opens at its start, and waits
    assert at() == 10
    settle(0.5)
    page_ = shot()
    where = (
        min(x for x in range(0, tablet.w, 4) if red(pixel(page_, (x, low())))),
        min(y for y in range(0, tablet.h, 4) if red(pixel(page_, (tablet.w // 2, y)))),
        tablet.w,
        tablet.h,
    )
    where = (*where[:2], tablet.w - where[0], where[1] + (tablet.w - 2 * where[0]) * 9 // 16)
    high = where[3] - where[1]
    box = (
        where[0] + tablet.w // 20,
        (where[1] + where[3]) // 2 + high // 5,
        where[2] - tablet.w // 20,
        (where[1] + where[3]) // 2 + high // 2,
    )

    def letters(
        name: str,
    ) -> tuple[
        int, int
    ]:  # how much of the picture's lower part is white, and how much of it black, on the red
        px = pixels(shot(name).crop(box))
        return sum(min(p) > 225 for p in px), sum(max(p) < 40 for p in px)

    white, black = letters('captions')
    assert white > 150 and black > 150, (white, black)
    assert black < 6 * white, f'a bar behind them? {white} white, {black} black'
    size_('Large')
    larger = letters('captions.large')
    size_('Small')
    smaller = letters('captions.small')
    assert larger[0] > 1.4 * white and smaller[0] < 0.9 * white, (smaller, white, larger)
    size_('Off')
    assert max(letters('captions.off')) < 20, 'Off turns them off'
    size_('Largest')
    assert letters('captions.largest')[0] > larger[0]
    tap('Transcript')
    says('The flyer holds the reel, and the wind does the rest.')
    says('The bridle sets the angle of the whole kite.')
    settle(0.7)
    shot('transcript')
    fits_in('Transcript', 'Close the transcript')
    tap('Go to 0:21')
    until(lambda: at() == 21, 'where that is said')
    x1, y1, x2, y2 = [
        int(n)
        for n in sure(
            re.search(
                r'class="android.widget.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )
        ).groups()
    ]
    tap_at((x1 + x2) // 2, (y1 + y2) // 2)  # the search
    settle(1)
    type_('reel')
    says('1 line')
    assert 'The bridle sets the angle of the whole kite.' not in screen(), (
        'only what the search finds'
    )
    shot('transcript.search')
    tap_like('reel')  # the box with it
    fill('" "')
    says('The bridle sets the angle of the whole kite.')
    assert at() == 21, 'what is typed is no key'
    tap('Close the transcript')
    until(lambda: 'Close the transcript' not in dump(), 'the transcript put away')
    press('back')


def size_(name: str) -> None:
    """How large a vid's captions are, from its own list of them."""
    of = r'text="(?:Captions off|\w+ captions)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"'

    def box() -> list[int] | None:
        return (m := re.search(of, dump())) and [int(n) for n in m.groups()]

    x, a, right, b = until(lambda: rests(box), 'the choice of captions')
    tap_at((x + right) // 2, (a + b) // 2)
    settle(0.7)
    if small():  # a list in the middle of the screen
        tap_last('Captions off' if name == 'Off' else f'{name} captions')
        return
    # it drops from the box, and Android doesn't say where its rows are: the white under it is all
    # five
    s = shot()
    end = next(
        y
        for y in range(b + 20, tablet.h)
        if all(min(pixel(s, (x + 8, y + n))) < 235 for n in range(8))
    )  # past the thin lines between them
    tap_at(
        x + 60,
        b + (end - b) * (2 * ('Off', 'Small', 'Medium', 'Large', 'Largest').index(name) + 1) // 10,
    )
    settle(0.7)


def plays() -> None:
    """Return a vid by itself.

    The pane's own page for it, with its buttons, how fast it plays, marking it, full screen with
    the bar on a tab, its wksht beside it, and what it says when there's nothing to play. Keys do
    nothing.
    """

    def watch(key: str) -> tuple[str | None, Any]:
        return (sh(f"am start -W -n {APP}/.VidActivity --es key '{key}'"), settle(1))

    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
    watch(KEY2)
    says("This vid's saved copy isn't here.")
    press('back')
    sh(
        f'rm {ROOT}/{FILM}'
    )  # with the first one still open: the main screen would list the files again
    watch(KEY)
    says("This vid isn't on this device. Sign in to OneDrive")
    words = (tablet.w // 4, tablet.h // 3, tablet.w * 3 // 4, tablet.h * 4 // 5)
    assert any(shot().convert('L').crop(words).histogram()[201:]), "it can't be read on the black"
    push(movie(), f'{ROOT}/{FILM}')
    press('back')
    watch(KEY)
    until(lambda: red(pixel(shot(), (tablet.w // 2, low()))), 'the vid')

    def at() -> int:
        return int(until(lambda: re.search(r'0:(\d\d) / 0:40', screen()), 'where it is')[1])

    assert at() == 0, 'it waits until you play it'
    names = fits_in(
        'Back', 'Wksht', 'Mark completed', 'Play', '\N{MINUS SIGN}10 seconds', '1×', 'Full screen'
    )
    assert not {'Keys', 'Answers window', 'Unblur answers'} & set(names), names
    still = shot()
    sh(
        'input keyevent 38; input keyevent 34; input keyevent 32; input keyevent 47; input '
        'keyevent 62'
    )  # J, F, D, S, Space: nothing, there are no keys on Android
    settle(1)
    assert at() == 0 and top() == 'VidActivity' and same(still, shot('vid.alone.keys')), (
        'a key did something'
    )
    tap('+10 seconds')
    tap('+10 seconds')
    assert at() == 20
    shot('vid.alone')
    for _ in range(3):
        tap('\N{MINUS SIGN}10 seconds')
    assert at() == 0
    tap('1×')
    says('1.25×')
    for n in ('1.5×', '1.75×', '2×', '0.75×', '1×'):
        tap_first(sure(re.search(r'text="([\d.]+×)"', dump()))[1])
        says(n)
    tap('Mark completed')
    until(lambda: 'Mark completed' not in screen(), 'completed')
    tap('Completed')
    says('Mark completed')
    for _ in range(3):  # not to its end: there, Play starts it again
        tap('+10 seconds')
    assert at() == 30
    tap('Play')
    says('0:40 / 0:40', 20)
    tap('Play')  # again from the start
    until(lambda: red(pixel(shot(), (tablet.w // 2, low()))), 'the start of it')
    tap_at(tablet.w // 2, tablet.h // 2)  # on the picture

    def stopped() -> bool:  # a slow tablet takes a moment to get to the tap
        n = at()
        time.sleep(1.5)
        return at() == n

    until(stopped, 'a tap on the picture stops it', 15)
    assert at() < 40, 'it only came to its end'
    for _ in range(4):
        tap('\N{MINUS SIGN}10 seconds')
    tap('+10 seconds')  # the same place in each picture
    tap('Full screen')
    until(
        lambda: (
            red(pixel(shot(), (tablet.w // 2, tablet.h - 100))) or 'Play' not in screen().split()
        ),
        'the whole screen',
    )
    settle(2)
    shot('vid.full')
    tap_at(tablet.w // 2, tablet.h // 2)  # the tab was away: the first tap only brings it
    settle(0.5)
    shot('vid.full.tab')
    press('back')
    assert top() == 'VidActivity', 'Back leaves the full screen first'
    says('1×')
    tap('Wksht')
    until(lambda: top() == 'WkshtActivity' and bounds('Vid window'), 'its wksht, with the vid')


@phone
def drops() -> None:
    """Check that the menu is a drop-down under its button.

    It has what the bar has no room for, and what's on filled in. A tap beside it or Back closes
    it. It has no title and no Close, and the page under it stays where it is.
    """
    opened(tools=False)
    before = shot()
    tap('Menu')
    s = shot('more')
    x = dump()
    rows = [
        (html.unescape(t), on == 'true', *map(int, b))
        for t, on, *b in re.findall(
            r'<node[^>]* text="([^"]+)"[^>]* '
            r'selected="(\w+)"[^>]*bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"',
            x,
        )
    ]
    assert [r[0] for r in rows] == ['Pages', 'Vid', 'Completed'] and not any(r[1] for r in rows), (
        rows
    )
    assert (
        all(
            r[4] > tablet.w * 0.7
            and r[3] >= tablet.top - 40
            and r[5] - r[3] >= 47 * PHONE[2] // 160
            for r in rows
        )
        and rows[-1][5] < tablet.h / 2
    ), rows
    assert same(before, s, (0, tablet.top, tablet.w // 3, tablet.h)), (
        'the page moved, or got darker'
    )
    press('back')
    settle(0.7)
    assert 'Completed' not in screen() and top() == 'WkshtActivity', (
        'the list should be closed, and only that'
    )
    more('Completed')
    assert 'Vid' not in screen(), 'the list should be closed'
    tap('Menu')
    x = dump()
    assert re.search(r'text="Completed"[^>]* selected="true"', x), 'it is completed'
    tap_at(300, tablet.h // 2)
    settle(0.7)
    assert 'Vid' not in screen() and top() == 'WkshtActivity'
    d = leave()
    assert stamps(d) == 0


def bars() -> None:
    """Several favorites bars.

    Made, swapped with the button, each with the pen last used on it, kept after a restart, and
    removed. The first keeps its pens throughout.
    """
    opened()
    favorite(2)
    tap('Add another favorites bar')
    tap('New bar, empty')
    tap('Add a favorite pen')
    tap('Add')
    shot('bars.2')
    assert (
        bounds('Swap favorites bars (2 of 2)') is not None
        and bounds('Favorite 1: pen 3, #DD0000') is not None
        and bounds('Favorite 2: pen 3, #DD0000') is None
    )
    favorite(1, change=True)
    tap('Any color')
    tap('Hex')
    fill('0B8043')
    tap('Done')
    pen(('p=0.5', (300, 300), (700, 300)))  # green, on bar 2
    tap('Swap favorites bars (2 of 2)')
    shot('bars.1')
    assert (
        bounds('Swap favorites bars (1 of 2)') is not None
        and bounds('Favorite 5: highlighter 24, #FFFF00') is not None
    )
    pen(('p=0.5', (300, 400), (700, 400)))  # red, the last one there
    tap('Swap favorites bars (1 of 2)')
    pen(('p=0.5', (300, 500), (700, 500)))  # green again
    leave()
    sh(f'am force-stop {APP}')
    opened()
    pen(('p=0.5', (300, 600), (700, 600)))  # and after a restart
    x, y = middle('Swap favorites bars (2 of 2)').split()
    sh(f'input swipe {x} {y} {x} {y} 7000')  # held: a long press takes 5 seconds here (tablet.py)
    settle(0.7)
    tap('Remove this bar')
    tap_last('Remove')
    assert (
        bounds('Add another favorites bar') is not None
        and bounds('Favorite 5: highlighter 24, #FFFF00') is not None
    )
    pen(('p=0.5', (300, 700), (700, 700)))
    i = look(leave()[0])
    got = [
        min(
            (
                pixel(i, (round(500 / tablet.pt), round((y - tablet.top) / tablet.pt) + k))
                for k in (-1, 0, 1)
            ),
            key=sum,
        )
        for y in (300, 400, 500, 600, 700)
    ]
    assert [('g' if g > r + 40 else 'r' if r > g + 40 else '?') for r, g, b in got] == list(
        'grggr'
    ), got


def hides() -> None:
    """Check that the eye hides what you wrote, on the screen only, and brings it back."""
    opened()
    blank = shot()
    pen(('p=0.5', *LINE))
    tap('Hide what I wrote')
    settle(1)
    until(
        lambda: same(blank, shot(), (0, 80, tablet.w - 80, 1100)), 'hiding it', 8
    )  # not the right edge: the page's handle comes and goes there
    tap('Show what I wrote')
    settle(1)
    until(lambda: not same(blank, shot(), AT), 'showing it again', 8)
    assert ink(look(leave()[0]), AT) > 200


def fits() -> None:
    """Fit page height and fit page width, on the bar right after Redo.

    The tablet is held upright, where the two differ most. The page fills the screen that way, the
    page in the middle stays, and the pen still writes where it touches.
    """
    sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1')
    try:
        until(lambda: shot().size == (tablet.h, tablet.w), 'the screen turned upright')
        sh(f"am start -W -n {APP}/.WkshtActivity --es path {WKSHT} --es key '{KEY}' --ez vid true")

        bar = tablet.top  # one line, upright too

        def bars(x: int = tablet.h // 2) -> list[tuple[int, int]]:
            """Return the pages' purple title bars down the middle of the screen.

            Where each starts, and how high it is.
            """
            i, runs = shot(), []
            for y in range(bar, tablet.w):
                p = pixel(i, (x, y))
                if p[2] > p[1] + 40 and p[2] > p[0]:
                    if runs and sum(runs[-1]) == y:
                        runs[-1][1] += 1
                    else:
                        runs.append([y, 1])
            return [b for b in runs if b[1] > 20]

        def about(a: float, b: float, by: int = 3) -> bool:
            return abs(a - b) <= by

        until(bars, 'the wksht on the screen')
        settle(1)
        spots = {
            n: [int(v) for v in b]
            for n, *b in re.findall(
                r'content-desc="(Undo|Redo|Fit page height|Fit page '
                r'width|Eraser)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )
        }
        assert (
            sorted(spots, key=lambda n: spots[n][0])
            == ['Undo', 'Redo', 'Fit page height', 'Fit page width', 'Eraser']
            and len({b[1] for b in spots.values()}) == 1
        ), spots
        room, wide, tall = (
            tablet.w - bar,
            tablet.h / 1224,
            (tablet.w - bar) / 720,
        )  # what's under the bar, and how big a point is for each fit

        tap('Fit page height')
        settle(1)
        b = bars()
        shot('fit.height')
        assert len(b) == 1 and about(b[0][0], bar + 57.5 * tall) and about(b[0][1], 35 * tall), b

        # a line from (px, py) on the upright screen, in the pen's own places, which don't turn
        # with it
        def turned(x: float, y: int) -> tuple[int, float]:
            return (tablet.w - 1 - y, x)

        pen(('p=0.5', turned(400, 1000), turned(800, 1000)))
        settle(1)
        shot('fit.written')
        page(3)
        tap('Fit page height')
        settle(1)
        b = bars()
        assert len(b) == 1 and about(b[0][0], bar + 57.5 * tall), (
            f'page 3 should fill the screen: {b}'
        )

        tap('Fit page width')
        settle(1)
        b = bars()
        shot('fit.width')
        assert all(about(x[1], 35 * wide) for x in b) and any(
            about(x[0], bar + (room - 720 * wide) / 2 + 57.5 * wide) for x in b
        ), b
        i = shot()
        assert all(min(pixel(i, (x, tablet.w // 2 + 60))) > 240 for x in (3, tablet.h - 4)), (
            'the page should reach both sides'
        )
        tap('Fit page width')
        settle(1)
        assert bars() == b, 'fitting again changes nothing'
        d = leave()
        i = look(d[0])
        left = (
            1224 * tall - tablet.h
        ) / 2  # fitted by height, the middle of the page is in the middle of the screen
        x1, x2, y = (400 + left) / tall, (800 + left) / tall, (1000 - bar) / tall
        dark = [
            (x, yy) for yy in range(100, 720) for x in range(1224) if min(pixel(i, (x, yy))) < 200
        ]
        assert (
            dark
            and about(min(p[0] for p in dark), x1, 5)
            and about(max(p[0] for p in dark), x2, 5)
            and all(about(p[1], y, 5) for p in dark)
        ), (min(dark), max(dark), x1, x2, y)
        assert not stamps_on(d[2]), 'nothing else was written'
    finally:
        sh('settings put system user_rotation 0')
        until(lambda: shot().size == (tablet.w, tablet.h), 'the screen turned back')


def outside() -> None:
    """Check that both are kept when a wksht changed on another device while it was open."""
    opened()
    pen(('p=0.5', *LINE))
    push(paper(title='CHANGED'), f'{ROOT}/{WKSHT}')
    d = leave()
    assert 'CHANGED' in d[0].get_text() and stamps(d) == 0
    both = [f for f in sh(f'ls {ROOT}/{PurePosixPath(WKSHT).parent}').split() if '.part.01.' in f]
    assert len(both) == 2, both
    mine = next(f for f in both if f != PurePosixPath(WKSHT).name)
    assert stamps(saved(f'{PurePosixPath(WKSHT).parent}/{mine}')) == 1


def remembers() -> None:
    """Check that the pen, the favorites, and hidden ink's way back outlast a restart."""
    opened()
    favorite(2)
    leave()
    sh(f'am force-stop {APP}')
    opened()
    pen(('p=0.5', *LINE))
    i = look(leave()[0])
    r, g, b = pixel(i, (round(500 / tablet.pt), round((500 - tablet.top) / tablet.pt)))
    assert r > 180 and g < 90, (r, g, b)


def vid() -> None:
    """Return the vid's window on a wksht.

    It floats where you drag it, docks beside the page or over it, and gets larger and smaller. The
    page turns with it, and how far you got is kept.
    """
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
    opened()
    more('Vid')
    until(
        lambda: any(red(pixel(shot(), (x, y))) for x, y in ((1500, 300), (1500, 400))),
        'the vid playing',
    )
    tap('Pause')
    at_ten()
    f = until(lambda: bounds('Vid window'), 'the window')
    shot('vid.float')
    assert f[0] > 900 and f[1] >= tablet.top and 600 < f[2] - f[0] < 900, f
    assert abs((f[2] - f[0]) * 9 / 16 + 144 - (f[3] - f[1])) < 6, (
        f'it should keep the shape of the vid: {f}'
    )

    x, y = f[0] + 100, f[1] + 30
    drag(x, y, x - 700, y + 300)
    g = until(lambda: bounds('Vid window'), 'the window')
    assert (
        abs(g[0] - f[0] + 700) < 12 and abs(g[1] - f[1] - 300) < 12 and g[2] - g[0] == f[2] - f[0]
    ), (f, g)
    c = sure(bounds('Resize the vid'))
    drag(
        (c[0] + c[2]) // 2, (c[1] + c[3]) // 2, (c[0] + c[2]) // 2 - 200, (c[1] + c[3]) // 2 - 110
    )
    h = until(lambda: bounds('Vid window'), 'the window')
    assert abs(g[2] - g[0] - 200 - (h[2] - h[0])) < 12 and h[:2] == g[:2], (g, h)

    tap('Dock the vid left')
    settle(1)
    d = sure(bounds('Vid window'))
    shot('vid.left')
    assert (
        d[0] == 0
        and d[1] in range(tablet.top - 3, tablet.top + 4)
        and abs(d[2] - 0.4 * tablet.w) < 4
        and d[3] == tablet.h
    ), d
    e = sure(bounds('Resize the vid'))
    drag((e[0] + e[2]) // 2, 700, (e[0] + e[2]) // 2 + 190, 700)
    d2 = until(lambda: bounds('Vid window'), 'the window')
    assert abs(d2[2] - d[2] - 190) < 12, (d, d2)
    tap('Dock the vid right')
    r = until(lambda: bounds('Vid window'), 'the window')
    assert r[2] == tablet.w and abs(r[2] - r[0] - (d2[2] - d2[0])) < 4, r
    tap('Dock the vid on top')
    t = until(lambda: bounds('Vid window'), 'the window')
    shot('vid.top')
    assert t[0] == 0 and t[2] == tablet.w and t[3] < tablet.h - 200, t
    tap('Close the vid')
    until(lambda: bounds('Vid window') is None, 'the window closed')
    more('Vid')
    tap('Pause')
    assert until(lambda: bounds('Vid window'), 'the window') == t, 'it should open where it was'
    tap('Dock the vid right')
    r = bounds('Vid window')

    at_ten()  # which is page 2
    play_ = middle('Play')
    sh(
        f'input tap {play_}; sleep 5; input tap {play_}'
    )  # both from the tablet itself, so a slow computer doesn't make it play longer
    settle(1)
    s = until(lambda: re.search(r'0:(\d\d) / 0:40', screen()), 'where it is')
    assert 11 <= int(s[1]) <= 19, s[0]
    a, b = until(
        lambda: re.search(
            r'(?:text|content-desc)="Page 2:[^>]*bounds="\[\d+,(\d+)\]\[\d+,(\d+)\]"', dump()
        ),
        'page 2',
    ).groups()  # beside the vid there's room for more than one, and it isn't always at the top
    y = (int(a) + int(b)) // 2
    pen(('p=0.5', (200, y), (600, y)))
    shot('vid.page.2')
    tap('+10 seconds')  # past what no slow start gets to, and that was skipped, not watched
    tap('+10 seconds')
    tap('+10 seconds')
    for _ in range(4):
        tap('\N{MINUS SIGN}10 seconds')
    settle(1)
    assert '0:00 / 0:40' in screen()
    press('back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    d = saved()
    d.save(tablet.out / 'vid.pdf')
    assert [stamps_on(p) for p in d][:3] == [0, 1, 0], [stamps_on(p) for p in d]
    f = f'{ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.json'

    def place() -> dict[str, Any] | None:
        t = sh(f'cat {f} 2>/dev/null').strip()
        i = json.loads(t)['items'].get(KEY.split('|')[1], {}) if t else {}
        return i if i.get('at', 99) < 1 else None

    j = until(place, 'the place it was left at, in the progress file')
    played = sum(b - a for a, b in j['watched'])
    assert (
        abs(j['length'] - 40) < 0.5
        and 4 < played < 24
        and j['at'] < 1
        and not any(b > 25 for a, b in j['watched'])
    ), j

    tap('Watch')  # by itself, on the whole screen
    until(lambda: red(pixel(shot(), (tablet.w // 2, low()))), 'the vid')
    for _ in range(3):  # it waits at its start, until you play it
        tap('+10 seconds')
    until(lambda: blue(pixel(shot(), (tablet.w // 2, low()))), 'the second half')
    tap('Back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    until(
        lambda: json.loads(sh(f'cat {f}'))['items'][KEY.split('|')[1]]['at'] > 25, 'the new place'
    )
    says('Resume')

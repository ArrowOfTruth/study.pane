"""Writing: the pens, the pencil, erasing, the lasso, and the favorites.

Part of tablet.py, which runs it.
"""

import contextlib
import html
import itertools
import re
import time
from collections.abc import Generator

import pymupdf
from device import APP, KEY, ROOT, SLOW, WKSHT, push, sh, shot, size, tablet, until
from kit import (
    AT,
    BLOCK,
    LINE,
    bounds,
    dump,
    favorite,
    fresh,
    ink,
    leave,
    local,
    look,
    look_now,
    middle,
    opened,
    paper,
    pen,
    pixel,
    pixels,
    prefs,
    same,
    saved,
    screen,
    settle,
    shade,
    stamps,
    stamps_on,
    still,
    tap,
    whole,
)
from PIL import Image, ImageChops


def writes() -> None:
    """Check that a line is saved in the wksht, and nothing else is changed.

    By itself after a pause, and again on leaving.
    """
    opened()
    was = sh(f'stat -c %Y.%s {ROOT}/{WKSHT}')
    pen(('p=0.5', *LINE))
    until(lambda: sh(f'stat -c %Y.%s {ROOT}/{WKSHT}') != was, 'a save by itself', 30)
    d = saved()
    assert len(d) == 6 and stamps(d) == 1 and ink(look(d[0]), AT) > 200, (len(d), stamps(d))
    pen(('p=0.5', (300, 600), (700, 600)))
    d = leave()
    assert stamps(d) == 2 and ink(look(d[0]), (290, 580, 710, 620)) > 200, stamps(d)
    assert 'Slide 6' in d[5].get_text()
    assert not sh(f'find {ROOT} -name "*.tmp"').strip()


def pressure() -> None:
    """Pressing harder makes the line thicker, and the sensitivity setting decides how much."""
    got = {}
    for level in (0, 5, 10):
        fresh(pressure=level)
        opened()
        favorite(2)
        pen(*[(f'p={p}', (300, y), (900, y)) for p, y in ((0.12, 300), (0.35, 400), (0.8, 500))])
        i = look(leave()[0])
        got[level] = [ink(i, (290, y - 40, 910, y + 40)) for y in (300, 400, 500)]
    a, b, c = got[5]
    assert b > a * 1.15 and c > b * 1.15, got
    assert max(got[0]) < min(got[0]) * 1.1, got  # 0: always the same
    assert got[10][1] / got[10][0] > 1.15 and got[10][1] > got[5][1], (
        got
    )  # 10: a light touch is enough


def pencil() -> None:
    """Upright, a pencil draws a thin line.

    Leaning, it shades: wide, grainy, darker with pressure and with each pass, and in its own
    color.
    """
    opened()
    favorite(3)
    pen(
        ('p=0.4 t=15', (300, 300), (800, 300)),
        ('p=0.15 t=66', (300, 400), (800, 400)),
        ('p=0.7 t=66', (300, 500), (800, 500)),
    )
    favorite(4)
    pen(('p=0.6 t=66', (300, 600), (800, 600)))
    shot('pencil')
    i = look(leave()[0])

    def row(y: int) -> Image.Image:
        return i.crop(
            (
                round(320 / tablet.pt),
                round((y - 45 - tablet.top) / tablet.pt),
                round(780 / tablet.pt),
                round((y + 45 - tablet.top) / tablet.pt),
            )
        )

    def high(c: Image.Image) -> int:
        return sum(
            1 for y in range(c.height) if any(min(pixel(c, (x, y))) < 235 for x in range(c.width))
        )

    def dark(c: Image.Image) -> float:
        return sum(255 - sum(p) / 3 for p in pixels(c))

    thin, light, hard, blue = map(row, (300, 400, 500, 600))
    assert high(thin) <= 5 and high(light) >= 10, (high(thin), high(light))
    assert dark(hard) > dark(light) * 1.6, (dark(light), dark(hard))
    mid = [pixel(light, (x, light.height // 2)) for x in range(light.width)]
    assert len({p[0] // 16 for p in mid}) >= 4, 'no grain'
    r, g, b = (sum(p[k] for p in pixels(blue)) / (blue.width * blue.height) for k in range(3))
    assert b > r + 15 and b > g + 8, (r, g, b)


def shading() -> None:
    """Return a large shaded block, in many pieces.

    One undo takes it all away, also just when a save ends, and redo brings back the same picture.
    """
    block, page = (
        (900, 400, 1500, 600),
        (0, 250, tablet.w, 1100),
    )  # below where the page's number shows for a while
    opened()
    favorite(3)
    blank = shot()

    def empty() -> int:
        return same(blank, shot(), page)

    pen(shade('p=0.4 t=66', *block))
    until(lambda: not empty(), 'the shading')
    drawn = still('shading')
    undo, redo = middle('Undo'), middle('Redo')
    tap('Undo')
    until(empty, 'undo taking all of it away', 30)
    tap('Redo')
    until(lambda: stamps(saved()) > 1, 'a save by itself', 40)
    tap('Undo')
    until(empty, 'undo just after a save taking all of it away', 30)
    sh(
        '; '.join(f'/system/bin/input tap {at}' for at in (redo, undo, redo))
    )  # quicker than they can be done, so each has to wait for the one before

    def small_(i: Image.Image) -> Image.Image:
        return (
            i.crop(page).convert('L').resize((tablet.w // 8, 128), Image.Resampling.BOX)
        )  # the grain moves by part of a pixel, since saving rounds

    until(
        lambda: (
            not any(
                ImageChops.difference(small_(drawn), small_(shot('shading.back'))).histogram()[40:]
            )
        ),
        'redo bringing back the same picture',
        40,
    )
    d = leave()
    assert ink(look(d[0]), block) > 20_000
    opened()  # and one that isn't finished yet when you leave
    favorite(3)
    low = (300, 700, 900, 900)
    pen(shade('p=0.4 t=66', *low))
    assert ink(look(leave()[0]), low) > 20_000, 'the last stroke was lost'


def presses() -> None:
    """Undo and Redo pressed again and again while a save goes on, and as it ends.

    Each press takes away one stroke, or brings one back whole, and nothing is lost: on the screen,
    and in the file. How long a save takes is left to nobody's luck: it's held until all of the
    presses are in (held_save).
    """
    many, stay = 20, 10
    across = [300 + 70 * i for i in range(many)]
    gone = (across[stay] - 30, 740, 1750, 860)  # where the strokes are that stay undone
    opened()
    favorite(3)
    for block in ((900, 400, 1500, 600), (300, 400, 850, 700), (300, 900, 1500, 1050)):
        pen(shade('p=0.4 t=66', *block))
    # So the next save is the one for the strokes, and not one for these in the middle of them
    until(lambda: stamps(saved()) > 2, 'the shading saved by itself', 60)
    before = still('presses')
    undo, redo = (f'input tap {middle(name)}; ' for name in ('Undo', 'Redo'))
    time_of = f'stat -c %Y {ROOT}/{WKSHT}'
    first = sh(time_of)
    with held_save():
        pen(*(('p=0.5', (x, 750), (x, 850)) for x in across), rest=0.1)
        all_drawn(across, 750, 850)
        until(lambda: '"Saving"' in look_now(), 'the save beginning', 60)
        sh(undo * many + redo * stay)
        assert '"Saving"' in look_now(), 'the save was over before the last press'
        assert sh(time_of) == first, 'the file was written before the last press'
    sh(undo * 5 + redo * 5)  # as it ends, and after it
    until(lambda: same(before, shot(), gone), 'every stroke undone that was not redone', 40)
    all_drawn(across[:stay], 750, 850)
    d = leave()
    page = look(d[0])
    for x in across[:stay]:
        parts = [ink(page, (x - 10, y - 10, x + 10, y + 10)) for y in (760, 800, 840)]
        assert min(parts) > 0, f'the stroke at {x} is not whole in the file: {parts}'
    left = ink(page, gone), ink(page, (900, 400, 1500, 600)), stamps(d)
    assert left[0] == 0 and left[1] > 20_000, left


@contextlib.contextmanager
def held_save() -> Generator[None]:
    """Hold any save that begins meanwhile, and let it go on after, whatever happens.

    Android's PDF library does its part of a save in a program of its own, and that's what stands
    still. The app itself goes on: it draws, and takes in every press.
    """
    listed = [its.split() for its in sh('ps -A -o PID,NAME').splitlines()]
    its = ' '.join(x[0] for x in listed if x[1:] and x[1].startswith(f'{APP}:androidx.pdf'))
    assert its, "the PDF library's own program is not there"
    try:
        sh(f'kill -STOP {its}')
        yield
    finally:
        sh(f'kill -CONT {its}')


def all_drawn(across: list[int], top: int, bottom: int) -> None:
    """Wait until each of these upright strokes is on the screen, from its start to its end.

    A busy computer draws them seconds after they were written. One that never comes, or comes
    without its start, is lost handwriting, and the message says which.
    """

    def lacking(page: Image.Image, y: int) -> list[int]:
        """Return the strokes that have nothing dark at this height."""
        return [
            n
            for n, x in enumerate(across, 1)
            if not any(page.crop((x - 4, y - 5, x + 5, y + 6)).convert('L').histogram()[:171])
        ]

    end = time.time() + 60 * SLOW
    while True:
        page = shot('all_drawn')
        ends = {
            'start': lacking(page, top + 5),
            'middle': lacking(page, (top + bottom) // 2),
            'end': lacking(page, bottom - 5),
        }
        if not any(ends.values()):
            return
        assert time.time() < end, f'of {len(across)} strokes, these lack that part: {ends}'
        time.sleep(0.4)


def meanwhile() -> None:
    """What's written while a large save goes on is all there after it.

    Strokes that start before, during, and after it.
    """
    many, block = 16, (900, 400, 1500, 600)
    opened()
    favorite(3)
    pen(shade('p=0.4 t=66', *block))
    until(lambda: stamps(saved()) > 1, 'a save by itself', 40)
    tap('Undo')  # taking it out of the PDF again starts within a second
    pen(*(('p=0.5', (300 + 40 * i, 750), (300 + 40 * i, 850)) for i in range(many)), rest=0.1)
    whole()
    page = look(leave()[0])
    lost = [i for i in range(many) if ink(page, (290 + 40 * i, 760, 310 + 40 * i, 840)) < 5]
    assert not lost and ink(page, block) == 0, (lost, ink(page, block))


def button() -> None:
    """Check that the pen's button erases while it's held.

    Before and after a save, and the pen writes again after. Undo brings it back.
    """
    opened()
    pen(
        ('p=0.5', *LINE),
        ('p=0.5', (300, 700), (700, 700)),
        ('p=0.5 b', (500, 440), (500, 560)),
        ('p=0.5', (300, 800), (700, 800)),
    )
    shot('button')
    i = look(leave()[0])
    got = [ink(i, (290, y - 20, 710, y + 20)) for y in (500, 700, 800)]
    assert [n > 200 for n in got] == [False, True, True], got
    opened()
    pen(('p=0.5 b', (500, 660), (500, 740)))  # one that was saved
    tap('Undo')
    settle(1)
    pen(('p=0.5 b', (500, 760), (500, 840)))
    i = look(leave()[0])
    got = [ink(i, (290, y - 20, 710, y + 20)) for y in (500, 700, 800)]
    assert [n > 200 for n in got] == [False, True, False], got


def stays() -> None:
    """Check that a stroke stays when the pen's button is pressed in the middle of it.

    With each kind of pen: the eraser goes back over it and across another one, which goes. Undo
    takes the two back one by one, by what is saved each time. After Redo of both, the next press
    takes that stroke too.
    """
    rows = {1: 400, 3: 560, 5: 720}  # the pen, the pencil, and the highlighter

    def there(y: int, d: pymupdf.Document) -> tuple[bool, ...]:
        page = look(d[0])
        return tuple(ink(page, (x, y - 30, x + 220, y + 30)) > 40 for x in (290, 690))

    opened()
    for n, y in rows.items():
        favorite(1)
        pen(('p=0.5', (700, y), (900, y)))
        favorite(n)
        back = ((400, y), (800, y - 60), (800, y + 60))
        pen(('p=0.5 b=2', (300, y), (400, y), (500, y), *back))
        shot(f'stays.{n}')
        for step, its in (
            ('the button in the middle', (True, False)),
            ('Undo', (True, True)),
            ('Undo', (False, True)),
        ):
            if step == 'Undo':
                tap(step)
            until(
                lambda y=y, its=its: there(y, saved()) == its,
                f'pen {n}, {step}: saved with it {its[0]}, and the other one {its[1]}',
                30,
            )
        tap('Redo')
        tap('Redo')
        settle(1)
        pen(('p=0.5 b', (350, y - 60), (350, y + 60)))
    d = leave()
    left = {n: there(y, d) for n, y in rows.items()}
    assert not any(any(its) for its in left.values()), left


def stays_late() -> None:
    """Check the same while the app is too busy to look at what the pen does.

    Android then hands it all the places since the button at once. The eraser has gone over each of
    them, and the stroke still ends where the button was pressed.
    """
    rows = {1: 400, 3: 560, 5: 720}  # the pen, the pencil, and the highlighter
    opened()
    for n, y in rows.items():
        favorite(1)
        pen(('p=0.5', (700, y), (900, y)))
        favorite(n)
        back = ((400, y), (800, y - 60), (800, y + 60))
        app = sh(f'pidof {APP}').strip()
        sh(f'kill -STOP {app}')
        try:
            pen(('p=0.5 b=2', (300, y), (400, y), (500, y), *back), rest=0)
        finally:
            sh(f'kill -CONT {app}')
        settle(1.2)
        whole()
        shot(f'stays.late.{n}')
    page = look(leave()[0])
    for n, y in rows.items():
        kept, gone = (ink(page, (x, y - 30, to, y + 35)) for x, to in ((290, 510), (530, 910)))
        assert kept > 40 and gone < 5, f'pen {n}: {kept} of it is left, and {gone} past its end'
    head = (0, 0, page.width, round((230 - tablet.top) / tablet.pt))
    was = look(pymupdf.open(stream=paper())[0])
    assert same(page, was, head), 'words are marked that the highlighter never came near'


def has_ended(app: str) -> bool:
    """Whether the app with this process number has ended, and Android has dealt with that.

    Android hears of it only after the process is gone, and a busy tablet takes up to a second
    more. A wksht opened before then gets the screen of the app that ended. That one goes away
    right after, and the home screen stays.
    """
    if app in sh(f'pidof {APP}; true').split():
        return False
    screens = sh('dumpsys activity activities')
    return 'ACTIVITY MANAGER ACTIVITIES' in screens and f' {app}:{APP}/' not in screens


def dies() -> None:
    """End the app at any moment of the save that leaving it begins.

    What was saved before is always there, and the wksht is never half a file. What was written
    last is there from the moment that save is whole, also when it wasn't in its place yet.
    """
    rows: list[int] = []
    came: dict[float, bool] = {}

    def there(y: int) -> bool:
        return ink(look(saved()[0]), (290, y - 8, 910, y + 8)) > 40

    for n, after in enumerate((3, 0, 0.1, 0.15, 0.2, 0.4)):
        y = 300 + n * 50
        opened()
        pen(('p=0.5', (300, y), (900, y)))
        whole()
        app = sh(f'pidof {APP}').strip()
        sh(f'input keyevent HOME; sleep {after}; kill -9 {app}')
        until(lambda app=app: has_ended(app), 'the end of the app')
        now = {row: there(row) for row in rows}
        assert all(now.values()), f'ended after {after} s, what was saved before is gone: {now}'
        opened()  # one that was whole, but not in its place yet, gets there now
        leave()
        came[after] = there(y)
        if came[after]:
            rows.append(y)
        assert all(map(there, rows)), f'ended after {after} s, not all of it is there: {rows}'
    print('ended this long after leaving, in s, and whether the last line is there:', came)
    assert came[3], 'with all the time there is, what was written last is not there'


def ends_unsaved() -> None:
    """End the app a second after 20 strokes that no save has: all of them are there, once.

    The disk has each one as the pen lifts, so it doesn't matter how the app ends. The first time
    nothing of it has the time to do anything, and the second Android ends it as it does itself.
    """
    there = 0
    for n, how in enumerate((f'kill -9 $(pidof {APP})', f'am force-stop {APP}')):
        rows = [240 + 40 * k + 20 * n for k in range(20)]
        opened()
        pen(*(('p=0.5', (300, y), (900, y)) for y in rows), rest=0)
        time.sleep(1)
        app = sh(f'pidof {APP}').strip()
        sh(how)
        until(lambda app=app: has_ended(app), 'the end of the app')
        its = stamps_on(saved()[0])
        assert its == there, f'{its - there} of them were saved already, so this tries nothing'
        opened()  # they're put back, and leaving saves them
        page = leave()[0]
        there += len(rows)
        its = stamps_on(page)
        assert its == there, f'ended with {how}: {its} strokes are there, and not {there}'
        picture = look(page)
        gone = [y for y in rows if ink(picture, (290, y - 8, 910, y + 8)) <= 40]
        assert not gone, f'ended with {how}: these are gone: {gone}'
    assert not sh(f'ls /data/data/{APP}/files/journal').split(), 'something is left in the journal'


def eraser() -> None:
    """Check that the eraser takes away pencil shading too.

    Straight after it's drawn and after a save, and it never crashes on what's gone already.
    """
    opened()
    favorite(3)
    pen(shade('p=0.4 t=66', 400, 400, 700, 520))
    tap('Eraser')
    rub = shade('p=0.5', 380, 390, 720, 560, 12)
    pen(rub)
    pen(rub)
    d = leave()
    assert ink(look(d[0]), (380, 380, 720, 560)) == 0
    opened()
    favorite(3)
    pen(shade('p=0.4 t=66', 400, 400, 700, 520))
    was = sh(f'stat -c %Y.%s {ROOT}/{WKSHT}')
    until(lambda: sh(f'stat -c %Y.%s {ROOT}/{WKSHT}') != was, 'a save by itself', 30)
    settle(2)
    tap('Eraser')
    pen(rub)
    assert ink(look(leave()[0]), (380, 380, 720, 560)) == 0


def rub() -> None:
    """Check that a quick flick of the eraser takes everything it crosses.

    A large pencil stroke goes whole even after the wksht was closed, and one undo brings it all
    back.
    """
    opened()
    pen(('p=0.5', (300, 300), (1700, 300)), ('p=0.5', (300, 340), (1700, 340)))
    favorite(3)
    pen(shade('p=0.4 t=66', *BLOCK))
    leave()
    opened()
    parts = [(290, 290, 1710, 310), (290, 330, 1710, 350), BLOCK]
    tap('Eraser')
    pen(('p=0.5 v=90', (1000, 250), (1000, 500)))
    d = leave()
    got = [ink(look(d[0]), p) for p in parts]
    assert got == [0, 0, 0], f'left of the two lines and the pencil: {got}'
    push(paper(), f'{ROOT}/{WKSHT}')
    sh(f'am force-stop {APP}')
    opened()
    pen(('p=0.5', (300, 300), (1700, 300)))
    favorite(3)
    pen(shade('p=0.4 t=66', *BLOCK))
    tap('Eraser')
    pen(('p=0.5 v=90', (1000, 250), (1000, 500)))
    tap('Undo')
    settle(1.5)
    d = leave()
    assert ink(look(d[0]), parts[0]) > 500 and ink(look(d[0]), BLOCK) > 40_000


def flick() -> None:
    """Check that a flick of the eraser right before leaving still counts.

    However soon you leave, also on a page that takes a while to read. Several times, since it
    depends on the moment.
    """
    opened()
    pen(('p=0.5', (300, 300), (1700, 300)))
    favorite(3)
    pen(shade('p=0.4 t=66', *BLOCK))
    leave()
    full = local()
    (tablet.out / 'flick.pdf').write_bytes(full)
    left = []
    for _n in range(6):
        sh(f'am force-stop {APP}')
        push(full, f'{ROOT}/{WKSHT}')
        opened()
        tap('Eraser')
        pen(('p=0.5 v=90', (1000, 250), (1000, 500)), rest=0)
        d = leave()
        left.append([ink(look(d[0]), p) for p in ((290, 290, 1710, 310), BLOCK)])
    assert left == [[0, 0]] * 6, f'left of the line and the pencil, each time: {left}'


def edge() -> None:
    """Check that a stroke that goes past the page's edge goes on when it's back.

    And that a wide highlighter works right beside it.
    """
    opened()
    pen(
        ('p=0.5', (300, 300), (0, 300), (0, 600), (300, 600)),
        ('p=0.5', (1700, 300), (1919, 300), (1919, 600), (1700, 600)),
    )
    favorite(5)
    pen(('p=0.5', (4, 750), (4, 1000)))
    shot('edge')
    i = look(leave()[0])
    got = [ink(i, b) for b in ((100, 590, 290, 610), (1710, 590, 1850, 610), (0, 740, 40, 1010))]
    assert got[0] > 100 and got[1] > 70 and got[2] > 1000, got


def lasso() -> None:
    """Check that the lasso moves what it goes round, pen and pencil together.

    Undo puts it back, and redo moves it again.
    """
    opened()
    pen(('p=0.5', (420, 450), (580, 450)))
    favorite(3)
    pen(shade('p=0.5 t=66', 430, 500, 570, 560))
    favorite(1)
    pen(('p=0.5', (300, 800), (700, 800)))
    tap('Lasso')
    pen(
        ('p=0.5', (380, 400), (640, 400), (640, 620), (380, 620), (380, 400)),
        ('p=0.5', (500, 520), (1200, 620)),
    )
    shot('lasso')
    tap('Undo')
    settle(1)
    tap('Redo')
    settle(1)
    i = look(leave()[0])
    old, new, other = (
        ink(i, (380, 400, 640, 620)),
        ink(i, (1080, 500, 1340, 720)),
        ink(i, (290, 780, 710, 820)),
    )
    assert old == 0 and new > 1000 and other > 200, (old, new, other)


def around() -> None:
    """Check that the lasso picks only what it goes all the way around.

    Not a stroke it cuts through, even by its tip, and not one the open end leaves out. A loop
    whose end laps over its start still picks what's in the middle.
    """
    opened()
    pen(
        ('p=0.5', (400, 400), (600, 400)),
        ('p=0.5', (400, 480), (760, 480)),
        ('p=0.5', (400, 560), (600, 560)),
    )
    tap('Lasso')
    pen(
        (
            'p=0.5',
            (360, 360),
            (700, 360),
            (700, 600),
            (360, 600),
            (360, 360),
            (520, 360),
            (520, 590),
        ),
        ('p=0.5', (500, 440), (1300, 440)),
    )
    shot('around')
    favorite(1)
    pen(('p=0.5', (400, 800), (600, 800)), ('p=0.5', (400, 900), (600, 900)))
    tap(
        'Lasso'
        # left open on the right, where a straight line from its end to its start cuts the lower
        # stroke
    )
    pen(
        ('p=0.5', (640, 760), (360, 760), (360, 940), (500, 940)),
        ('p=0.5', (450, 800), (1250, 800)),
    )
    i = look(leave()[0])
    spots = {
        'first': (400, 400),
        'long': (400, 480),
        'third': (400, 560),
        'upper': (400, 800),
        'lower': (400, 900),
    }
    here = {n: ink(i, (x - 15, y - 15, x + 100, y + 15)) > 50 for n, (x, y) in spots.items()}
    there = {n: ink(i, (x + 785, y - 15, x + 900, y + 15)) > 50 for n, (x, y) in spots.items()}
    assert here == {'first': False, 'long': True, 'third': False, 'upper': False, 'lower': True}, (
        here
    )
    assert there == {n: not v for n, v in here.items()}, there


def room() -> None:
    """Check that all 18 favorites show at once on the user's own tablet.

    Each is as far from the next, then come the button for the next bar and the +. Nothing is over
    the bar, and the page starts right under it.
    """
    size(2560, 1600, 340)
    favorites = '|'.join(
        f'{k} {w} #{c}'
        for c in ('000000', 'E63938', 'FFFF00')
        for k, w in (
            ('PEN', 1),
            ('PENCIL', 1.5),
            ('HIGHLIGHTER', 24),
            ('PEN', 6),
            ('PENCIL', 5),
            ('HIGHLIGHTER', 60),
        )
    )
    sh(f'am force-stop {APP}')
    prefs('wksht.pens', favorites=f'{favorites}/PEN 2 #123456', set=3, tool='PEN')
    sh(f"am start -W -n {APP}/.WkshtActivity --es path {WKSHT} --es key '{KEY}' --ez vid true")
    until(lambda: bounds('Eraser'), 'the bar')
    settle(1)
    shot('room')
    x = dump()
    at = {
        html.unescape(n): [int(v) for v in b]
        for n, *b in re.findall(
            r'content-desc="([^"]+)"[^>]*bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"', x
        )
    }
    its = [next(b for n, b in at.items() if n.startswith(f'Favorite {k}: ')) for k in range(1, 19)]
    row = [
        at['Undo'],
        at['Redo'],
        at['Fit page height'],
        at['Fit page width'],
        at['Lasso'],
        at['Eraser'],
        *its,
        at['Swap favorites bars (1 of 2)'],
        at['Add a favorite pen'],
        at['Answers'],
        at['Hide what I wrote'],
        at['Menu'],
        at['Pages'],
    ]
    assert all(p[2] <= q[0] + 1 for p, q in itertools.pairwise(row)) and row[-1][2] <= tablet.w, (
        row
    )
    wide = [b[2] - b[0] for b in its]
    assert min(wide) >= 20 * 340 // 160 and max(wide) - min(wide) <= 1, wide
    assert all(b[1] == 0 and abs(b[3] - tablet.top) <= 1 for b in row), (tablet.top, row)


NEW = [
    'pen 1, #000000',
    'pen 1, #E63938',
    'highlighter 24, #C9D131',
    'highlighter 24, #4ABEB0',
] + [
    f'pencil 1.5, #{c}'
    for c in [
        'CB3439',
        'CF973C',
        'C9D131',
        '34CE38',
        '3533CC',
        '7F37C1',
        'C974A1',
        '855C3F',
        '5C8585',
        'A58C35',
    ]
]


def starts() -> None:
    """Return the bar the first time.

    Undo, redo, the two fits, lasso, then what scrolls: the eraser, the 14 pens to begin with, and
    the +. A second bar has the same with pens for its pencils. Favorites from before those came
    get both once, with your own pens after them. The pen in use is always one of them, also when
    it's removed.
    """

    def names() -> list[str]:
        x = dump()
        return [html.unescape(n) for n in re.findall(r'content-desc="([^"]+)"', x)]

    def pens() -> list[str]:
        got = {}
        for x in (
            (900, 1100),
            (1100, 500),
            (500, 1100),
        ):  # the bar scrolls: its start, its end, and back
            sh(f'input swipe {x[0]} 30 {x[1]} 30 400')
            settle(0.8)
            got.update(
                (int(m[1]), m[2]) for n in names() if (m := re.match(r'Favorite (\d+): (.*)', n))
            )
        assert sorted(got) == list(range(1, len(got) + 1)), got
        return [got[n] for n in sorted(got)]

    sh(f'am force-stop {APP}; rm -f /data/data/{APP}/shared_prefs/wksht.pens.xml')
    opened()
    all_ = names()
    want = [
        'Undo',
        'Redo',
        'Fit page height',
        'Fit page width',
        'Lasso',
        'Eraser',
        'Favorite 1: pen 1, #000000',
        'Swap favorites bars (1 of 2)',
        'Add a favorite pen',
        'Hide what I wrote',
        'Menu',
        'Pages',
    ]
    assert all_[0] == 'Done' and [n for n in all_ if n in want] == want and 'P.1/6' in screen(), (
        all_
    )
    assert pens() == NEW, pens()
    tap('Swap favorites bars (1 of 2)')
    assert pens() == [n.replace('pencil', 'pen') for n in NEW], pens()
    shot('starts.pens')
    tap('Swap favorites bars (2 of 2)')
    shot('starts')
    sh('input swipe 1100 30 500 30 400')  # to the eleventh, pink
    settle(0.8)
    favorite(11)
    pen(('p=0.9 t=66', (300, 600), (900, 600)))
    y = round((600 - tablet.top) / tablet.pt)
    r, g, b = (
        sum(p[k] for p in pixels(look(leave()[0]).crop((200, y - 12, 560, y + 13))))
        for k in range(3)
    )
    assert r > b > g, (r, g, b)

    sh(f'am force-stop {APP}')
    prefs(
        'wksht.pens',
        favorites='PEN 1 #000000|PEN 1 #DD0000|PENCIL 1.5 #2B2B2B|PENCIL 1.5 #D62828|PENCIL '
        '1.5 #1F5FD1|HIGHLIGHTER 24 #FFFF00|PEN 2 #123456',
        tool='PEN',
        PEN='PEN 1 #DD0000',
    )
    opened()
    assert pens() == [*NEW, 'pen 2, #123456'], pens()
    tap('Swap favorites bars (1 of 2)')
    assert pens() == [n.replace('pencil', 'pen') for n in NEW] + ['pen 2, #123456'], pens()
    tap('Swap favorites bars (2 of 2)')
    assert pens() == [*NEW, 'pen 2, #123456'], pens()
    favorite(1, change=True)
    tap('Remove')
    assert pens() == [*NEW[1:], 'pen 2, #123456'], pens()
    pen(('p=0.5', (300, 800), (700, 800)))
    leave()
    sh(f'am force-stop {APP}')
    opened()
    assert pens() == [*NEW[1:], 'pen 2, #123456'], 'the removed pen came back'
    i = look(leave()[0])
    r, g, b = min(
        (
            pixel(i, (round(500 / tablet.pt), round((800 - tablet.top) / tablet.pt) + k))
            for k in (-1, 0, 1)
        ),
        key=sum,
    )  # a line this thin can fall between two
    assert r > 180 and g < 110, (r, g, b)

"""What's only so at a phone's size. Part of tablet.py, which runs it."""

import re
from pathlib import PurePosixPath

from device import (
    APP,
    BKEY,
    BOOK,
    BWKSHT,
    FILM,
    KEY,
    PHONE,
    ROOT,
    WKSHT,
    phone,
    push,
    sh,
    shot,
    size,
    tablet,
    until,
)
from drive import drive
from kit import (
    AT,
    LINE,
    PAINT,
    at_ten,
    book_at,
    bounds,
    chapter,
    completed,
    favorite,
    fits_in,
    ink,
    kept,
    leave,
    local,
    look,
    more,
    movie,
    near,
    opened,
    page,
    pen,
    pixel,
    prefs,
    press,
    rainbow,
    red,
    says,
    screen,
    scroll,
    settle,
    stamps,
    stamps_on,
    tap,
    tap_first,
    tap_like,
    with_book,
)
from where import sure


@phone
def phone_pen() -> None:
    """Check that on a phone too the pen writes as soon as a wksht opens.

    With nothing tapped first, and a finger only moves the page. The eraser and the lasso stop when
    they're put away.
    """
    was = local()
    opened(tools=False)
    sh('input swipe 300 1500 700 1300 400')  # a finger
    settle(1)
    leave()
    assert local() == was, 'a finger wrote'
    opened(tools=False)
    pen(('p=0.5', *LINE))
    shot('phone.pen')
    d = leave()
    assert stamps(d) == 1 and ink(look(d[0]), AT) > 100, (
        f'the pen acted as a finger: {stamps(d)} strokes'
    )
    for n, tool in enumerate(('Eraser', 'Lasso'), 2):
        opened()
        tap(tool)
        tap('Pens')  # put away with it still in use
        settle(0.6)
        pen(('p=0.5', *LINE))  # over what's there: the eraser would take that away
        d = leave()
        assert stamps(d) == n, (tool, stamps(d))


@phone
def phone_wksht() -> None:
    """On a phone the pen writes as soon as a wksht opens, and a finger moves the page.

    Pens brings out the tools, and its menu has what the bar has no room for.
    """
    was = local()
    opened(tools=False)
    shot('phone.wksht')
    bar = fits_in('Fit page height', 'Fit page width', 'Pens', 'Menu', 'Hide what I wrote')
    assert not {'Undo', 'Eraser', 'Lasso', 'Vid', 'Completed'} & set(bar) and {
        'Done',
        'Answers',
    } <= set(bar), bar
    leave()
    assert local() == was, 'opening it changed it'

    opened(tools=False)
    tap('Menu')
    shot('phone.more')
    s = screen()
    assert all(w in s for w in ('Pages', 'Vid', 'Completed')) and 'Follow' not in s, s
    tap('Completed')
    assert completed()
    more('Completed')
    assert not completed()

    tap('Pens')
    settle(0.6)
    shot('phone.write')
    bar = fits_in(
        'Undo',
        'Redo',
        'Eraser',
        'Lasso',
        'Pens',
        'Menu',
        'Hide what I wrote',
        'Favorite 1: pen 1, #000000',
    )
    pen(('p=0.5', *LINE))
    tap('Pens')
    pen(('p=0.5', (300, 600), (700, 600)))  # put away again, it still writes
    d = leave()
    assert stamps(d) == 2 and ink(look(d[0]), AT) > 100, stamps(d)

    opened(tools=False)
    page(4)
    tap('Pens')
    favorite(2)
    settle(1)
    mid = (tablet.h + tablet.top) // 2 + 60
    pen(('p=0.5', (300, mid), (700, mid)))
    shot('phone.page.4')
    d = leave()
    assert [stamps_on(p) for p in d] == [2, 0, 0, 1, 0, 0], [stamps_on(p) for p in d]
    sh(f"am start -W -n {APP}/.WkshtActivity --es path {WKSHT} --es key '{KEY}' --ez vid true")
    settle(3)
    page(5)
    tap('Pens')
    settle(1)
    pen(('p=0.5', (300, mid), (700, mid)))
    size(*PHONE, wide=True)
    settle(1.5)
    shot('phone.wide')
    fits_in(
        'Undo',
        'Redo',
        'Eraser',
        'Lasso',
        'Pens',
        'Menu',
        'Hide what I wrote',
        'Favorite 1: pen 1, #000000',
    )
    tap('Pens')
    fits_in('Fit page height', 'Fit page width', 'Hide what I wrote', 'Pens', 'Menu')
    tap('Menu')
    fits_in('Pages')
    press('back')
    d = leave()
    assert [stamps_on(p) for p in d] == [2, 0, 0, 1, 1, 0], [stamps_on(p) for p in d]


@phone
def phone_vid() -> None:
    """On a phone the vid is docked: on top when it stands, beside the page on its side.

    Where you had it on a larger screen is still kept.
    """
    push(movie(), f'{ROOT}/{FILM}')
    prefs('vid.window', mode=0)
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
    opened(tools=False)
    more('Vid')
    until(lambda: red(pixel(shot(), (tablet.w // 2, tablet.top * 3))), 'the vid playing')
    tap('Pause')
    at_ten()
    v = until(lambda: bounds('Vid window'), 'the window')
    shot('phone.vid')
    assert (
        v[0] == 0 and v[2] == tablet.w and abs(v[1] - tablet.top) < 4 and v[3] < tablet.h * 0.6
    ), v
    fits_in('Pens', 'Menu', 'Close the vid')
    assert bounds('Dock the vid left') is None and bounds('Float the vid') is None, (
        'there is no other place for it'
    )
    sh(f'input swipe 300 {v[1] + 40} 300 {v[1] + 700} 500')
    assert bounds('Vid window') == v, 'it moved'
    e = sure(bounds('Resize the vid'))
    sh(
        f'input swipe {tablet.w // 2} {(e[1] + e[3]) // 2} {tablet.w // 2} '
        f'{(e[1] + e[3]) // 2 - 200} 600'
    )
    settle(0.5)
    n = sure(bounds('Vid window'))
    assert n[:3] == v[:3] and n[3] < v[3] - 100, (v, n)
    size(*PHONE, wide=True)
    settle(1.5)
    shot('phone.vid.wide')
    r = until(lambda: bounds('Vid window'), 'the window')
    assert r[2] == tablet.w and r[0] > tablet.w * 0.3 and r[3] == tablet.h, r
    tap('Dock the vid left')
    assert until(lambda: bounds('Vid window'), 'the window')[0] == 0
    press('back')
    size(*PHONE)
    chapter()
    fits_in()
    tap_first('Vids')
    until(
        lambda: tap_like('Resume at') or tap_like('Watch'), "the vid's button"
    )  # by itself, on the whole screen. Where the vid had come to 5 seconds, it goes on from there
    until(
        lambda: any(
            red(pixel(shot(), (tablet.w // 2, y)))
            for y in range(tablet.h // 5, tablet.h, tablet.h // 10)
        ),
        'the vid',
    )
    settle(1)
    shot('phone.vid.whole')
    fits_in('Back', 'Wksht', 'Play', '\N{MINUS SIGN}10 seconds', '+10 seconds', 'Full screen')
    size(*PHONE, wide=True)
    settle(1.5)
    shot('phone.vid.whole.wide')
    fits_in('Back', 'Play', 'Full screen')


@phone
def phone_reads() -> None:
    """Check that a book on a phone opens at its section.

    It says which page that is, though several fit on the screen.
    """
    push(rainbow(), f'{ROOT}/{BOOK}')
    chapter()
    shot('phone.chapter')
    fits_in()
    tap('Start at p. 3')
    says('P.3/6')
    assert near(
        pixel(shot('phone.reads'), (tablet.w // 2, (tablet.h + tablet.top) // 2)), PAINT[2]
    )
    fits_in('Search', 'Mark completed', 'Done')
    scroll(lambda: 'P.4/6' in screen())
    scroll(lambda: 'P.3/6' in screen(), up=False)
    press('back')
    drive()
    shot('phone.settings')
    fits_in('Done')


@phone
def phone_book() -> None:
    """On a phone the book is over the page, or beside it when the phone lies on its side."""
    with_book()
    opened(BWKSHT, BKEY, tools=False, vid=False)
    fits_in('Pens', 'Menu')
    page(2)
    more('Book')
    b = book_at(3)
    shot('phone.book')
    assert (
        b[0] == 0 and b[2] == tablet.w and abs(b[1] - tablet.top) < 4 and b[3] < tablet.h * 0.6
    ), b
    fits_in('Pens', 'Menu', 'Close the book')
    size(*PHONE, wide=True)
    settle(1.5)
    r = until(lambda: bounds('Book window'), 'the window')
    x = r[2] + 60 if r[0] == 0 else r[0] - 60

    def middle() -> bool:  # once the page has its new size, which takes a busy tablet a moment
        i = shot('phone.book.wide')
        return any(
            pixel(i, (x, y))[2] > 140 > pixel(i, (x, y))[1] + 60 for y in range(180, tablet.h // 2)
        )

    until(middle, 'page 2 in the middle', 8)
    book_at(3)
    assert r[3] == tablet.h and (r[0] == 0 or r[2] == tablet.w) and r[2] - r[0] < 0.6 * tablet.w, r
    leave(BWKSHT)
    kept = sh(f'cat /data/data/{APP}/shared_prefs/wksht.pages.xml')
    assert re.search(re.escape(PurePosixPath(BWKSHT).name) + r'" value="1"', kept), (
        f'turning the phone went to another page: {kept}'
    )

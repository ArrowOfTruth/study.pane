"""What's only so at a phone's size. Part of tablet.py, which runs it."""


def fits_in(*names):
    """Nothing on the screen goes past its sides, and what's on the same bar doesn't overlap. These are on it."""
    x = dump()
    got = [
        (html.unescape(d or t), *map(int, b))
        for t, d, *b in re.findall(
            r'<node[^>]* text="([^"]*)"[^>]* content-desc="([^"]*)"[^>]*bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"',
            x,
        )
        if t or d
    ]
    bar = sorted((g for g in got if g[4] <= TOP + 3), key=lambda g: g[1])
    got = [g for g in got if any(g[1:])]  # nothing of it shows: it's further down
    assert all(a >= 0 and c <= W and c > a for _, a, _, c, _ in got), [
        g for g in got if g[1] < 0 or g[3] > W or g[3] <= g[1]
    ]
    assert all(p[3] <= q[1] + 1 for p, q in zip(bar, bar[1:])), bar
    missing = set(names) - {g[0] for g in got}
    assert not missing, (missing, [g[0] for g in got])
    return [g[0] for g in bar]


@phone
def phone_pen():
    """On a phone too the pen writes as soon as a wksht opens, with nothing tapped first, and a finger only moves the page. The eraser and the lasso stop when they're put away."""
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
def phone_wksht():
    """On a phone the pen writes as soon as a wksht opens, and a finger moves the page. Pens brings out the tools, and its menu has what the bar has no room for."""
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
    s = shot('phone.more') and screen()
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
    mid = (H + TOP) // 2 + 60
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
def phone_vid():
    """On a phone the vid is docked: on top when it stands, beside the page on its side. Where you had it on a larger screen is still kept."""
    push(movie(), f'{ROOT}/{FILM}')
    prefs('vid.window', mode=0)
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
    opened(tools=False)
    more('Vid')
    until(lambda: red(shot().getpixel((W // 2, TOP * 3))), 'the vid playing')
    tap('Play or pause')
    v = until(lambda: bounds('Vid window'), 'the window')
    shot('phone.vid')
    assert v[0] == 0 and v[2] == W and abs(v[1] - TOP) < 4 and v[3] < H * 0.6, v
    fits_in('Pens', 'Menu', 'Close the vid')
    assert not bounds('Dock the vid left') and not bounds('Float the vid'), (
        'there is no other place for it'
    )
    sh(f'input swipe 300 {v[1] + 40} 300 {v[1] + 700} 500')
    assert bounds('Vid window') == v, 'it moved'
    e = bounds('Resize the vid')
    sh(f'input swipe {W // 2} {(e[1] + e[3]) // 2} {W // 2} {(e[1] + e[3]) // 2 - 200} 600')
    settle(0.5)
    n = bounds('Vid window')
    assert n[:3] == v[:3] and n[3] < v[3] - 100, (v, n)
    size(*PHONE, wide=True)
    settle(1.5)
    shot('phone.vid.wide')
    r = until(lambda: bounds('Vid window'), 'the window')
    assert r[2] == W and r[0] > W * 0.3 and r[3] == H, r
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
        lambda: any(red(shot().getpixel((W // 2, y))) for y in range(H // 5, H, H // 10)),
        'the vid',
    )
    settle(1)
    shot('phone.vid.whole')
    fits_in('Back', 'Wksht', 'Play or pause', '10 seconds back', '10 seconds ahead', 'Full screen')
    size(*PHONE, wide=True)
    settle(1.5)
    shot('phone.vid.whole.wide')
    fits_in('Back', 'Play or pause', 'Full screen')


@phone
def phone_reads():
    """A book on a phone opens at its section, and says which page that is, though several fit on the screen."""
    push(rainbow(), f'{ROOT}/{BOOK}')
    chapter()
    shot('phone.chapter')
    fits_in()
    tap('Start at p. 3')
    says('P.3/6')
    assert near(shot('phone.reads').getpixel((W // 2, (H + TOP) // 2)), PAINT[2])
    fits_in('Search', 'Mark completed', 'Done')
    scroll(lambda: 'P.4/6' in screen())
    scroll(lambda: 'P.3/6' in screen(), up=False)
    press('back')
    drive()
    shot('phone.settings')
    fits_in('Done')


@phone
def phone_book():
    """On a phone the book is over the page, or beside it when the phone lies on its side."""
    with_book()
    opened(BWKSHT, BKEY, tools=False, vid=False)
    fits_in('Pens', 'Menu')
    page(2)
    more('Book')
    b = book_at(3)
    shot('phone.book')
    assert b[0] == 0 and b[2] == W and abs(b[1] - TOP) < 4 and b[3] < H * 0.6, b
    fits_in('Pens', 'Menu', 'Close the book')
    size(*PHONE, wide=True)
    settle(1.5)
    r = until(lambda: bounds('Book window'), 'the window')
    x = r[2] + 60 if r[0] == 0 else r[0] - 60

    def middle():  # once the page has its new size, which takes a busy tablet a moment
        i = shot('phone.book.wide')
        return any(
            i.getpixel((x, y))[2] > 140 > i.getpixel((x, y))[1] + 60 for y in range(180, H // 2)
        )

    until(middle, 'page 2 in the middle', 8)
    book_at(3)
    assert r[3] == H and (r[0] == 0 or r[2] == W) and r[2] - r[0] < 0.6 * W, r
    leave(BWKSHT)
    kept = sh(f'cat /data/data/{APP}/shared_prefs/wksht.pages.xml')
    assert re.search(re.escape(os.path.basename(BWKSHT)) + r'" value="1"', kept), (
        f'turning the phone went to another page: {kept}'
    )

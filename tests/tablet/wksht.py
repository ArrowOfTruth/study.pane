"""The rest of the wksht screen: its pages, answers, bars, colors, sizes, and the vid beside it. Part of tablet.py, which runs it."""


def pages():
    """Keys turn the pages, writing lands on the page that's showing, and the wksht opens there again."""
    opened()
    press('right', 'right', 'right')
    settle(1); shot('pages')
    pen(('p=0.5', (300, 600), (700, 600)))
    press('right', 'left')
    d = leave()
    shown = [ink(look(p), (0, 300, W, 1100)) for p in d]
    assert [n > 100 for n in shown] == [False, False, False, True, False, False], shown
    sh(f'am force-stop {APP}')
    sh(f"am start -W -n {APP}/.WkshtActivity --es path {WKSHT} --es key '{KEY}'")
    time.sleep(4)
    pen(('p=0.5', (300, 700), (700, 700)))
    press('right')  # the first arrow after the pen counts too
    settle(1)
    pen(('p=0.5', (300, 800), (700, 800)))
    d = leave()
    shown = [ink(look(p), (0, 300, W, 1100)) for p in d]
    assert shown[3] > 400 and shown[4] > 100 and stamps(d) == 3, shown


def answers():
    """A shows the answers over the wksht, on the same page, where the pen can't write. A again hides them."""
    opened()
    bar = (round(0.6 * W), TOP + round((75 + (720 if small() else 0)) * PT) + (19 if small() else 0))  # on a phone, the first page's is under the pens, so the second's, after the gap
    press('A')
    r, g, b = until(lambda: (lambda p: p if p[1] > p[2] + 30 else None)(shot().getpixel(bar)), 'the green page', 10)
    pen(('p=0.5', *LINE))
    press('A')
    settle(1)
    r, g, b = shot().getpixel(bar)
    assert b > g + 40, (r, g, b)
    assert stamps(leave()) == 0


def done():
    """Completed, in the menu (or D), marks the vid done, and the main screen writes it down in this device's own progress file. Done (or Esc) saves and closes."""
    opened()
    press('D')
    assert completed()
    pen(('p=0.5', *LINE))
    press('esc')
    until(lambda: top() != 'WkshtActivity', 'Esc closing the wksht')
    assert ink(look(saved()[0]), AT) > 200, 'Esc should save first'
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


def colors():
    """A color typed as a hex code, taken with the keyboard's own Done, is the pencil's from then on, and its favorite's."""
    opened()
    press('3')
    press('C')
    tap('Any color')
    tap('Hex')
    sh('input keycombination 113 29; input text 0B8043; input keyevent 66')
    settle(1)
    shot('colors')
    if 'Hex' in dump():
        raise AssertionError('Done did not take the color')
    tap('Done')  # the pen's own box
    pen(('p=0.8 t=66', (300, 600), (900, 600)))
    i = look(leave()[0]).crop((round(314 / PT), round((600 - TOP) / PT) - 12, round(878 / PT), round((600 - TOP) / PT) + 13))
    r, g, b = (sum(p[k] for p in pixels(i)) / (i.width * i.height) for k in range(3))
    assert g > r + 15 and g > b + 8, (r, g, b)
    assert '#0B8043' in sh(f'cat /data/data/{APP}/shared_prefs/wksht.pens.xml').upper()


def mixes():
    """A pen of your own: its width, how much pressing does, and a color from the numbers or the spectrum. The colors used last are offered again."""
    opened()
    press('1')
    press('C')
    was = kept('wksht.pens')
    tap('Width, more')
    tap('Pressure sensitivity, for every pen, more')
    tap('Any color')
    for name, n in (('Red', 20), ('Green', 160), ('Blue', 300)):
        tap(name)
        sh(f'input keycombination 113 29; input text {n}')
    press_(66)
    assert 'Spectrum' in screen(), 'a number that is no color was taken'
    sh('input keycombination 113 29; input text 90; input keyevent 66')
    until(lambda: 'Spectrum' not in screen(), 'Done on the keyboard taking the color')
    tap('Any color')
    assert 'Recently used' in screen()
    tap('Spectrum')
    a, d = bounds('Hex'), next(tuple(map(int, m)) for m in re.findall(r'text="Spectrum"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump()))
    left, right = 2 * d[0] - d[2], d[2]  # it's the right one of two that are as wide
    tap_at(left + (right - left) // 3, d[3] + 40)  # a third of the way across is green, and near its top it's strong
    settle(0.7)
    g = until(lambda: re.search(r'text="#([0-9A-F]{6})"[^>]*content-desc="Hex"', dump()), 'its number')[1]
    r, g, b = (int(g[i:i + 2], 16) for i in (0, 2, 4))
    assert a and g > r + 60 and g > b + 60, (r, g, b)
    tap_last('Done')
    tap_last('Done')
    now = kept('wksht.pens')
    assert now['favorites'].split('|')[0] != was['favorites'].split('|')[0] and now['favorites'].split('|')[1:] == was['favorites'].split('|')[1:], now['favorites']
    assert now['recent'].split()[1] == '#14A05A' and now['spectrum'] == 'true', now
    pen(('p=0.5', *LINE))
    mine, rest = now['favorites'].split('|')[0], now['favorites'].split('|')[1:]
    tap(re.search(r'content-desc="(Favorite 1: [^"]*)"', dump())[1])  # the one in use opens, to be changed
    tap('Move ▶')
    assert kept('wksht.pens')['favorites'].split('|') == [rest[0], mine, *rest[1:]]
    press('C')
    tap('Remove')
    assert kept('wksht.pens')['favorites'].split('|') == rest
    press_(72)  # ], and [ twice: the next one, and the two before it
    press_(71)
    press_(71)
    press('C')
    tap('Any color')
    assert 'Recently used' in screen()
    tap_last('Cancel')
    tap_last('Cancel')
    assert kept('wksht.pens')['favorites'].split('|') == rest, 'Cancel changed something'
    assert ink(look(leave()[0]), AT) > 200


def goes():
    """G lists the wksht's slides, says which have writing and where you are, and goes to the one you pick."""
    opened()
    press('right')
    pen(('p=0.5', *LINE))
    press('G')
    s = says('written on')
    assert "you're here" in s and s.count('written on') == 1 and all(f'Slide {n}' in s for n in range(2, 7)), s
    tap_first('Slide 5')
    until(lambda: 'Go to' not in screen(), 'the list closing')
    pen(('p=0.5', *LINE))
    assert [stamps_on(p) for p in leave()] == [0, 1, 0, 0, 1, 0]


def tries():
    """Try the pen, in Settings: what's written goes on a copy, never on a wksht."""
    sh(f'rm -rf /data/data/{APP}/files/pen.test; am start -W -n {APP}/.DriveActivity')
    was = here()
    tap('Try the pen')
    until(lambda: top() == 'WkshtActivity' and (lambda p: p[2] > p[1] + 40)(shot().getpixel((round(0.6 * W), TOP + round(75 * PT)))), 'the copy')
    settle(1)
    pen(('p=0.5', *LINE))
    press('back')
    until(lambda: top() != 'WkshtActivity', 'leaving it')
    d = pymupdf.open(stream=adb('exec-out', f'cat /data/data/{APP}/files/pen.test/pen.test.wksht.pdf'), filetype='pdf')
    assert stamps(d) == 1 and {k: v for k, v in here().items() if k.endswith('.pdf')} == {k: v for k, v in was.items() if k.endswith('.pdf')}, 'a real wksht changed'


def captions():
    """What a vid says: captions straight on the picture, white with a black edge, as large as you choose or off, and the transcript beside it, where a tap goes to that line and the search finds one."""
    lines = [[1, 9, 'The flyer holds the reel, and the wind', 1], [9, 19, 'does the rest.'], [21, 30, 'The bridle sets the angle', 1], [30, 39, 'of the whole kite.']]
    push(json.dumps({'format': 1, 'captions': lines}), f'{ROOT}/{SAID}')
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: SAID in kept('vids').get('all', '').replace('\\/', '/'), 'the list of vids')
    sh(f"am start -W -n {APP}/.VidActivity --es key '{KEY}'")
    at = lambda: int(until(lambda: re.search(r'0:(\d\d) / 0:40', screen()), 'where it is')[1])
    says('0:40')
    press('K')
    for _ in range(at() // 10 + 1):
        press('J')
    press_(22)  # to 10 seconds
    says('does the rest.')
    where = until(lambda: bounds('The vid. Tap to play or pause'), 'the vid')
    high = min(where[3] - where[1], (where[2] - where[0]) * 9 // 16)
    box = where[0] + W // 20, (where[1] + where[3]) // 2 + high // 5, where[2] - W // 20, (where[1] + where[3]) // 2 + high // 2

    def letters(name):  # how much of the picture's lower part is white, and how much of it black, on the red
        px = list(shot(name).crop(box).get_flattened_data())
        return sum(min(p[:3]) > 225 for p in px), sum(max(p[:3]) < 40 for p in px)
    white, black = letters('captions')
    assert white > 150 and black > 150, (white, black)
    assert black < 6 * white, f'a bar behind them? {white} white, {black} black'
    press_(70)  # =
    larger = letters('captions.large')
    press_(69)  # -
    press_(69)
    smaller = letters('captions.small')
    assert larger[0] > 1.4 * white and smaller[0] < 0.8 * white, (smaller, white, larger)
    press('X')
    assert max(letters('captions.off')) < 20 and 'does the rest.' not in screen(), 'X turns them off'
    tap('Captions')
    says('Largest')
    shot('captions.menu')
    tap('Largest')
    says('does the rest.')
    assert letters('captions.largest')[0] > larger[0]
    tap('Transcript')
    says('The flyer holds the reel, and the wind does the rest.')
    says('The bridle sets the angle of the whole kite.')
    settle(0.7)
    shot('transcript')
    fits_in('Transcript', 'Captions', 'Search what is said')
    tap('0:21')
    until(lambda: at() == 21, 'where that is said')
    tap('Search what is said')
    type_('reel')
    says('1 line')
    assert 'The bridle sets the angle of the whole kite.' not in screen(), 'only what the search finds'
    shot('transcript.search')
    press('esc', 'esc')
    says('The bridle sets the angle of the whole kite.')
    assert at() == 21, 'what is typed is no key'
    tap('Close the transcript')
    until(lambda: 'of the whole kite' not in screen(), 'the transcript put away')
    press('esc')


def plays():
    """A vid by itself: its keys and buttons, how fast it plays, marking it, its wksht beside it, and what it says when there's nothing to play."""
    watch = lambda key: (sh(f"am start -W -n {APP}/.VidActivity --es key '{key}'"), settle(1))
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
    watch(KEY2)
    says("There's no saved copy of this vid.")
    assert shot().convert('L').crop((W // 4, H // 3, W * 3 // 4, H * 2 // 3)).getextrema()[1] > 200, "it can't be read on the black"
    sh(f'rm {ROOT}/{FILM}')  # with the first one still open: the main screen would list the files again
    watch(KEY)
    says("This vid isn't on this device. Sign in to OneDrive")
    push(movie(), f'{ROOT}/{FILM}')
    press('esc')
    watch(KEY)
    until(lambda: red(shot().getpixel((W // 2, H // 2))), 'the vid')
    press('K')
    at = lambda: int(until(lambda: re.search(r'0:(\d\d) / 0:40', screen()), 'where it is')[1])
    press('J')
    press_(22)  # the right arrow, then the button, 10 seconds each
    tap('10 seconds ahead')
    assert at() == 20
    fits_in('Done', 'Wksht', 'Completed', 'Play or pause', '10 seconds back', 'Speed')
    shot('vid.alone')
    press_(21)
    tap('10 seconds back')
    assert at() == 0
    speed = lambda: re.search(r'text="([\d.]+)×"', dump())[1]
    sh('input keycombination 59 56')
    until(lambda: float(speed()) > 1, 'it playing faster')
    sh('input keycombination 59 55; input keycombination 59 55')
    until(lambda: float(speed()) < 1, 'it playing slower')
    press('D')
    says('✓ Completed')
    press('D')
    until(lambda: '✓' not in screen(), 'not completed')
    for _ in range(4):
        press_(22)  # the last one stops right before the end
    press('K')
    until(lambda: '0:40 / 0:40' in screen(), 'its end')
    press('K')  # again from the start
    until(lambda: red(shot().getpixel((W // 2, H // 2))), 'the start of it')
    press('K')
    press('P')
    until(lambda: top() == 'WkshtActivity' and bounds('Vid window'), 'its wksht, with the vid')


@phone
def drops():
    """The menu is a drop-down under its button, with what the bar has no room for, and what's on filled in. M opens and closes it, a tap beside it closes it, and
    another key there does what it always does. It has no title and no Close, and the page under it stays where it is."""
    opened(tools=False)
    before = shot()
    tap('Menu')
    s = shot('more')
    x = dump()
    rows = [(html.unescape(t), on == 'true', *map(int, b)) for t, on, *b in re.findall(r'<node[^>]* text="([^"]+)"[^>]* selected="(\w+)"[^>]*bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"', x)]
    assert [r[0] for r in rows] == ['Pages', 'Vid', 'Completed'] and not any(r[1] for r in rows), rows
    assert all(r[4] > W * 0.7 and r[3] >= TOP - 40 and r[5] - r[3] >= 47 * PHONE[2] // 160 for r in rows) and rows[-1][5] < H / 2, rows
    assert same(before, s, (0, TOP, W // 3, H)), 'the page moved, or got darker'
    press('M')
    assert 'Completed' not in screen()
    press('M')
    press('D')  # a key of the wksht's own
    settle(0.7)
    assert 'Vid' not in screen(), 'the list should be closed'
    tap('Menu')
    x = dump()
    assert re.search(r'text="Completed"[^>]* selected="true"', x), 'it is completed'
    tap_at(300, H // 2)
    settle(0.7)
    assert 'Vid' not in screen() and top() == 'WkshtActivity'
    d = leave()
    assert stamps(d) == 0


def bars():
    """Several favorites bars: made, swapped with the button or a key, each with the pen last used on it, kept after a restart, and removed. The first keeps its pens throughout."""
    opened()
    press('2')
    tap('Add another favorites bar')
    tap('New bar, empty')
    tap('Add a favorite pen')
    tap('Add')
    shot('bars.2')
    assert bounds('Swap favorites bars (2 of 2)') and bounds('Favorite 1: pen 3, #DD0000') and not bounds('Favorite 2: pen 3, #DD0000')
    press('C')
    tap('Any color')
    tap('Hex')
    sh('input keycombination 113 29; input text 0B8043; input keyevent 66')
    settle(1)
    tap('Done')
    pen(('p=0.5', (300, 300), (700, 300)))  # green, on bar 2
    tap('Swap favorites bars (2 of 2)')
    shot('bars.1')
    assert bounds('Swap favorites bars (1 of 2)') and bounds('Favorite 5: highlighter 24, #FFFF00')
    pen(('p=0.5', (300, 400), (700, 400)))  # red, the last one there
    press('B')
    pen(('p=0.5', (300, 500), (700, 500)))  # green again
    leave()
    sh(f'am force-stop {APP}')
    opened()
    pen(('p=0.5', (300, 600), (700, 600)))  # and after a restart
    sh('input keycombination 59 30')
    tap('Remove this bar')
    tap_last('Remove')
    assert bounds('Add another favorites bar') and bounds('Favorite 5: highlighter 24, #FFFF00')
    pen(('p=0.5', (300, 700), (700, 700)))
    i = look(leave()[0])
    got = [min((i.getpixel((round(500 / PT), round((y - TOP) / PT) + k)) for k in (-1, 0, 1)), key=sum) for y in (300, 400, 500, 600, 700)]
    assert [('g' if g > r + 40 else 'r' if r > g + 40 else '?') for r, g, b in got] == list('grggr'), got


def hides():
    """H hides what you wrote, on the screen only, and brings it back."""
    opened()
    blank = shot()
    pen(('p=0.5', *LINE))
    press('H')
    settle(1)
    until(lambda: same(blank, shot(), (0, 80, W, 1100)), 'hiding it', 8)
    press('H')
    settle(1)
    until(lambda: not same(blank, shot(), AT), 'showing it again', 8)
    assert ink(look(leave()[0]), AT) > 200


def fits():
    """Fit page height and fit page width, on the bar right after Redo and by key: the tablet is held upright, where the two differ most. The page fills
    the screen that way, the page in the middle stays, and the pen still writes where it touches."""
    sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1')
    try:
        until(lambda: shot().size == (H, W), 'the screen turned upright')
        sh(f"am start -W -n {APP}/.WkshtActivity --es path {WKSHT} --es key '{KEY}' --ez vid true")

        bar = TOP  # one line, upright too

        def bars(x=H // 2):
            """The pages' purple title bars down the middle of the screen: where each starts, and how high it is."""
            i, runs = shot(), []
            for y in range(bar, W):
                p = i.getpixel((x, y))
                if p[2] > p[1] + 40 and p[2] > p[0]:
                    if runs and sum(runs[-1]) == y:
                        runs[-1][1] += 1
                    else:
                        runs.append([y, 1])
            return [b for b in runs if b[1] > 20]
        about = lambda a, b, by=3: abs(a - b) <= by
        until(bars, 'the wksht on the screen')
        settle(1)
        spots = {n: [int(v) for v in b] for n, *b in re.findall(r'content-desc="(Undo|Redo|Fit page height|Fit page width|Eraser)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump())}
        assert sorted(spots, key=lambda n: spots[n][0]) == ['Undo', 'Redo', 'Fit page height', 'Fit page width', 'Eraser'] and len({b[1] for b in spots.values()}) == 1, spots
        room, wide, tall = W - bar, H / 1224, (W - bar) / 720  # what's under the bar, and how big a point is for each fit

        tap('Fit page height')
        settle(1)
        b = bars()
        shot('fit.height')
        assert len(b) == 1 and about(b[0][0], bar + 57.5 * tall) and about(b[0][1], 35 * tall), b
        # a line from (px, py) on the upright screen, in the pen's own places, which don't turn with it
        turned = lambda x, y: (W - 1 - y, x)
        pen(('p=0.5', turned(400, 1000), turned(800, 1000)))
        settle(1)
        shot('fit.written')
        press('right')
        press('right')
        settle(1)
        press('T')
        settle(1)
        b = bars()
        assert len(b) == 1 and about(b[0][0], bar + 57.5 * tall), f'page 3 should fill the screen: {b}'

        press('W')
        settle(1)
        b = bars()
        shot('fit.width')
        assert all(about(x[1], 35 * wide) for x in b) and any(about(x[0], bar + (room - 720 * wide) / 2 + 57.5 * wide) for x in b), b
        i = shot()
        assert all(min(i.getpixel((x, W // 2 + 60))) > 240 for x in (3, H - 4)), 'the page should reach both sides'
        tap('Fit page width')
        settle(1)
        assert bars() == b, 'fitting again changes nothing'
        d = leave()
        i = look(d[0])
        left = (1224 * tall - H) / 2  # fitted by height, the middle of the page is in the middle of the screen
        x1, x2, y = (400 + left) / tall, (800 + left) / tall, (1000 - bar) / tall
        dark = [(x, yy) for yy in range(100, 720) for x in range(1224) if min(i.getpixel((x, yy))) < 200]
        assert dark and about(min(p[0] for p in dark), x1, 5) and about(max(p[0] for p in dark), x2, 5) and all(about(p[1], y, 5) for p in dark), (min(dark), max(dark), x1, x2, y)
        assert not stamps_on(d[2]), 'nothing else was written'
    finally:
        sh('settings put system user_rotation 0')
        until(lambda: shot().size == (W, H), 'the screen turned back')


def long():
    """An 80-page wksht: what's written just before leaving is saved, page by page, and leaving is quick."""
    push(paper(80), f'{ROOT}/{WKSHT}')
    opened()
    for n in range(3):
        pen(*[('p=0.5', (300, y), (900, y)) for y in range(300, 1000, 100)])
        press('right')
    pen(('p=0.5', *LINE))
    start = time.time()
    d = leave()
    took = time.time() - start
    assert len(d) == 80 and stamps(d) == 22 and [bool(ink(look(d[n]), (0, 300, W, 1100))) for n in range(5)] == [True] * 4 + [False], stamps(d)
    assert took < 6, f'leaving took {took:.1f} s'


def outside():
    """A wksht that changed on another device while it was open: both are kept."""
    opened()
    pen(('p=0.5', *LINE))
    push(paper(title='CHANGED'), f'{ROOT}/{WKSHT}')
    d = leave()
    assert 'CHANGED' in d[0].get_text() and stamps(d) == 0
    both = [f for f in sh(f'ls {ROOT}/{os.path.dirname(WKSHT)}').split() if '.part.01.' in f]
    assert len(both) == 2, both
    mine = next(f for f in both if f != os.path.basename(WKSHT))
    assert stamps(saved(f'{os.path.dirname(WKSHT)}/{mine}')) == 1


def remembers():
    """The pen used last, the favorites, and hidden ink's way back are there after a restart."""
    opened()
    press('2')
    leave()
    sh(f'am force-stop {APP}')
    opened()
    pen(('p=0.5', *LINE))
    i = look(leave()[0])
    r, g, b = i.getpixel((round(500 / PT), round((500 - TOP) / PT)))
    assert r > 180 and g < 90, (r, g, b)


def vid():
    """The vid's window on a wksht: it floats where you drag it, docks beside the page or over it, and gets larger and smaller. The page turns with it, and how far you got is kept."""
    push(movie(), f'{ROOT}/{FILM}')
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: FILM in kept('vids').get('all', ''), 'the list of vids')
    opened()
    more('Vid')
    until(lambda: any(red(shot().getpixel((x, y))) for x, y in ((1500, 300), (1500, 400))), 'the vid playing')
    press('K')  # so the screen can be read
    f = until(lambda: bounds('Vid window'), 'the window')
    shot('vid.float')
    assert f[0] > 900 and f[1] >= TOP and 600 < f[2] - f[0] < 900, f
    assert abs((f[2] - f[0]) * 9 / 16 + 144 - (f[3] - f[1])) < 6, f'it should keep the shape of the vid: {f}'

    x, y = f[0] + 100, f[1] + 30
    drag(x, y, x - 700, y + 300)
    g = until(lambda: bounds('Vid window'), 'the window')
    assert abs(g[0] - f[0] + 700) < 12 and abs(g[1] - f[1] - 300) < 12 and g[2] - g[0] == f[2] - f[0], (f, g)
    c = bounds('Resize the vid')
    drag((c[0] + c[2]) // 2, (c[1] + c[3]) // 2, (c[0] + c[2]) // 2 - 200, (c[1] + c[3]) // 2 - 110)
    h = until(lambda: bounds('Vid window'), 'the window')
    assert abs(g[2] - g[0] - 200 - (h[2] - h[0])) < 12 and h[:2] == g[:2], (g, h)

    tap('Dock the vid left')
    settle(1)
    d = bounds('Vid window')
    shot('vid.left')
    assert d[0] == 0 and d[1] in range(TOP - 3, TOP + 4) and abs(d[2] - 0.4 * W) < 4 and d[3] == H, d
    e = bounds('Resize the vid')
    drag((e[0] + e[2]) // 2, 700, (e[0] + e[2]) // 2 + 190, 700)
    d2 = until(lambda: bounds('Vid window'), 'the window')
    assert abs(d2[2] - d[2] - 190) < 12, (d, d2)
    tap('Dock the vid right')
    r = until(lambda: bounds('Vid window'), 'the window')
    assert r[2] == W and abs(r[2] - r[0] - (d2[2] - d2[0])) < 4, r
    tap('Dock the vid on top')
    t = until(lambda: bounds('Vid window'), 'the window')
    shot('vid.top')
    assert t[0] == 0 and t[2] == W and t[3] < H - 200, t
    tap('Close the vid')
    until(lambda: not bounds('Vid window'), 'the window closed')
    press('P')
    press('K')
    assert until(lambda: bounds('Vid window'), 'the window') == t, 'it should open where it was'
    tap('Dock the vid right')
    r = bounds('Vid window')

    press('J')  # from the start, however long the vid played before
    sh('input keycombination 59 40')  # 10 seconds on is page 2
    sh(f"input keyevent {KEYS['K']}; sleep 5; input keyevent {KEYS['K']}")  # both from the tablet itself, so a slow computer doesn't make it play longer
    settle(1)
    s = until(lambda: re.search(r'0:(\d\d) / 0:40', screen()), 'where it is')
    assert 11 <= int(s[1]) <= 19, s[0]
    pen(('p=0.5', (200, 600), (600, 600)))
    shot('vid.page.2')
    press('J')
    press('J')
    settle(1)
    assert '0:00 / 0:40' in screen()
    press('back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    d = saved()
    d.save(out / 'vid.pdf')
    assert [stamps_on(p) for p in d][:3] == [0, 1, 0], [stamps_on(p) for p in d]
    f = f'{ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.json'
    def place():
        t = sh(f'cat {f} 2>/dev/null').strip()
        i = json.loads(t)['items'].get(KEY.split('|')[1], {}) if t else {}
        return i if i.get('at', 99) < 1 else None
    j = until(place, 'the place it was left at, in the progress file')
    played = sum(b - a for a, b in j['watched'])
    assert abs(j['length'] - 40) < 0.5 and 4 < played < 20 and j['at'] < 1 and not any(a < 9 < b for a, b in j['watched']), j

    tap('Watch')  # by itself, on the whole screen
    until(lambda: red(shot().getpixel((W // 2, H // 2))), 'the vid')
    press('K')  # it's 40 seconds long: on a slow computer it would play to its end, which starts it over the next time
    for k in 'JJJJLLL':  # from the start, to 30 seconds
        press(k)
    until(lambda: blue(shot().getpixel((W // 2, H // 2))), 'the second half')
    press('esc')
    until(lambda: top() == 'MainActivity', 'the main screen')
    until(lambda: json.loads(sh(f'cat {f}'))['items'][KEY.split('|')[1]]['at'] > 25, 'the new place')
    says('Resume')

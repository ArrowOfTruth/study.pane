"""Books, study guides, and maps: reading them, the pen in them, and following the computer.

Part of tablet.py, which runs it.
"""

import contextlib
import datetime as dt
import html
import json
import os
import re
import subprocess
import threading
import time
import urllib.parse
from collections.abc import Callable, Generator
from pathlib import Path
from typing import Any, cast

from device import (
    APP,
    BKEY,
    BOOK,
    BWKSHT,
    KEY,
    KEY2,
    MADE_UP,
    ROOT,
    VID2,
    WKSHT,
    adb,
    push,
    sh,
    shot,
    small,
    tablet,
    until,
)
from kit import (
    PAINT,
    book_at,
    bounds,
    chapter,
    closes,
    completed,
    dates_say,
    drag,
    dump,
    fits_in,
    here,
    ink,
    leave,
    local,
    look,
    md5,
    more,
    near,
    one_day,
    opened,
    page,
    pen,
    pick,
    pixel,
    prefs,
    press,
    rainbow,
    same,
    saved,
    says,
    screen,
    scroll,
    settle,
    stamps,
    stamps_on,
    tap,
    tap_at,
    tap_first,
    tap_like,
    today,
    top,
    with_book,
)
from where import sure

PANE = Path(__file__).resolve().parents[3]


@contextlib.contextmanager
def computer() -> Generator[Callable[[str, str, int], object]]:
    """Return the pane on a computer, as far as the tablet can tell.

    What it says is open is sent the way follow.ts does.
    """
    js = (
        "const fs = require('fs'); "
        'const { Follow } = require('
        f'{json.dumps((PANE / "apps/windows/follow.ts").as_posix())}); '
        'const f = new Follow(process.argv[1], () => { '
        "try { return JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) } "
        'catch { return null } }); '
        'f.start(); setInterval(() => f.tell(), 500)'
    )
    link, now = tablet.out / 'link', tablet.out / 'now.json'
    now.write_text('null')
    port = 40000 + int(
        tablet.device.split('-')[1]
    )  # one for each virtual tablet, since several are tested at once
    adb('emu', 'redir', 'add', f'udp:{port}:47402', check=False)
    pane = subprocess.Popen(
        ['node', '-e', js, str(link), str(now)],
        env={**os.environ, 'STUDY_PANE_FOLLOW': f'127.0.0.1:{port}'},
    )
    try:
        until((link / 'key.json').exists, 'a key')
        push(
            (link / 'key.json').read_bytes(), f'{ROOT}/study.pane/cloud.sync/tablet/link/key.json'
        )
        yield lambda key, path, page: now.write_text(
            json.dumps({'key': key, 'path': path, 'page': page, 'done': False})
        )
    finally:
        pane.kill()
        adb('emu', 'redir', 'del', f'udp:{port}', check=False)


def follows() -> None:
    """Check that a vid opened on the computer brings up its wksht.

    Pages turn with it, and another vid's wksht takes over once the pen rests.
    """
    with computer() as say:
        sh(f'am start -W -n {APP}/.MainActivity')
        time.sleep(3)
        assert top() == 'MainActivity'
        say(KEY, WKSHT, 3)
        until(lambda: top() == 'WkshtActivity', "the vid's wksht")
        time.sleep(4)
        pen(('p=0.5', (300, 600), (700, 600)))
        threading.Timer(3, say, (KEY, WKSHT, 5)).start()
        pen(
            *[('p=0.5', (300, y), (1300, y)) for y in range(640, 1000, 30)]
        )  # the pen is at work: the page waits
        shot('follows.writing')
        time.sleep(5)
        pen(('p=0.5', (300, 600), (700, 600)))
        time.sleep(4)
        shot('follows')
        say(KEY2, VID2, 2)
        until(lambda: stamps(saved()) == 14, 'the first wksht saved')
        d = saved()
        assert [ink(look(p), (0, 300, tablet.w, 1100)) > 100 for p in d] == [
            False,
            False,
            True,
            False,
            True,
            False,
        ]
        assert ink(look(d[4]), (0, 300, tablet.w, 1100)) < 700, 'the page turned under the pen'
        time.sleep(4)
        pen(('p=0.5', (300, 600), (700, 600)))
        d = leave(VID2)
        assert ink(look(d[1]), (0, 300, tablet.w, 1100)) > 100
        time.sleep(3)
        assert top() == 'MainActivity', 'it came back after you left it'
        assert re.search(
            r'"\d+\.\d+\.\d+\.\d+"', sh(f'cat {ROOT}/study.pane/cloud.sync/tablet/link/at.*.json')
        ), 'no address left for the computer'


def book() -> None:
    """Check the book beside its wksht.

    Turn either one, and the other goes to the same part. It's there again the next time, and opens
    from the book itself too.
    """
    with_book()
    opened(BWKSHT, BKEY, vid=False)
    more('Book')
    b = book_at(1)
    shot('book')
    assert b[0] == 0 and abs(b[2] - tablet.w / 2) < 4 and b[3] == tablet.h, b
    page(2)
    book_at(3)
    page(3)
    book_at(3)  # still about page 3
    page(5)
    book_at(5)
    page(3)
    book_at(3)

    def on(n: int) -> None:  # a finger moves the book, until this page is in its middle
        x = (b[0] + b[2]) // 2
        for _ in range(20):
            if near(pixel(shot(), (x, (b[1] + b[3]) // 2)), PAINT[n - 1]):
                return
            drag(x, b[3] - 300, x, b[3] - 480)

    on(4)
    book_at(4)
    says('P.4/6')  # the wksht comes after it, once the book rests
    line = ('p=0.5', (1150, 640), (1500, 640))  # on the page in the middle
    pen(line)
    page(3)
    book_at(3)
    more('Follow the book')  # not following: each stays
    on(4)
    book_at(4)
    time.sleep(1.5)  # longer than the wksht would take to come
    pen(line)
    more('Follow the book')
    tap('Completed')  # the section, in the book's window
    says('✓ Completed')
    shot('book.section')
    tap('Dock the book right')
    b = until(lambda: bounds('Book window'), 'the window')
    assert b[2] == tablet.w and b[0] > 0.45 * tablet.w, b
    d = leave(BWKSHT)
    its = [stamps_on(p) for p in d]
    assert its == [0, 0, 1, 1, 0, 0], f'a stroke on page 4, and one on page 3: {its}'
    f = f'{ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.json'
    until(
        lambda: (
            json.loads(sh(f'cat {f} 2>/dev/null') or '{"items":{}}')['items']
            .get('r2', {})
            .get('done')
        ),
        'the section marked completed',
    )

    sh(f"am start -W -n {APP}/.WkshtActivity --es path {BWKSHT} --es key '{BKEY}' --ez vid false")
    assert until(lambda: bounds('Book window'), 'the book, still there') == b
    tap('Close the book')
    until(lambda: bounds('Book window') is None, 'the window closed')
    press('back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    tap('Start at p. 3')  # from the book
    until(lambda: top() == 'ReadActivity', 'the book')
    says('P.3/6')
    tap('Wksht')
    until(lambda: top() == 'WkshtActivity', 'its wksht')
    book_at(3)
    settle(1)
    says('P.2/6')  # where the section starts, and not where the wksht was the last time
    pen(('p=0.5', (200, 640), (600, 640)))
    shot('book.from.it')
    d = leave(BWKSHT)
    its = [stamps_on(p) for p in d]
    assert its == [0, 1, 1, 1, 0, 0], f'then one on page 2, opened from the book: {its}'
    until(lambda: top() == 'MainActivity', 'the main screen')
    assert here()[BOOK] == md5(rainbow(612, 792))


def sections() -> None:
    """Return a book's section has its own part of the wksht.

    It opens there, and Completed in its menu is the section's. The book opens again at the page
    you stopped at.
    """
    with_book()
    chapter()
    says('The second section')
    x = dump()
    b = [
        tuple(map(int, m))
        for m in re.findall(
            r'(?:text|content-desc)="Wksht"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x
        )
    ]
    assert len(b) >= 2, x[:3000]
    y = int(sure(re.search(r'text="[^"]*The second section"[^>]*bounds="\[\d+,(\d+)\]', x))[1])
    b = min(b, key=lambda t: abs(t[1] - y))  # the second section's
    tap_at((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
    until(lambda: top() == 'WkshtActivity', 'its part of the wksht')
    says('P.4/6')
    shot('sections')
    more('Completed')
    assert completed()
    page(2)
    assert not completed()  # the first section's part
    press('back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    f = f'{ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.json'

    def its(i: str) -> dict[str, Any]:
        return json.loads(sh(f'cat {f} 2>/dev/null') or '{"items":{}}')['items'].get(i, {})

    until(
        lambda: its('r2').get('done') and not its('r1').get('done'),
        'only the second section marked completed',
    )
    snap = json.loads(sh(f'cat {ROOT}/study.pane/cloud.sync/tablet/snapshot.json'))
    snap['courses'][0]['groups'][0]['units'][0]['items'][0]['last'] = (
        5  # the first section, with pages to turn
    )
    push(json.dumps(snap), f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json')
    sh(f'am force-stop {APP}')
    chapter()
    tap('Start at p. 3')
    until(lambda: top() == 'ReadActivity', 'the book')
    says('P.3/6')
    settle(1)
    scroll(lambda: 'P.4/6' in screen())
    press('back')
    until(lambda: its('r1').get('at') == 4, 'the page it was left at')
    says('Resume')
    tap_first('Resume')
    says('P.4/6')
    press('back')


def follows_book() -> None:
    """Check that a book opened on the computer brings up its wksht.

    Without the book, and pages turn with it. It stays where it is for a part the wksht leaves out.
    """
    with_book()
    prefs('book.window', open=True)
    with computer() as say:
        say(BKEY, BWKSHT, 3)
        until(lambda: top() == 'WkshtActivity', "the book's wksht")
        time.sleep(4)
        assert bounds('Book window') is None, 'the book is on the computer already'
        tap('Menu')
        says('Follow the book')
        press('back')
        pen(('p=0.5', (300, 600), (700, 600)))
        say(BKEY, BWKSHT, 0)
        time.sleep(5)
        pen(('p=0.5', (300, 700), (700, 700)))
        say(BKEY, BWKSHT, 5)
        time.sleep(6)
        pen(('p=0.5', (300, 600), (700, 600)))
        shot('follows.book')
        d = leave(BWKSHT)
        assert [stamps_on(p) for p in d] == [0, 0, 2, 0, 1, 0], [stamps_on(p) for p in d]
        time.sleep(3)
        assert top() == 'MainActivity', 'it came back after you left it'


def reads() -> None:
    """Return a book opens in the app at the page of its section, and a finger moves it on.

    Back closes what's open: the search first, then the book.
    """
    push(rainbow(), f'{ROOT}/{BOOK}')

    def on(n: int) -> bool:
        return any(
            near(pixel(i, (1500, y)), PAINT[n - 1]) for i in [shot()] for y in (130, 200, 300)
        )

    sh(f'am start -W -n {APP}/.MainActivity')
    tap('Start at p. 3')
    until(lambda: on(3), 'page 3')
    shot('reads')
    scroll(lambda: on(4))
    scroll(lambda: on(2), up=False)
    tap('Search')
    settle(2)
    shot('reads.search')
    closes()
    press('back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    assert here()[BOOK] == md5(rainbow())


def guides() -> None:
    """Check that a study guide opens in the app.

    Its topic buttons go there, and an answer shows only when asked for.
    """
    guide = (MADE_UP / 'kite.101.ch.18.study.guide.html').read_text(encoding='utf-8')
    path, last = (
        'test.999/product/study.guides/lec/ch.01/test.999.ch.01.study.guide.html',
        'Zorbles at the end',
    )
    end = (
        f'<section id="t99"><h2>{last}</h2><p class="q"><b>99.</b>What do zorbles '
        'do?</p><details><summary>Answer 99</summary><p>They blink.</p></details><div '
        'style="height:2000px"></div></section></main>'
    )
    push(
        guide.replace(
            '</nav>', f'<button type="button" data-to="t99">{last}</button></nav>', 1
        ).replace('</main>', end, 1),
        f'{ROOT}/{path}',
    )
    sh(f'am start -W -n {APP}/.MapActivity --es path {path}')
    until(lambda: last in screen(), 'the study guide')
    assert top() == 'MapActivity' and 'They blink' not in screen(), (
        'the answer shows by itself'
    )  # what's below the screen is read out too
    was = shot('guide')
    tap(last)
    until(lambda: not same(was, shot('guide.end')), 'the topic button going there')
    tap('Answer 99')
    says('They blink.')
    tap('Close')
    until(lambda: top() != 'MapActivity', 'its X leaving it')


def opens() -> None:
    """Return what a page links to.

    Another page opens here, a readme and a file that's gone don't, and a website or a Word file
    goes to another app, which can read that file and nothing else. The page itself opens none.
    """
    d = 'test.999/product/study.guides/lec/ch.01'
    word, body = f'{d}/a.docx', os.urandom(5000)
    push(body, f'{ROOT}/{word}')
    push('<body style="font-size:40px"><p>The other page</p></body>', f'{ROOT}/{d}/other.html')
    links = {
        'Another page': 'other.html',
        'Its readme': 'readme.md',
        'A lost file': 'lost.pdf',
        'A Word file': 'a.docx',
        'A website': 'https://nothing.invalid/',
    }
    push(
        '<body style="font-size:40px">'
        + ''.join(f'<p><a href="{a}">{n}</a></p>' for n, a in links.items())
        + "<script>setTimeout(() => (location = 'https://by.itself.invalid/'), 300)</script>"
        + '</body>',
        f'{ROOT}/{d}/links.html',
    )

    def show() -> tuple[str, str]:
        return (
            sh(f'am force-stop {APP}; am start -W -n {APP}/.MapActivity --es path {d}/links.html'),
            says('A website'),
        )

    show()
    for n in (
        'Its readme',
        'A lost file',
        'A Word file',
    ):  # nothing on the virtual tablet opens a Word file
        tap(n)
        assert top() == 'MapActivity' and 'A website' in screen(), f'{n} left the page'
    tap('Another page')
    says('The other page')
    show()

    def asked(site: str = 'nothing') -> int:
        return sum(
            f'dat=https://{site}.invalid' in line and f'({APP})' in line
            for line in sh('logcat -d -s ActivityTaskManager:I').splitlines()
        )

    n = asked()
    assert not asked('by.itself'), 'the page opened the browser by itself'
    tap('A website')
    until(
        lambda: asked() > n, 'the website in another app'
    )  # what Android was asked for: the browser itself can crash on a virtual tablet
    uri = f'content://study.pane.app.files/{word}'  # what that other app gets
    assert adb('exec-out', f'content read --uri {uri}') == body
    s = sh(f'content query --uri {uri}')
    assert '_display_name=a.docx' in s and '_size=5000' in s and 'wordprocessingml' in s, s
    sh(f'echo no | content write --uri {uri}')
    assert local(word) == body, 'another app could write in it'
    assert 'FileNotFound' in sh(
        'content read --uri content://study.pane.app.files/test.999/lost.pdf 2>&1'
    )


# a guide is only read in the panel: none of these does anything there
RAN = '<p id="ran">Read only</p><SCRIPT>ran.textContent = "It ran"</SCRIPT>'
RUNS = (
    f'{RAN}<img src="data:," alt="" onerror="ran.textContent = &quot;It ran&quot;">'
    f'<p><a href="file://{ROOT}/test.999/product/study.guides/lec/ch.18/next.html">Go on</a></p>'
    f'<p><a href="data:text/html,{urllib.parse.quote(RAN)}">Go further</a></p>'
)


def beside() -> None:
    """Return the calendar is the first thing beside a chapter, or a screen of its own on a phone.

    Its month, its week, and under both the day you pick, with its classes and what's still left.
    On a tablet, the map and the guide are there too, and the guide's buttons work. A section put
    on a day is kept in this device's own progress.
    """
    one_day()
    f, real = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json', MADE_UP

    def day(n: int) -> str:
        return f'{today() + dt.timedelta(n):%Y-%m-%d}'

    with_book()
    s = json.loads(sh(f'cat {f}'))
    c = s['courses'][0]
    c['dates'] = {
        'tentative': True,
        'by': 'Dr. Test',
        'lec': {'time': '9:00-10:00 AM', 'room': 'Hall 7'},
        'lab': None,
        'days': [
            {'day': day(0), 'lec': {'units': ['lec/ch.01'], 'title': 'Beginnings'}},
            {
                'day': day(9),
                'lec': {'test': 'Exam 1', 'id': 'lec/exam.01', 'title': 'Exam 1', 'units': []},
            },
        ],
    }
    u = c['groups'][0]['units'][0]
    u['fits'] = {
        '1-1': {
            'panel': 1,
            'title': 'The second part',
            'main': [0],
            'words': {'id': 'RQ-01', 'q': 'What fits here?', 'a': 'The first section'},
        }
    }  # as the computer's list says it
    for kind, label, file in (
        ('concept.map', 'Concept map', 'maps/lec/ch.18/kite.101.ch.18.concept.map.html'),
        ('study.guide', 'Study guide', 'study.guides/lec/ch.18/kite.101.ch.18.study.guide.html'),
    ):
        its = (real / Path(file).name).read_text(encoding='utf-8')
        if kind == 'study.guide':
            its = its.replace('<nav>', f'{RUNS}<nav>', 1)
            push(RAN, f'{ROOT}/test.999/product/{Path(file).parent.as_posix()}/next.html')
        push(its, f'{ROOT}/test.999/product/{file}')
        u['links'].append({'kind': kind, 'label': label, 'file': f'test.999/product/{file}'})
    push(
        (real / 'kite.101.course.map.html').read_bytes(),
        f'{ROOT}/test.999/product/maps/test.999.course.map.html',
    )
    c['links'].append(
        {
            'kind': 'course.map',
            'label': 'Course map',
            'file': 'test.999/product/maps/test.999.course.map.html',
        }
    )
    push(json.dumps(s), f)
    sh(f'am start -W -n {APP}/.MainActivity')
    see = says('Exam 1 in 9 days')
    if small():
        shot('list')
        tap_first('Exam 1 in 9 days')
    see = says('Dates are tentative')
    assert 'Test' in see and dates_say(0) in see, see
    shot('month')
    tap('Week')
    says('Today')
    tap_first('9:00')
    see = says("Dr. Test's slides: not added yet")
    assert 'The first section' in see and 'Still left' in see, see
    shot('week')
    if small():  # the class is under the day's name, which can be out of sight above it

        def back_up() -> bool | None:
            if tap_like(f'Put something on {dates_say(0)}', '(?:text|content-desc)'):
                return True
            sh(
                f'input swipe {tablet.w // 2} {tablet.h // 3} {tablet.w // 2} '
                f'{tablet.h * 2 // 3} 250'
            )
            return None

        until(back_up, "the + beside the day's name")
    else:
        tap(f'Put something on {dates_say(0)}')
    says('Put on ', 20)
    shot('choose')
    x = dump()
    m = re.findall(
        r'text="[^"]*The second section[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x
    )[-1]
    tap_at((int(m[0]) + int(m[2])) // 2, (int(m[1]) + int(m[3])) // 2)
    tap('Done')

    def own() -> str | None:
        its = json.loads(
            sh(f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.json 2>/dev/null')
            or '{"items":{}}'
        )['items']
        return cast('str | None', its.get('r2', {}).get('planned'))

    until(lambda: own() == day(0), 'the day in your progress')
    if small():
        press('back')
        until(lambda: 'Dates are tentative' not in screen(), 'the chapters again')
        pick('Course map')
        says('Weather Signs')
        shot('course')
        fits_in()
        tap('Close')
        until(lambda: 'Weather Signs' not in screen(), 'its X leaving it')
        return
    pick('Course map')
    says('Weather Signs')
    shot('course')
    pick('Concept map')
    says('Where 1-1 fits', 20)
    shot('map')
    pick('Study guide')
    settle(3)
    shot('guide.panel')
    assert 'It ran' not in screen(), 'a script ran in the study guide'
    for n in ('Go on', 'Go further'):
        tap(n)
        settle(2)
        shot(f'guide.link.{n[3:]}')
        assert 'It ran' not in screen(), f'a script ran where {n} in the study guide leads'
        pick('Concept map')
        pick('Study guide')
        settle(3)
    was = shot('guide.panel')
    name = html.unescape(
        re.findall(
            r'<button type="button" data-to="[^"]+">([^<]+)</button>',
            (real / 'kite.101.ch.18.study.guide.html').read_text(encoding='utf-8'),
        )[4]
    )
    tap(name)
    until(lambda: not same(was, shot('guide.panel.on')), 'its topic button going there')
    pick('Full screen')
    until(
        lambda: 'text="Close"' in (x := dump()) or 'content-desc="Close"' in x, 'the whole window'
    )
    settle(1)
    i = shot('guide.big')
    assert 'statusBars' not in sh(
        "dumpsys window | grep -E 'mCurrentFocus|requestedVisibleTypes' "
    ) or i.size == (tablet.w, tablet.h)
    tap('Close')
    says('The first section', 20)

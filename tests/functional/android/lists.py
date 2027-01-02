"""The main screen: its lists, its look, class notes, the calendar, and flashcards.

Part of tablet.py, which runs it.
"""

import datetime as dt
import io
import json
import re
import time
from collections.abc import Callable
from pathlib import PurePosixPath
from typing import Any

import pymupdf
from device import APP, BOOK, MADE_UP, ROOT, own, push, sh, shot, small, tablet, until
from drive import drive
from kit import (
    PAINT,
    ask_page,
    chapter,
    clock,
    closes,
    dates_say,
    dump,
    fits_in,
    here,
    leave,
    md5,
    more,
    near,
    one_day,
    opened,
    pen,
    pick,
    pixel,
    pixels,
    prefs,
    press,
    rainbow,
    reach,
    right_clock,
    same,
    saved,
    says,
    screen,
    scroll,
    settle,
    spread,
    stamps_on,
    tap,
    tap_at,
    tap_first,
    tap_like,
    today,
    top,
    type_,
    unfold,
    white,
)
from PIL import Image
from where import sure


def theme() -> None:
    """One look, light, whatever the device is set to.

    The main screen, Settings, and a wksht's bar.
    """
    light = (0xE3, 0xDF, 0xD4)  # --bg in page/style.css

    def near_() -> bool:
        """Say whether the light behind it is this color.

        Where none of the soft colors is strong, and they're there too.
        """
        i = shot('theme')
        a, b = (
            pixel(i, (8, tablet.h - 100)),
            pixel(i, (tablet.w - 8, tablet.h // 2 - 60)),
        )  # beside the panel, which is lighter
        return max(abs(x - y) for x, y in zip(a, light, strict=False)) < 30 and b[0] > b[2] + 30

    try:
        sh('cmd uimode night yes')
        chapter()
        until(near_, 'the main screen, light on a dark device')
        drive()
        until(near_, 'Settings, light too')
        assert 'Theme' not in screen()
        opened()
        i = shot('theme.wksht')
        assert min(pixel(i, (tablet.w // 2, 12))) > 150, (
            f'the bar is light: {pixel(i, (tablet.w // 2, 12))}'
        )
    finally:
        sh('cmd uimode night no')


def pinches() -> None:
    """Two fingers zoom a PDF's pages, and nothing else.

    Not the main screen, Settings, or a study guide's page. A wksht, its answers, and the txtbk do.
    """
    path = 'test.999/product/study.guides/lec/ch.01/test.999.ch.01.study.guide.html'
    push((MADE_UP / 'kite.101.ch.18.study.guide.html').read_bytes(), f'{ROOT}/{path}')
    below = (0, 60, tablet.w - 12, tablet.h)  # not the clock, or a scroll bar on its way out

    def moves(name: str) -> bool:
        was = shot(f'pinches.{name}')
        spread(tablet.w // 2, tablet.h // 2)
        return not same(was, shot(f'pinches.{name}.after'), below)

    chapter()
    settle(1)
    assert not moves('main'), 'the main screen zoomed'
    drive()
    settle(1)
    assert not moves('settings'), 'Settings zoomed'
    sh(f'am start -W -n {APP}/.MapActivity --es path {path}')
    says('Structure')
    settle(1)
    assert not moves('guide'), "a study guide's page zoomed"
    opened()
    settle(1)
    assert moves('wksht'), 'a wksht has to zoom'
    opened()
    tap('Answers')
    settle(1)
    assert moves('answers'), 'the answers over it have to zoom'
    push(rainbow(), f'{ROOT}/{BOOK}')
    sh(f'am force-stop {APP}')
    chapter()
    tap('Start at p. 3')
    until(
        lambda: any(
            near(pixel(shot(), (tablet.w * 3 // 4, y)), PAINT[2]) for y in (130, 200, 300)
        ),
        'the txtbk',
    )
    settle(1)
    assert moves('txtbk'), 'the txtbk has to zoom'


def front() -> None:
    """Return the main screen: an exam folds, and stays that way on this device.

    Lab and lecture are apart. The last line of the menu opens Settings.
    """
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s = json.loads(sh(f'cat {f}'))
    lab = json.loads(json.dumps(s['courses'][0]['groups'][0]))
    lab.update(id='lab/practical.01', label='Practical 1', side='lab')
    lab['units'][0].update(path='test.999/lab/ex.01', scope='ex.01', kind='lab', label='Ex 01')
    lab['units'][0]['items'] = [
        {**lab['units'][0]['items'][0], 'id': 'r9', 'title': 'The lab section'}
    ]
    s['courses'][0]['groups'].append(lab)
    push(json.dumps(s), f)

    def start() -> str:
        return (
            sh(f'am force-stop {APP}; am start -W -n {APP}/.MainActivity'),
            says('Exam 1'),
        )[1]

    start()

    def out() -> bool:
        return (
            'Ch 01: Test, 0 of 3' in screen()
        )  # a chapter in the list says how much of it is completed

    until(out, 'the exam folded out')
    fits_in()
    shot('front')
    tap_first('Exam 1')
    until(lambda: not out(), 'the exam folded')
    time.sleep(
        6
        # the page's own storage reaches the disk some seconds later, and start() ends the app at
        # once
    )
    start()
    assert not out(), 'it folded out again at a new start'
    pick('TEST 999 LAB', 'Classes')
    see = says('Practical 1')
    assert 'Exam 1' not in see, see
    says('Ex 01: Test, 0 of 1')
    tap_first('Ex 01: Test, 0 of 1')
    says('The lab section')
    if small():
        press('back')
    shot('front.lab')
    pick('TEST 999 LEC', 'Classes')
    assert 'Practical 1' not in says('Exam 1') and not out()  # still folded
    screen()
    tap_first('Exam 1')
    until(out, 'the exam folded out again')
    unfold()
    fits_in('Settings')
    shot('front.menu')
    press('back')
    until(lambda: 'Syllabus' not in screen(), 'Back closing the menu')
    assert top() == 'MainActivity', 'and only that'
    pick('Settings')
    until(lambda: top() == 'DriveActivity', 'Settings')


def calendar() -> bool:
    """Whether the calendar's button shows.

    When it doesn't, go back once: a chapter's own page has none.
    """
    if 'text="Calendar"' in dump():
        return True
    press('back')
    settle(1)
    return False


def notes() -> None:
    """Check class notes: plain pages, and lines to type on.

    The pages have the date and the class at the top, and are a file only once something is
    written. The lines are by themselves or beside those.
    """
    one_day()
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s, day = json.loads(sh(f'cat {f}')), today()
    s['courses'][0]['dates'] = {
        'tentative': False,
        'by': 'Dr. Test',
        'lec': {'time': f'12:00-11:59 {sh("date +%p").strip()}', 'room': 'Hall 7'},
        'lab': None,
        'days': [
            {'day': f'{day:%Y-%m-%d}', 'lec': {'units': ['lec/ch.01'], 'title': 'Beginnings'}}
        ],
    }
    push(json.dumps(s), f)
    path, key = (
        f'test.999/product/notes/lec/{day:%Y.%m.%d}/test.999.lec.{day:%Y.%m.%d}.notes.pdf',
        f'lec/{day:%Y-%m-%d}',
    )

    def there() -> bool:
        return 'yes' in sh(f'[ -e {ROOT}/{path} ] && echo yes')

    def typed() -> str:
        return str(
            json.loads(
                sh(
                    f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.notes.json '
                    '2>/dev/null'
                )
                or '{"notes":{}}'
            )['notes']
            .get(key, {})
            .get('html', '')
        )

    def again() -> None:
        """Return the button of the class that's on now."""
        until(
            lambda: tap_like('Go on with notes') or tap_like('Start notes'),
            'the button of the class that is on',
        )

    sh(f'am start -W -n {APP}/.MainActivity')
    says('Exam 1')
    says(
        'Start notes'
        # the class that's on now has its button on the main screen, which opens its page to write
        # on
    )
    shot('notes.now')
    tap_first('Start notes')
    until(lambda: top() == 'WkshtActivity', 'the page to write on')
    until(
        lambda: top() == 'WkshtActivity' and white(),
        'the first page',
    )
    settle(1.5)
    shot('notes.blank')
    sh(f'cp /data/data/{APP}/cache/notes/{PurePosixPath(path).name} /data/local/tmp/blank.pages')
    press('back')
    until(lambda: top() == 'MainActivity', 'back')
    assert not there(), 'only looking makes no file'
    sh(
        f'am force-stop {APP}; mkdir -p {PurePosixPath(f"{ROOT}/{path}").parent}; mv '
        f'/data/local/tmp/blank.pages {ROOT}/{path}'
        # the computer makes the very same pages for every class ahead of time: with nothing on
        # them, they're no notes yet
    )
    own(f'/data/data/{APP}/files')
    sh(f'am start -W -n {APP}/.MainActivity')
    says('Start notes')
    again()
    until(
        lambda: top() == 'WkshtActivity' and white(),
        'the first page',
    )
    settle(1.5)
    pen(
        (
            'p=0.6',
            (tablet.w * 0.3, tablet.h * 0.45),
            (tablet.w * 0.5, tablet.h * 0.5),
            (tablet.w * 0.6, tablet.h * 0.42),
        )
    )
    shot('notes.written')
    d = leave(path)

    def drawn(p: pymupdf.Page) -> int:
        return sum(
            b < 90
            for b in p.get_pixmap(clip=(40, 80, 612, 792), colorspace=pymupdf.csGRAY).samples
        )

    marks = [drawn(p) for p in d]
    assert marks[0] > 100 and not any(marks[1:]) and d.page_count == 40, marks
    assert 'TEST 999 LEC' in d[7].get_text() and f'{day.year}' in d[7].get_text(), d[7].get_text()
    again()  # in the same file, with the typed part beside it
    until(
        lambda: top() == 'WkshtActivity' and white(),
        'the first page',
    )
    settle(1.5)
    pen(('p=0.6', (tablet.w * 0.3, tablet.h * 0.6), (tablet.w * 0.5, tablet.h * 0.65)))
    more('Typed')
    says('Bold')

    def touch() -> None:
        m = [
            int(n)
            for n in re.findall(
                r'class="android.widget.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )[-1]
        ]
        tap_at((m[0] + m[2]) // 2, m[1] + 60)
        settle(1.5)

    touch()
    type_('beside the pen')
    until(lambda: 'beside the pen' in typed().lower(), 'what is typed being kept')
    shot('notes.both')
    press('back')  # the keyboard, if it's there
    until(
        lambda: 'mInputShown=true' not in sh('dumpsys input_method'), 'the keyboard gone'
    )  # while it's still going, it takes the next one too
    if top() == 'WkshtActivity':
        press('back')
    until(lambda: top() == 'MainActivity', 'back')
    assert sum(drawn(p) for p in saved(path)) > marks[0] + 60, (
        'the second stroke, in the same file'
    )
    says('Your notes') if not small() else None
    if small():
        settle(1)
        until(
            calendar,
            'the main page',
        )  # a chapter's own page has no calendar
        tap_first('Calendar')
    reach('Typed notes')
    until(lambda: 'beside the pen' in screen().lower(), 'it shows on the main screen')
    settle(1)
    if small():  # there, the keyboard waits until you touch the page
        touch()
    type_('And here. ')
    until(lambda: 'and here.' in typed().lower(), 'typing there')
    shot('notes.typed')
    fits_in('Bold')
    sh(f'am force-stop {APP}')
    assert 'beside the pen' in typed().lower() and 'and here.' in typed().lower()
    sh(f'am start -W -n {APP}/.MainActivity')
    says('Go on with notes')
    pick('Class notes')  # every class's, by date
    until(
        lambda: 'beside the pen' in screen().lower() and f'{day:%B} {day.year}' in screen(),
        'the note under its month',
    )
    until(
        lambda: (
            'yes'
            in sh(f'ls /data/data/{APP}/cache/notes.pictures/*.jpg >/dev/null 2>&1 && echo yes')
        ),
        'the picture of its first page',
    )
    settle(1)
    shot('notes.all')
    fits_in()
    tap(f'Written notes, {dates_say(0)}')
    until(lambda: top() == 'WkshtActivity', 'the written part')
    press('back')
    until(lambda: top() == 'MainActivity', 'back')
    until(
        lambda: 'beside the pen' in screen().lower(), 'all of them again'
    )  # some keyboards begin with a capital
    if small():  # they fill a phone's screen. Back once: a second one would leave the app
        until(
            lambda: 'mInputShown=true' not in sh('dumpsys input_method'), 'no keyboard'
        )  # the written part's can still be going, and would take this one
        press('back')
        until(lambda: f'{day:%B} {day.year}' not in screen(), 'the list again')
    again()  # typing was used last, but a class's notes open to the pen here
    until(lambda: top() == 'WkshtActivity', 'the pen page again')


def recolors() -> None:
    """Return the calendar's colors, in Settings.

    One that's taken trades places, it's in this device's own file, the main screen has it, and a
    newer choice from another device shows.
    """

    def mine() -> dict[str, Any]:
        return json.loads(
            sh(f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/all.colors.json 2>/dev/null')
            or '{}'
        )

    chapter()
    if small():
        press('back')  # to the list, which has the menu
    pick('Settings')
    until(lambda: top() == 'DriveActivity', 'Settings')
    says('Calendar colors', 20)
    reach(
        'Red: Quiz has it, so they trade places'
    )  # of the first row that offers it: Lecture and reading
    until(
        lambda: mine().get('items', {}).get('is') == [3, 2, 1, 4, 5, 6], 'the two trading places'
    )
    says('Blue: Quiz has it, so they trade places', 20)
    shot('recolors')
    fits_in()
    push(
        json.dumps(
            {
                'version': 1,
                'items': {'is': [2, 1, 3, 4, 5, 6], 'at': int(sh('date +%s')) * 1000 + 86400000},
            }
        ),
        f'{ROOT}/study.pane/cloud.sync/progress/devices/other/all.colors.json',
    )
    press('back')
    until(lambda: top() == 'MainActivity', 'the main screen')
    pick('Settings')
    until(lambda: top() == 'DriveActivity', 'Settings')
    until(
        lambda: (
            'Purple: Lab has it' not in screen()
            and 'Blue: Lab has it, so they trade places' in screen()
        ),
        "the other device's choice",
    )
    sh(f'rm -r {ROOT}/study.pane/cloud.sync/progress/devices/other')


def wakes() -> None:
    """Left in the background until Android ends the page's own process.

    The app comes back by itself as it was, with everything drawn, and it's still the same app. A
    place that can't be read is only left out.
    """
    chapter()
    app = sh(f'pidof {APP}').strip()
    sh('input keyevent HOME')
    until(lambda: top() != 'MainActivity', 'the home screen')

    def drawn() -> list[str]:
        return sh(
            "ps -A -o PID,NAME | grep -E 'sandboxed_process|webview_service' | grep -v zygote"
        ).split()[::2]

    was = drawn()
    assert was, 'the page has no process of its own here'
    sh('kill -9 ' + ' '.join(was))
    until(lambda: not set(was) & set(drawn()), 'its process gone')
    sh(f'am start -W -n {APP}/.MainActivity')
    says('The first section')
    shot('wakes')
    assert sh(f'pidof {APP}').strip() == app, 'the whole app started over'
    until(
        lambda: tap_like('Ch 01') or (tap_like('Exam 1') and None), 'the chapter, to tap'
    )  # its exam is folded when the chapter showed by itself at first
    says('The first section')
    sh(f'am force-stop {APP}')
    prefs('here', at='{"at":5,"parts":[')  # as if kept by an older version
    chapter()


def studies() -> None:
    """Return the flashcards.

    What's ready, a card with its picture, writing on it with the pen, choices, the four buttons,
    and taking one back. Every answer is in this device's own file at once.
    """
    f, at = (
        f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json',
        f'{ROOT}/study.pane/cloud.sync/tablet/cards',
    )
    s = json.loads(sh(f'cat {f}'))
    s['courses'][0]['groups'][0]['units'][0]['items'][0]['done'] = '2026-12-20T00:00:00.000Z'
    push(json.dumps(s), f)

    def card(i: str, q: str, a: str, **x: object) -> dict[str, Any]:
        return {'id': i, 't': 0, 'q': q, 'a': a, 's': 'Test 1e, p. 3', **x}

    push(
        json.dumps(
            {
                'format': 1,
                'courses': {
                    'test.999': {
                        'test.999/lec/ch.01': {
                            'topics': [['01 Beginnings', '1-1']],
                            'cards': [
                                card('A-1', 'What is pictured?', 'A **blue** box', f=['box.jpg']),
                                card(
                                    'A-2',
                                    'Which is it?',
                                    '**that one**',
                                    o=['this one', 'that one'],
                                    r=1,
                                ),
                                card('A-3', 'And last?', 'The **end**'),
                            ],
                        }
                    }
                },
            }
        ),
        f'{at}/cards.json',
    )
    b = io.BytesIO()
    Image.new('RGB', (900, 500), (40, 60, 230)).save(b, 'JPEG')
    push(b.getvalue(), f'{at}/box.jpg')

    def lines() -> list[list[str]]:
        return [
            x[:2]
            for x in json.loads(
                sh(
                    f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.cards.json '
                    '2>/dev/null'
                )
                or '{"answers":[]}'
            )['answers']
        ]

    sh(f'am start -W -n {APP}/.MainActivity')
    if small():
        says('Flashcards: 3 ready')
        shot('cards.list')
        tap_first('Flashcards: 3 ready')
    else:
        says('3 ready')
        pick('Flashcards 3')
    see = says('Study 3 flashcards')
    assert '0 of 3 started' in see, see
    shot('cards.home')
    tap('Study 3 flashcards')
    says('What is pictured?')

    def pictured() -> Image.Image | None:
        i = shot('cards.picture')
        blue = any(p[2] > 180 and p[0] < 90 for p in pixels(i.resize((96, 96))))
        return i if blue else None

    i = until(pictured, 'the picture')
    a, b, y = (
        (800, 300, tablet.h // 2)
        if small()
        else (tablet.w - 200, tablet.w - 700, tablet.h * 3 // 4)
    )
    sh(f'input swipe {a} {y} {b} {y} 150')
    says('Which is it?')
    sh(f'input swipe {b} {y} {a} {y} 150')
    says('What is pictured?')
    assert lines() == [], 'going by one saves nothing'
    x = [
        int(n)
        for n in sure(
            re.search(
                r'text="What is pictured\?"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump()
            )
        ).groups()
    ]
    y = x[1] - 160  # on the picture
    pen(
        (
            'p=0.6',
            *(((540, y), (600, y + 60)) if small() else ((x[0] + 140, y), (x[0] + 400, y + 60))),
        )
    )  # a virtual phone stretches a virtual pen's way sideways, from the middle
    j = shot('cards.ink')
    says('Clear')
    assert not same(i, j) and 'What is pictured?' in screen(), 'the pen writes on the card'
    tap('Show the answer')
    says('blue')
    shot('cards.answer')
    tap_first('Good')
    says('Which is it?')
    assert lines() == [['ch.01:A-1', 3]], lines()
    m = sure(
        re.search(r'text="[^"]*this one"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', dump())
    )
    tap_at((int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2)
    says('Your pick')
    shot('cards.pick')
    tap_first('Again')
    says('And last?')
    tap('Take the last answer back')
    says('Which is it?')
    press('back')
    says('Study ')
    assert lines() == [['ch.01:A-1', 3], ['ch.01:A-2', 1], ['ch.01:A-2', 0]], lines()
    assert '1 of 3 started' in screen(), screen()
    sh(f'am force-stop {APP}')
    sh(f'am start -W -n {APP}/.MainActivity')
    says(
        'Flashcards: 3 ready' if small() else '1 of 3 started'
    )  # the first one is ready once more, in 10 minutes
    good = sh(f'cat {at}/cards.json')
    for damaged in ('', good[:60]):  # nothing in it, or only the start of it
        push(damaged, f'{at}/cards.json')
        sh(f'am force-stop {APP}')
        sh(f'am start -W -n {APP}/.MainActivity')
        says("Flashcards: can't be read" if small() else "flashcards can't be read", 60)
        shot('cards.damaged.first.screen')
        tap_like('Flashcards: can') if small() else pick('Flashcards')
        see = says("The list of flashcards can't be read (")
        assert 'No chapter has flashcards yet.' not in see, see
    shot('cards.damaged')
    push(good, f'{at}/cards.json')
    tap('Try again')
    says('1 of 3 started')


def marked() -> None:
    """From a flashcard, the book opens where it says the answer, which stands out there.

    Exactly on it, away and back with H, and still there after a search. One with no spot marks
    nothing.
    """
    f, at = (
        f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json',
        f'{ROOT}/study.pane/cloud.sync/tablet/cards',
    )
    s = json.loads(sh(f'cat {f}'))
    s['courses'][0]['groups'][0]['units'][0]['items'][0].update(
        done='2026-12-20T00:00:00.000Z', last=5, printed='3-5'
    )
    push(json.dumps(s), f)

    def card(i: str, q: str, a: str, **x: object) -> dict[str, Any]:
        return {'id': i, 't': 0, 'q': q, 'a': a, 's': 'Test 1e, p. 3', **x}

    push(
        json.dumps(
            {
                'format': 1,
                'courses': {
                    'test.999': {
                        'test.999/lec/ch.01': {
                            'topics': [['01 Beginnings', '1-1']],
                            'cards': [
                                card(
                                    'A-1',
                                    'Where is it?',
                                    '**Here**',
                                    at=[4, [[0.3, 0.7, 0.8, 0.73]]],
                                ),
                                card('A-2', 'And this?', '**Nowhere**'),
                            ],
                        }
                    }
                },
            }
        ),
        f'{at}/cards.json',
    )
    d = pymupdf.open()
    for n in range(6):  # a red bar on each side of the spot, on page 4 only
        p = d.new_page(width=612, height=792)
        p.insert_text((60, 60), f'Page {n + 1}')
        if n == 3:
            p.insert_text((160, 0.68 * 792), 'zebra')
        for x in (0.27, 0.8) if n == 3 else ():
            p.draw_rect(
                (x * 612 + 2, 0.7 * 792, (x + 0.03) * 612 - 2, 0.73 * 792),
                fill=(1, 0, 0),
                color=None,
            )
    push(d.tobytes(no_new_id=True), f'{ROOT}/{BOOK}')
    sh(f'am start -W -n {APP}/.MainActivity')
    says('Flashcards: 2 ready') if small() else says('2 ready')
    tap_like('Flashcards: 2 ready') if small() else pick('Flashcards 2')
    says('Study 2 flashcards')
    tap('Study 2 flashcards')
    says('Where is it?')
    tap('Show the answer')
    says('Here')
    tap_first('Book')
    until(lambda: top() == 'ReadActivity', 'the book')

    def yellow(
        i: Image.Image,
        is_: Callable[[tuple[int, int, int]], bool] = lambda p: (
            p[0] > 225 and p[1] > 225 and p[2] < 140
        ),
    ) -> tuple[int, int, int, int] | None:
        its = [
            (x, y)
            for y in range(tablet.top + 4, tablet.h - 40, 2)
            for x in range(0, tablet.w, 2)
            if is_(pixel(i, (x, y)))
        ]
        across, down = [x for x, _ in its], [y for _, y in its]
        return (min(across), min(down), max(across), max(down)) if its else None

    until(lambda: yellow(shot('marked')), 'the spot standing out')
    settle(1)
    i = shot('marked')
    a = sure(yellow(i))
    r = sure(yellow(i, lambda p: p[0] > 200 and p[1] < 60 and p[2] < 60))
    assert a[2] - a[0] > 8 * (a[3] - a[1]), (a, r)
    wide = (
        r[2] - r[0]
    )  # from the start of one bar to the end of the other: 0.27 to 0.83 of the page
    assert (
        abs((a[0] - r[0]) / wide - 0.03 / 0.56) < 0.02
        and abs((r[2] - a[2]) / wide - 0.03 / 0.56) < 0.02
        and abs(a[1] - r[1]) < 12
        and abs(a[3] - r[3]) < 12
    ), (a, r)
    assert tablet.top < a[1] and a[3] < tablet.h - 60, a
    fits_in('Highlight')
    tap('Highlight')
    until(lambda: yellow(shot()) is None, 'Highlight putting it away')
    tap('Highlight')
    until(lambda: yellow(shot()), 'and bringing it back')
    tap('Search')
    settle(1.5)
    type_('zebra')
    settle(1.5)
    closes()
    until(
        lambda: (
            'Highlight' in screen() and top() == 'ReadActivity' and yellow(shot('marked.after'))
        ),
        'it is still there after a search',
    )
    scroll(lambda: yellow(shot()) is None, up=False)
    tap('Highlight')
    tap('Highlight')
    until(lambda: yellow(shot()), 'Highlight going back to it')
    press('back')
    until(lambda: top() == 'MainActivity', 'back at the flashcard')
    tap_first('Good')
    says('And this?')
    tap('Show the answer')
    says('Nowhere')
    tap_first('Book')
    until(lambda: top() == 'ReadActivity', 'the book again')
    settle(2)
    assert yellow(shot('marked.none')) is None and 'Highlight' not in screen(), (
        'nothing is marked when nothing is known'
    )
    assert here()[BOOK] == md5(d.tobytes(no_new_id=True)), 'the book itself is untouched'


def popped() -> None:
    """Return a part of the panel on a screen of its own, beside the main one.

    Android's split screen has both, the main one goes on without it, notes typed there are here
    again after it closes, and there's one of each at most.
    """

    def parts() -> int:
        return len(
            set(
                re.findall(
                    r'ActivityRecord\{\w+ \w+ \S+/\.PartActivity t(\d+)',
                    sh('dumpsys activity activities'),
                )
            )
        )

    def front() -> set[str]:
        return {
            a
            for a, state in re.findall(
                r'\* Hist +#\d+: ActivityRecord\{\w+ \w+ \S+/\.(\w+) [\s\S]*?\bstate=(\w+)',
                sh('dumpsys activity activities'),
            )
            if state == 'RESUMED'
        }

    def both() -> bool:
        return until(lambda: {'MainActivity', 'PartActivity'} <= front(), 'both beside each other')

    def sized_late() -> None:
        """Start the page before it has a size, as a busy tablet does now and then.

        Android gives it one once the chapter is there.
        """
        late = """
            const size = Object.getOwnPropertyDescriptor(window, 'innerWidth');
            Object.defineProperty(window, 'innerWidth', {configurable: true, get: () => 0});
            const waits = setInterval(() => {
              const main = document.querySelector('main');
              if (!main?.textContent.includes('The first section')) return;
              clearInterval(waits);
              Object.defineProperty(window, 'innerWidth', size);
              dispatchEvent(new Event('resize'));
            }, 50);
        """
        ask_page(
            ['Page.enable'],
            ['Page.addScriptToEvaluateOnNewDocument', {'source': late}],
            ['Page.reload', {}, 'Page.loadEventFired'],
        )

    chapter()
    sized_late()
    chapter()
    pick('Calendar')
    tap('Calendar in a window of its own')
    both()
    settle(3)
    shot('popped.calendar')
    assert parts() == 1
    sh(
        f'am start -W -n {APP}/.MainActivity'
    )  # as when it's opened from its picture again: what's typed or tapped is for it then
    settle(2)
    both()
    settle(1)
    tap_first('Reading')  # half a tablet is as narrow as a phone
    says('The first section')
    press('back')  # to the list, which has a row for it
    tap('Calendar')
    settle(2)
    shot('popped.main')
    assert parts() == 1, 'the one it has is shown, not a second one'
    tap_at(tablet.w * 3 // 4, tablet.h * 7 // 10)
    settle(1)
    press('back')
    until(lambda: parts() == 0, 'closing it')
    until(lambda: top() == 'MainActivity', 'the main screen by itself')
    settle(3)
    shot('popped.back')
    assert parts() == 0


def hurried() -> None:
    """Check that nothing is lost when a part closes before Android gave it its half.

    A note is typed in a part, its X is pressed three times, and it's typed on after that. Only
    that part closes. The next one opens as soon as it's gone, has its half, and what's answered
    in it is kept. In the end the main screen has the whole tablet again.
    """
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s, day = json.loads(sh(f'cat {f}')), today()
    s['courses'][0]['dates'] = {
        'tentative': False,
        'by': 'Dr. Test',
        'lec': {'time': f'12:00-11:59 {sh("date +%p").strip()}', 'room': 'Hall 7'},
        'lab': None,
        'days': [
            {'day': f'{day:%Y-%m-%d}', 'lec': {'units': ['lec/ch.01'], 'title': 'Beginnings'}}
        ],
    }
    s['courses'][0]['groups'][0]['units'][0]['items'][0]['done'] = '2026-12-20T00:00:00.000Z'
    push(json.dumps(s), f)
    card = {'id': 'A-1', 't': 0, 'q': 'What is it?', 'a': 'It', 's': 'Test 1e, p. 3'}
    unit = {'topics': [['01 Beginnings', '1-1']], 'cards': [card]}
    push(
        json.dumps({'format': 1, 'courses': {'test.999': {'test.999/lec/ch.01': unit}}}),
        f'{ROOT}/study.pane/cloud.sync/tablet/cards/cards.json',
    )

    def asked(part: str, does: str) -> object:
        """Have a part's page do this, or the main one (''). None when it isn't there."""
        only = f"""(async () => {{
          if ((new URLSearchParams(location.search).get('part') ?? '') !== '{part}') return null;
          const until = async f => {{
            for (let i = 0; i < 400; i++) {{
              const its = f();
              if (its) return its;
              await new Promise(r => setTimeout(r, 25));
            }}
            throw new Error(`never happened: ${{f}}`);
          }};
          {does}
        }})()"""
        question = {'expression': only, 'returnByValue': True, 'awaitPromise': True}
        for its in ask_page(['Runtime.evaluate', question]):
            said = its['answers'][0]
            assert 'exceptionDetails' not in said, said
            if said['result'].get('value') is not None:
                return said['result']['value']
        return None

    def kept_in(file: str) -> str:
        return sh(f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/{file} 2>/dev/null')

    def wide(part: str) -> bool:
        return bool(asked(part, 'return innerWidth > screen.width * 0.75;'))

    sh(f'am start -W -n {APP}/.MainActivity')
    says('Start notes')
    reach('Type notes')
    says('Bold')
    # they're part of the class notes' window
    assert asked(
        '', """document.querySelector('[data-k="pop.class.notes"]').click(); return true;"""
    )
    until(lambda: asked('class.notes', "return !!document.querySelector('.typed');"), 'its notes')
    typed = asked(
        'class.notes',
        """const page = document.querySelector('.typed');
        const type = words => document.execCommand('insertText', false, words);
        page.focus();
        type('alpha ');
        for (let i = 0; i < 3; i++) document.querySelector('[data-k="close"]').click();
        type('bravo');
        return page.textContent.replaceAll('\\u00a0', ' ');""",
    )
    assert typed == 'alpha bravo', typed
    assert asked(
        '',
        """await until(() => !device.parts().includes('class.notes'));
        device.pop('cards', 'null');
        return true;""",
    )
    until(lambda: asked('cards', 'return true;'), 'the next part')
    until(lambda: not wide('') and not wide('cards'), 'both beside each other', 20)
    shot('hurried.next')
    assert asked(
        'cards',
        """const press = async words => (await until(() =>
          [...document.querySelectorAll('button')].find(b => b.textContent.includes(words))
        )).click();
        await press('Study 1');
        await press('Show the answer');
        await press('Good');
        device.shut('cards');
        return true;""",
    )
    until(lambda: top() == 'MainActivity' and wide(''), 'the main screen by itself', 20)
    shot('hurried.back')
    notes = json.loads(kept_in('test.999.notes.json'))['notes'][f'lec/{day:%Y-%m-%d}']['html']
    assert 'alpha' in notes and 'bravo' in notes, notes
    answers = [x[:2] for x in json.loads(kept_in('test.999.cards.json'))['answers']]
    assert answers == [['ch.01:A-1', 3]], answers


def midnight() -> None:
    """Check that notes stay with their class when midnight passes while you write or type.

    First typed on the main screen, and the next evening written with the pen, with the typed part
    beside it. Nothing goes to the new day, and Class notes has both.
    """
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s, first = json.loads(sh(f'cat {f}')), today() + dt.timedelta(1)
    days = [first + dt.timedelta(n) for n in range(3)]
    s['courses'][0]['dates'] = {
        'tentative': False,
        'by': 'Dr. Test',
        'lec': {'time': '6:00-11:59 PM', 'room': 'Hall 7'},
        'lab': None,
        'days': [
            {'day': f'{d:%Y-%m-%d}', 'lec': {'units': ['lec/ch.01'], 'title': 'Beginnings'}}
            for d in days
        ],
    }
    push(json.dumps(s), f)

    def typed(day: dt.date) -> str:
        its = sh(
            f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.notes.json 2>/dev/null'
        )
        return str(
            json.loads(its or '{"notes":{}}')['notes']
            .get(f'lec/{day:%Y-%m-%d}', {})
            .get('html', '')
        ).lower()

    def file(day: dt.date) -> str:
        return f'test.999/product/notes/lec/{day:%Y.%m.%d}/test.999.lec.{day:%Y.%m.%d}.notes.pdf'

    def touch() -> None:
        m = [
            int(n)
            for n in re.findall(
                r'class="android.widget.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )[-1]
        ]
        tap_at((m[0] + m[2]) // 2, m[1] + 60)
        settle(1.5)
        sh('input keyevent KEYCODE_MOVE_END')

    def passes(day: dt.date) -> None:
        clock(day, '23:59:55')
        until(lambda: today() > day, 'midnight')

    def keyboard_away() -> None:
        press('back')
        until(lambda: 'mInputShown=true' not in sh('dumpsys input_method'), 'the keyboard gone')

    try:
        clock(days[0], '23:50:00')
        sh(f'am start -W -n {APP}/.MainActivity')
        says('Start notes')
        reach('Type notes')
        says('Bold')
        touch()
        type_('before one')
        until(lambda: 'before one' in typed(days[0]), 'what is typed being kept')
        passes(days[0])
        type_(' after one')
        until(lambda: 'after one' in typed(days[0]), 'what is typed after midnight, in its class')
        shot('midnight.typed')
        sh(f'am force-stop {APP}')
        assert 'before one after one' in typed(days[0]), typed(days[0])
        assert not typed(days[1]), typed(days[1])

        clock(days[1], '23:50:00')
        sh(f'am start -W -n {APP}/.MainActivity')
        says('Start notes')
        tap_first('Start notes')
        until(lambda: top() == 'WkshtActivity' and white(), 'the page to write on')
        settle(1.5)
        pen(('p=0.6', (tablet.w * 0.3, tablet.h * 0.45), (tablet.w * 0.5, tablet.h * 0.5)))
        more('Typed')
        says('Bold')
        touch()
        type_('before two')
        until(lambda: 'before two' in typed(days[1]), 'what is typed beside it being kept')
        passes(days[1])
        type_(' after two')
        until(lambda: 'after two' in typed(days[1]), 'the same after midnight')
        keyboard_away()
        pen(('p=0.6', (tablet.w * 0.3, tablet.h * 0.6), (tablet.w * 0.5, tablet.h * 0.65)))
        shot('midnight.written')
        if top() == 'WkshtActivity':
            press('back')
        until(lambda: top() == 'MainActivity', 'back')
        d = saved(file(days[1]))
        assert stamps_on(d[0]) == 2, ('both strokes, in its file', stamps_on(d[0]))
        assert 'before two after two' in typed(days[1]), typed(days[1])
        assert not typed(days[2]), typed(days[2])
        for day in (days[0], days[2]):
            assert 'yes' not in sh(f'[ -e {ROOT}/{file(day)} ] && echo yes'), day
        pick('Class notes')
        until(
            lambda: all(w in screen().lower() for w in ('after one', 'after two')),
            'both notes in the list',
        )
        shot('midnight.all')
    finally:
        right_clock()


def notes_unsaved() -> None:
    """Check a typed note that can't be written: not said to be saved, and written once it can be.

    Typed on the main screen, and beside the written part in a panel that's closed before the file
    can be written.
    """
    one_day()
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s, day = json.loads(sh(f'cat {f}')), today()
    s['courses'][0]['dates'] = {
        'tentative': False,
        'by': 'Dr. Test',
        'lec': {'time': f'12:00-11:59 {sh("date +%p").strip()}', 'room': 'Hall 7'},
        'lab': None,
        'days': [
            {'day': f'{day:%Y-%m-%d}', 'lec': {'units': ['lec/ch.01'], 'title': 'Beginnings'}}
        ],
    }
    push(json.dumps(s), f)
    key = f'lec/{day:%Y-%m-%d}'
    # where the app writes the file first: with a folder there it can't, and with something in it,
    # it can't take that away either
    block = f'{ROOT}/study.pane/test.999.notes.tmp'

    def written() -> str:
        return str(
            json.loads(
                sh(
                    f'cat {ROOT}/study.pane/cloud.sync/progress/devices/*/test.999.notes.json '
                    '2>/dev/null'
                )
                or '{"notes":{}}'
            )['notes']
            .get(key, {})
            .get('html', '')
        ).lower()

    def type_at_end(words: str) -> None:
        m = [
            int(n)
            for n in re.findall(
                r'class="android.widget.EditText"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
                dump(),
            )[-1]
        ]
        tap_at((m[0] + m[2]) // 2, m[1] + 60)
        settle(1.5)
        sh('input keyevent KEYCODE_MOVE_END')
        type_(words)

    def keyboard_away() -> None:
        press('back')  # the keyboard, if it's there
        until(lambda: 'mInputShown=true' not in sh('dumpsys input_method'), 'the keyboard gone')

    def beside(words: str) -> None:
        """Type this in the panel beside the written part, and close it all."""
        until(
            lambda: tap_like('Go on with notes') or tap_like('Start notes'),
            'the button of the class that is on',
        )
        until(lambda: top() == 'WkshtActivity' and white(), 'the page to write on')
        settle(1.5)
        more('Typed')
        says('Bold')
        type_at_end(words)
        settle(2)
        keyboard_away()
        if top() == 'WkshtActivity':
            press('back')
        until(lambda: top() == 'MainActivity', 'back')

    sh(f'am start -W -n {APP}/.MainActivity')
    says('Start notes')
    beside('alpha')
    until(lambda: 'alpha' in written(), 'what is typed being kept')
    says('Your notes')  # the main screen has drawn itself again: a tap before that can be lost
    settle(1)
    try:
        reach('Typed notes')
        until(lambda: 'alpha' in screen().lower(), 'the note on the main screen')
        settle(1)
        sh(f'mkdir -p {block}/stays')
        type_at_end(' bravo')
        says('Not saved')
        time.sleep(13)  # a pause, which is when it was said to be saved
        said = screen()
        shot('notes.unsaved')
        lines = re.findall(r'(?:Not s|S)aved[^.,]{0,40}', said)
        assert any(n.startswith('Not') for n in lines), lines
        assert all(n.startswith('Not') for n in lines), lines
        assert len(lines) == 1, ('a screen reader is told once, by the message', lines)
        assert 'bravo' not in written()
        sh(f'rm -r {block}')
        until(lambda: 'bravo' in written(), 'written by itself, once it can be', 40)
        says('Saved ')
        keyboard_away()
        press('back')  # out of the note
        sh(f'mkdir -p {block}/stays')
        beside(' charlie')  # its page is gone with the panel
        time.sleep(3)
        assert 'charlie' not in written()
        sh(f'rm -r {block}')
        until(lambda: 'charlie' in written(), 'what the closed panel had, written', 40)
        assert all(w in written() for w in ('alpha', 'bravo', 'charlie')), written()
    finally:
        sh(f'rm -rf {block}')


def ticks_and_cards_unsaved() -> None:
    """Check a checkmark and a flashcard's answer that can't be written.

    They stay on the screen, and are written once they can be, without doing them again.
    """
    f, at = (
        f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json',
        f'{ROOT}/study.pane/cloud.sync/tablet/cards',
    )
    s = json.loads(sh(f'cat {f}'))
    s['courses'][0]['groups'][0]['units'][0]['items'][0]['done'] = '2026-12-20T00:00:00.000Z'
    push(json.dumps(s), f)

    def card(i: str, q: str) -> dict[str, Any]:
        return {'id': i, 't': 0, 'q': q, 'a': '**that**', 's': 'Test 1e, p. 3'}

    push(
        json.dumps(
            {
                'format': 1,
                'courses': {
                    'test.999': {
                        'test.999/lec/ch.01': {
                            'topics': [['01 Beginnings', '1-1']],
                            'cards': [card('A-1', 'The first?'), card('A-2', 'The second?')],
                        }
                    }
                },
            }
        ),
        f'{at}/cards.json',
    )
    # where the app writes each file first: with a folder there, and something in it, it can't
    blocks = [f'{ROOT}/study.pane/{name}.tmp' for name in ('test.999', 'test.999.cards')]
    mine = f'{ROOT}/study.pane/cloud.sync/progress/devices/*/test.999'

    def ticked() -> bool:
        d = json.loads(sh(f'cat {mine}.json 2>/dev/null') or '{"items":{}}')
        return any(e.get('done') for i, e in d['items'].items() if i == 'vid:bbbbbbbbbbb')

    def answers() -> list[list[str]]:
        d = json.loads(sh(f'cat {mine}.cards.json 2>/dev/null') or '{"answers":[]}')
        return [x[:2] for x in d['answers']]

    sh(f'am start -W -n {APP}/.MainActivity')
    says('1 of 3 completed')
    try:
        sh(' && '.join(f'mkdir -p {b}/stays' for b in blocks))
        tap_first('Completed: vid:bbbbbbbbbbb')
        says('2 of 3 completed')
        pick('Flashcards 2')
        says('Study 2 flashcards')
        tap('Study 2 flashcards')
        says('The first?')
        tap('Show the answer')
        says('that')
        tap_first('Good')
        says('The second?')
        press('back')
        says('1 of 2 started')
        time.sleep(3)
        assert not ticked() and answers() == [], (ticked(), answers())
        sh('rm -r ' + ' '.join(blocks))
        until(
            lambda: ticked() and answers() == [['ch.01:A-1', 3]],
            'both written by themselves, once they can be',
            40,
        )
        time.sleep(12)  # past the next try
        assert answers() == [['ch.01:A-1', 3]], answers()
    finally:
        sh('rm -rf ' + ' '.join(blocks))
    sh(f'am force-stop {APP}')
    sh(f'am start -W -n {APP}/.MainActivity')
    says('1 of 2 started')

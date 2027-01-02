"""Pictures of the app in the very states of the drawings, at their sizes.

Part of tablet.py, which runs it.
"""

import contextlib
import datetime as dt
import itertools
import json
import re
from collections.abc import Generator
from pathlib import Path
from typing import Any

from device import (
    APP,
    BOOK,
    KEY2,
    MADE_UP,
    PHONE,
    ROOT,
    WKSHT,
    own,
    phone,
    push,
    sh,
    shot,
    size,
    small,
    tablet,
    until,
)
from drive import Microsoft, cloud, drive, newer_app, settled
from kit import (
    ask_page,
    dump,
    kept,
    local,
    pick,
    prefs,
    press,
    rainbow,
    reach,
    reply,
    says,
    screen,
    settle,
    tap,
    tap_last,
    tap_like,
    today,
)
from semester import courses6
from where import sure

# a phone as large as the drawing's: 375 x 813 dp, two dots to each
DRAWN_PHONE = 750, 1626, 320
MAP = 'kite.101/product/maps/lec/ch.18/kite.101.ch.18.concept.map.html'
LONG = 'Farther up the line: side fins, spars, the bridle'
SHORT = 'Flyer to tail'


def concept_map(title: str) -> None:
    """Put KITE 101's chapter 18 on the device, with this name for the map's first diagram.

    Every other part of the map gets a short name too: a list is as wide as its longest one.
    """
    html = (MADE_UP / 'kite.101.ch.18.concept.map.html').read_text(encoding='utf-8')
    head = html.index('const P=') + len('const P=')
    parts, end = json.JSONDecoder().raw_decode(html[head:])
    first = next(n for n, p in enumerate(parts) if p['type'] == 'panel')
    for n, p in enumerate(parts):
        p['title'] = title if n == first else f'Part {n + 1}'
    push(html[:head] + json.dumps(parts) + html[head + end :], f'{ROOT}/{MAP}')
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s = json.loads(sh(f'cat {f}'))
    c = s['courses'][0]
    c['code'], c['name'] = 'kite.101', 'KITE 101'
    u = c['groups'][0]['units'][0]
    u['path'], u['scope'], u['label'] = 'kite.101/lec/ch.18', 'ch.18', 'Ch 18'
    u['title'] = 'The Parts of a Kite'
    u['items'][0]['section'] = '18-1'
    u['items'][0]['printed'] = '638-641'
    u['links'] = [{'kind': 'concept.map', 'label': 'Concept map', 'by': '', 'file': MAP}]
    u['fits'] = {
        '18-1': {
            'panel': first,
            'title': title,
            'main': [0],
            'chain': [['Flyer', 'leads the rest', True], ['Lift', 'what comes of it', False]],
            'lit': [0, 1, 2],
            'arrows': [0, 4],
            'words': {
                'id': 'CP-01',
                'q': 'What is the flyer for?',
                'a': 'The flyer and the wind keep a kite in the air together.',
                'page': 638,
            },
        }
    }
    push(json.dumps(s), f)


def chapter() -> None:
    """Open the chapter from the list of them, which shows its title too."""

    def there() -> bool | None:
        if 'Test, part 1' in screen():  # one of its vids: only the chapter's own screen has it
            return True
        tap_like('Ch 18, Exam 1')  # the card of the chapter to go on with
        return None

    until(there, 'the chapter', 60)


def map_drawn() -> None:
    """On a phone, the concept map's title has its line, and the list of parts the one under it.

    With a long name of a part, which is cut, and with short names only.
    """
    size(*DRAWN_PHONE)
    try:
        push(rainbow(), f'{ROOT}/{BOOK}')
        # signed in, as the drawing has it: nothing above the page says anything
        with Microsoft() as microsoft:
            drive()
            microsoft.sign_in()
            until(lambda: 'name="token"' in microsoft.kept(), 'signed in')
            for name, title in (('long', LONG), ('short', SHORT)):
                sh(f'am force-stop {APP}')
                concept_map(title)
                sh(f'am start -W -n {APP}/.MainActivity')
                chapter()
                tap('Concept map')
                says('Where 18-1 fits')
                assert 'signed out' not in screen(), name
                shot(f'map.drawn.{name}')
                for arrow in ('The part before', 'The next part'):  # both are on the screen
                    found = sure(re.search(rf'{arrow}[^>]*bounds="\[\d+,\d+\]\[(\d+),', dump()))
                    assert int(found[1]) <= DRAWN_PHONE[0], (name, arrow, found[1])
    except Exception:
        shot('map_drawn.failed.phone')  # before the screen has its own size again
        raise
    finally:
        size()


VID = 'How a kite is held up by the wind, and why it falls when its line is let go'
TOPICS = 'Beginnings', 'How the Wind Pushes on Paper'
SIZES = ('normal', '1.0'), ('twice.as.large', '2.0')  # of the text, as Android's settings have it
RECT = '(e=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})'


@contextlib.contextmanager
def text_of(scale: str) -> Generator[None]:
    """Have Android show every text this many times as large, and as it was after."""
    sh(f'settings put system font_scale {scale}')
    try:
        yield
    finally:
        sh('settings put system font_scale 1.0')


def started() -> None:
    """Open the app anew, on its main screen."""
    sh(f'am force-stop {APP}; am start -W -n {APP}/.MainActivity')
    says('Calendar', 60)
    settle(2)


def asked(what: str) -> list[Any]:
    """Return the list that this comes to on the app's page."""
    its = ask_page(['Runtime.evaluate', {'expression': f'JSON.stringify({what})'}])
    found: list[Any] = json.loads(its[0]['answers'][0]['result']['value'])
    return found


def named() -> None:
    """Put a vid with a long name on the device, and flashcards of two topics that are ready."""
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s = json.loads(sh(f'cat {f}'))
    items = s['courses'][0]['groups'][0]['units'][0]['items']
    next(i for i in items if i['id'] == KEY2.partition('|')[2])['title'] = VID
    items[0]['done'] = '2026-12-20T00:00:00.000Z'  # its section, so they're ready
    push(json.dumps(s), f)
    cards = [
        {'id': f'A-{n}', 't': t, 'q': q, 'a': a, 's': 'Test 1e, p. 3'}
        for n, (t, q, a) in enumerate(
            (
                (0, 'What holds a kite up?', 'The **wind**'),
                (0, 'What steers it?', 'Its **line**'),
                (1, 'And last?', 'The **tail**'),
            ),
            1,
        )
    ]
    topics = [[f'{n:02} {t}', '1-1'] for n, t in enumerate(TOPICS, 1)]
    unit = {'test.999/lec/ch.01': {'topics': topics, 'cards': cards}}
    push(
        json.dumps({'format': 1, 'courses': {'test.999': unit}}),
        f'{ROOT}/study.pane/cloud.sync/tablet/cards/cards.json',
    )


def scrolled(name: str) -> None:
    """Scroll until what has this name is in the middle of the screen, if the page is that long."""
    asked(
        f"""[...document.querySelectorAll('.t')].filter(e=>e.offsetHeight&&
        e.textContent.startsWith({json.dumps(name)})).map(e=>e.scrollIntoView({{block:'center'}}))"""
    )
    settle(1)


def names_whole() -> None:
    """Check that no name on the page is cut."""
    cut = asked(
        """[...document.querySelectorAll('.t')].filter(e=>e.offsetHeight&&
        (e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+1)).map(e=>e.textContent)"""
    )
    assert not cut, f'cut off: {cut}'


def heading_free() -> None:
    """Check that no button lies over the heading."""
    head, buttons = asked(
        f"""(()=>{{
        const h=[...document.querySelectorAll('.calhead .what')].find(e=>e.offsetHeight);
        const r=document.createRange();r.selectNodeContents(h);
        const its=[...document.querySelectorAll('.calhead button,.leave')];
        return [{RECT}(r),its.filter(e=>e.offsetHeight).map({RECT})]}})()"""
    )
    over = [
        b
        for b in buttons
        if min(b[2], head[2]) - max(b[0], head[0]) > 1
        and min(b[3], head[3]) - max(b[1], head[1]) > 1
    ]
    assert buttons, 'there is no button beside the heading'
    assert not over, f'over the heading at {head}: {over}'


def numbers_level() -> None:
    """Check that each topic's number is level with the first line of its name."""
    rows = asked(
        f"""[...document.querySelectorAll('.row.line .t')].filter(e=>e.offsetHeight).map(e=>{{
        const line=n=>{{const r=document.createRange();r.selectNodeContents(n);
          const b=r.getClientRects()[0];return b.top+b.height/2}};
        return [e.textContent,line(e.previousElementSibling),line(e),
          {RECT}(e)[3],{RECT}(e.nextElementSibling)[1]]}})"""
    )
    assert [r[0] for r in rows] == list(TOPICS), rows
    for name, number, first, end, count in rows:
        assert abs(number - first) < 4, f'{name}: its number is at {number}, and it is at {first}'
        assert count >= end - 2, f"{name}: what's ready is at {count}, beside it, not under {end}"


@phone
def phone_large() -> None:
    """On a phone, a heading has no button over it, and larger text leaves every name whole.

    The calendar, the flashcards and their topics, a chapter's vids, and a damaged list of
    flashcards, with the text as it comes and twice as large.
    """
    named()
    for text, scale in SIZES:
        with text_of(scale):
            started()
            until(lambda: tap_like('Calendar'), 'the calendar', 20)
            settle(2)
            shot(f'phone.calendar.month.text.{text}')
            heading_free()
            press('back')
            until(lambda: tap_like('Flashcards'), 'the flashcards', 20)
            says('Study 3 flashcards')
            settle(2)
            shot(f'phone.flashcards.text.{text}')
            heading_free()
            if text != 'normal':
                scrolled(TOPICS[1])
                shot(f'phone.flashcards.topics.text.{text}')
                names_whole()
                numbers_level()
            press('back')
            says('Calendar', 20)
            until(
                lambda: 'Test, part 1' in screen() or (tap_like('Ch 01') and None),
                'the chapter',
                30,
            )
            settle(2)
            scrolled(VID)
            shot(f'phone.chapter.vids.text.{text}')
            if text != 'normal':
                names_whole()
    damaged()
    for text, scale in SIZES:
        with text_of(scale):
            started()
            until(lambda: tap_like('Flashcards'), 'the flashcards', 20)
            says("The list of flashcards can't be read (")
            settle(2)
            shot(f'phone.flashcards.damaged.text.{text}')
            heading_free()
            [[left, _, right, _], wide] = asked(
                f"[{RECT}(document.querySelector('.sorry')),innerWidth]"
            )
            assert left >= 0 and right <= wide, f'it is from {left} to {right}, of {wide}'


def arrow_free() -> None:
    """Check that the words of each button on the first screen end before its arrow."""
    rows = asked(
        f"""[...document.querySelectorAll('nav .until')].filter(e=>e.offsetHeight).map(e=>{{
        const r=document.createRange();r.selectNodeContents(e.querySelector('.what'));
        return [e.textContent,{RECT}(r)[2],{RECT}([...e.querySelectorAll('svg')].pop())[0]]}})"""
    )
    assert rows, 'the first screen has no such button'
    for name, words, arrow in rows:
        assert words <= arrow, f'{name}: its words end at {words}, and its arrow starts at {arrow}'


EXAM = "document.querySelector('.class2:has(> .entry.test)')"


def exam_today() -> None:
    """Put the chapter's exam on today."""
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s = json.loads(sh(f'cat {f}'))
    c = s['courses'][0]
    g = c['groups'][0]
    test = {
        'id': g['id'],
        'test': g['label'],
        'title': g['label'],
        'units': [u['path'] for u in g['units']],
    }
    c['dates'] = {
        'by': 'Dr. Test',
        'tentative': False,
        'days': [{'day': f'{today():%Y-%m-%d}', 'lec': test}],
    }
    push(json.dumps(s), f)


def exam_shown(name: str) -> str:
    """Show the day of the exam, which is today, and return what its card says."""
    if small():
        asked("[document.querySelector('nav .until').click()]")
    until(lambda: asked(f'[!!{EXAM}]')[0], "the exam's day", 20)
    settle(2)
    asked(f"[{EXAM}.querySelector('.test').scrollIntoView({{block:'center'}})]")
    settle(1)
    shot(name)
    return str(asked(f'[{EXAM}.innerText]')[0])


def cards_damaged_drawn() -> None:
    """With a damaged list of flashcards, every place that shows them says so.

    The first screen of a phone, a chapter's page, and the day of its exam, on a tablet and on a
    phone, with the text as it comes and twice as large. With a good list, they're as before.
    """
    named()
    for state in ('good', 'damaged'):
        if state == 'damaged':
            damaged()
        for form, its, scale in (
            ('', (), '1.0'),
            ('', PHONE, '1.0'),
            ('.text.twice.as.large', PHONE, '2.0'),
        ):
            size(*its)
            try:
                with text_of(scale):
                    places_drawn(state, form)
            except Exception:
                shot(f'cards_damaged_drawn.failed{form}')
                raise
            finally:
                size()


def places_drawn(state: str, form: str) -> None:
    """Take a picture of each place, and check what it says. A phone's has 'phone' in its name."""
    good = state == 'good'
    started()
    if small():
        says('Flashcards: 3 ready' if good else "Flashcards: can't be read", 20)
        settle(2)
        shot(f'first.screen.{state}{form}')
        arrow_free()
        until(lambda: 'Reading' in screen() or (tap_like('Ch 01') and None), 'the chapter', 40)
        until(lambda: tap_like('Flashcards'), 'its flashcards', 20)
    says('3 ready, about' if good else "The list of flashcards can't be read")
    settle(2)
    shot(f'chapter.{state}{form}')
    if not good and not small():
        pick('Flashcards')
        says("The list of flashcards can't be read (")
        settle(2)
        shot(f'flashcards.{state}')
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    before = sh(f'cat {f}')
    exam_today()
    try:
        sh(f'am force-stop {APP}; am start -W -n {APP}/.MainActivity')
        says('Exam 1 today', 60)
        settle(2)
        said = exam_shown(f'exam.{state}{form}')
        button = 'Flashcards: 0 of 3 started' if good else "Flashcards: can't be read"
        assert button in said, said
        # its words, the button, and the card around it
        words, end, card = asked(
            f"""(()=>{{const c={EXAM},b=c.querySelector('button.nextclass');
            const r=document.createRange();r.selectNodeContents(b);
            return [r,b,c].map({RECT}).map(x=>x[2])}})()"""
        )
        assert words <= end <= card, f'its words end at {words}, it at {end}, its card at {card}'
        if not good:
            asked(f"[{EXAM}.querySelector('button').click()]")
            says("The list of flashcards can't be read (")
            settle(2)
            if small():
                shot(f'flashcards.{state}{form}')
    finally:
        push(before, f)


def damaged() -> None:
    """Leave only the start of the list of flashcards."""
    f = f'{ROOT}/study.pane/cloud.sync/tablet/cards/cards.json'
    push(sh(f'cat {f}')[:60], f)


HERE = 'test.999/product'
# what each is called, its kind, and its file
ALONE = (
    (
        'study guide',
        'study.guide',
        f'{HERE}/study.guides/lec/ch.01/test.999.ch.01.study.guide.html',
    ),
    ('concept map', 'concept.map', f'{HERE}/maps/lec/ch.01/test.999.ch.01.concept.map.html'),
    ('course map', 'course.map', f'{HERE}/maps/test.999.course.map.html'),
)
GOOD = (
    '<!DOCTYPE html><html lang="en"><body style="font-size:30px"><header>Kites</header>'
    '<main><h1>Kites</h1><p>They fly.</p></main></body></html>'
)


def damaged_pages_drawn() -> None:
    """Check that a study guide or a map whose file is damaged says so, and can be tried again.

    The guide beside its chapter and in a window of its own, each map in the panel, and all three
    as a page by itself: on a tablet and on a phone, with the text as it comes and twice as large.
    A page that's only cut off shows as far as it goes.
    """
    named()
    f = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
    s = json.loads(sh(f'cat {f}'))
    for what, kind, file in ALONE:
        of = s['courses'][0] if kind == 'course.map' else s['courses'][0]['groups'][0]['units'][0]
        of['links'].append({'kind': kind, 'label': what.capitalize(), 'by': '', 'file': file})
    push(json.dumps(s), f)
    for form, its, scale in (
        ('', (), '1.0'),
        ('', PHONE, '1.0'),
        ('.text.twice.as.large', PHONE, '2.0'),
    ):
        size(*its)
        try:
            with text_of(scale):
                guide_beside(form)
                map_inside(*ALONE[1], MADE_UP / 'kite.101.ch.18.concept.map.html', form)
                map_inside(*ALONE[2], MADE_UP / 'kite.101.course.map.html', form)
                for what, kind_, path in ALONE:
                    alone(what, kind_, path, form)
        except Exception:
            shot(f'damaged_pages_drawn.failed{form}')
            raise
        finally:
            size()


def guide_beside(form: str) -> None:
    """Open the damaged guide beside its chapter: on a phone, on the whole screen."""
    _, _, file = ALONE[0]
    push(bytes(5000), f'{ROOT}/{file}')
    started()
    asked("[(show('test.999','lec','lec/ch.01'),1)]")
    settle(2)
    if small():
        asked("[document.querySelector('[data-k^=topstudy]').click()]")
    else:
        asked("[(look('study.guide'),1)]")
    says("This study guide can't be read.")
    settle(2)
    shot(f'study.guide.pane{form}')
    assert 'Open it as a page' not in screen(), 'it offers a page that would be empty'
    if not small():
        asked("[document.querySelector('#fit [data-k^=pop]').click()]")
        settle(2)
        says("This study guide can't be read.")
        settle(2)
        shot('study.guide.window')
    push(GOOD, f'{ROOT}/{file}')
    tap('Try again')
    says('They fly.')


def map_inside(what: str, kind: str, path: str, whole: Path, form: str) -> None:
    """Open a damaged map in the panel: on a phone, on the whole screen."""
    push(b'', f'{ROOT}/{path}')
    started()
    asked("[(show('test.999','lec','lec/ch.01'),1)]")
    settle(2)
    if not small():
        asked(f"[(look('{kind}'),1)]")
    elif kind == 'course.map':
        asked(f"[(void tools.open('{kind}'),1)]")
    else:
        asked("[document.querySelector('[data-k^=topconcept]').click()]")
    says(f"This {what} can't be read.")
    settle(2)
    shot(f'{kind}.pane{form}')
    assert 'Open it as a page' not in screen(), 'it offers a page that would be empty'
    push(whole.read_bytes(), f'{ROOT}/{path}')
    tap('Try again')
    until(lambda: asked("[!document.querySelector('#fit .sorry')]")[0], 'the map')


def alone(what: str, kind: str, path: str, form: str) -> None:
    """Open one as a page by itself: with only zeros, empty, whole again, and cut off."""
    line = f"This {what} can't be read."
    for its in (bytes(5000), b''):
        push(its, f'{ROOT}/{path}')
        sh(f'am force-stop {APP}; am start -W -n {APP}/.MapActivity --es path {path}')
        says(line)
    settle(2)
    shot(f'{kind}.page{form}')
    push(GOOD, f'{ROOT}/{path}')
    tap('Try again')
    says('They fly.')
    assert line not in screen(), 'a good one is said to be damaged'
    push(GOOD[: GOOD.index(' fly')], f'{ROOT}/{path}')
    sh(f'am force-stop {APP}; am start -W -n {APP}/.MapActivity --es path {path}')
    says('They')
    assert line not in screen(), 'one that is only cut off is said to be damaged'


def under(words: str, button: str) -> None:
    """Check that a note's button is under its words, and that they have the whole width."""
    note, says_, at = asked(
        f"""(()=>{{
        const d=[...document.querySelectorAll('#tabletbar div')]
          .find(e=>e.textContent.includes({json.dumps(words)}));
        const b=d.querySelector('button');
        return [{RECT}(d),{RECT}(d.querySelector('span')),
          b.textContent==={json.dumps(button)}?{RECT}(b):null]}})()"""
    )
    assert at, f'its button is not {button}'
    assert at[1] >= says_[3], f'{button} is beside its words: {at}, {says_}'
    assert abs(at[0] - says_[0]) < 2, f'{button} is not at the left: {at}, {says_}'
    assert at[2] < note[2] and at[3] < note[3], f'{button} is not in its note: {at}, {note}'


@phone
def phone_notices() -> None:
    """On a phone, the button of a note above the page is under its words, never beside them.

    You're signed out, a wksht changed in two places, and a newer version is here: each by itself,
    with the text as it comes and twice as large.
    """
    named()
    for text, scale in SIZES:
        with text_of(scale):
            started()
            shot(f'phone.main.screen.text.{text}')
            under('signed out of OneDrive', 'Sign in')
    _, newer = newer_app()
    question = {WKSHT: {'here': '1' * 32, 'there': '2' * 32, 'mine': 0, 'theirs': 0}}
    kept = f'/data/data/{APP}/shared_prefs/sync.xml'
    its = f'/data/data/{APP}/files/update/study.pane.apk'
    with Microsoft() as microsoft:
        drive()
        microsoft.sign_in()
        until(lambda: 'name="token"' in microsoft.kept(), 'signed in')
        settle(2)
        microsoft.line(False)  # so no sync finds out that there's nothing to choose about
        sh(f'am force-stop {APP}')
        line = json.dumps(question).replace('"', '&quot;')
        was = sh(f'cat {kept}')
        push(
            was.replace('</map>', f'<string name="asks">{line}</string></map>'),
            '/data/local/tmp/sync.xml',
        )
        sh(f'cat /data/local/tmp/sync.xml > {kept}')
        for text, scale in SIZES:
            with text_of(scale):
                sh(f'am force-stop {APP}; am start -W -n {APP}/.MainActivity')
                says('changed in two places')
                reply('Later')
                says('1 wksht changed both here')
                shot(f'phone.choose.text.{text}')
                under('changed both here', 'Choose')
        sh(f'am force-stop {APP}')
        push(was, '/data/local/tmp/sync.xml')
        sh(f'cat /data/local/tmp/sync.xml > {kept}')
        push(newer.read_bytes(), its)
        own(f'/data/data/{APP}/files')
        for text, scale in SIZES:
            with text_of(scale):
                sh(f'am force-stop {APP}; am start -W -n {APP}/.MainActivity')
                says('Update Study Pane?')
                tap_last('Later')
                says('A newer version of this app is here')
                shot(f'phone.update.text.{text}')
                under('A newer version', 'Update')


# ---- a file that changed in two places, and what's written large, with the six made-up courses

MINUTE = '020209552027.00'  # five minutes before a class: Tue, Feb 2, 2027, 9:55
Files = dict[str, bytes]
# how a screen is called in the drawings, its size, and how large its text is
FORMS = (
    ('tablet', None, '1.0'),
    ('phone', PHONE, '1.0'),
    ('phone.text.twice.as.large', PHONE, '2.0'),
)


@contextlib.contextmanager
def six_courses() -> Generator[tuple[Microsoft, Files]]:
    """Have the six courses on the device, a few minutes before a class of KITE 101."""
    files, _ = courses6()
    sh(f'settings put global auto_time 0; date {MINUTE}; rm -rf {ROOT}')
    prefs('sync')  # nothing has come yet
    try:
        with Microsoft(files) as microsoft:
            drive()
            microsoft.sign_in()
            until(lambda: kept('sync').get('moved') == 'true', 'the first sync', 120)
            until(settled, 'the end of it', 120)
            sh(f'am force-stop {APP}; am start -W -n {APP}/.MainActivity')
            says('Start notes', 60)
            pick('KITE 101 LEC', 'Classes')
            settle(2)
            yield microsoft, files
    finally:
        sh(f'date {dt.datetime.now(dt.UTC):%m%d%H%M%Y.%S}; settings put global auto_time 1')


@contextlib.contextmanager
def form(its: tuple[int, int, int] | None, scale: str) -> Generator[None]:
    """Have a screen of this size, with its text this many times as large."""
    if its:
        size(*its)
    try:
        with text_of(scale):
            settle(2)
            yield
    finally:
        size()


def buttons_whole(form_: str) -> None:
    """Check that a question shows each of its buttons whole, and take a picture.

    Also when a phone with large text is turned on its side, and back.
    """

    def whole() -> bool:
        on = dump()
        at: list[int] = []
        for name in ('Compare', 'Later', 'Keep both'):
            its = re.search(rf' text="{name}"[^>]*bounds="\[\d+,(\d+)\]\[\d+,(\d+)\]"', on)
            at.append(int(its[2]) - int(its[1]) if its else 0)
        # one that's cut off is lower than the others, and one out of sight isn't there
        return min(at) > 0 and max(at) - min(at) <= 1

    for turned in (0, 1, 0) if form_.endswith('large') else (0,):
        sh(f'wm user-rotation lock {turned}')
        until(lambda t=turned: shot().size == (tablet.w, tablet.h)[:: -1 if t else 1], 'turned')
        settle(2)
        name = f'question.{form_}{".on.its.side" if turned else ""}'
        shot(name)
        until(whole, f'every button of {name}', 15)


def before_class(questions: int = 0, form_: str = '') -> None:
    """Open the app anew, at that minute, and put off what it asks about.

    questions: how many files changed in two places. It asks about each of them once, and about the
    next one only when the one before is closed.
    form_: how the screen is called, to look at the questions' buttons too.
    """
    sh(f'am force-stop {APP}; date {MINUTE}; am start -W -n {APP}/.MainActivity')
    put_off: list[str] = []

    def another() -> str | None:
        its = re.search(r'changed in two places\s+(\S+)', screen())
        return str(its[1]) if its and its[1] not in put_off else None

    for n in range(1, questions + 1):
        put_off.append(until(another, f'question {n} of {questions}', 60))
        if form_:
            buttons_whole(form_)
        reply('Later')
    says('Start notes', 60)
    settle(3)


def dated(path: str, second: int = 0) -> None:
    """Have a file changed at the same minute each time, since a question about it says when.

    second: another one for each change of the same file. The app knows a change by its time.
    """
    sh(f"touch -t 202702020540.{second:02} '{ROOT}/{path}'")
    own(ROOT)


def both_changed(microsoft: Microsoft, files: Files, path: str) -> None:
    """Change a wksht here, and the same one in OneDrive."""
    sh(f'am force-stop {APP}')
    push(files[path] + b'\n% here\n', f'{ROOT}/{path}')
    dated(path)
    microsoft.put(path, files[path] + b'\n% there\n')


def still_to_go(paths: list[str]) -> None:
    """Have the app know of these that OneDrive doesn't have them yet."""
    f = f'/data/data/{APP}/shared_prefs/sync.xml'
    was = sh(f'cat {f}')
    more = ''.join(f'<string>{p}</string>' for p in paths)
    now = was.replace('<set name="waiting">', f'<set name="waiting">{more}')
    assert now != was, was
    push(now, '/data/local/tmp/sync.xml')
    sh(f'cat /data/local/tmp/sync.xml > {f}')


def button_says(state: str, form_: str, button: str, lines: list[str]) -> None:
    """Check what the Sync button says, in the menu and with its own menu, and take pictures."""
    until(lambda: asked('[pane.status().state]') != ['busy'], 'the end of the sync', 60)
    asked(
        """[(menus.open('menu'),document.querySelector('.tools [data-k=sync]')
        .scrollIntoView({block:'center'}),1)]"""
    )
    settle(2)
    shot(f'{state}.menu.{form_}')
    [line, number] = asked(
        """[document.querySelector('.tools [data-k=sync] .name').textContent,
        document.querySelector('.tools [data-k=sync] .count')?.textContent??'']"""
    )
    assert (line, number) == (button, ''), (state, form_, line, number)
    asked("[(menus.close(),tools.menu('sync'),1)]")
    settle(2)
    shot(f'{state}.sync.{form_}')
    [its] = asked("[document.querySelector('dialog').innerText]")
    found = [x for x in its.split('\n') if x]
    assert found[0] == button, found
    assert found[-len(lines) :] == lines, (state, form_, found)
    # what doesn't fit is a swipe away, also the last line, and a finger can press it
    [there] = asked(
        """[(()=>{const b=[...document.querySelectorAll('dialog button')].at(-1);
        b.scrollIntoView({block:'end'});const r=b.getBoundingClientRect();
        return b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()]"""
    )
    assert there, f'{state}.{form_}: its last line is out of reach'
    asked('[(menus.close(),1)]')


def settings_say(state: str, form_: str, lines: list[str]) -> None:
    """Check what Settings says of it, and take a picture."""
    sh(f'am start -W -n {APP}/.DriveActivity')
    settle(3)
    x, y = ('500 1100', '500 700') if form_ == 'tablet' else ('500 1700', '500 1100')

    def seen() -> bool | None:
        if 'for your choice.' in screen():
            return True
        sh(f'input swipe {x} {y} 600')
        settle(2)
        return None

    until(seen, 'how it goes, in Settings', 60)
    shot(f'{state}.settings.{form_}')
    text = screen().replace('&#10;', '\n')
    for line in lines:
        assert line in text, (state, form_, line, text)
    assert ' to go to OneDrive' not in text or any(' to go to OneDrive' in x for x in lines), text


def choice_drawn() -> None:
    """Check that a file that changed in two places waits for your choice, and not for OneDrive.

    The Sync button, its menu, and Settings say so, on a tablet and on a phone, also with the text
    twice as large. Alone, together with what really has to go, and two of them. The question
    itself shows each of its buttons whole.
    """
    one, two = '1 file waits for your choice.', '2 files wait for your choice.'
    goes = '2 files wait to go to OneDrive.'
    why = "Microsoft can't be reached. Check that this device is online."
    menu = ['Choose', 'Sync now', 'Settings']
    with six_courses() as (microsoft, files):
        its = sorted(
            f
            for f in files
            if f.startswith('kite.101/product/wkshts/') and f.endswith('.wksht.pdf')
        )

        def looks(state: str, says_: list[str], questions: int = 1, fault: str = '') -> None:
            for name, screen_, scale in FORMS:
                with form(screen_, scale):
                    before_class(questions, name if state == 'one' else '')
                    button_says(state, name, 'Not synced', [*says_, *menu])
                    settings_say(state, name, [fault, *says_])

        both_changed(microsoft, files, its[0])
        looks('one', [one])
        sh(f'am force-stop {APP}')
        microsoft.line(False)
        still_to_go(its[2:4])
        looks('mixed', [one, goes], fault=why)
        # signing out says both too
        sh(f'am force-stop {APP}; am start -W -n {APP}/.DriveActivity')  # from its top
        reach('Sign out')
        says('Sign out of OneDrive?')
        text = screen()
        shot('mixed.sign.out')
        assert f"2 files you wrote on aren't in OneDrive yet. {one}" in text, text
        tap('Cancel')
        microsoft.line(True)
        both_changed(microsoft, files, its[1])
        looks('two', [two], questions=2)
        # Choose asks about one of them
        before_class(questions=2)
        asked("[(tools.menu('sync'),1)]")
        settle(2)
        tap('Choose')
        says('changed in two places')
        assert not microsoft.wrong, microsoft.wrong


def questions() -> str:
    """Return what the app asks about, or nothing while it's just writing that down."""
    return kept('sync').get('asks', '')


def said(words: str) -> bool:
    """Whether Android shows the app's message with just these words now."""
    return f' text={words} ' in sh('dumpsys notification --noredact').partition('Toast Q')[2]


def too_late(*cases: tuple[str, list[str], str, bool]) -> None:
    """Choose about a wksht once another device was faster, on a tablet and on phones.

    Each case has its name, what's pressed before the other device does something, what's pressed
    after it, and whether the wksht changed once more there or was settled. Nothing is chosen then.
    """
    was, changes = local(), itertools.count()
    with Microsoft(cloud()) as microsoft:
        drive()
        microsoft.sign_in()
        says('just now')
        until(settled, 'the first sync', 60)
        for name, its, scale in FORMS:
            with form(its, scale):
                for how, first, then, is_changed in cases:
                    words = (
                        'It changed again. Choose once more.'
                        if is_changed
                        else 'Already settled. Nothing was chosen.'
                    )
                    sh(f'am force-stop {APP}')
                    mine, theirs = (
                        was + f'\n% {where}, {name}, {how}\n'.encode()
                        for where in ('here', 'there')
                    )
                    push(mine, f'{ROOT}/{WKSHT}')
                    dated(WKSHT, next(changes))
                    microsoft.put(WKSHT, theirs)
                    sh(f'am start -W -n {APP}/.MainActivity')
                    says('changed in two places', 90)
                    settle(2)
                    for button in first:
                        reply(button)
                        says('Keep this one')
                    asks = until(questions, "the app's questions")
                    now = theirs + b'% again\n' if is_changed else mine
                    microsoft.put(WKSHT, now)
                    asked('[(pane.sync(true),1)]')  # at once, and not in a minute
                    until(lambda a=asks: questions() not in {'', a}, 'the app hearing of it', 90)
                    # Android takes the message away after about 4 seconds, and the main screen
                    # can take longer than that to rest, so it's looked for at once
                    reply(then, rest=False)
                    until(lambda w=words: said(w), f'"{words}"', 5)
                    settle(0.7)
                    until(lambda: 'Keep this one' not in screen(), 'the main screen')
                    shot(f'{how}.{name}')
                    assert local() == mine, f'{how}: another one is here now'
                    assert microsoft.get(WKSHT) == now, f'{how}: another one is in OneDrive now'
        assert not microsoft.wrong, microsoft.wrong


def choice_late() -> None:
    """Say so when a choice about a wksht comes too late, since another device was faster.

    It was settled there while the question was open, or changed once more. On a tablet and on a
    phone, also with the text twice as large. Nothing is chosen then.
    """
    too_late(('settled', [], 'Keep both', False), ('changed', [], 'Keep both', True))


def compare_late() -> None:
    """Say the same where both versions are compared, and when there's nothing left to compare.

    It was settled or changed once more while both were open, or settled before they opened.
    """
    too_late(
        ('compared.settled', ['Compare'], 'Keep both', False),
        ('compared.changed', ['Compare'], 'Keep both', True),
        ('compared.gone', [], 'Compare', False),
    )


def edges() -> list[tuple[str, int, int, int]]:
    """Return each line about the exam and what there is to do now.

    How far its words run out of it or off the screen, to the right and below, and how high it is.
    """
    return [
        (name, right, low, high)
        for name, right, low, high in asked(
            """[...document.querySelectorAll('.going .btn,.soon .btn,nav .btn.until')]
            .filter(b=>b.offsetWidth).map(b=>{
            const r=b.getBoundingClientRect(),g=document.createRange();g.selectNodeContents(b);
            const all=[...g.getClientRects()],most=k=>Math.max(...all.map(x=>x[k]));
            return [b.innerText.replace(/\\s+/g,' '),
              Math.round(Math.max(most('right'),r.right)-Math.min(r.right,innerWidth)),
              Math.round(most('bottom')-r.bottom),Math.round(r.height)]})"""
        )
    ]


def exam_drawn() -> None:
    """Keep "Start notes" and the line about the exam whole on the screen with larger text.

    What's longer goes on on the next line. With the text as it comes, each has one line.
    """
    one_line = 60
    with six_courses():
        for name, its, scale in (
            ('phone.text.1.0', PHONE, '1.0'),
            ('phone.text.1.3', PHONE, '1.3'),
            ('phone.text.1.5', PHONE, '1.5'),
            ('phone.text.2.0', PHONE, '2.0'),
            ('tablet.text.1.0', None, '1.0'),
            ('tablet.text.2.0', None, '2.0'),
        ):
            with form(its, scale):
                before_class()
                shot(name)
                found = edges()
                words = ' '.join(x[0] for x in found)
                assert 'Start notes' in words, found
                assert 'Exam 1' in words, found
                for what, right, low, high in found:
                    assert right <= 0, f'{name}: {what} runs {right} off the right edge'
                    assert low <= 0, f'{name}: {what} runs {low} out of its button'
                    assert scale != '1.0' or high <= one_line, f'{name}: {what} is {high} high'

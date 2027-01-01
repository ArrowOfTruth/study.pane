"""What you made that can't be written yet is there again after Android ended the app.

The courses' folder takes nothing meanwhile (unwritable). Part of tablet.py, which runs it.
"""

import contextlib
import datetime as dt
import json
import re
import time
from collections.abc import Generator
from typing import Any

from device import APP, KEY, KEY2, ROOT, push, sh, shot, until
from kit import (
    dates_say,
    dump,
    more,
    one_day,
    opened,
    pick,
    press,
    reach,
    says,
    screen,
    settle,
    tap,
    tap_at,
    tap_first,
    today,
    top,
    type_,
)

SNAPSHOT = f'{ROOT}/study.pane/cloud.sync/tablet/snapshot.json'
DEVICES = f'{ROOT}/study.pane/cloud.sync/progress/devices'
FOLDER = f'/data/data/{APP}/files/waits'  # where what can't be written waits (Waits.kt)
COPY = '/data/local/tmp/waits.copy'
TRY = 40  # seconds: what waits is tried again every 10


@contextlib.contextmanager
def unwritable() -> Generator[None]:
    """Have the courses' folder take no file, new or changed, until this is over."""
    sh(f'chmod -R a-w {ROOT}')
    try:
        yield
    finally:
        sh(f'chmod -R u+w {ROOT}')


def end() -> None:
    """End the app as Android does: at once, and without a word to it."""
    sh(f'am force-stop {APP}')
    until(lambda: not sh(f'pidof {APP}').strip(), 'the app ended')


def start() -> None:
    """Start the app, with its main screen."""
    sh(f'am start -W -n {APP}/.MainActivity')
    until(lambda: top() == 'MainActivity', 'the main screen')


def of(name: str) -> dict[str, Any]:
    """Return what this device's own file has: test.999.notes, or nothing when there is none.

    The other device's, where a test has one, is in a folder that's named other.
    """
    each = f'for d in {DEVICES}/*; do [ "${{d##*/}}" = other ] || cat $d/{name}.json; done'
    its = sh(f'({each}) 2>/dev/null')
    return dict(json.loads(its or '{}'))


def classes(*more_days: dict[str, Any]) -> str:
    """Put a class on today, which is on now. Return the key of its notes."""
    s, day = json.loads(sh(f'cat {SNAPSHOT}')), f'{today():%Y-%m-%d}'
    s['courses'][0]['dates'] = {
        'tentative': True,
        'by': 'Dr. Test',
        'lec': {'time': f'12:00-11:59 {sh("date +%p").strip()}', 'room': 'Hall 7'},
        'lab': None,
        'days': [{'day': day, 'lec': {'units': ['lec/ch.01'], 'title': 'Beginnings'}}, *more_days],
    }
    push(json.dumps(s), SNAPSHOT)
    return f'lec/{day}'


def notes(key: str) -> str:
    """Return what this device's file has of the note."""
    return str(of('test.999.notes').get('notes', {}).get(key, {}).get('html', '')).lower()


def typed_and_ended() -> tuple[str, int]:
    """Type a note that can't be written, and end the app. Return its key, and when it began.

    The app was started once before, and has a note that's written.
    """
    one_day()
    key = classes()
    began = int(sh('date +%s').strip()) * 1000 - 60_000
    name = re.sub(r'[^a-z0-9]+', '.', sh('getprop ro.product.model').strip().lower()).strip('.')
    push(
        json.dumps(
            {
                'version': 1,
                'course': 'test.999',
                'notes': {key: {'html': '<div>alpha</div>', 'at': began, 'saw': {}}},
            }
        ),
        f'{DEVICES}/{name}/test.999.notes.json',
    )
    start()
    says('Your notes')
    settle(1)
    reach('Typed notes')
    until(lambda: 'alpha' in screen().lower(), 'the note on the main screen')
    settle(1)
    with unwritable():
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
        type_(' bravo')
        says('Not saved')
        until(lambda: 'bravo' in screen().lower(), 'all of it typed')
        settle(2)
        sh(f'rm -rf {COPY}; cp -a {FOLDER} {COPY} 2>/dev/null || true')
        end()
        assert 'bravo' not in notes(key), 'it was written after all, so this shows nothing'
    return key, began


def waits_note() -> None:
    """Return a typed note that couldn't be written, after the app was ended and started again."""
    key, _ = typed_and_ended()
    start()
    until(lambda: 'bravo' in notes(key), 'the note in its file', TRY)
    assert notes(key).count('alpha') == 1, notes(key)
    shot('waits.note')


def waits_beside_newer() -> None:
    """Keep both when a newer version of a note comes from OneDrive while this one waits."""
    key, began = typed_and_ended()
    # typed on another device later, which had seen only what was written here
    push(
        json.dumps(
            {
                'version': 1,
                'course': 'test.999',
                'notes': {
                    key: {
                        'html': '<div>alpha charlie</div>',
                        'at': int(sh('date +%s').strip()) * 1000 + 60_000,
                        'saw': dict.fromkeys(names(), began),
                    }
                },
            }
        ),
        f'{DEVICES}/other/test.999.notes.json',
    )
    start()
    until(lambda: 'bravo' in notes(key), 'the note in its file', TRY)
    assert 'charlie' not in notes(key), notes(key)
    says('Your notes')
    settle(1)
    if 'charlie' not in screen().lower():  # the note can be open still, as it was
        reach('Typed notes')
    until(
        lambda: all(w in screen().lower() for w in ('charlie', 'also typed on', 'bravo')),
        'both versions on the screen',
    )
    shot('waits.both')


def names() -> list[str]:
    """Return the devices that have a folder, but for the other one."""
    return [n for n in sh(f'ls {DEVICES}').split() if n != 'other']


def waits_once() -> None:
    """Write what waited once, and not again at the next 3 starts.

    Each of them finds it waiting still, as when the app was ended right after it was written, and
    before it was let go of.
    """
    key, _ = typed_and_ended()
    assert sh(f'ls {COPY} 2>/dev/null').strip(), 'nothing of it was on the disk'
    for n in range(3):
        if n:
            end()
            sh(f'rm -rf {FOLDER}; cp -a {COPY} {FOLDER}')
        start()
        until(lambda: 'bravo' in notes(key), 'the note in its file', TRY)
        until(lambda: not sh(f'ls {FOLDER}').strip(), 'nothing waiting anymore', TRY)
        its = notes(key)
        assert [its.count(w) for w in ('alpha', 'bravo')] == [1, 1], (n, its)


def waits_rest() -> None:
    """Return all the rest that couldn't be written, after the app was ended and started again.

    A flashcard's answer, a checkmark on the main screen and one on a wksht's, a day on the
    calendar, and a color.
    """
    one_day()
    classes(
        {
            'day': f'{today() + dt.timedelta(9):%Y-%m-%d}',
            'lec': {'test': 'Exam 1', 'id': 'lec/exam.01', 'title': 'Exam 1', 'units': []},
        }
    )
    s = json.loads(sh(f'cat {SNAPSHOT}'))  # its flashcards are there once the section is read
    s['courses'][0]['groups'][0]['units'][0]['items'][0]['done'] = '2026-12-20T00:00:00.000Z'
    push(json.dumps(s), SNAPSHOT)
    card = {'id': 'A-1', 't': 0, 'q': 'The first?', 'a': '**that**', 's': 'Test 1e, p. 3'}
    unit = {'topics': [['01 Beginnings', '1-1']], 'cards': [card, {**card, 'id': 'A-2'}]}
    push(
        json.dumps({'format': 1, 'courses': {'test.999': {'test.999/lec/ch.01': unit}}}),
        f'{ROOT}/study.pane/cloud.sync/tablet/cards/cards.json',
    )
    vid, other = KEY.split('|')[1], KEY2.split('|')[1]

    def written() -> dict[str, bool]:
        items = of('test.999').get('items', {})
        return {
            'the checkmark': bool(items.get(other, {}).get('done')),
            "the one on a wksht's screen": bool(items.get(vid, {}).get('done')),
            'the day': items.get(vid, {}).get('planned') == f'{today():%Y-%m-%d}',
            'the answer': [x[:2] for x in of('test.999.cards').get('answers', [])]
            == [['ch.01:A-1', 3]],
            'the color': of('all.colors').get('items', {}).get('is') == [3, 2, 1, 4, 5, 6],
        }

    start()
    says('Dates are tentative')
    with unwritable():
        tap_first(f'Completed: {other}')
        says('2 of 3 completed')
        tap(f'Put something on {dates_say(0)}')
        says('Put on ')
        m = re.findall(
            r'text="[^"]*Test, part 1[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
            dump(),
        )[-1]
        tap_at((int(m[0]) + int(m[2])) // 2, (int(m[1]) + int(m[3])) // 2)
        tap('Done')
        pick('Flashcards 2')
        tap('Study 2 flashcards')
        says('The first?')
        tap('Show the answer')
        says('that')
        tap_first('Good')
        press('back')
        says('1 of 2 started')
        pick('Settings')
        until(lambda: top() == 'DriveActivity', 'Settings')
        says('Calendar colors')
        reach('Red: Quiz has it, so they trade places')
        says('Blue: Quiz has it, so they trade places')
        opened()
        more('Completed')
        settle(1)
        end()
        had = written()
        assert not any(had.values()), ('written after all, so this shows nothing', had)
    start()
    end_ = time.time() + TRY
    while time.time() < end_ and not all(written().values()):
        time.sleep(1)
    gone = [what for what, is_ in written().items() if not is_]
    shot('waits.rest')
    assert not gone, ('gone with the app', gone)

"""The middle of a semester with six courses.

The same made-up day as on the computer (made.up/made_semester.py, ../windows/), at a
tablet's size and at a phone's. Part of tablet.py, which runs it. The readme's pictures of the app
are taken here (tools/release/pictures.py).
"""

import datetime as dt
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

from device import APP, ROOT, push, sh, shot, small, tablet, until
from drive import Microsoft, drive, settled
from kit import (
    bounds,
    dump,
    here,
    kept,
    md5,
    more,
    pick,
    prefs,
    press,
    says,
    screen,
    settle,
    tap,
    tap_first,
    tap_like,
    top,
    unfold,
)

PANE = Path(__file__).resolve().parents[3]


SAVED = '2027-02-02T05:30:00.000Z'  # the morning of taken.py, half an hour before it begins


def courses6() -> tuple[dict[str, bytes], dict[str, bytes]]:
    """Return everything the app gets from OneDrive for the six made-up courses.

    As the computer leaves it there: { path: bytes }. Made once for all the tests of a run.
    """
    top = tablet.out / 'made.up'
    sys.path.insert(0, str(PANE / 'tests/helpers/made.up'))
    import made_up  # noqa: PLC0415 - these two use each other, or few runs need it

    if not (top / 'made').exists():
        made_up.make(top, films=False)
        subprocess.run(
            ['node', str(PANE / 'apps/windows/snapshot.ts')],
            check=True,
            stdout=subprocess.DEVNULL,
            env={**os.environ, 'STUDY_PANE_COURSES': str(top)},
        )
        # a screen that says when the list is from says the same each time
        its = top / 'study.pane/cloud.sync/tablet/snapshot.json'
        text, n = re.subn(
            r'"saved":"[^"]+"', f'"saved":"{SAVED}"', its.read_text('utf-8'), count=1
        )
        assert n, its
        its.write_bytes(text.encode())

    def of(folder: Path) -> dict[str, bytes]:
        return {
            f.relative_to(folder).as_posix(): f.read_bytes()
            for f in folder.rglob('*')
            if f.is_file()
        }

    return {
        **{
            p: b
            for p, b in of(top).items()
            if re.match(r'[a-z]+\.\d+/(product|source)/|study\.pane/cloud\.sync/', p)
        },
        **of(top / 'study.pane/written'),
    }, of(top / 'kite.101/_untracked')


def apart() -> None:
    """Nothing at the top is over another, or cut off.

    The two round buttons, the button for the class that's on, what's above the reading, and the
    panel's own. A few pixels are only rounding: Android rounds each box up to whole ones.
    """
    its = [
        (n, *map(int, b))
        for n, *b in re.findall(
            r'<node[^>]* '
            r'text="([^"]+)"[^>]*clickable="true"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)'
            r'\]"',
            dump(),
        )
    ]
    its = [i for i in its if i[2] < tablet.h * 0.25 and i[3] > i[1] and i[4] > i[2]]
    assert len(its) > 4, its
    for k, (n, a, b, c, d) in enumerate(its):
        assert a >= 0 and c <= tablet.w, f'{n} is cut off'
        for m, e, f, g, h in its[k + 1 :]:
            assert min(c, g) - max(a, e) < 5 or min(d, h) - max(b, f) < 5, f'{n} is over {m}'


def semester() -> None:
    """Six courses come from OneDrive, a few minutes before a lecture.

    What there is to do, seen, read, and written, with nothing over another thing.
    """
    files, films = courses6()
    sh('settings put global auto_time 0; date 020209552027.00')
    film = (
        'kite.101/_untracked/source/vids/lec/ch.18/extracurricular.dr.lark/'
        'kite.101.ch.18.extracurricular.dr.lark.part.02.mkv'
    )
    book = 'kite.101/source/reading/hale/chapters/ch.18.the.parts.of.a.kite.pdf'
    paper_key, vid_key = 'kite.101|wksht:ch.18:hale', 'kite.101|vid:madeup01802'
    files[film] = films[
        film.removeprefix('kite.101/_untracked/')
    ]  # it stays in OneDrive, and plays from there
    paper1, paper2 = (
        'kite.101/product/wkshts/lec/ch.18/kite.101.ch.18.hale.wksht.pdf',
        (
            'kite.101/product/wkshts/lec/ch.18/'
            'kite.101.ch.18.extracurricular.dr.lark.part.02.wksht.pdf'
        ),
    )
    sh(f'rm -rf {ROOT}')
    prefs('sync')  # nothing has come yet

    def home() -> tuple[str | None, Any]:
        return (sh(f'am start -W -n {APP}/.MainActivity'), settle(2))

    try:
        with Microsoft(files) as m:
            drive()
            m.sign_in()
            until(lambda: kept('sync').get('moved') == 'true', 'the first sync', 120)
            until(settled, 'the end of it', 120)
            got = here()
            due = [
                p for p in files if '/source/' not in p
            ]  # books and vids come when you open one, or choose to keep them
            assert not (gone := [p for p in due if got.get(p) != md5(files[p])]), (
                f'{len(gone)} of {len(due)} did not come: {gone[:3]}'
            )
            push(files[book], f'{ROOT}/{book}')
            sh(f'am force-stop {APP}')
            home()
            says('Start notes')
            pick('KITE 101 LEC', 'Classes')
            settle(1)
            if small():
                shot('semester.main')
                tap_first('Ch 18')
                tap_first('Reading')  # the vids come first
            says('Resume at p. 657')
            settle(2)

            def look(name: str, what: str, want: str) -> tuple[None, Any, Any, Any]:
                return (
                    pick(name),
                    until(lambda: re.search(want, screen()), what),
                    settle(3),
                    shot(f'semester.{what}'),
                )

            if small():
                shot('semester.chapter')
                press('back')
                settle(1)

                def close() -> None:
                    tap('Close')
                    settle(1)
            else:
                apart()
                pick('Calendar')
                settle(2)
                shot('semester.main')
                pick('Full screen')

                def close() -> None:
                    pass

            if small():
                tap_first('Exam 1 in')
            settle(2)
            says('February 2027')
            shot('semester.calendar')
            tap('Close')
            look('Course map', 'course.map', 'Exam 1.*Box Kites')
            close()
            look('Concept map', 'concept.map', 'Long tail')
            close()
            look('Study guide', 'study.guide', 'Chapter 18')
            close()
            look('Class notes', 'class.notes', 'How a tail makes drag')
            until(
                lambda: (
                    'yes'
                    in sh(
                        f'[ $(ls /data/data/{APP}/cache/notes.pictures/*.jpg 2>/dev/null | '
                        'wc -l) -gt 0 ] && echo yes'
                    )
                ),
                'the picture of a written one',
            )
            settle(2)
            shot('semester.class.notes')
            tap_first('Thu, Jan 28 KITE 101 LEC')
            says('Bold')
            settle(1.5)
            shot('semester.typed.notes')
            if 'mInputShown=true' in sh('dumpsys input_method'):
                press('back')  # away with the keyboard, to see all of it
                settle(1.5)
                shot('semester.typed.notes')
            tap('Written')
            until(lambda: top() == 'WkshtActivity', 'the written part')
            settle(3)
            shot('semester.written.notes')
            press('back')
            home()
            if small():
                sh(f'am force-stop {APP}')
                home()
            until(lambda: tap_like('Flashcards: '), 'the way to the flashcards') if small() else (
                unfold(),
                until(lambda: tap_like('Flashcards'), 'the flashcards in the menu'),
            )
            tap(
                until(
                    lambda: (m := re.search(r'Study \d+ flashcards', screen())) and m[0],
                    'the flashcards that are ready',
                )
            )
            tap('Show the answer')
            says('Good')
            settle(1.5)
            shot('semester.flashcards')

            # what a section and a vid open, with what goes with each beside it
            def wksht(
                path: str, key: str, page: int, vid: str | None
            ) -> tuple[str | None, Any, Any]:
                return (
                    sh(
                        f'am force-stop {APP}; am start -W -n {APP}/.MainActivity; am start -W '
                        f"-n {APP}/.WkshtActivity --es path {path} --es key '{key}' --ei page "
                        f'{page} --ez vid {vid}'
                    ),
                    until(lambda: top() == 'WkshtActivity', 'the wksht'),
                    settle(3),
                )

            wksht(paper1, paper_key, 33, 'false')
            until(lambda: bounds('Answers'), 'the bar')
            if small():
                tap('Pens')
                settle(1)
            shot('semester.worksheet')
            more('Book')
            until(lambda: bounds('Book window'), 'the book')
            settle(3)
            shot('semester.textbook')
            wksht(paper2, vid_key, 12, 'true')
            more('Vid')
            until(lambda: bounds('Vid window'), 'the vid')
            settle(2)
            tap('Pause')
            if not small():
                tap('Dock the vid left')
            settle(3)
            assert 'saved copy' not in screen()
            until(
                lambda: '0:' in screen() or re.search(r'\d:\d\d', screen()), 'the time in the vid'
            )
            shot('semester.vid')
            assert not m.wrong, m.wrong
    except Exception:
        shot('semester.where.it.stopped')  # before the date and the app are put back
        raise
    finally:
        sh(f'date {dt.datetime.now(dt.UTC):%m%d%H%M%Y.%S}; settings put global auto_time 1')

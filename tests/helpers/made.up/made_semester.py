"""The middle of a semester, for the made-up courses (made_up.py).

What someone taking all six has done by Tuesday, February 2, 2027, a few minutes before a lecture.
Progress, answers to the flashcards, typed notes, and pages written on by hand. The test called
semester shows it on the computer (end.to.end/windows/), a tablet, and a phone
(end.to.end/android/), and the readme's pictures are taken there.
"""

from __future__ import annotations

import datetime as dt
import json
import os
import random
import subprocess
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from collections.abc import Callable, Sequence

    import pymupdf

NOW = dt.datetime(2027, 2, 2, 9, 55)  # noqa: DTZ001 - by the clock of whichever computer or tablet shows it
INK, RED, LIT = (0.07, 0.16, 0.45), (0.8, 0.1, 0.1), (1, 0.95, 0.2)

# ---- handwriting: how a pen goes for each letter, from its left, up from the line. A small letter
# is 5 high

PEN = {
    'a': [
        [(4, 4.4), (2, 5), (0.3, 2.8), (1, 0.3), (2.8, 0.6), (4, 3)],
        [(4.1, 5), (4, 0.8), (5, 0)],
    ],
    'b': [[(0.5, 9), (0.5, 0.2)], [(0.5, 3.2), (2.5, 5), (4, 2.7), (2.6, 0), (0.5, 0.9)]],
    'c': [[(4, 4.2), (2.3, 5), (0.4, 2.8), (1.6, 0.1), (4, 0.8)]],
    'd': [[(4, 4), (2, 5), (0.3, 2.5), (1.6, 0), (4, 1.8)], [(4.2, 9), (4.1, 0.8), (5, 0)]],
    'e': [[(0.5, 2.6), (4, 3), (2.8, 5), (0.7, 3.8), (0.6, 1.1), (2.3, 0), (4.2, 1)]],
    'f': [[(4, 8.3), (2.6, 9), (1.7, 7), (1.6, 0)], [(0.3, 5), (3.4, 5)]],
    'g': [
        [(4, 4.3), (2, 5), (0.4, 2.8), (1.8, 0.5), (4, 2.4)],
        [(4.1, 4.9), (4, -2.4), (2.3, -4), (0.4, -2.9)],
    ],
    'h': [[(0.5, 9), (0.5, 0)], [(0.5, 2.9), (2.3, 5), (3.7, 3.6), (3.8, 0)]],
    'i': [[(0.7, 5), (0.7, 0.6), (1.4, 0)], [(0.7, 7), (0.8, 7.5)]],
    'j': [[(1.8, 5), (1.7, -2.6), (0.2, -3.8)], [(1.8, 7), (1.9, 7.5)]],
    'k': [[(0.5, 9), (0.5, 0)], [(3.4, 5), (0.7, 2.4)], [(1.2, 2.8), (3.8, 0)]],
    'l': [[(0.6, 9), (0.6, 0.7), (1.4, 0)]],
    'm': [
        [(0.4, 5), (0.4, 0)],
        [(0.4, 3.3), (1.7, 5), (2.7, 3.6), (2.7, 0)],
        [(2.7, 3.3), (4.1, 5), (5.1, 3.6), (5.2, 0)],
    ],
    'n': [[(0.4, 5), (0.4, 0)], [(0.4, 3.1), (2.2, 5), (3.6, 3.6), (3.7, 0)]],
    'o': [[(2.4, 5), (0.4, 3), (1.5, 0.1), (3.9, 1.8), (3.5, 4.4), (2.2, 5)]],
    'p': [[(0.5, 5), (0.5, -4)], [(0.5, 3.4), (2.4, 5), (4, 2.8), (2.6, 0.1), (0.6, 1)]],
    'q': [[(4, 4.3), (2, 5), (0.4, 2.8), (1.8, 0.3), (4, 2.4)], [(4.1, 4.9), (4, -4), (5, -3)]],
    'r': [[(0.5, 5), (0.5, 0)], [(0.5, 2.8), (1.6, 4.7), (3, 4.8)]],
    's': [[(3.4, 4.4), (1.8, 5), (0.7, 3.8), (3, 1.8), (2.4, 0.1), (0.3, 0.6)]],
    't': [[(1.7, 8), (1.7, 0.8), (2.9, 0)], [(0.2, 5.2), (3.4, 5.3)]],
    'u': [[(0.4, 5), (0.5, 1), (2, 0), (3.8, 2.4)], [(3.9, 5), (3.8, 0.8), (4.7, 0)]],
    'v': [[(0.2, 5), (1.9, 0)], [(1.9, 0), (3.6, 5)]],
    'w': [[(0.2, 5), (1.4, 0)], [(1.4, 0), (2.7, 4.4)], [(2.7, 4.4), (4, 0)], [(4, 0), (5.2, 5)]],
    'x': [[(0.4, 5), (3.6, 0)], [(3.6, 5), (0.3, 0)]],
    'y': [
        [(0.3, 5), (0.8, 2), (2.2, 1.4), (3.8, 3.2)],
        [(3.9, 5), (3.6, -2.4), (2, -4), (0.4, -3)],
    ],
    'z': [[(0.4, 4.9), (3.6, 4.9)], [(3.6, 4.9), (0.4, 0.1)], [(0.4, 0.1), (3.8, 0.1)]],
    ',': [[(0.7, 0.4), (0.3, -1.6)]],
    '=': [[(0.4, 3.4), (3.8, 3.5)], [(0.4, 1.7), (3.8, 1.8)]],
    ':': [[(0.6, 4), (0.7, 4.4)], [(0.6, 0.6), (0.7, 1)]],
}


def curve(way: Sequence[tuple[float, float]], n: int = 6) -> list[tuple[float, float]]:
    """Points along a smooth line through these (Catmull-Rom)."""
    if len(way) < 3:
        return list(way)

    def at(t: float, a: float, b: float, c: float, d: float) -> float:
        return 0.5 * (
            2 * b
            + (c - a) * t
            + (2 * a - 5 * b + 4 * c - d) * t * t
            + (3 * b - a - 3 * c + d) * t**3
        )

    p = [way[0], *way, way[-1]]
    out: list[tuple[float, float]] = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:], strict=False):
        out += [
            (at(t, a[0], b[0], c[0], d[0]), at(t, a[1], b[1], c[1], d[1]))
            for t in (i / n for i in range(n))
        ]
    return [*out, way[-1]]


def hand(
    p: pymupdf.Page,
    text: str,
    x: float,
    y: float,
    size: float = 3.1,
    color: tuple[float, float, float] = INK,
) -> float:
    """Write this on a page by hand: size is for a fifth of a small letter. Where it ends."""
    r = random.Random(text)  # noqa: S311 - the same made-up writing each time
    for word in text.lower().split(' '):
        up = r.uniform(-0.25, 0.25)
        for c in word:
            its = PEN.get(c, [])
            k = r.uniform(0.94, 1.06)
            for way in its:
                p.draw_polyline(
                    [
                        (x + (a * k + 0.16 * b) * size, y - (b * k + up) * size)
                        for a, b in curve(way)
                    ],
                    color=color,
                    width=size * 0.5,
                    lineCap=1,
                    lineJoin=1,
                )
            x += (max((a for way in its for a, _ in way), default=3) + 1.1) * size
        x += 3 * size
    return x


def kite(
    p: pymupdf.Page,
    x: int,
    y: int,
    h: int,
    color: tuple[float, float, float] = INK,
    labels: bool = True,
) -> None:
    """Return a sketch of a kite, h high, with its parts named."""

    def at(*xy: tuple[float, float]) -> list[tuple[float, float]]:
        return [(x + h * a, y + h * b) for a, b in xy]

    for way in (
        ((0, 0), (0.27, 0.3), (0, 0.78), (-0.26, 0.31), (0.005, 0.01)),
        ((0, 0), (0.01, 0.78)),
        ((-0.26, 0.31), (0.27, 0.3)),
    ):
        p.draw_polyline(at(*way), color=color, width=h / 75, lineCap=1, lineJoin=1)
    p.draw_polyline(
        curve(at((0.01, 0.78), (0.08, 0.86), (-0.03, 0.93), (0.05, 1.01), (-0.02, 1.08))),
        color=color,
        width=h / 75,
        lineCap=1,
    )
    if labels:
        for (a, b), (c, d), says in (
            ((0.2, 0.2), (0.42, 0.1), 'skin'),
            ((0.02, 0.5), (0.42, 0.5), 'spar'),
            ((0.05, 0.97), (0.42, 0.92), 'long tail'),
        ):
            p.draw_line(*at((a, b), (c, d)), color=RED, width=h / 110)
            hand(p, says, x + h * (c + 0.03), y + h * (d + 0.02), h / 62, RED)


def lit(p: pymupdf.Page, x1: int, y1: int, x2: int, y2: int) -> None:
    """Highlight a line of text."""
    p.draw_rect((x1, y1, x2, y2), fill=LIT, color=None, fill_opacity=0.45)


def written(to: Path, day: dt.date, name: str, lines: tuple[tuple[int, str], ...]) -> None:
    """Return a class's written notes: a file of plain pages, the first with this on it."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    with pymupdf.open() as d:
        for _ in range(3):
            p = d.new_page(width=612, height=792)
            p.insert_text(
                (40, 34), f'{day:%a}, {day:%B} {day.day}, {day.year}      {name}', fontsize=10
            )
            p.draw_line((40, 42), (572, 42), color=(0.8, 0.8, 0.8), width=0.6)
        p = d[0]
        lit(p, 44, 74, 268, 102)
        for n, (x, text) in enumerate(lines):
            hand(p, text, x, 95 + 38 * n, 2.7 if n else 3.2, INK)
        kite(p, 190, 95 + 38 * len(lines), 230)
        to.parent.mkdir(parents=True, exist_ok=True)
        d.save(to, no_new_id=True)


# ---- what's typed

NOTES = {
    'kite.101': {
        'lec/2027-01-19': (
            '<h2>Welcome</h2><ul><li>three exams, three practicals, and a short quiz '
            'most weeks</li><li>bring the <b>book</b> on Thursdays</li></ul><h3>Parts '
            'of a kite</h3><div>The <mark>flyer</mark> counts as a part: no pull on the '
            'line, no lift.</div>'
        ),
        'lec/2027-01-26': (
            '<h2>The bridle</h2><ol><li>Front loop<ol><li>sets the '
            '<mark>angle</mark></li></ol></li><li>Back loop<ol><li>holds it '
            'there</li></ol></li></ol>'
        ),
        'lec/2027-01-28': '<h2>How a tail makes drag</h2><div><b>Drag</b>: the wind\u2019s pull '
        'on '
        'the kite, against the way it flies</div><ol><li>Long tail<ol><li>a longer '
        'tail makes <mark>more drag</mark></li><li>keeps the nose <u>into the '
        'wind</u><ol><li>too short: it spins</li>'
        '<li>too long: it never climbs</li></ol></li></ol></li><li>Side fins<ol><li>four of '
        'them</li><li>stop it from <mark>rolling over</mark></li></ol></li></ol><h3>For the '
        'exam</h3><ul><li>what happens with <b>no tail</b>?</li><li><span '
        'class="ink-red">draw the kite, with every label</span></li></ul>',
        'lab/2027-01-28': (
            '<h2>Cutting the spars</h2><ul><li>measure twice, and mark with a '
            '<b>pencil</b></li><li>cut <mark>away</mark> from you</li></ul>'
        ),
    },
    'tide.102': {
        'lec/2027-02-01': (
            '<h2>Shells</h2><ul><li>a <b>whelk</b> turns to the right</li><li>a '
            '<b>cockle</b> has two halves</li></ul>'
        )
    },
    'clay.110': {
        'lec/2027-01-28': (
            '<h2>Clay bodies</h2><div>Wedge it first: <mark>no air</mark> in the clay.</div>'
        )
    },
}


def make(top: Path, courses: dict[str, dict[str, Any]], section: Callable[..., Any]) -> None:
    """Put it all in the made-up courses' folder.

    What syncs in study.pane/cloud.sync/, and the written notes in study.pane/written/, since most
    tests want courses without any.
    """
    sync, ms = (
        top / 'study.pane/cloud.sync',
        lambda *d: int(dt.datetime(*d, tzinfo=dt.UTC).timestamp() * 1000),
    )
    long_ago = ms(
        2026, 12, 1
    )  # when each of these changed: before now, so whatever a test does counts as newer

    def put(name: str, what: dict[str, Any]) -> None:
        f = sync / 'progress/devices/my.pc' / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(
            json.dumps(what, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n'
        )

    for code, c in courses.items():
        items, read = (
            {},
            lambda s, i, c=c: ':'.join(
                (
                    'read',
                    s,
                    (c['lec'] if s.startswith('ch') else c['lab'])[0],
                    section(s, i, c['units'][s]),
                )
            ),
        )

        def done(*ids: str, items: dict[str, Any] = items) -> None:
            return items.update(
                {i: {'done': '2027-01-28T18:00:00.000Z', 'set': {'done': long_ago}} for i in ids}
            )

        first = next(iter(c['units']))
        if code == 'kite.101':
            done(
                *(read('ch.18', i) for i in range(3)),
                'vid:madeup01801',
                *(read('ex.27', i) for i in range(3)),
            )
            items[read('ch.18', 3)] = {'at': 20, 'set': {'at': long_ago}}
            items['vid:madeup01802'] = {
                'at': 1450,
                'length': 3984,
                'watched': [[0, 1450]],
                'set': {'at': long_ago, 'length': long_ago},
            }
            for day, its in (
                (2, [read('ch.18', 3), read('ch.18', 4)]),
                (3, ['vid:madeup01802']),
                (4, [read('ch.18', 5), read('ch.18', 6)]),
                (5, [read('ch.18', 7)]),
                (6, [read('ch.18', 8), read('ch.18', 9)]),
                (7, ['vid:madeup02801']),
                (8, [read('ch.28', 0), read('ch.28', 1)]),
            ):
                for i in its:
                    items.setdefault(i, {'set': {}}).update(planned=f'2027-02-{day:02}')
                    items[i]['set']['planned'] = long_ago
        else:
            done(*(read(first, i) for i in range(2)))
        put(f'{code}.json', {'version': 2, 'course': code, 'items': items, 'log': []})
        if code in NOTES:
            put(
                f'{code}.notes.json',
                {
                    'version': 1,
                    'course': code,
                    'notes': {
                        k: {'html': h, 'at': long_ago, 'saw': {}} for k, h in NOTES[code].items()
                    },
                },
            )
    put(
        'kite.101.cards.json',
        {
            'version': 1,
            'course': 'kite.101',
            'answers': [
                [f'ch.18:CP-{n:02}', g, ms(2027, 1, d, 18, n)]
                for d, grades in ((20, (3, 3, 1, 3)), (21, (3, 3, 3, 4)), (27, (3, 1, 3, 3, 3, 3)))
                for n, g in enumerate(grades, 1)
            ],
        },
    )
    for day, side, lines in (
        (
            21,
            'lec',
            (
                (46, 'parts of a kite'),
                (52, 'skin: catches the wind'),
                (52, 'front loop: sets the angle'),
                (52, 'tail: drag, keeps it level'),
            ),
        ),
        (
            28,
            'lec',
            (
                (46, 'drag and the tail'),
                (52, 'longer tail = more drag'),
                (52, 'too short: it spins'),
            ),
        ),
    ):
        d = dt.date(2027, 1, day)
        written(
            top
            / (
                f'study.pane/written/kite.101/product/notes/{side}/{d:%Y.%m.%d}/'
                f'kite.101.{side}.{d:%Y.%m.%d}.notes.pdf'
            ),
            d,
            f'KITE 101 {side.upper()}',
            lines,
        )
    env = {**os.environ, 'STUDY_PANE_COURSES': str(top), 'PYTHONUTF8': '1'}
    subprocess.run(
        [sys.executable, str(Path(__file__).resolve().parents[3] / 'course.data/cards.py')],
        check=True,
        env=env,
        stdout=subprocess.DEVNULL,
    )

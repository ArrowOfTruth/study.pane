"""Six made-up courses for the pane's tests.

Nothing in them is anyone's course, book, vid, or school (2026.12.25).

    python made_up.py            make them, if they aren't there yet or this file changed: says
                                 where they are
    python made_up.py pages <the shared scripts' .claude folder>   make their maps and study guides
        again, with the workspace's own builders, after changing what they say here. They're kept
        in pages/, since the builders aren't part of the pane

Six, because that's the most the user takes at once. What the pane reads is all there, in the forms
it reads it (courses.ts):

    kite.101    the full one: a book, a lab manual, vids in every format, wkshts with answers and
                slides, maps, guides, flashcards, and dates
    tide.102    a second course with most of that
    clay.110, fern.115, gear.120    lighter ones, each with a lecture and a lab
    wool.130    a lecture and no lab

The vids are plain color with a tone, as long as a real one but small. The books are pages of
made-up sentences.
"""

from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import os
import random
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any, cast

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator

    import pymupdf

HERE = Path(__file__).resolve().parent
PANE = HERE.parents[2]
sys.path[:0] = [str(PANE / 'tools/common'), str(HERE)]
import itertools  # noqa: E402 - found once the path above is set

import made_semester  # noqa: E402 - found once the path above is set
from where import AWAY, MADE_BY, made_by, sure  # noqa: E402 - found once the path above is set

PAGES = HERE / 'pages'
STILL = (
    HERE / 'kite.mkv'
    # an hour of a still picture of a kite. ffmpeg -loop 1 -framerate 1 -i <clip()'s picture> -t
    # 3984 -c:v libx264 -tune stillimage -g 300 -pix_fmt yuv420p
)
OUT = Path(os.environ.get('PANE_MADE_UP') or AWAY / 'made.up').resolve()
KINDS = PANE / 'apps/shared/kinds.json'
WIDE = (1224, 720)  # a wksht's page
ENCODE = {
    'h264': ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '20'],
    'vp9': ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-g', '20'],
    'av1': ['-c:v', 'libsvtav1', '-preset', '12', '-g', '20'],
    'aac': ['-c:a', 'aac', '-b:a', '16k'],
    'opus': ['-c:a', 'libopus', '-b:a', '8k'],
}

# ---- the courses. A unit: its title, then its sections as (name, PDF pages). A name has its
# subject first, which the maps' boxes and the books' sentences use

KITE = [
    ('Flyer', 'The flyer and the wind keep a kite in the air together', 1, 4),
    ('Paper skin', 'The paper skin catches the wind and passes its push on to the frame', 4, 10),
    (
        'Bridle',
        'The front loop of the bridle sets the angle of a kite, while the back loop holds it',
        10,
        18,
    ),
    ('Long tail', 'The long tail makes the drag that keeps a kite pointed into the wind', 18, 23),
    ('Side fins', 'The four side fins stop a kite from rolling over', 23, 25),
    ('Spars', 'The paired spars carry the load and bend when the wind changes', 25, 29),
    ('Bell', 'The bell rings when the wind drops', 29, 29),
    ('Reel', 'The reel is both a brake and a store that lets the line out slowly', 29, 34),
    ('Loose parts', 'Many loose parts have a second use in the air', 34, 38),
    ('Trim', 'All the parts are trimmed together before a long flight', 38, 43),
]
TOPICS = [
    ('Flyers and Kites', '18-1, 18-2'),
    ('Paper and Its Weight', '18-2'),
    ('How Wind Pushes on Paper', '18-2'),
    ('Setting the Angle', '18-2, 18-3'),
    ('The Bridle and Its Loops', '18-3'),
    ('From Loop to Frame', '18-3'),
    ('The Long Tail and Drag', '18-4'),
    ('Keeping Level', '18-4, 18-5, 18-9'),
    ('The Reel and the Line', '18-8'),
    ('Load and Lift', '18-6, 18-9'),
    ('Spars Under Strain', '18-6, 18-10'),
    ('Bells, Bows, and Other Signals', '18-7, 18-9, 18-10'),
    ('Trimming the Whole Kite', '18-10'),
]


def plain(first: tuple[str, ...], *names: str) -> list[tuple[str, str, int, int]]:
    """Sections of an ordinary unit, three pages each, a page shared with the next one."""
    return [
        (n, f'The {n.lower()} {what}', 1 + 2 * i, 3 + 2 * i)
        for i, (n, what) in enumerate(zip(names, itertools_cycle(first), strict=False))
    ]


def itertools_cycle(x: tuple[str, ...]) -> Iterator[Any]:
    """Go through these again and again."""
    while True:
        yield from x


DOES = (
    'comes first, and sets up all the rest',
    'does two things at once',
    'is easy to mix up with the one before it',
    'changes with the weather',
    'is made in four steps',
    'wears out sooner than you would think',
    'can be measured with a ruler',
    'is left for the end',
)


def a_vid(
    n: int,
    by: str,
    title: str,
    minutes: int,
    saved: tuple[str, str, int, int, str] | None = None,
    wksht: bool = False,
    slides: int = 0,
) -> dict[str, Any]:
    """Return a vid of a made-up course."""
    return {
        'key': f'madeup{n:05}',
        'by': by,
        'title': title,
        'minutes': minutes,
        'saved': saved,
        'wksht': wksht,
        'slides': slides,
    }


VP9, H264, SMALL, AV1, AAC, TEN = (
    ('vp9', 'yuv420p', 1920, 1342, 'opus'),
    ('h264', 'yuv420p', 1546, 1080, 'opus'),
    ('h264', 'yuv420p', 640, 480, 'opus'),
    ('av1', 'yuv420p', 1920, 1080, 'opus'),
    ('h264', 'yuv420p', 1280, 720, 'aac'),
    ('vp9', 'yuv420p10le', 1920, 1080, 'opus'),
)


def unit(
    title: str,
    names: tuple[str, ...],
    vids: list[dict[str, Any]] | tuple[Any, ...] = (),
    ready: bool = False,
    tested: str = 'yes',
    sections: list[tuple[str, str, int, int]] | None = None,
    topics: list[tuple[str, str]] | None = None,
) -> dict[str, Any]:
    """Return a chapter or exercise of a made-up course."""
    return {
        'title': title,
        'sections': sections or plain(DOES, *names),
        'vids': list(vids),
        'ready': ready,
        'tested': tested,
        'topics': topics,
    }


COURSES: dict[str, dict[str, Any]] = {
    'kite.101': {
        'name': 'KITE 101',
        'title': 'Kites and Wind',
        'professor': 'Professor Wren',
        'lec': ('hale', 'Hale 3rd edition', 'Hale 3e'),
        'lab': ('reed', 'Reed 2nd edition', 'Reed 2e'),
        'other': ('finch', "Finch's coloring book"),
        'speakers': {
            'dr.lark': ('Dr. Lark', True),
            'moss': ('Moss', False),
            'dr.fenn': ('Dr. Fenn', False),
        },
        'times': (
            ('Tuesday and Thursday', '10:00-11:15 AM', 'Gull Hall 210'),
            ('Tuesday and Thursday', '8:00-9:50 AM', 'Gull Hall 104'),
        ),
        'units': {
            'ch.18': unit(
                'The Parts of a Kite',
                (),
                [
                    a_vid(1801, 'dr.lark', 'Dr. Lark, part 1', 71, VP9, True, 11),
                    a_vid(1802, 'dr.lark', 'Dr. Lark, part 2', 66, VP9, True, 18),
                ],
                True,
                sections=KITE,
                topics=TOPICS,
            ),
            'ch.28': unit(
                'Wind Near the Ground',
                ('Breeze', 'Gust', 'Lull', 'Eddy', 'Hill', 'Hedge', 'Roof', 'Shore'),
                [
                    a_vid(2801, 'dr.lark', 'Dr. Lark, part 1', 58, H264, True, 9),
                    a_vid(2802, 'dr.lark', 'Dr. Lark, part 2', 63, H264, True, 9),
                ],
                True,
            ),
            'ch.29': unit(
                'Knots',
                ('Bowline', 'Reef knot', 'Loop knot', 'Splice'),
                [a_vid(2901, 'dr.lark', 'Dr. Lark: knots', 40, H264, True, 6)],
                True,
                'no: only for lab Practical 1, Exercise 44',
            ),
            'ch.20': unit(
                'Box Kites',
                ('Cell', 'Brace', 'Longeron', 'Cross'),
                [a_vid(2001, 'dr.lark', 'Dr. Lark: box kites', 45, H264)],
                True,
            ),
            'ch.21': unit(
                'Kites in a Row',
                ('Train', 'Spacer', 'Anchor', 'Swivel', 'Leader'),
                [a_vid(2101, 'dr.lark', 'Dr. Lark: trains', 45, H264)],
                True,
            ),
            'ch.19': unit(
                'Dyes and Paint',
                ('Dye', 'Wash', 'Resist', 'Varnish'),
                [a_vid(1901, 'dr.lark', 'Dr. Lark: dyes', 30)],
            ),
            'ch.22': unit(
                'Weather Signs',
                ('Cloud', 'Halo', 'Smoke', 'Swallow'),
                [a_vid(2201, 'dr.lark', 'Dr. Lark: signs', 30)],
            ),
            'ex.27': unit(
                'Naming the Parts on a Model',
                ('Activity 1', 'Activity 2', 'Activity 3'),
                [
                    a_vid(2701, 'dr.fenn', 'Dr. Fenn: parts of a kite quiz', 14, SMALL, True),
                    a_vid(2702, 'moss', 'Moss: frames up close', 20, H264, True),
                    a_vid(2703, 'moss', 'Moss: a tour of the model', 7, H264, True),
                ],
                True,
            ),
            'ex.42': unit(
                'Building a Small Kite',
                ('Activity 1', 'Activity 2', 'Activity 3', 'Activity 4'),
                [
                    a_vid(4201, 'moss', 'Moss: Cutting the Spars', 12, AV1, True),
                    a_vid(4202, 'moss', 'Moss: gluing the paper', 9, AV1),
                ],
                True,
            ),
            'ex.43': unit('Weighing Paper', ('Activity 1', 'Activity 2'), (), True),
            'ex.44': unit(
                'Tying On',
                ('Activity 1', 'Activity 2', 'Activity 3'),
                [a_vid(4401, 'dr.fenn', 'Dr. Fenn: six knots', 11, SMALL, True)],
                True,
            ),
            'ex.32': unit(
                'Reading a Wind Gauge',
                ('Activity 1', 'Activity 2', 'Activity 3'),
                [a_vid(3201, 'moss', 'Moss: Flat Gauges and Round Ones', 8, AAC, True)],
                True,
            ),
            'ex.36': unit(
                'Balance',
                ('Activity 1', 'Activity 2'),
                [a_vid(3601, 'moss', 'Moss: a balance', 8)],
            ),
            'ex.40': unit(
                'Repairs',
                ('Activity 1', 'Activity 2', 'Activity 3'),
                [
                    a_vid(4001, 'dr.fenn', 'Dr. Fenn: Mending Torn Paper', 4, TEN),
                    a_vid(4002, 'moss', 'Moss: a bent spar', 12, AV1),
                ],
            ),
        },
        'tests': [
            ('Exam 1', ['ch.18', 'ch.28', 'ch.29']),
            ('Exam 2', ['ch.20', 'ch.21']),
            ('Exam 3', ['ch.19', 'ch.22']),
            ('Practical 1', ['ex.27', 'ex.42', 'ex.43', 'ex.44']),
            ('Practical 2', ['ex.32']),
            ('Practical 3', ['ex.36', 'ex.40']),
        ],
        'days': [
            ('2027.01.19', 'ch.18: Welcome; Parts of a kite', 'ex.27: Check-in; Parts of a kite'),
            ('2027.01.21', 'ch.18: Parts of a kite', 'ex.27: Parts of a kite'),
            ('2027.01.26', 'ch.18: Parts of a kite', 'ex.27: Parts of a kite'),
            ('2027.01.28', 'ch.18: Parts of a kite', 'ex.42: Cutting. Quiz 1, parts'),
            (
                '2027.02.02',
                'ch.18, ch.28: Parts of a kite; Wind near the ground',
                'ex.42: Gluing. Quiz 2, cutting',
            ),
            ('2027.02.04', 'ch.28: Wind near the ground. Quiz 1, parts', 'ex.43: Weighing paper'),
            (
                '2027.02.09',
                'ch.28: Wind near the ground. Quiz 2, wind',
                'ex.44: Tying on. Quiz 3, gluing',
            ),
            ('2027.02.11', '**Exam 1**', 'Review for Practical 1'),
            ('2027.02.16', 'ch.20: Box kites', '**Practical 1**'),
            ('2027.02.18', 'ch.20: Box kites', 'ex.32: Wind gauges'),
            ('2027.02.23', 'ch.21: Kites in a row. Quiz 3, box kites', 'ex.32: Wind gauges'),
            ('2027.03.02', '**Exam 2**', '**Practical 2**'),
            ('2027.03.09', 'ch.19: Dyes and paint', 'ex.36: Balance'),
            ('2027.03.15-21', 'Spring break', 'Spring break'),
            ('2027.03.23', 'ch.22: Weather signs', 'ex.40: Repairs'),
            ('2027.03.30', 'ch.22: Weather signs. Quiz 4, weather', 'ex.40: Repairs'),
            ('2027.04.06', '**Exam 3**', '**Practical 3**'),
        ],
    },
    'tide.102': {
        'name': 'TIDE 102',
        'title': 'Tides and Shells',
        'professor': 'Dr. Pell',
        'lec': ('brine', 'Brine 5th edition', 'Brine 5e'),
        'lab': ('cove', 'Cove 1st edition', 'Cove 1e'),
        'speakers': {'ms.sands': ('Ms. Sands', True)},
        'times': (
            ('Monday and Wednesday', '10:00-11:15 AM', 'Shell House 12'),
            ('Monday and Wednesday', '1:00-2:50 PM', 'Shell House 3'),
        ),
        'units': {
            'ch.01': unit(
                'What a Tide Is',
                ('Moon', 'Sun', 'Bulge'),
                [a_vid(101, 'ms.sands', 'Ms. Sands: tides', 35, H264, True, 6)],
                True,
                'no: taught on the first day, but not on the exam list; ask',
            ),
            'ch.03': unit(
                'Shells',
                ('Whelk', 'Cockle', 'Limpet', 'Razor', 'Oyster', 'Mussel', 'Scallop'),
                [a_vid(301, 'ms.sands', 'Ms. Sands: shells', 42, H264, True, 8)],
                True,
            ),
            'ch.05': unit(
                'Sand',
                ('Grain', 'Ripple', 'Dune', 'Bar'),
                [a_vid(501, 'ms.sands', 'Ms. Sands: sand', 25, H264)],
                True,
            ),
            'ch.07': unit(
                'Harbors',
                ('Quay', 'Lock', 'Buoy'),
                [a_vid(701, 'ms.sands', 'Ms. Sands: harbors', 28)],
            ),
            'ex.02': unit('Measuring a Tide', ('Activity 1', 'Activity 2'), (), True),
        },
        'tests': [
            ('Exam 1', ['ch.01', 'ch.03', 'ch.05']),
            ('Exam 2', ['ch.07']),
            ('Practical 1', ['ex.02']),
        ],
        'days': [
            ('2027.01.20', 'ch.01: What a tide is', 'ex.02: Check-in'),
            ('2027.01.25', 'ch.03: Shells', 'ex.02: Measuring'),
            ('2027.01.27', 'ch.03: Shells', 'ex.02: Measuring'),
            ('2027.02.01', 'ch.03: Shells. Quiz 1, tides', 'ex.02: Measuring'),
            ('2027.02.03', 'ch.05: Sand', 'Review for Practical 1'),
            ('2027.02.08', 'ch.05: Sand', '**Practical 1**'),
            ('2027.02.15', '**Exam 1**', 'No class'),
            ('2027.02.22', 'ch.07: Harbors', 'No class'),
            ('2027.03.15-21', 'Spring break', 'Spring break'),
            ('2027.03.24', '**Exam 2**', 'No class'),
        ],
    },
}
LIGHT = [
    (
        'clay.110',
        'CLAY 110',
        'Pots and Kilns',
        'Dr. Ash',
        ('umber', 'Umber'),
        ('slip', 'Slip'),
        'Tuesday and Thursday',
        '1:00-2:15 PM',
        '2:30-4:20 PM',
        'Kiln Barn',
        ('Clay Bodies', 'Glazes', 'Firing', 'Handles'),
        ('Wedge', 'Coil', 'Glaze', 'Cone', 'Shelf', 'Vent'),
        19,
    ),
    (
        'fern.115',
        'FERN 115',
        'Ferns and Mosses',
        'Professor Dell',
        ('frond', 'Frond'),
        ('spore', 'Spore'),
        'Monday and Wednesday',
        '8:00-9:15 AM',
        '3:00-4:50 PM',
        'Green House',
        ('Fronds', 'Spores', 'Damp Places', 'Names'),
        ('Stipe', 'Pinna', 'Sorus', 'Rhizome', 'Scale', 'Crozier'),
        20,
    ),
    (
        'gear.120',
        'GEAR 120',
        'Clocks and Gears',
        'Dr. Tock',
        ('cog', 'Cog'),
        ('ratchet', 'Ratchet'),
        'Friday',
        '9:00-11:45 AM',
        '1:00-3:50 PM',
        'Bell Tower',
        ('Wheels', 'Springs', 'Pendulums', 'Chimes'),
        ('Pinion', 'Pallet', 'Fusee', 'Arbor', 'Click', 'Barrel'),
        22,
    ),
    (
        'wool.130',
        'WOOL 130',
        'Wool and Weaving',
        'Professor Skein',
        ('heddle', 'Heddle'),
        None,
        'Monday and Wednesday',
        '11:30 AM-12:45 PM',
        None,
        'Loom Room',
        ('Fleece', 'Spinning', 'Weaving', 'Felt'),
        ('Staple', 'Crimp', 'Warp', 'Weft', 'Shuttle', 'Selvage'),
        20,
    ),
]
for n, (
    code,
    name,
    title,
    who,
    book,
    lab,
    days,
    at,
    labat,
    room,
    titles,
    names,
    first,
) in enumerate(LIGHT):
    lec = {
        f'ch.{i + 1:02}': unit(
            t,
            names[i % 3 : i % 3 + 4],
            [a_vid(10000 + 100 * n + i, 'mr.tern', f'Mr. Tern: {t.lower()}', 20 + i)],
        )
        for i, t in enumerate(titles)
    }
    labs = (
        {
            f'ex.{i + 1:02}': unit(f'{t} by Hand', ('Activity 1', 'Activity 2'))
            for i, t in enumerate(titles[:2])
        }
        if lab
        else {}
    )
    week = [dt.date(2027, 1, first) + dt.timedelta(7 * w) for w in range(8)]

    def side(text: str, taught: bool = lab is not None) -> str:
        """Return what the schedule says of one side, lab or lecture."""
        return text if taught else 'No class'

    COURSES[code] = {
        'name': name,
        'title': title,
        'professor': who,
        'lec': (*book, book[1]),
        'lab': lab and (*lab, lab[1]),
        'speakers': {'mr.tern': ('Mr. Tern', True)},
        'times': ((days, at, f'{room} 1'), lab and (days, labat, f'{room} 2')),
        'units': {**lec, **labs},
        'tests': [
            ('Exam 1', ['ch.01', 'ch.02']),
            ('Exam 2', ['ch.03', 'ch.04']),
            *([('Practical 1', ['ex.01', 'ex.02'])] if lab else []),
        ],
        'days': [
            (f'{d:%Y.%m.%d}', *x)
            for d, x in zip(
                week,
                [
                    (f'ch.01: {titles[0]}', side(f'ex.01: {titles[0]}')),
                    (f'ch.01: {titles[0]}', side(f'ex.01: {titles[0]}')),
                    (
                        f'ch.02: {titles[1]}. Quiz 1, {titles[0].lower()}',
                        side(f'ex.02: {titles[1]}'),
                    ),
                    ('**Exam 1**', side('**Practical 1**')),
                    (f'ch.03: {titles[2]}', 'No class'),
                    (f'ch.03: {titles[2]}', 'No class'),
                    (f'ch.04: {titles[3]}', 'No class'),
                    ('**Exam 2**', 'No class'),
                ],
                strict=False,
            )
        ],
    }


# ---- what each one's files say


def section(scope: str, i: int, u: dict[str, Any]) -> str:
    """Return what a section is called in the book.

    18-4 in a chapter, Activity 4 in an exercise.
    """
    return f'{int(scope[3:])}-{i + 1}' if scope.startswith('ch') else str(u['sections'][i][0])


def subject(u: dict[str, Any], i: int) -> str:
    """Return what a section is about."""
    n = str(u['sections'][i][0])
    return n if not n.startswith('Activity') else f'{u["title"].split()[-1].lower()} {i + 1}'


def titled(scope: str, u: dict[str, Any], i: int) -> str:
    """Return a section's title."""
    _n, t, *_ = u['sections'][i]
    return (
        str(t)
        if scope.startswith('ch')
        else (
            f'{("Looking", "Sorting", "Measuring", "Drawing")[i % 4]} '
            f'{u["title"][0].lower()}{u["title"][1:]}'
        )
    )


def printed(scope: str, u: dict[str, Any], i: int) -> str:
    """Return the page numbers printed in a section."""
    p = 37 * int(scope[3:]) - 28  # where the chapter starts in its book
    a, b = (p + x - 1 for x in u['sections'][i][2:4])
    return f'{a}-{b}' if a != b else str(a)


def topics(scope: str, u: dict[str, Any]) -> list[tuple[str, str]]:
    """Return the topics of a unit: its own, or one for each section."""
    return cast('list[tuple[str, str]]', u['topics']) or [
        (
            f'{subject(u, i)}: First Look'.title()
            if scope.startswith('ch')
            else titled(scope, u, i).title(),
            section(scope, i, u),
        )
        for i in range(len(u['sections']))
    ]


FACTS = (
    ('What is the {0} for?', '{0}.'),
    ('When do you check the {0}?', 'Before anything else, and once more at the end.'),
    ('What goes wrong without the {0}?', 'Everything next to it comes loose.'),
)


def facts(scope: str, u: dict[str, Any]) -> list[dict[str, Any]]:
    """Return the questions of a unit: { id, section, page, q, a }."""
    out = []
    for i in range(len(u['sections'])):
        for k, (q, a) in enumerate(FACTS):
            page = int(printed(scope, u, i).split('-')[0]) + (
                k if '-' in printed(scope, u, i) else 0
            )
            out.append(
                {
                    'id': f'CP-{len(out) + 1:02}',
                    'of': i,
                    'section': section(scope, i, u),
                    'page': page,
                    'q': q.format(subject(u, i).lower()),
                    'a': a.format(titled(scope, u, i)),
                }
            )
    return out


def by_topic(scope: str, u: dict[str, Any]) -> list[tuple[str, list[dict[str, Any]]]]:
    """[(topic, its questions)].

    Each question under one of the topics its section is in, the one with the fewest so far.
    """
    its = [
        (f'{k + 1:02} {name}', where.split(', '), [])
        for k, (name, where) in enumerate(topics(scope, u))
    ]
    for x in facts(scope, u):
        min((t for t in its if x['section'] in t[1]), key=lambda t: len(t[2]))[2].append(x)
    return [(name, some) for name, _, some in its]


def concept(scope: str, u: dict[str, Any]) -> str:
    """Return the draft of a concept map.

    A table, then what leads to what, three or four boxes across.
    """
    f, all_topics, n = facts(scope, u), topics(scope, u), len(u['sections'])

    def ids(i: int) -> str:
        return ', '.join(str(x['id']) for x in f if x['of'] == i)

    def of(some: list[int]) -> list[int]:
        return [
            k + 1
            for k, (_, where) in enumerate(all_topics)
            if any(
                re.search(rf'(?:^|, ){re.escape(section(scope, i, u))}(?:,|$)', where)
                for i in some
            )
        ]

    out = [
        (
            f'title: {"Chapter" if scope.startswith("ch") else "Exercise"} {int(scope[3:])} '
            f'Concept Map: {u["title"]}'
        ),
        '',
    ]
    for a in range(0, n, 2):
        i = [x for x in (a, a + 1) if x < n]
        out += [
            f'## Table: {" and ".join(subject(u, x) for x in i)}',
            f'- topics: Topics {", ".join(f"{t:02}" for t in of(i))}',
            '',
            'Columns: Part | What it does | When to check it',
            'Rows:',
            *(
                f'- {subject(u, x)} | {titled(scope, u, x)} | first, and at the end | {ids(x)}'
                for x in i
            ),
            '',
        ]
    for a in range(0, n, 4):
        i = list(range(a, min(n, a + 4)))
        out += [
            (
                f'## Panel: {"From hand to kite" if not a else "Farther up the line"}: '
                f'{subject(u, i[0]).lower()} to {subject(u, i[-1]).lower()}'
            ),
            f'- topics: Topics {", ".join(f"{t:02}" for t in of(i))}',
            f'- size: {max(700, 330 * len(i))} x 420',
            '',
            'Boxes:',
            '',
        ]
        for k, x in enumerate(i):
            out += [
                (
                    f'- a{x} | {130 + 320 * k}, 90 | {("control", "gland", "step", "gland")[k]} '
                    f'| {subject(u, x)} | '
                    f'{("leads the rest", "in the middle", "a small part", "at the end")[k]} | '
                    f'{ids(x)}'
                ),
                (
                    f'- b{x} | {130 + 320 * k}, 330 | target | '
                    f'{("Lift", "Drag", "Turn", "Rest")[k]} | what comes of it | {ids(x)}'
                ),
            ]
        out += [
            '',
            'Arrows:',
            '',
            *(f'- a{x} -> b{x} | makes | {ids(x)}' for x in i),
            *(f'- a{x} -> a{y} | then | {ids(y)}' for x, y in itertools.pairwise(i)),
            '',
        ]
    return '\n'.join(out)


def guide(scope: str, u: dict[str, Any]) -> str:
    """Return the draft of a study guide."""
    f, out, n = (
        facts(scope, u),
        [
            (
                f'# {"Chapter" if scope.startswith("ch") else "Exercise"} {int(scope[3:])}: '
                f'{u["title"]}'
            ),
            '',
            'Made up for the tests.',
            '',
        ],
        0,
    )
    for k, (name, where) in enumerate(topics(scope, u)):
        its = [x for x in f if x['section'] in where.split(', ')]
        out += [
            f'## {k + 1:02} {name}',
            '',
            '### Structure',
            '',
            *(f'- **{x["q"]}** {x["a"]} (p. {x["page"]})' for x in its[:3]),
            '',
            '### Function',
            '',
            '| Part | Page |',
            '|---|---|',
            *(f'| {x["section"]} | p. {x["page"]} |' for x in its[:2]),
            '',
            '> Mnemonic: first and last, and never in between (p. ' + str(its[0]['page']) + ')',
            '',
            '### Practice',
            '',
        ]
        for x in its[:2]:
            n += 1
            out += [f'{n}. {x["q"]}', f'@ANSWER {x["a"]} (p. {x["page"]})', '']
    return '\n'.join(out) + '\n'


def cards(c: dict[str, Any], scope: str, u: dict[str, Any], code: str) -> str:
    """Return the file of flashcards of a unit."""
    book, out = (
        c['lec' if scope.startswith('ch') else 'lab'],
        [f'# Flashcards: {code} {scope}', ''],
    )
    for name, its in by_topic(scope, u):
        out += [
            f'## {name}',
            '',
            *(
                line
                for x in its
                for line in (
                    f'### {x["id"]}',
                    f'Q: {x["q"]}',
                    f'A: **{x["a"]}**',
                    f'Source: {book[2]}, Checkpoint {int(x["id"][3:])}, p. {x["page"]}',
                    '',
                )
            ),
        ]
    return '\n'.join(out)


def questions(scope: str, u: dict[str, Any]) -> str:
    """Return the file of a unit's questions."""
    out = [f'# {scope} questions', '']
    for name, its in by_topic(scope, u):
        out += [
            f'## {name}',
            '',
            *(
                line
                for x in its
                for line in (
                    (
                        f'### {x["id"]} | {x["section"]} | Checkpoint {int(x["id"][3:])} | p. '
                        f'{x["page"]}'
                    ),
                    f'Q: {x["q"]}',
                    f'A: {x["a"]}',
                    '',
                )
            ),
        ]
    return '\n'.join(out)


# ---- making the files

WORDS = [
    'the',
    'wind',
    'a',
    'line',
    'of',
    'paper',
    'and',
    'thin',
    'wood',
    'in',
    'slow',
    'turns',
    'over',
    'cold',
    'hills',
    'while',
    'someone',
    'holds',
    'on',
    'with',
    'both',
    'hands',
    'until',
    'it',
    'is',
    'late',
    'or',
    'the',
    'string',
    'runs',
    'out',
    'near',
    'an',
    'old',
    'gate',
    'by',
    'quiet',
    'water',
]


def sentences(seed: str, about: str, n: int) -> str:
    """Return n made-up sentences about something, the same ones for the same seed."""
    r = random.Random(seed)  # noqa: S311 - the same made-up words each time
    out: list[str] = []
    for _ in range(n):
        w = r.sample(WORDS, r.randint(9, 14))
        w.insert(r.randint(1, len(w) - 1), about.lower())
        out.append(' '.join(w).capitalize() + '.')
    return ' '.join(out)


def pdf(
    to: Path,
    pages: int,
    size: tuple[int, int],
    lines: Callable[..., Any] = lambda _: ('', ''),
    title: str = '',
) -> None:
    """Write a PDF of pages with a heading and some words each."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    with pymupdf.open() as d:
        for n in range(1, pages + 1):
            head, body = lines(n)
            p = d.new_page(width=size[0], height=size[1])
            p.insert_text((54, 60), head or f'{title} {n}', fontsize=20 if size[0] < 1000 else 26)
            if body:
                w = (size[0] - 126) / 2
                for k in (0, 1):
                    p.insert_textbox(
                        (54 + k * (w + 18), 90, 54 + k * (w + 18) + w, size[1] - 60),
                        body[k * len(body) // 2 : (k + 1) * len(body) // 2],
                        fontsize=10,
                    )
            p.insert_text((size[0] / 2, size[1] - 30), str(n), fontsize=9)
        d.set_metadata({'title': title})
        to.parent.mkdir(parents=True, exist_ok=True)
        d.save(to, no_new_id=True)


ASKED = {
    'says': ('What does the book say about the {0}?', '{1}'),
    'with': (
        'Which part works together with the {0}?',
        'The one right before it in this chapter.',
    ),
    'without': ('What would go wrong without the {0}?', 'Everything next to it comes loose.'),
    'when': ('When do you check the {0}?', 'Before anything else, and once more at the end.'),
    'friend': (
        'How would you explain the {0} to a friend?',
        'It is the part that everyone forgets first.',
    ),
    'draw': ('Draw the {0}, and label each part.', ''),
}


def asking(
    to: Path,
    title: str,
    pages: list[dict[str, Any]],
    about: Callable[..., Any],
    how: str,
    inked: int = 0,
) -> None:
    """Return a wksht: three questions on each page after the first.

    With lines to write on. how: 'wksht', or 'answers' with what goes there. inked: how many of its
    pages are written on already.
    """
    import pymupdf  # noqa: PLC0415 - not every environment has it

    with pymupdf.open() as d:
        for n in range(1, len(pages) + 2):
            x = pages[n - 2] if n > 1 else None
            p = d.new_page(width=WIDE[0], height=WIDE[1])
            p.insert_text(
                (54, 60),
                f'{x["label"]} ({x["n"]} of {x["of"]})' if x is not None else f'{title}: {how}',
                fontsize=26,
            )
            if x is not None:
                name, says = about(x)
                for k, ask in enumerate(
                    (
                        'says' if x['n'] == 1 else 'with',
                        ('without', 'when', 'friend')[n % 3],
                        'draw',
                    )
                ):
                    y, (q, a) = 124 + 170 * k, ASKED[ask]
                    p.insert_text((54, y), f'{k + 1}.  {q.format(name.lower())}', fontsize=19)
                    if ask == 'draw':
                        p.draw_rect((82, y + 18, 1140, 700), color=(0.75, 0.75, 0.75), width=1)
                        if how == 'answers' or n <= inked + 1:
                            made_semester.kite(
                                p,
                                330,
                                y + 34,
                                175,
                                (0.1, 0.3, 0.65) if how == 'answers' else made_semester.INK,
                            )
                        continue
                    for line in (54, 100):
                        p.draw_line(
                            (82, y + line), (1140, y + line), color=(0.75, 0.75, 0.75), width=1
                        )
                    if how == 'answers':
                        p.insert_text(
                            (88, y + 47), a.format('', says), fontsize=19, color=(0.1, 0.3, 0.65)
                        )
                    elif n <= inked + 1:
                        made_semester.hand(p, a.format('', says), 90, y + 48, 2.5)
                        if not k:
                            made_semester.lit(p, 54, 34, 330, 70)
            p.insert_text((WIDE[0] / 2, WIDE[1] - 8), str(n), fontsize=9)
        d.set_metadata({'title': title})
        to.parent.mkdir(parents=True, exist_ok=True)
        d.save(to, no_new_id=True)


def put(to: Path, text: dict[str, Any] | str) -> None:
    """Write a file, with the folders it's in."""
    to.parent.mkdir(parents=True, exist_ok=True)
    to.write_text(
        text if isinstance(text, str) else json.dumps(text, ensure_ascii=False, indent=1),
        encoding='utf-8',
        newline='\n',
    )


type Film = tuple[str, str, int, int, str]  # its picture's kind and form, size, and sound


def clip(d: Path, k: Film) -> Path:
    """Make a short vid with a drawing on it, and return its path."""
    import pymupdf  # noqa: PLC0415 - not every environment has it

    f, w, h = d / ('.'.join(map(str, k)) + '.mkv'), k[2], k[3]

    def at(*xy: tuple[float, float]) -> list[pymupdf.Point]:
        return [pymupdf.Point(w * x, h * y) for x, y in xy]

    with pymupdf.open() as doc:  # a kite in the sky, with its parts named
        p = doc.new_page(width=w, height=h)
        p.draw_rect(p.rect, fill=(0.2, 0.4, 0.6), color=None)
        p.draw_polyline(
            at((0.5, 0.72), (0.54, 0.8), (0.47, 0.87), (0.52, 0.95)),
            color=(1, 1, 1),
            width=h / 150,
        )
        for points, color in (
            (at((0.5, 0.1), (0.62, 0.32), (0.5, 0.72)), (0.95, 0.6, 0.3)),
            (at((0.5, 0.1), (0.38, 0.32), (0.5, 0.72)), (1, 0.8, 0.35)),
        ):
            p.draw_polyline(points, fill=color, color=(1, 1, 1), width=h / 200, closePath=True)
        for (x, y), says in (
            ((0.66, 0.33), 'Paper skin'),
            ((0.24, 0.33), 'Spars'),
            ((0.57, 0.9), 'Long tail'),
        ):
            p.insert_text((w * x, h * y), says, fontsize=h / 22, color=(1, 1, 1))
        p.get_pixmap().save(f.with_suffix('.png'))
    subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-loop',
            '1',
            '-framerate',
            '10',
            '-t',
            '10',
            '-i',
            str(f.with_suffix('.png')),
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=220:sample_rate=48000:duration=10',
            *ENCODE[k[0]],
            '-pix_fmt',
            k[1],
            *ENCODE[k[4]],
            str(f),
        ],
        check=True,
        env={**os.environ, 'SVT_LOG': '1'},
    )  # the encoder says a lot otherwise
    return f


def split(a: float, b: float, n: int) -> list[tuple[float, float]]:
    """Return the time from a to b in n equal parts."""
    return [(round(a + (b - a) * k / n, 3), round(a + (b - a) * (k + 1) / n, 3)) for k in range(n)]


def reading_times(scope: str, u: dict[str, Any]) -> list[dict[str, Any]]:
    """Return which page of a book's wksht goes with which page of the book.

    As answer_times.py works it out: a page that two sections share is parted between them.
    """
    share: dict[int, list[int]] = {}  # a page of the book, and the sections on it
    out: list[dict[str, Any]] = []
    page = 2
    for i, (_, _, a, b) in enumerate(u['sections']):
        for p in range(a, b + 1):
            share.setdefault(p, []).append(i)
    for i, (_, _, a, b) in enumerate(u['sections']):

        def at(p: int, end: float, i: int = i) -> float:
            return p + (share[p].index(i) + end) / len(share[p])

        n = max(1, round((b - a + 1) * 1.6)) if len(u['sections']) > 8 else 2
        for k, x in enumerate(split(at(a, 0), at(b, 1), n)):
            out.append(
                {
                    'page': page,
                    'label': f'{section(scope, i, u)}: {subject(u, i)}',
                    'n': k + 1,
                    'of': n,
                    'section': section(scope, i, u),
                    'at': x,
                }
            )
            page += 1
    return out


def spoken(title: str, seconds: int) -> str:
    """Each word of a vid with its time, as cstm-transcripts-make writes them.

    It says the same few sentences over and over, with a pause of four seconds after each round.
    """
    says = (
        'Welcome back, everyone. Today we look at how a kite stays in the air, what the '
        'bridle does, and why the long tail matters more than its size. The flyer holds '
        'the reel ? and the wind does the rest.'
    )
    out, t = [f'# Word times: {title}', '', 'Made up for the tests.', ''], 1.0
    while t < seconds - 20:
        for w in says.replace(' ?', '?').split():
            out.append(
                f'{int(t // 3600)}:{int(t // 60 % 60):02}:{t % 60:05.2f} '
                f'{w.rstrip("?")}{" ?" if w.endswith("?") else ""}'
            )
            t += 0.4
        t += 4
    return '\n'.join(out) + '\n'


def vid_times(
    v: dict[str, Any], seconds: int
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return the same for a vid's: { pages, slides }.

    A slide has one to four pages of answers.
    """
    n = v['slides'] or 6
    ends, pages, slides = [t for t, _ in split(154, seconds, n)] + [seconds], [], []
    for k in range(n):
        label, many = (
            (
                f'{"Slide" if v["slides"] else "Part"} {k + 2:02}: '
                f'{("Welcome back", "The first part", "Up close", "A closer look")[k % 4]}'
            ),
            (2, 3, 1, 3, 2, 1, 1, 1, 1, 2, 4)[k % 11],
        )
        slides.append({'page': k + 1, 'label': label, 'at': [ends[k], ends[k + 1]]})
        for j, x in enumerate(split(ends[k], ends[k + 1], many)):
            pages.append({'page': len(pages) + 2, 'label': label, 'n': j + 1, 'of': many, 'at': x})
    return pages, slides if v['slides'] else []


def course(
    root: Path, code: str, c: dict[str, Any], clips: dict[Film, Path], jobs: list[tuple[Any, ...]]
) -> None:
    """Make all files of one course."""
    r, year = root / code, '2026.12.25'
    sides = {'ch': ('lec', c['lec'], 'Chapter'), 'ex': ('lab', c['lab'], 'Exercise')}

    def book(b: tuple[str, str]) -> dict[str, Any]:
        return {
            'id': b[0],
            'cite': b[1],
            'short': b[1],
            'folder': f'source/reading/{b[0]}',
        }

    put(
        r / 'agent/course/course.json',
        {
            'code': code,
            'name': c['name'],
            'title': c['title'],
            'subject': c['title'].lower(),
            'lecture_book': {**book(c['lec']), 'numbered_sections': True},
            **({'lab_book': book(c['lab'])} if c['lab'] else {}),
            'other_books': {
                '_about': 'x',
                **(
                    {
                        c['other'][0]: {
                            'cite': c['other'][1],
                            'short': c['other'][1],
                            'folder': f'source/reading/{c["other"][0]}',
                            'units': ['chapter', 'exercise'],
                        }
                    }
                    if c.get('other')
                    else {}
                ),
            },
            'professor': c['professor'],
            'lecture_syllabus': f"{c['professor']}'s syllabus",
            'lab_syllabus': f"{c['professor']}'s lab syllabus",
            'not_on_tests_label': 'lab only, not on tests',
            'concept_map': {
                'sub': 'Made up for the tests.',
                'legend': ['what leads', 'a part', 'a sign', 'what comes of it', 'a step'],
            },
            'extracurricular_sources': {
                '_about': 'x',
                **{
                    k: {
                        'name': n,
                        'channel': 'https://example.com/',
                        'slides': s,
                        **({} if s else {'views': True}),
                    }
                    for k, (n, s) in c['speakers'].items()
                },
            },
        },
    )
    # the schedule
    rows = {}
    for label, its in c['tests']:
        rows[label] = [
            f'## {label}',
            '',
            '| Folder | Title | Tested |',
            '|---|---|---|',
            *(
                (
                    f'| [`{sides[s[:2]][0]}/{s}/`](../{sides[s[:2]][0]}/{s}/readme.md) | '
                    f'{c["units"][s]["title"]} | {c["units"][s]["tested"]} |'
                )
                for s in its
            ),
            '',
        ]

    def cell(t: str) -> str:
        return re.sub(
            r'^((?:(?:ch|ex)\.\d\d(?:, )?)+):',
            lambda m: ', '.join(f'`{sides[s[:2]][0]}/{s}`' for s in m[1].split(', ')) + ':',
            t,
        )

    def when(d: str) -> str:
        return f'Mon-Sun {d}' if '-' in d else f'{dt.date.strptime(d, "%Y.%m.%d"):%a} {d}'

    lec, lab = c['times']
    put(
        r / 'agent/course/schedule.md',
        '\n'.join(
            [
                f'# {c["name"]}: schedule',
                '',
                *(x for k in rows for x in rows[k]),
                '## Dates',
                '',
                f'**Tentative** ({year}): made up for the tests.',
                '',
                f'{c["professor"]}. Lecture: {lec[0]}, {lec[1]}, {lec[2]} ({c["name"]}-1).'
                + (f' Lab: {lab[0]}, {lab[1]}, {lab[2]} ({c["name"]}-1L).' if lab else ''),
                '',
                '| Day | Lecture | Lab |',
                '|---|---|---|',
                *(f'| {when(d)} | {cell(a)} | {cell(b)} |' for d, a, b in c['days']),
                '',
                '## Changes',
                '',
                f'- {year}: made.',
                '',
            ]
        ),
    )
    for side, b in (('lec', c['lec']), ('lab', c['lab'])):
        if b:
            jobs.append(
                (
                    pdf,
                    r
                    / (
                        f'source/syllabus/{side}/'
                        f'{code}.{"lecture" if side == "lec" else "lab"}.syllabus.pdf'
                    ),
                    2,
                    (612, 792),
                    lambda _: ('Syllabus', sentences(code, 'class', 20)),
                    'Syllabus',
                )
            )
    # the books' readmes, with a Reading table for each unit
    for kind, (_, b, _) in sides.items():
        if not b:
            continue
        text = [f'# {b[0]}: {b[1]}', '', 'Made up for the tests.', '']
        for s, u in c['units'].items():
            if s.startswith(kind):
                name = f'{s}.{re.sub(r"[^a-z]+", ".", u["title"].lower())}.pdf'
                text += [
                    f'## {s}: {u["title"]}',
                    '',
                    f'`chapters/{name}`.',
                    '',
                    '| Section | Title | Printed pages | PDF pages |',
                    '|---|---|---|---|',
                    *(
                        (
                            f'| {section(s, i, u)} | {titled(s, u, i)} | {printed(s, u, i)} | '
                            f'{"-".join(map(str, sorted({a, z})))} |'
                        )
                        for i, (_, _, a, z) in enumerate(u['sections'])
                    ),
                    '',
                ]
                last = u['sections'][-1][3]

                def its(n: int, u: dict[str, Any] = u) -> int:
                    return (
                        next(i for i, x in enumerate(u['sections']) if x[2] <= n <= x[3])
                        if n <= u['sections'][-1][3]
                        else len(u['sections']) - 1
                    )

                jobs.append(
                    (
                        pdf,
                        r / f'source/reading/{b[0]}/chapters/{name}',
                        last + (7 if s == 'ch.18' else 2),
                        (648, 783),
                        lambda n, s=s, u=u, its=its: (
                            f'{section(s, its(n), u)} {subject(u, its(n))}',
                            sentences(f'{code}{s}{n}', subject(u, its(n)), 34),
                        ),
                        u['title'],
                    )
                )
                if kind == 'ex':
                    jobs.append(
                        (
                            pdf,
                            r
                            / (
                                f'source/reading/{b[0]}/review.sheets/'
                                f'{code}.{s}.{b[0]}.review.sheet.pdf'
                            ),
                            2,
                            (612, 792),
                            lambda n, u=u: (
                                'Review sheet',
                                sentences(f'review{n}', subject(u, 0), 12),
                            ),
                            'Review sheet',
                        )
                    )
        put(r / f'source/reading/{b[0]}/readme.md', '\n'.join(text))
    if c.get('other'):  # one the course doesn't ask for
        put(
            r / f'source/reading/{c["other"][0]}/readme.md',
            f'# {c["other"][0]}\n\n## ch.28: Wind Near the Ground\n\n'
            '`chapters/ch.28.wind.pdf`.\n\n| Section | Title | Printed pages | PDF pages '
            '|\n|---|---|---|---|\n| 28.1 | Color the wind | 90-91 | 1-2 |\n',
        )
        jobs.append(
            (
                pdf,
                r / f'source/reading/{c["other"][0]}/chapters/ch.28.wind.pdf',
                2,
                (612, 792),
                lambda _: ('Color the wind', ''),
                'Color',
            )
        )
    # the units
    for s, u in c['units'].items():
        side, b, word = sides[s[:2]]
        at, name = f'{side}/{s}', f'{code}.{s}'
        put(
            r / f'agent/{at}/readme.md',
            '\n'.join(
                [
                    f'# {s}',
                    '',
                    f'{word} {int(s[3:])}: {u["title"]} ({b[1]}).',
                    '',
                    '## Topics',
                    '',
                    'Made up for the tests.',
                    '',
                    *(
                        [
                            '- **Part 1, On the ground:** 01–04',
                            f'- **Part 2, In the air:** 05–{len(topics(s, u)):02}',
                            '',
                        ]
                        if len(topics(s, u)) > 7
                        else []
                    ),
                    '| Topic | Book sections | Covers |',
                    '|---|---|---|',
                    *(
                        f'| {k + 1:02} {n} | {w} | {n.lower()} |'
                        for k, (n, w) in enumerate(topics(s, u))
                    ),
                    '',
                    '## Work done',
                    '',
                ]
            ),
        )
        by = {}
        for v in u['vids']:
            by.setdefault(v['by'], []).append(v)
        for who, theirs in by.items():
            lines = [
                f'# {c["speakers"][who][0]}: extracurricular vids for {word} {int(s[3:])}',
                '',
                '## Vids',
                '',
            ]
            for k, v in enumerate(theirs):
                part = re.search(r'part (\d)$', v['title'])
                about = re.sub(r'[^a-z]+', '.', v['title'].split(': ')[-1].lower())
                which = f'part.{int(part[1]):02}' if part else about
                stem = f'{name}.extracurricular.{who}.{which}'
                lines += [
                    (
                        f'- [ ] [{v["title"]}](https://www.youtube.com/watch?v={v["key"]}) '
                        f'({v["minutes"]} min)'
                    ),
                    f'  - `{stem}.url`: link',
                    *([f'  - `{stem}.mkv`: saved copy'] if v['saved'] else []),
                ]
                put(
                    r / f'source/vids/{at}/extracurricular.{who}/{stem}.url',
                    f'[InternetShortcut]\nURL=https://www.youtube.com/watch?v={v["key"]}\n',
                )
                seconds = v['minutes'] * 60 + 24 + k
                if v['saved']:
                    jobs.append(
                        (
                            film,
                            r / f'_untracked/source/vids/{at}/extracurricular.{who}/{stem}.mkv',
                            clips,
                            v['saved'],
                            seconds,
                        )
                    )
                if v['saved'] and v['wksht']:
                    put(
                        r / f'agent/{at}/vids/extracurricular.{who}/{stem}.transcript.words.md',
                        spoken(v['title'], seconds),
                    )
                if v['wksht']:
                    pages, slides = vid_times(v, seconds - 8)
                    jobs.append(
                        (
                            wksht,
                            r,
                            at,
                            f'extracurricular.{who}',
                            stem,
                            pages,
                            slides,
                            v['title'],
                            s,
                            u,
                        )
                    )
            put(r / f'source/vids/{at}/extracurricular.{who}/readme.md', '\n'.join(lines) + '\n')
        if not u['ready']:
            continue
        put(r / f'agent/{at}/reading/{b[0]}/{name}.{b[0]}.questions.md', questions(s, u))
        put(r / f'agent/{at}/maps/course/{name}.concept.map.md', concept(s, u))
        put(r / f'agent/{at}/study.guides/course/{name}.study.guide.md', guide(s, u))
        put(r / f'agent/{at}/flashcards/course/{name}.flashcards.md', cards(c, s, u, code))
        jobs.append(
            (
                wksht,
                r,
                at,
                b[0],
                f'{name}.{b[0]}',
                reading_times(s, u),
                None,
                f'{u["title"]} wksht',
                s,
                u,
            )
        )


def film(to: Path, clips: dict[Film, Path], kind: Film, seconds: int) -> Path | None:
    """Put a made-up vid's clips together."""
    to.parent.mkdir(parents=True, exist_ok=True)
    if not clips:  # a tablet's test plays only one of them, and that computer has no ffmpeg
        return shutil.copyfile(STILL, to)
    subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-stream_loop',
            '-1',
            '-i',
            str(clips[kind]),
            '-t',
            str(seconds),
            '-c',
            'copy',
            str(to),
        ],
        check=True,
    )
    return None


def wksht(
    r: Path,
    at: str,
    who: str,
    stem: str,
    pages: list[dict[str, Any]],
    slides: list[dict[str, Any]] | None,
    title: str,
    scope: str,
    u: dict[str, Any],
) -> None:
    """Return a wksht, its answers, a vid's slides, and what's kept beside its draft.

    Each one's hash, and its times. The first pages of the parts of a kite are written on.
    """
    draft, sha = (
        r / f'agent/{at}/wkshts/{who}',
        lambda f: hashlib.sha256(f.read_bytes()).hexdigest(),
    )
    names = [subject(u, i) for i in range(len(u['sections']))]

    def about(x: dict[str, Any]) -> tuple[str, str]:
        i = next(
            (i for i, n in enumerate(names) if x['label'].endswith(f': {n}')),
            pages.index(x) // 3 % len(names),
        )
        return names[i], f'{titled(scope, u, i)}.'

    files = {
        'wksht': r / f'product/wkshts/{at}/{stem}.wksht.pdf',
        'answers': r / f'product/wksht.answers/{at}/{stem}.wksht.answers.pdf',
    }
    for how, f in files.items():
        asking(f, title, pages, about, how, 34 if scope == 'ch.18' and how == 'wksht' else 0)
    if slides is not None and slides:
        files['slides'] = r / f'product/wksht.slides/{at}/{stem}.wksht.slides.pdf'
        pdf(files['slides'], len(slides), WIDE, lambda n: (slides[n - 1]['label'], ''), title)
    for f in files.values():
        put(draft / f'{f.name}.sha256', f'{sha(f)}  {f.name}\n')
    put(
        draft / f'{stem}.wksht.pdf.times.json',
        {
            'built': sha(files['answers']),
            'pages': pages,
            **(
                {'slides_built': sha(files['slides']), 'slides': slides}
                if 'slides' in files
                else {}
            ),
        },
    )


def stamp() -> str:
    """Return a hash of everything the made-up courses are made with."""
    return hashlib.sha256(
        b''.join(
            f.read_bytes()
            for f in [
                Path(__file__),
                HERE / 'made_semester.py',
                PANE / 'course.data/cards.py',
                *sorted(PAGES.glob('*')),
                KINDS,
            ]
        )
    ).hexdigest()


def make(to: Path = OUT, maps: bool = True, films: bool = True) -> Path:
    """Make the courses, and return where they are.

    films: False for a tablet's test, which has one short still vid in place of each. They're made
    in a folder beside it, which takes its place once it's all there.
    """
    done, new = to / 'made', to.with_name(f'{to.name}.{os.getpid()}')
    if maps and done.exists() and done.read_text(encoding='utf-8') == stamp():
        return to
    shutil.rmtree(new, ignore_errors=True)
    kinds = sorted(
        {
            v['saved']
            for c in COURSES.values()
            for u in c['units'].values()
            for v in u['vids']
            if v['saved']
        }
    )
    (new / 'clips').mkdir(parents=True)
    made_by(new)  # until it's whole: a run that is ended leaves it behind (clear.py)
    with cf.ThreadPoolExecutor(min(6, os.cpu_count() or 1)) as x:
        clips: dict[Film, Path] = {}
        jobs: list[tuple[Any, ...]] = []
        if films:
            clips.update(zip(kinds, x.map(lambda k: clip(new / 'clips', k), kinds), strict=True))
        for code, c in COURSES.items():
            course(new, code, c, clips, jobs)
        going = [x.submit(*j) for j in jobs if j[0] is film]
        for j in jobs:  # pymupdf can't do two at once
            if j[0] is not film:
                j[0](*j[1:])
        for g in going:
            g.result()
    shutil.rmtree(new / 'clips')
    if maps:
        for f in PAGES.glob('*.html'):
            code, rest = sure(re.match(r'(\w+\.\d+)\.(.+)', f.name)).groups()
            m = re.match(r'(ch|ex)\.\d\d', rest)
            to_ = (
                new
                / code
                / 'product'
                / ('study.guides' if 'study.guide' in rest else 'maps')
                / (f'{"lec" if m[1] == "ch" else "lab"}/{m[0]}' if m else '')
                / f.name
            )
            to_.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(f, to_)
        made_semester.make(new, COURSES, section)
        put(new / 'made', stamp())
    (new / MADE_BY).unlink()
    old = to.with_name(f'{to.name}.old.{os.getpid()}')
    if to.exists():
        to.rename(old)
    new.rename(to)
    shutil.rmtree(old, ignore_errors=True)
    return to


def pages(claude: Path) -> None:
    """Return the maps and study guides, by the workspace's own builders."""
    top = make(AWAY / 'made.up.pages', maps=False)
    made = []

    def run(c: str | Path, *a: str | Path) -> subprocess.CompletedProcess[bytes]:
        return subprocess.run(
            [sys.executable, '-X', 'utf8', *map(str, a)],
            cwd=top / c,
            check=True,
            stdout=subprocess.DEVNULL,
        )

    for d in sorted(top.glob('*/agent/*/*/maps/course/*.concept.map.md')):
        code = d.relative_to(top).parts[0]
        if (code, d.name.split('.')[-4]) not in SHOWN:
            continue
        run(
            code,
            claude / 'skills/cstm-chapter-topics-organize/build_concept_map.py',
            d.relative_to(top / code),
        )
        run(
            code,
            claude / 'scripts/build_study_guide.py',
            next(d.parents[2].glob('study.guides/course/*.md')).relative_to(top / code),
        )
    for code in COURSES:
        run(code, claude / 'skills/cstm-chapter-topics-organize/build_course_map.py')
    PAGES.mkdir(exist_ok=True)
    for f in PAGES.glob('*.html'):
        f.unlink()
    for f in sorted(top.glob('*/product/**/*.html')):
        shutil.copyfile(f, PAGES / f.name)
        made.append(f.name)
    shutil.rmtree(top)
    print('\n'.join(made))


SHOWN = {
    ('kite.101', '18'),
    ('kite.101', '28'),
    ('kite.101', '27'),
    ('tide.102', '03'),
}  # the units with a map and a guide of their own

if __name__ == '__main__':
    if sys.argv[1:2] == ['pages'] and len(sys.argv) == 3:
        pages(Path(sys.argv[2]).resolve())
    elif not sys.argv[1:]:
        print(make())
    else:
        sys.exit(__doc__)

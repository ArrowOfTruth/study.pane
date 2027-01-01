"""Where everything is.

The study pane's code, the pane in use, and the courses. where.ts is the same for the pane itself.

A file beside the pane's folder can say so, named after it: study.pane.places.json. { courses,
live, away }, each only when it isn't where it's expected:

    PANE   the study pane's folder that this code is in
    LIVE   study.pane/ in the courses' folder ("live"), with what syncs and the keys: this same
           folder, unless it says otherwise
    DEV    True where that's another one: this is where the code is worked on. The pane, run from
           here, has progress and a list for the tablet of its own
    OWN    this computer's own folder for the pane, study.pane in yours: which folder the courses
           are in, and the courses, unless you moved them (STUDY_PANE_OWN, for tests)
    HOME   the folder with the courses in it: the one the pane keeps in step with OneDrive
           (apps/windows/syncing/syncing.ts), or the variable STUDY_PANE_COURSES, for tests
    SYNC   what syncs between your devices: study.pane/cloud.sync/ in the courses' folder. While
           working on the code it's another one, in AWAY
    YOURS  the one your devices really use. The scripts that make something for them write there
           (snapshot.ts, cards.py)
    AWAY   a folder for what's downloaded, tried, or built ("away", or the variable PANE_AWAY):
           else .study.pane in your own
    PROGRAM  Electron, for running the pane from here (get_program.py)
"""

import io
import json
import os
import sys
from pathlib import Path

PANE = Path(__file__).resolve().parents[2]
_f = PANE.with_name(f'{PANE.name}.places.json')
_said = json.loads(_f.read_text(encoding='utf-8')) if _f.exists() else {}
DEV = bool(_said.get('live'))
_test = os.environ.get('STUDY_PANE_OWN')
OWN = Path(_test or Path.home() / 'study.pane')
_c = OWN / 'courses.folder.json'
_is: str = (
    str(json.loads(_c.read_text(encoding='utf-8')).get('courses') or '') if _c.exists() else ''
)
_chosen = _is if _is and any(Path(_is).glob('*/agent/course/course.json')) else None
LIVE = (
    PANE
    if not DEV
    else Path(_chosen) / 'study.pane'
    if _chosen is not None
    else Path(_said['live'])
)
HOME = Path(
    os.environ.get('STUDY_PANE_COURSES')
    or _chosen
    or (_said.get('courses') if _test is None else None)
    or OWN / 'courses'
)
AWAY = Path(os.environ.get('PANE_AWAY') or _said.get('away') or Path.home() / '.study.pane')
SYNC = (AWAY / 'pane.trial' if DEV else HOME / 'study.pane') / 'cloud.sync'
YOURS = HOME / 'study.pane/cloud.sync'
PROGRAM = (AWAY if DEV else LIVE) / 'program'
EXE = '.exe' if os.name == 'nt' else ''


def sure[T](x: T | None) -> T:
    """Return this, which is always there. It stops with an error if it isn't after all."""
    if x is None:
        raise LookupError('something that always has to be there is missing')
    return x


def utf8(at_once: bool | None = None) -> None:
    """Have what a command prints come out as UTF-8, on Windows too. at_once: line by line."""
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding='utf-8', line_buffering=at_once)


MADE_BY = 'made.by'  # in a folder a run of the tests made: the copy of the code it was run from


def made_by(folder: Path) -> None:
    """Write into a folder that the tests made which copy of the code made it (clear.py)."""
    (folder / MADE_BY).write_text(str(PANE), encoding='utf-8')


def its(course: Path, name: str) -> Path | None:
    """Return a course's own file: course.json, or schedule.md.

    It's in agent/course/, or where it was until 2026.12.25. None: the course has none.
    """
    return next(
        (
            f
            for f in (
                Path(course) / 'agent/course' / name,
                Path(course) / ('.claude' if name == 'course.json' else '') / name,
            )
            if f.exists()
        ),
        None,
    )


def courses(root: Path = HOME) -> list[Path]:
    """Every course's folder."""
    return [d for d in sorted(Path(root).glob('*/')) if d.is_dir() and its(d, 'course.json')]

"""Where everything is: the study pane's code, the pane in use, and the courses. where.js is the same for the pane itself.

A file beside the pane's folder can say so, named after it: study.pane.places.json. { courses, live, away }, each only when it isn't where it's expected:

    PANE   the study pane's folder that this code is in
    LIVE   study.pane/ in the courses' folder ("live"), with what syncs and the keys: this same folder, unless it says otherwise
    DEV    True where that's another one: this is where the code is worked on. The pane, run from here, has progress and a list for the tablet of its own
    HOME   the folder with the courses in it ("courses", or the variable STUDY_PANE_COURSES, for tests): else the one around the pane
    SYNC   what syncs between your devices: study.pane/cloud.sync/ in the courses' folder. While working on the code it's another one, in AWAY
    YOURS  the one your devices really use. The scripts that make something for them write there (snapshot.js, cards.py)
    AWAY   a folder for what's downloaded, tried, or built ("away", or the variable PANE_AWAY): else .study.pane in your own
    PROGRAM  Electron, for running the pane from here (get_program.py)
"""
import json
import os
from pathlib import Path

PANE = Path(__file__).resolve().parents[1]
_f = PANE.with_name(f'{PANE.name}.places.json')
_said = json.loads(_f.read_text(encoding='utf-8')) if _f.exists() else {}
LIVE = Path(_said.get('live') or PANE)
DEV = LIVE != PANE
_c = Path.home() / 'study.pane/courses.folder.json'  # the folder the pane keeps in step with OneDrive by itself, once you have it do that (windows/syncing.js)
_chosen = json.loads(_c.read_text(encoding='utf-8')).get('courses') if _c.exists() else None
_chosen = _chosen if _chosen and any(Path(_chosen).glob('*/agent/course/course.json')) else None
HOME = Path(os.environ.get('STUDY_PANE_COURSES') or _chosen or _said.get('courses') or LIVE.parent)
AWAY = Path(os.environ.get('PANE_AWAY') or _said.get('away') or Path.home() / '.study.pane')
SYNC = (AWAY / 'pane.trial' if DEV else HOME / 'study.pane') / 'cloud.sync'
YOURS = HOME / 'study.pane/cloud.sync'
PROGRAM = (AWAY if DEV else LIVE) / 'program'
EXE = '.exe' if os.name == 'nt' else ''


def its(course, name):
    """A course's own file: course.json, or schedule.md. It's in agent/course/, or where it was until 2026.12.25. None: the course has none."""
    return next((f for f in (Path(course) / 'agent/course' / name, Path(course) / ('.claude' if name == 'course.json' else '') / name) if f.exists()), None)


def courses(root=HOME):
    """Every course's folder."""
    return [d for d in sorted(Path(root).glob('*/')) if d.is_dir() and its(d, 'course.json')]

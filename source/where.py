"""Where everything is: the study pane's code, the pane in use, and the courses. where.js is the same for the pane itself.

A file beside the pane's folder can say so, named after it: study.pane.places.json. { courses, live, away }, each only when it isn't where it's expected:

    PANE   the study pane's folder that this code is in
    LIVE   the pane in use, with the program and what the tablet gets ("live"): this same folder, unless it says otherwise
    DEV    True where that's another one: this is only for working on the code. Nothing here writes to the courses then
    HOME   the folder with the courses in it ("courses", or the variable STUDY_PANE_COURSES, for tests): else the one around the pane
    SYNC   what syncs between your devices: study.pane/cloud.sync/ in the courses' folder. While working on the code it's another one, in AWAY
    AWAY   a folder for what's downloaded, tried, or built ("away", or the variable PANE_AWAY): else .study.pane in your own
"""
import json
import os
from pathlib import Path

PANE = Path(__file__).resolve().parents[1]
SOURCE = PANE / 'source'
_f = PANE.with_name(f'{PANE.name}.places.json')
_said = json.loads(_f.read_text(encoding='utf-8')) if _f.exists() else {}
LIVE = Path(_said.get('live') or PANE)
DEV = LIVE != PANE
HOME = Path(os.environ.get('STUDY_PANE_COURSES') or _said.get('courses') or LIVE.parent)
AWAY = Path(os.environ.get('PANE_AWAY') or _said.get('away') or Path.home() / '.study.pane')
SYNC = (AWAY / 'pane.trial' if DEV else HOME / 'study.pane') / 'cloud.sync'
EXE = '.exe' if os.name == 'nt' else ''


def its(course, name):
    """A course's own file: course.json, or schedule.md. It's in agent/course/, or where it was until 2026.12.25. None: the course has none."""
    return next((f for f in (Path(course) / 'agent/course' / name, Path(course) / ('.claude' if name == 'course.json' else '') / name) if f.exists()), None)


def courses(root=HOME):
    """Every course's folder."""
    return [d for d in sorted(Path(root).glob('*/')) if d.is_dir() and its(d, 'course.json')]

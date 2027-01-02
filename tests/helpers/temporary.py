"""One folder for all that the tests make for a while: pane.tests/ in the computer's Temp folder.

Each run has a folder of its own in there, so what it leaves is found in one place, and nothing
of another program is ever taken for it. windows.ts makes its own (run.folder.ts). What a run was
started for makes its temporary folders inside the run's, by TMP, TEMP, and TMPDIR.

A virtual tablet's programs don't get that: some of them go on after the run, such as Android's
adb, and hold what they have open there.

In each run's folder:

    made.by   which copy of the code made it (where.py), for clear.py
    in.use    open as long as the run goes on, with the number of its process
"""

import os
import shutil
import stat
import sys
import tempfile
import time
from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/common'))
from where import made_by

ALL, IN_USE = 'pane.tests', 'in.use'
NAMES = ('TMP', 'TEMP', 'TMPDIR')  # where a program makes its temporary files: each system's own
GOES = '.goes'  # its name once it's sure that no run uses it
A_DAY = 24 * 60 * 60


def runs(temp: Path) -> list[Path]:
    """Return the folder of each run that left one. Never a link, which leads somewhere else."""
    at = temp / ALL
    its = at.iterdir() if at.is_dir() and not (at.is_symlink() or at.is_junction()) else ()
    return sorted(d for d in its if d.is_dir() and not (d.is_symlink() or d.is_junction()))


def size(d: Path) -> tuple[int, float]:
    """How many bytes are in it, and when something in it last changed.

    What a link in it leads to isn't in it. What is gone by now doesn't count: another run can be
    clearing the same folder.
    """
    n, last, waiting = 0, 0.0, [d]
    while waiting:
        at = waiting.pop()
        try:
            last = max(last, at.lstat().st_mtime)
            there = list(at.iterdir())
        except OSError:
            continue
        for f in there:
            try:
                s = f.lstat()
                leads = f.is_symlink() or f.is_junction()
            except OSError:
                continue
            last = max(last, s.st_mtime)
            if stat.S_ISDIR(s.st_mode) and not leads:
                waiting.append(f)
            n += s.st_size if stat.S_ISREG(s.st_mode) else 0
    return n, last


def lives(process: int) -> bool:
    """Say whether a process is there. Not for Windows: this very call would end it there."""
    try:
        os.kill(process, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def set_aside(d: Path) -> Path | None:
    """Give a folder another name, so nobody uses it from now on. None: a program uses it now.

    Windows refuses that while a program has a file in it open, or was started in it. Elsewhere
    in.use says which process it is.
    """
    if sys.platform != 'win32':
        try:
            if lives(int((d / IN_USE).read_text(encoding='ascii'))):
                return None
        except (OSError, ValueError):  # it says nothing
            pass
    if d.name.endswith(GOES):
        return d
    try:
        return d.rename(d.with_name(d.name + GOES))
    except OSError:
        return None


def remove(d: Path) -> bool:
    """Delete a folder that no run uses, and say whether it's gone. What a link leads to stays."""

    def again(how: Callable[[str], object], at: str, _: BaseException) -> None:
        try:
            Path(at).chmod(stat.S_IWRITE)  # Git's own files can only be read
            how(at)
        except OSError:
            pass

    its = set_aside(d)
    if its is None:
        return not os.path.lexists(d)  # another run can have been first
    shutil.rmtree(its, onexc=again)
    return not its.exists()


def clear_old(temp: Path, now: float | None = None) -> list[Path]:
    """Delete the runs that were stopped and never cleared up: nothing changed in them for a day.

    Each run does this first, whichever copy of the code made them, and also with what was kept of
    a failed try. Return the ones that are gone.
    """
    now = now or time.time()
    return [d for d in runs(temp) if now - size(d)[1] > A_DAY and remove(d)]


@contextmanager
def own(temp: Path | None = None) -> Generator[dict[str, str]]:
    """Make a run's folder, and give what to start its programs with. It goes when they're over.

    What another run started is in that one's folder already, and gets none of its own.
    """
    if temp is None and ALL in Path(tempfile.gettempdir()).parts:
        yield {**os.environ}
        return
    at = (temp or Path(tempfile.gettempdir())) / ALL
    at.mkdir(parents=True, exist_ok=True)
    its = Path(tempfile.mkdtemp(prefix='python.', dir=at))
    made_by(its)
    try:
        with (its / IN_USE).open('w', encoding='ascii') as use:
            use.write(str(os.getpid()))
            use.flush()
            (its / 'temp').mkdir()
            yield {**os.environ, **dict.fromkeys(NAMES, str(its / 'temp'))}
    finally:
        (its / IN_USE).unlink(missing_ok=True)  # it's over, and this process isn't
        if not remove(its):
            print(f'Not all of {its} could be deleted. The next run does, once it is a day old.')

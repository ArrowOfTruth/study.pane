"""What the tests left behind, on a computer where they ran: found, said, and removed.

Run it when the work is finished, never while a test is running.

    python tests/run.py clear          remove it, and say how much room that gave back
    python tests/run.py clear --look   only say what there is
    python tests/run.py clear test

What goes: the logs, pictures, and copies of the made-up courses that each run puts in a folder of
its own (tablet.tests.*, pane.tests.*, in the computer's folder for temporary files), a half-made
copy of the made-up courses (made.up.<number>), what coverage.py made (pane.cover), and, where AWAY
is somewhere else (course.tools/where.py), the ones left in .study.pane from a run that didn't know
that. What stays: made.up, build, program, and what has passed (tests/passed.json,
pane.trial/tested.json). Nothing is ever removed by a guess: only by these names, and nothing that
changed in the last 5 minutes, since a run may still be writing there.
"""

import re
import shutil
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'course.tools'))
from where import AWAY

LEFT = re.compile(r'(tablet|pane)\.tests\.\w+(\.first)?')
BUSY = 5 * 60


def found(temp: Path, away: Path, home: Path) -> list[Path]:
    """Return what the tests left behind, in these three folders."""
    out = [d for d in temp.iterdir() if LEFT.fullmatch(d.name)]
    if away.is_dir():
        out += [
            d
            for d in away.iterdir()
            if re.fullmatch(r'made\.up\.\d+', d.name) or d.name == 'pane.cover'
        ]
    if home.is_dir() and home.resolve() != away.resolve():
        out += [
            home / n for n in ('made.up', 'tests', 'build', 'pane.cover') if (home / n).is_dir()
        ]
    return [d for d in out if d.is_dir() and not d.is_symlink()]


def size(d: Path) -> tuple[int, float]:
    """How many bytes are in it, and when something in it last changed."""
    n, last = 0, d.stat().st_mtime
    for f in d.rglob('*'):
        try:
            s = f.stat()
        except OSError:
            continue
        last = max(last, s.st_mtime)
        n += s.st_size if f.is_file() else 0
    return n, last


def clear(
    temp: Path, away: Path, home: Path, look: bool = False, now: float | None = None
) -> tuple[list[Path], int, list[Path]]:
    """(folders, bytes, the ones still in use)."""
    now, all_ = now or time.time(), found(temp, away, home)
    with ThreadPoolExecutor(8) as pool:
        sizes = list(pool.map(size, all_))
        busy = [d for d, (_, last) in zip(all_, sizes, strict=False) if now - last < BUSY]
        go = [d for d in all_ if d not in busy]
        if not look:
            list(pool.map(lambda d: shutil.rmtree(d, ignore_errors=True), go))
    return (
        go,
        sum(n for d, (n, _) in zip(all_, sizes, strict=False) if d in go),
        busy + ([] if look else [d for d in go if d.exists()]),
    )


def test() -> None:
    """Check this script on made-up cases."""
    with tempfile.TemporaryDirectory() as t:
        temp, away, home = (Path(t) / n for n in ('temp', 'away', 'home'))
        goes = [
            temp / 'tablet.tests.a1',
            temp / 'pane.tests.b2.first',
            away / 'made.up.77',
            away / 'pane.cover',
            home / 'made.up',
        ]
        stays = [
            temp / 'tablet.tests',
            temp / 'my.tablet.tests.a1',
            temp / 'someone.else',
            away / 'made.up',
            away / 'made.up.pages',
            away / 'pane.trial',
            away / 'tests',
            home / 'more',
        ]
        for d in goes + stays:
            (d / 'in').mkdir(parents=True)
            (d / 'in/a.txt').write_bytes(b'12345')
        (temp / 'pane.tests.file').write_text('a file, not a folder')
        soon = time.time() + BUSY + 60
        assert clear(temp, away, home)[0] == [] and all(d.exists() for d in goes), (
            'something a run may still be writing was removed'
        )
        assert clear(temp, away, home, look=True, now=soon)[1] == 25 and all(
            d.exists() for d in goes
        ), 'looking removed something'
        assert clear(temp, away, home, now=soon)[2] == [] and not any(d.exists() for d in goes), (
            'something is still there'
        )
        assert (
            all((d / 'in/a.txt').exists() for d in stays) and (temp / 'pane.tests.file').exists()
        ), 'something else was removed'
        (away / 'made.up.5').mkdir()
        assert clear(temp, away, away, now=soon)[2] == [] and (away / 'made.up').exists(), (
            'AWAY is .study.pane itself: its own courses were removed'
        )
    print('What the tests leave behind: found, and only that.')


if __name__ == '__main__':
    if 'test' in sys.argv[1:]:
        test()
        sys.exit()
    look = '--look' in sys.argv[1:]
    gone, room, left = clear(Path(tempfile.gettempdir()), AWAY, Path.home() / '.study.pane', look)
    print(
        f'{"There are" if look else "Removed"} {len(gone)} folders the tests left behind, '
        f'{room / 1e9:.1f} GB.'
    )
    for d in left:
        print(f'  Still in use, so left alone: {d}')

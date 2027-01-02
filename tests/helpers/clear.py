"""What the tests left behind, on a computer where they ran: found, said, and removed.

Run it when the work is finished, never while a test is running.

    python tests/run.py clear          remove what this copy of the code left, and say how much
                                       room that gave back
    python tests/run.py clear --everyone   what every copy left, and what doesn't say whose it is,
                                       but only what's older than a day
    python tests/run.py clear --look   only say what there is (also with --everyone)
    python tests/run.py clear test

Each run writes into its folder which copy of the code made it (made.by), since other copies may
be at work on this computer, and their logs and pictures can't be made again.

What goes: each run's own folder, with its logs and pictures (in pane.tests/, in the computer's
folder for temporary files: temporary.py), the same as they were named before 2027.01.01
(tablet.tests.*, pane.tests.*, and with --everyone pane.<six letters>), a half-made
copy of the made-up courses (made.up.<number>), what covered.py measured (covered), and, where AWAY
is somewhere else (tools/common/where.py), the ones left in .study.pane from a run that didn't know
that. What stays: made.up, build, program, and what has passed (tests/passed.json,
pane.trial/tested.json). Nothing is ever removed by a guess: only by these names, and nothing that
changed in the last 5 minutes (with --everyone: in the last day), since a run may still be writing
there, and no folder that a run uses, however long nothing changed in it. Every run takes away
what's older than a day in pane.tests/ by itself.
"""

import os
import re
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/common'))
from temporary import A_DAY, ALL, remove, runs, size
from where import AWAY, MADE_BY, PANE, made_by

# since they say nothing of whose they are, those of the unit tests go only with --everyone
LEFT = re.compile(r'(tablet|pane)\.tests\.\w+(\.first|\.failed)?|pane\.(?!update$)\w{6}')
BUSY = 5 * 60


def found(temp: Path, away: Path, home: Path) -> list[Path]:
    """Return what the tests left behind, in these three folders."""
    out = [*runs(temp), *(d for d in temp.iterdir() if LEFT.fullmatch(d.name))]
    if away.is_dir():
        out += [
            d
            for d in away.iterdir()
            if re.fullmatch(r'made\.up\.\d+', d.name) or d.name == 'covered'
        ]
    if home.is_dir() and home.resolve() != away.resolve():
        out += [home / n for n in ('made.up', 'tests', 'build', 'covered') if (home / n).is_dir()]
    return [d for d in out if d.is_dir() and not (d.is_symlink() or d.is_junction())]


def ours(d: Path, copy: Path) -> bool:
    """Say whether a run from this copy of the code made this folder.

    What a run keeps beside its folder (.first, .failed) is that folder's.
    """
    for one in (d, d.with_name(re.sub(r'\.(first|failed)$', '', d.name))):
        try:
            said = (one / MADE_BY).read_text(encoding='utf-8')
        except OSError:
            continue
        return os.path.normcase(os.path.normpath(said)) == os.path.normcase(copy)
    return False


def clear(
    temp: Path,
    away: Path,
    home: Path,
    look: bool = False,
    now: float | None = None,
    everyone: bool = False,
    copy: Path = PANE,
) -> tuple[list[Path], int, list[Path]]:
    """(folders, bytes, the ones still in use).

    Only what a run from this copy of the code made, unless everyone's is asked for.
    """
    now, all_ = now or time.time(), found(temp, away, home)
    if not everyone:
        all_ = [d for d in all_ if ours(d, copy)]
    with ThreadPoolExecutor(8) as pool:
        sizes = list(pool.map(size, all_))
        quiet = A_DAY if everyone else BUSY
        busy = [d for d, (_, last) in zip(all_, sizes, strict=False) if now - last < quiet]
        go = [d for d in all_ if d not in busy]
        if not look:
            used = [d for d, gone in zip(go, pool.map(remove, go), strict=True) if not gone]
            go, busy = [d for d in go if d not in used], busy + used
    return (
        go,
        sum(n for d, (n, _) in zip(all_, sizes, strict=False) if d in go),
        busy,
    )


def test() -> None:
    """Check this script on made-up cases."""
    with tempfile.TemporaryDirectory() as t:
        temp, away, home = (Path(t) / n for n in ('temp', 'away', 'home'))
        goes = [
            temp / 'tablet.tests.a1',
            temp / 'pane.tests.b2',
            temp / ALL / 'windows.f6',
            temp / 'pane.tests.b2.first',  # it says nothing itself: b2 does
            away / 'made.up.77',
            away / 'covered',
        ]
        others = [
            temp / 'tablet.tests.c3',  # another copy's
            temp / 'pane.tests.d4',
            temp / 'pane.tests.d4.failed',
            temp / 'pane.tests.e5',  # it doesn't say whose it is
            temp / 'pane.aB3xY9',  # nor does this one
            home / 'made.up',
        ]
        stays = [
            temp / 'tablet.tests',
            temp / 'my.tablet.tests.a1',
            temp / 'someone.else',
            temp / 'tmpa1b2c3d4',  # Python's own name: it can be anyone's
            temp / 'pane.update',
            away / 'made.up',
            away / 'made.up.pages',
            away / 'pane.trial',
            away / 'tests',
            home / 'more',
        ]
        for d in goes + others + stays:
            (d / 'in').mkdir(parents=True)
            (d / 'in/a.txt').write_bytes(b'12345')
        for d in goes:
            if not d.name.endswith('.first'):
                made_by(d)
        for d in others[:2]:
            (d / MADE_BY).write_text(str(Path(t) / 'another.copy'), encoding='utf-8')
        (temp / 'pane.tests.file').write_text('a file, not a folder')
        soon, later = time.time() + BUSY + 60, time.time() + A_DAY + 60
        assert clear(temp, away, home)[0] == [] and all(d.exists() for d in goes), (
            'something a run may still be writing was removed'
        )
        assert sorted(clear(temp, away, home, look=True, now=soon)[0]) == sorted(goes) and all(
            d.exists() for d in goes
        ), 'looking removed something, or found more than this copy made'
        assert clear(temp, away, home, now=soon)[2] == [] and not any(d.exists() for d in goes), (
            'something is still there'
        )
        assert all(d.exists() for d in others), "another copy's was removed"
        assert clear(temp, away, home, now=soon, everyone=True)[0] == [], (
            "everyone's that is less than a day old was removed"
        )
        assert clear(temp, away, home, now=later, everyone=True)[2] == [] and not any(
            d.exists() for d in others
        ), "everyone's old ones are still there"
        assert (
            all((d / 'in/a.txt').exists() for d in stays) and (temp / 'pane.tests.file').exists()
        ), 'something else was removed'
        (away / 'made.up.5').mkdir()
        assert clear(temp, away, away, now=later, everyone=True)[2] == [], 'it was left'
        assert (away / 'made.up').exists(), (
            'AWAY is .study.pane itself: its own courses were removed'
        )
    print('What the tests leave behind: found, and only that.')


if __name__ == '__main__':
    if 'test' in sys.argv[1:]:
        test()
        sys.exit()
    look, everyone = ('--look' in sys.argv[1:]), ('--everyone' in sys.argv[1:])
    gone, room, left = clear(
        Path(tempfile.gettempdir()),
        AWAY,
        Path.home() / '.study.pane',
        look,
        everyone=everyone,
    )
    print(
        f'{"There are" if look else "Removed"} {len(gone)} folders the tests left behind, '
        f'{room / 1e9:.1f} GB.'
    )
    for d in left:
        print(f'  {"Newer than a day" if everyone else "Still in use"}, so left alone: {d}')
    if not everyone:
        print("Only what this copy of the code left. Everyone's, older than a day: --everyone")

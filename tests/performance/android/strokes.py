"""How long it takes until what the pen does is on the screen, for the first 50 strokes of a wksht.

    python tests/performance/android/strokes.py <name>=<app.apk> [<name>=<app.apk> ...] [--times 3]

To compare two builds, such as one from before a change and one from after it, on a virtual tablet
of its own. For each round and tool, each build gets a new wksht and 50 strokes without a pause,
and Android says of every frame when it was due and when it was done (dumpsys gfxinfo framestats).
Of the 14th to the 50th, where a page has the most on it that no save has, it says the middle
time, and what 95 of 100 stay under.
"""

import argparse
import json
import statistics
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parents[1] / 'helpers')]
import tablet as t  # noqa: E402 - found once the path above is set
import temporary  # noqa: E402 - the same
from device import APP, adb, sh, tablet  # noqa: E402 - the same
from kit import fresh, opened, pen  # noqa: E402 - the same

COUNT = 50
LATE = 14  # from which stroke on they count as the later ones
TOOLS = ('PEN', 'PENCIL')


def frames(seen: dict[int, int]) -> None:
    """Note of every frame that Android still knows when it was due and done, in ns."""
    for part in sh(f'dumpsys gfxinfo {APP} framestats').split('---PROFILEDATA---')[1::2]:
        rows = [r.split(',') for r in part.strip().splitlines() if ',' in r]
        for row in rows[1:]:
            one = dict(zip(rows[0], row, strict=False))
            due, done = int(one['IntendedVsync']), int(one['FrameCompleted'])
            if 0 < due < done < 9e18:
                seen[due] = done


def up() -> float:
    """Return how long the tablet is on, in s: the clock its frames are counted by."""
    return float(sh('cat /proc/uptime').split()[0])


def once(tool: str) -> dict[str, float]:
    """Write the strokes on a new wksht, and say how long its frames took, in ms."""
    fresh(tool)
    opened()
    time.sleep(3)
    seen: dict[int, int] = {}
    over = threading.Event()

    def looks() -> None:
        while not over.wait(1.5):  # Android knows only the last 120
            frames(seen)

    beside = threading.Thread(target=looks)
    beside.start()
    began = up()
    strokes = [('p=0.5', (300, 230 + 18 * n), (900, 230 + 18 * n)) for n in range(COUNT)]
    pen(*strokes, rest=0)
    ended = up()
    over.set()
    beside.join()
    frames(seen)
    each = (ended - began) / COUNT
    # the pen takes a moment to be known, so they're counted back from the end
    late = sorted(
        (done - due) / 1e6
        for due, done in seen.items()
        if ended - (COUNT - LATE) * each < due / 1e9 <= ended
    )
    return {
        'frames': len(late),
        'middle': round(statistics.median(late), 1),
        'of 95': round(late[int(len(late) * 0.95)], 1),
        'most': round(late[-1], 1),
    }


def main() -> None:
    """Measure each build in turns, so what else the computer does counts for all of them."""
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument('builds', nargs='+')
    a.add_argument('--times', type=int, default=3)
    its = a.parse_args()
    builds = dict(b.split('=', 1) for b in its.builds)
    said: dict[tuple[str, str], list[dict[str, float]]] = {}
    with temporary.of_a_run('tablet') as tablet.out:
        port = t.take_port()
        running = t.boot(port)
        try:
            t.started(running, port)
            t.prepare()
            for n in range(its.times):
                for name, apk in builds.items():
                    adb('uninstall', APP, check=False)
                    adb('install', '-r', apk)
                    for tool in TOOLS:
                        one = once(tool)
                        said.setdefault((tool, name), []).append(one)
                        what = {'round': n + 1, 'build': name, 'tool': tool}
                        print(json.dumps(what | one), flush=True)
        finally:
            t.end(running, port)
    for (tool, name), rounds in sorted(said.items()):
        mid = {k: statistics.median(r[k] for r in rounds) for k in rounds[0]}
        print(f'{tool} {name}: {mid}', flush=True)


if __name__ == '__main__':
    main()

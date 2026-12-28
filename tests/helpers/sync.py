"""The app's syncing, tried without a tablet.

The app's own classes for it (Sync and what it uses, and Paper: how a wksht is saved), on this
computer's own Java, with stand-ins for Android and OneDrive (2026.12.25).

    python tests/run.py sync              the rules, your three choices, then 100 rounds of three
                                          devices and a computer changing the same files at random
                                          (Round.kt)
    python tests/run.py sync 4000 5000    round 4000, and 5000 from there: after changing how the
                                          app syncs
    python tests/run.py sync 1234 1       one that went wrong, again

What only a tablet can show is tested there (tablet.py): signing in, the network, asking you, and
Android starting a sync by itself.
"""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/build'))
import build_app as b
import standards

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'tests/integration/syncing'
STAND_INS = PANE / 'tests/helpers/android.stand.ins'  # the app's own tests use them too


def main(first: str = '0', rounds: str = '100') -> bool:
    """Whether it all went well."""
    standards.get_other('kotlin-compiler')
    app, kotlin = b.compiled(), standards.kotlinc() / 'lib/kotlin-stdlib.jar'
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        t = Path(temporary)
        shared, device, work = t / 'shared', t / 'device', t / 'work'
        for to, needs, its in (
            (shared, [b.PLATFORM, kotlin], [HERE / 'shared']),
            (device, [shared, *app], [HERE / 'device', STAND_INS]),
        ):
            sources = sorted(file for at in its for file in at.rglob('*.kt'))
            b.run(*standards.kotlin(sources, needs, to))
        work.mkdir()
        # Each device loads these for itself. The stand-ins come first, or the real ones would be
        # taken
        of_a_device = [device, app[-1], *app[1:-1], app[0]]
        return (
            subprocess.run(
                [
                    *(str(b.jdk('java')), f'-Djava.io.tmpdir={work}'),
                    *standards.measuring('sync'),
                    *('-cp', os.pathsep.join(map(str, [shared, kotlin]))),
                    *('study.pane.sync.MainKt', first, rounds, *map(str, of_a_device)),
                ],
                check=False,
            ).returncode
            == 0
        )


if __name__ == '__main__':
    sys.exit(0 if main(*sys.argv[1:]) else 1)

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

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'tests/sync'
sys.path.insert(0, str(PANE / 'apps/android'))
import build_app as b  # noqa: E402 - found once the path above is set
import standards  # noqa: E402 - the same


def main(first: str = '0', rounds: str = '100') -> bool:
    """Whether it all went well."""
    standards.get_other('kotlin-compiler')
    app, kotlin = b.compiled(), standards.kotlinc() / 'lib/kotlin-stdlib.jar'
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        t = Path(temporary)
        shared, device, work = t / 'shared', t / 'device', t / 'work'
        for to, needs in ((shared, [b.PLATFORM, kotlin]), (device, [shared, *app])):
            b.run(*standards.kotlin(sorted((HERE / to.name).rglob('*.kt')), needs, to))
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

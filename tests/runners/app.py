"""The app's own rules, one part at a time, without a tablet (JUnit).

    python tests/run.py app               all of them, from app/ (seconds)
    python tests/run.py app Ink Rub       only these

They run on this computer's own Java, with Google's PDF library as the app has it, and with
app/android/ for the few parts of Android that the rules calculate with. What asks Microsoft
something gets its answers from a server on this computer (Answers.kt), and has the same stand-ins
for the device as syncing (sync/device/). What needs a real screen is tested on a virtual tablet
(tablet.py), and how several devices sync by sync.py.
"""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'tests/app'
DEVICE = [PANE / 'tests/sync/device' / name for name in ('android', 'org')]
sys.path.insert(0, str(PANE / 'apps/android'))
import build_app as b  # noqa: E402 - found once the path above is set
import standards  # noqa: E402 - the same


def main(*names: str) -> int:
    """Run them. Return how it ended: 0 when all is well."""
    standards.get_other('junit')
    junit, app = standards.other('junit'), b.compiled()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        tests = Path(temporary) / 'tests'
        needs = [junit, *app]
        sources = sorted(file for at in (HERE, *DEVICE) for file in at.rglob('*.kt'))
        b.run(*standards.kotlin(sources, needs, tests))
        # the stand-ins come first, or Android's own empty ones would be taken
        classpath = os.pathsep.join(map(str, [tests, *needs]))
        which = [f'--select-class=study.pane.app.{name}Test' for name in names]
        return subprocess.run(
            [
                *(str(b.jdk('java')), *standards.measuring('app'), '-jar', str(junit)),
                *('execute', '--disable-banner'),
                '--disable-ansi-colors',
                *('--class-path', classpath, '--details', 'tree', '--fail-if-no-tests'),
                *(which or [f'--scan-class-path={tests}']),
            ],
            check=False,
        ).returncode


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:]))

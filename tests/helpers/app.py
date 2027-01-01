"""The app's own rules, one part at a time, without a tablet (JUnit).

    python tests/run.py unit android               all of them (seconds)
    python tests/run.py unit android Ink Rub       only these

They run on this computer's own Java, with Google's PDF library as the app has it, and with
unit/android/android/ for the few parts of Android that the rules calculate with. What asks
Microsoft something gets its answers from a server on this computer (Answers.kt), and has the same
stand-ins for the device as syncing (android.stand.ins/). What needs a real screen is tested on
a virtual tablet (tablet.py), and how several devices sync by sync.py. Its.kt of the tests inside
the app needs no tablet, so its test runs here too.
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
HERE = PANE / 'tests/unit/android'
DEVICE = PANE / 'tests/helpers/android.stand.ins'
ITS = PANE / 'tests/integration/android/study/pane/app/Its.kt'
REPORTS = os.environ.get('PANE_RAN', '')  # where to write down which ran (every_test.py)


def main(*names: str) -> int:
    """Run them. Return how it ended: 0 when all is well."""
    standards.get_other('junit')
    junit, app = standards.other('junit'), b.compiled()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        tests = Path(temporary) / 'tests'
        needs = [junit, *app]
        sources = [ITS, *sorted(file for at in (HERE, DEVICE) for file in at.rglob('*.kt'))]
        b.run(*standards.kotlin(sources, needs, tests))
        # the stand-ins come first, or Android's own empty ones would be taken
        classpath = os.pathsep.join(map(str, [tests, *needs]))
        which = [f'--select-class=study.pane.app.{name}Test' for name in names]
        return subprocess.run(
            [
                *(str(b.jdk('java')), *standards.measuring('app')),
                *(f'-Dpane.app={b.HERE}', '-jar', str(junit)),
                *('execute', '--disable-banner'),
                '--disable-ansi-colors',
                *('--class-path', classpath, '--details', 'tree', '--fail-if-no-tests'),
                *(which or [f'--scan-class-path={tests}']),
                *([f'--reports-dir={REPORTS}'] if REPORTS else []),
            ],
            check=False,
        ).returncode


if __name__ == '__main__':
    sys.exit(main(*sys.argv[1:]))

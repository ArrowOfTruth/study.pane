"""The app's syncing, tried without a tablet.

The real Sync, Store, Kept, Note, and Paper (how a wksht is saved), on this computer's own Java,
with stand-ins for Android and OneDrive (2026.12.25).

    python tests/run.py sync              the rules, your three choices, then 100 rounds of three
                                          devices and a computer changing the same files at random
                                          (Devices.java)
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
sys.path.insert(0, str(PANE / 'android'))
import build_app as b  # noqa: E402 - found once the path above is set

APP = [
    PANE / 'android/java/study/pane/app' / f'{n}.java'
    for n in ('Sync', 'Store', 'Kept', 'Note', 'Paper')
]


def main(first: str = '0', rounds: str = '100') -> bool:
    """Whether it all went well."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        t = Path(temporary)

        def javac(to: Path, on: list[Path], files: list[Path]) -> str:
            return b.run(
                b.jdk('javac'),
                '-nowarn',
                '-Xlint:-options',
                '-encoding',
                'utf-8',
                '-cp',
                os.pathsep.join(map(str, on)),
                '-d',
                to,
                *files,
            )

        javac(t / 'shared', [t], sorted((HERE / 'shared').glob('*.java')))
        javac(
            t / 'device',
            [t / 'shared', b.PLATFORM],
            [*sorted((HERE / 'device').rglob('*.java')), *APP],
        )
        (t / 'work').mkdir()
        return (
            subprocess.run(
                [
                    str(b.jdk('java')),
                    f'-Djava.io.tmpdir={t / "work"}',
                    '-cp',
                    str(t / 'shared'),
                    'study.pane.app.Devices',
                    str(t / 'device'),
                    str(b.PLATFORM),
                    first,
                    rounds,
                ],
                check=False,
            ).returncode
            == 0
        )


if __name__ == '__main__':
    sys.exit(0 if main(*sys.argv[1:]) else 1)

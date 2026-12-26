"""Every test of the study pane starts here, whatever it tests.

    python tests/run.py                      every part's own rules, from unit/ (seconds)
    python tests/run.py windows [<names>]    and the pane itself, with hidden windows: from windows/, or only these
    python tests/run.py tablet [<names>]     the Android app, on virtual tablets: from tablet/, or only these
    python tests/run.py sync [<first> <how many>]    how the app syncs, without a tablet: that many random rounds, from that one on
    python tests/run.py due                  which tests a change since they last passed has made due

windows and tablet can also take --changed (only what's due) or --left (what a release still asks for). What runs each of them is in runners/, and says more: a file there has the same name as here.
"""
import subprocess
import sys
from pathlib import Path

RUNNERS = Path(__file__).resolve().parent / 'runners'
HOW = {'unit': ['node', 'windows.js'], 'windows': ['node', 'windows.js', '--windows'], 'tablet': [sys.executable, 'tablet.py'], 'sync': [sys.executable, 'sync.py'], 'due': [sys.executable, 'covers.py']}

if __name__ == '__main__':
    what, *rest = sys.argv[1:] or ['unit']
    if what not in HOW:
        sys.exit(__doc__)
    program, runner, *first = HOW[what]
    sys.exit(subprocess.run([program, str(RUNNERS / runner), *first, *rest]).returncode)

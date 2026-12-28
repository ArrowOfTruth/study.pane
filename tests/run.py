"""Every test of the study pane starts here, whatever it tests.

    python tests/run.py                      every part's own rules, from unit/ (seconds)
    python tests/run.py windows [<names>]    and the pane itself, with hidden windows: from
                                             windows/, or only these
    python tests/run.py tablet [<names>]     the Android app, on virtual tablets: from tablet/, or
                                             only these
    python tests/run.py app [<names>]        the app's own rules, one part at a time, without a
                                             tablet: from unit/android/, or only these (seconds)
    python tests/run.py sync [<first> <how many>]    how the app syncs, without a tablet: that many
        random rounds, from that one on
    python tests/run.py python [<names>]     the tools that are written in Python: from
                                             unit/tools/, or only these (seconds)
    python tests/run.py due                  which tests a change since they last passed has made
                                             due
    python tests/run.py kinds [<a purpose>]  what each test is for: how many there are of each
                                             level and purpose, or the ones for that purpose
    python tests/run.py clear                remove what the tests left behind on this computer:
                                             once the work is finished

windows and tablet can also take --changed (only what's due) or --left (what a release still asks
for). What runs each of them is in helpers/, and says more: a file there has the same name as here.
"""

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/build'))
import build_pages

TESTS = Path(__file__).resolve().parent
RUNNERS = TESTS / 'helpers'
HOW = {
    'unit': ['node', 'windows.js'],
    'windows': ['node', 'windows.js', '--windows'],
    'tablet': [sys.executable, 'tablet.py'],
    'app': [sys.executable, 'app.py'],
    'sync': [sys.executable, 'sync.py'],
    'python': [sys.executable, 'python.py'],
    'due': [sys.executable, 'covers.py'],
    'kinds': [sys.executable, 'kinds.py'],
    'clear': [sys.executable, 'clear.py'],
}

if __name__ == '__main__':
    what, *rest = sys.argv[1:] or ['unit']
    if what not in HOW:
        sys.exit(__doc__)
    if what in ('unit', 'windows'):
        build_pages.build()  # the pages, as they are now
    program, runner, *first = HOW[what]
    sys.exit(
        subprocess.run([program, str(RUNNERS / runner), *first, *rest], check=False).returncode
    )

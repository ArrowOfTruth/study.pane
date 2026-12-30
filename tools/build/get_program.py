"""Download Electron, ready to run the pane.

It goes in the folder program/ (PROGRAM in where.py).

    python tools/build/get_program.py <scratchpad folder> [<version>, or latest]
    python tools/build/get_program.py <scratchpad folder> <version> --try     only get it ready,
        in electron/program.new/ of the folder for what is tried (AWAY in where.py)
    python tools/build/get_program.py <scratchpad folder> <version> --swap    use the one that was
        tried
    python tools/build/get_program.py --start    only write again how the one that's here starts

Needs Node.js. Electron's own installer checks the download against its published checksums. Close
the pane first.

VERSION is the newest there was at the last build: `updates.py latest` moves it, and every test
runs on it before a release. Two-page view and full screen use parts of Electron's PDF viewer that
can change with any version, so a new one can break them: then there's no release until that's put
right.

The new copy is made outside OneDrive (2026.12.24), and moved in whole only once it is complete, so
OneDrive sends only a version that's kept. The old one moves out the same way.
"""

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
from where import AWAY, PROGRAM

PANE = Path(__file__).resolve().parents[2]
VERSION = '45.8.3'
MAIN = 'apps/windows/main.ts'  # where the pane's code starts
APP = {
    'package.json': (
        '{ "name": "study.pane", "productName": "Study Pane", "version": "0.1.0", '
        '"main": "index.js", "type": "module" }\n'
    ),
    'index.js': (
        '// The pane itself is in {0}/, so this never changes. Its pages are put together first\n'
        "import {{execFileSync}} from 'node:child_process';\n"
        "import path from 'node:path';\n"
        "import {{pathToFileURL}} from 'node:url';\n"
        "const pane = path.join(import.meta.dirname, '{0}');\n"
        'const test = process.env.STUDY_PANE_TEST; // for its tests\n'
        "const build = path.join(pane, 'tools/build/build_pages.py');\n"
        "if (!test) execFileSync('python', [build], {{windowsHide: true}});\n"
        "await import(pathToFileURL(test || path.join(pane, '{1}')));\n"
    ).format(os.path.relpath(PANE, PROGRAM / 'resources/app').replace(os.sep, '/'), MAIN),
}


def start(program: Path) -> None:
    """Write the two files that Electron starts with. They lead to the code in this folder."""
    if not (PANE / MAIN).is_file():  # it moved, or has another name
        sys.exit(f'{MAIN} is not in {PANE}: put the right name in MAIN, in {Path(__file__).name}')
    (program / 'resources/app').mkdir(exist_ok=True)
    for name, text in APP.items():
        (program / 'resources/app' / name).write_text(text, encoding='utf-8', newline='\n')


TRIAL = AWAY / 'electron'
NEW, NOW, OLD = TRIAL / 'program.new', PROGRAM, TRIAL / 'program.old'


def swap() -> None:
    """Put the new Electron in the place of the old one, or leave the old one there."""
    shutil.rmtree(OLD, ignore_errors=True)
    if NOW.exists():
        NOW.rename(OLD)  # fails while the pane is open, with nothing changed
    try:
        NEW.rename(NOW)
    except OSError:
        if OLD.exists():
            OLD.rename(NOW)  # the old one again
        raise
    shutil.rmtree(OLD, ignore_errors=True)
    v = (NOW / 'version').read_text().strip()
    me = Path(__file__)
    me.write_text(
        re.sub(
            r"^VERSION = '[^']+'",
            f"VERSION = '{v.lstrip('v')}'",
            me.read_text(encoding='utf-8'),
            flags=re.MULTILINE,
        ),
        encoding='utf-8',
        newline='\n',
    )
    print('Electron', v, 'is in', NOW)


def main() -> None:
    """Do what the command line asks for."""
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if sys.argv[1:] == ['--start']:
        return start(NOW)
    if sys.argv[3:] == ['--swap']:
        if not NEW.exists() or (NEW / 'version').read_text().strip().lstrip('v') != sys.argv[2]:
            sys.exit(f'{NEW} does not hold Electron {sys.argv[2]}: run it with --try first')
        return swap()
    work = Path(sys.argv[1]).resolve() / 'electron.download'
    work.mkdir(parents=True, exist_ok=True)
    (work / 'package.json').write_text('{ "name": "download", "private": true }')
    npm = shutil.which('npm')
    if npm is None:
        sys.exit('Node.js is not installed (npm not found)')
    subprocess.run(
        [
            npm,
            'install',
            '--save-exact',
            'electron@' + (sys.argv[2] if len(sys.argv) > 2 else VERSION),
        ],
        cwd=work,
        check=True,
    )
    subprocess.run(['node', 'node_modules/electron/install.js'], cwd=work, check=True)
    dist = work / 'node_modules/electron/dist'
    shutil.rmtree(NEW, ignore_errors=True)
    shutil.copytree(dist, NEW)
    (NEW / 'electron.exe').rename(NEW / 'study.pane.exe')
    (NEW / 'resources/default_app.asar').unlink(missing_ok=True)
    start(NEW)
    if sys.argv[3:] == ['--try']:
        print('Electron', (NEW / 'version').read_text().strip(), 'is in', NEW, 'to try')
    else:
        swap()
    return None


if __name__ == '__main__':
    main()

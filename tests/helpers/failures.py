"""What a failed try of a test leaves behind, and the list of those.

Each try that fails has a folder of its own, <test>.try.<number>, so a second try never writes
over the first. All of them are in one folder: PANE_FAILED, or failed/ beside what a run makes.
In each is failure.json, the same for a window and a virtual tablet (windows.ts writes it too):

    { "test": its name, "on": "windows" or "tablet", "try": its number, "why": all of why it
        failed, "ran_again": null, or "passed" or "failed" once it has run again }

beside why.txt, and everything that could be kept of that try. On GitHub the folders go up as
failed-tests.<job>, for 14 days, and `tools/release/github.py tries <run>` puts the lists of a
run's jobs together.

    python tests/helpers/failures.py summary <folder> <name of what's uploaded>
        for the run's summary on GitHub: what failed, also what then passed on its second try

Only made-up courses and the virtual tablet's own things are ever put there, and never what's in
the environment. summary looks once more for anything shaped like a key, and takes it out.
"""

import itertools
import json
import re
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/common'))
from where import utf8

ONE = 'failure.json'
# as GitHub's own, and the one a signed-in program carries (JSON Web Token)
KEYS = re.compile(
    rb'gh[pousr]_\w{30,}|github_pat_\w{30,}|eyJ[\w-]{20,}\.eyJ[\w-]{20,}\.[\w-]+|'
    rb'-----BEGIN [A-Z ]*PRIVATE KEY-----[^-]*-----END [A-Z ]*PRIVATE KEY-----'
)
SHORT = 300  # as much of why as a list shows. All of it is in why.txt


def new_try(base: Path, test: str, on: str, why: str) -> Path:
    """Make the folder of a try that failed, with why it did, and return it."""
    base.mkdir(parents=True, exist_ok=True)
    for n in itertools.count(1):
        d = base / f'{test}.try.{n}'
        try:
            d.mkdir()
        except FileExistsError:
            continue
        (d / 'why.txt').write_text(why + '\n', encoding='utf-8')
        entry = {'test': test, 'on': on, 'try': n, 'why': why, 'ran_again': None}
        (d / ONE).write_text(json.dumps(entry, indent=1) + '\n', encoding='utf-8')
        return d
    raise AssertionError('there is always a next number')


def listed(base: Path) -> list[dict[str, Any]]:
    """Return every failed try in here, and the folder it's in."""
    out = []
    for f in base.rglob(ONE) if base.is_dir() else []:
        entry: dict[str, Any] = json.loads(f.read_text(encoding='utf-8'))
        out.append({**entry, 'folder': f.parent.name})
    return sorted(out, key=lambda x: (x['on'], x['test'], x['try']))


def ran_again(base: Path, test: str, ok: bool) -> None:
    """Write down in the earlier failed tries of a test how it went when it ran again."""
    for f in base.glob(f'*/{ONE}'):
        entry = json.loads(f.read_text(encoding='utf-8'))
        if entry['test'] == test and entry['ran_again'] is None:
            entry['ran_again'] = 'passed' if ok else 'failed'
            f.write_text(json.dumps(entry, indent=1) + '\n', encoding='utf-8')


def first_line(why: str) -> str:
    """Return the start of why, on one line, for a list."""
    one = ' '.join(why.split())
    return one if len(one) <= SHORT else f'{one[:SHORT]}...'


def after(entry: dict[str, Any]) -> str:
    """Say what came of running it again."""
    went = entry['ran_again']
    return f'ran again, and {went}' if went else 'did not run again'


def summary(base: Path, uploaded: str) -> str:
    """Return the part of a run's summary about these, or '' when nothing failed."""
    its = listed(base)
    if not its:
        return ''
    lines = [f'### Failed tries, kept in `{uploaded}`', '']
    for x in its:
        why = first_line(x['why']).replace('`', "'")
        lines.append(f'- **{x["test"]}** ({x["on"]}), {after(x)}: folder `{x["folder"]}`')
        lines.append(f'  `{why}`')
    return '\n'.join(lines) + '\n'


def sweep(base: Path) -> list[Path]:
    """Take out of every file anything shaped like a key. Return which files had one."""
    had: list[Path] = []
    if not base.is_dir():
        return had
    for f in base.rglob('*'):
        if f.is_file():
            b = f.read_bytes()
            clean, n = KEYS.subn(b'(a key was here)', b)
            if n:
                f.write_bytes(clean)
                had.append(f)
    return had


def main(a: list[str]) -> None:
    """Do what the command says."""
    if len(a) != 3 or a[0] != 'summary':
        sys.exit(__doc__)
    base = Path(a[1])
    for f in sweep(base):
        print(f'Something shaped like a key was taken out of {f.name}.', file=sys.stderr)
    print(summary(base, a[2]), end='')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

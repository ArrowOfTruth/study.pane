"""What the tools here share: this repo, and Git in it."""

import hashlib
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'course.tools'))
from where import AWAY, DEV, HOME, LIVE, PANE, PROGRAM, SYNC  # noqa: F401 - the other tools get them from here

REPO = 'ArrowOfTruth/study.pane'
TRIAL = (
    AWAY / 'pane.trial'
    # what working on the code leaves: the record of the tests, the app they ran on, and what the
    # pane shows meanwhile
)


def git(*a: str, env: dict[str, str] | None = None, check: bool = True) -> str:
    """Run Git, and return what it says."""
    p = subprocess.run(
        ['git', '-C', str(PANE), *a],
        capture_output=True,
        env={**os.environ, **(env or {})},
        check=False,
    )
    if check and p.returncode:
        sys.exit(f'git {" ".join(a[:2])}: {p.stderr.decode("utf-8", "replace").strip()}')
    return p.stdout.decode('utf-8', 'replace').strip()


def digest(f: Path) -> str:
    """Return a file's hash.

    Line endings don't count: git can change them.
    """
    b = Path(f).read_bytes()
    return hashlib.sha256(b if b'\0' in b else b.replace(b'\r\n', b'\n')).hexdigest()


def files() -> list[str]:
    """Every file that's in the repo, or would be after a commit."""
    names = git('-c', 'core.quotepath=off', 'ls-files', '-z', '-co', '--exclude-standard').split(
        '\0'
    )
    return sorted({n for n in names if n and (PANE / n).is_file()})

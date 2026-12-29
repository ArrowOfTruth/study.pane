"""What the tools here share: this repo, and Git in it."""

import hashlib
import os
import subprocess
import sys
from collections.abc import Callable, Iterator, Sequence
from pathlib import Path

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


def of_commit(
    where: Sequence[str], commit: str, wanted: Callable[[str], object]
) -> Iterator[tuple[str, bytes]]:
    """Give each wanted file of a commit, with its name: just as Git has it, no line end changed.

    where: how Git is told which repo is meant, such as -C and its folder.
    """

    def said(*a: str, asks: str = '') -> bytes:
        p = subprocess.run(
            ['git', *where, *a], input=asks.encode(), capture_output=True, check=False
        )
        if p.returncode:
            sys.exit(f'git {a[0]}: {p.stderr.decode("utf-8", "replace").strip()}')
        return p.stdout

    names: list[str] = []
    asks: list[str] = []
    for entry in said('ls-tree', '-r', '-z', '--full-tree', commit).decode().split('\0'):
        what, _, name = entry.partition('\t')
        if what.startswith('100') and wanted(name):  # a file, and no link or other repo
            names.append(name)
            asks.append(what.split()[2])
    its = said('cat-file', '--batch', asks='\n'.join(asks)) if asks else b''
    at = 0
    for name in names:
        head = its.index(b'\n', at) + 1
        end = head + int(its[at:head].split()[2])
        yield name, its[head:end]
        at = end + 1


def files() -> list[str]:
    """Every file that's in the repo, or would be after a commit."""
    names = git('-c', 'core.quotepath=off', 'ls-files', '-z', '-co', '--exclude-standard').split(
        '\0'
    )
    return sorted({n for n in names if n and (PANE / n).is_file()})

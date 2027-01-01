"""Put a file in its place whole: written beside it, on the disk, and only then moved over it.

So whatever happens meanwhile, a crash, a full disk, or a script that's stopped by force, the place
has the file from before or the new one, and never half of one or an empty one. The study pane and
its Android app do the same (apps/windows/whole.ts, Store.kt).

    whole(file, text)            this text, or these bytes, with its line ends as they are
    with beside(file) as part:   for a library that saves by itself: doc.save(part)

What fails raises, and leaves the file from before as it was. Whoever writes leaves a file alone
when nothing in it changed: each write is one more to sync.
"""

from __future__ import annotations

import contextlib
import itertools
import os
import time
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Generator

LONGEST = 250  # letters: Windows allows 259 to a path in most programs
TRIES, PAUSE = 5, 0.04  # seconds between two
COUNT = itertools.count(1)


def ready(to: Path) -> Path:
    """Return a place beside this one that nothing ever had, to write it first.

    The study pane on the computer never sends a name that ends in .tmp. The rest of its end says
    it's ours, so the study pane can take away what a crash left (apps/windows/whole.ts, OURS). A
    library that goes by a name's ending has to be told what kind of file it is.
    """
    to = Path(os.path.abspath(to))  # noqa: PTH100 - a link to it stays a link
    while True:
        end = f'.study.pane.{os.getpid()}.{next(COUNT)}.tmp'
        room = max(1, LONGEST - len(str(to.parent)) - 1 - len(end))
        part = to.parent / (to.name[:room] + end)
        if not part.exists():
            return part


def settle(file: Path) -> None:
    """Wait until the disk has all of it, and the name it has now."""
    with file.open('r+b') as f:
        os.fsync(f.fileno())


def move(part: Path, to: Path) -> None:
    """Move it there. A program can have the file there open for a moment, so it's tried again."""
    for n in range(1, TRIES + 1):
        try:
            part.replace(to)
        except PermissionError:
            if n == TRIES:
                raise
            time.sleep(PAUSE)
        else:
            return


@contextlib.contextmanager
def beside(to: Path | str) -> Generator[Path]:
    """Give a place beside this one to save to. What's in it goes to its place once that's over."""
    to = Path(to)
    to.parent.mkdir(parents=True, exist_ok=True)
    part = ready(to)
    try:
        yield part
        settle(part)
        move(part, to)
        with contextlib.suppress(PermissionError, FileNotFoundError):  # a program has it just now
            settle(to)  # its new name: up to then, a crash leaves the one from before
    finally:
        with contextlib.suppress(OSError):  # it's only there if something went wrong
            part.unlink(missing_ok=True)


def whole(to: Path | str, data: str | bytes) -> None:
    """Put this in a file, over the one that's there. Text is UTF-8, and its line ends stay."""
    with beside(to) as part:
        part.write_bytes(data.encode('utf-8') if isinstance(data, str) else data)

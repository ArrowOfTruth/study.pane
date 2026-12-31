"""What the tests of the Python tools share: a made-up internet, made-up programs, and folders.

Nothing here reaches GitHub, a site, or a real file of the repo.
"""

import io
import os
import subprocess
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import warnings
from collections.abc import Callable, Mapping
from concurrent.futures import ThreadPoolExecutor
from email.message import Message
from pathlib import Path
from typing import Any, override
from unittest import mock

import downloads

PANE = Path(__file__).resolve().parents[3]


def made_up(
    words: list[Any],
    _: float,
    *,
    together: bool = False,
    cwd: Path | None = None,
    env: Mapping[str, str] | None = None,
) -> subprocess.CompletedProcess[Any]:
    """Do as downloads.once does, by subprocess.run: that's what a test has its own of."""
    both = subprocess.STDOUT if together else subprocess.PIPE
    said = subprocess.run(
        [str(x) for x in words], stdout=subprocess.PIPE, stderr=both, check=False, cwd=cwd, env=env
    )
    said.stderr = b'' if together else said.stderr
    return said


class Case(unittest.TestCase):
    """A test with a folder of its own, and what it prints kept for itself."""

    folder: Path
    printed: io.StringIO

    @override
    def setUp(self) -> None:
        # urllib's own errors say this when nobody closes them
        warnings.filterwarnings('ignore', category=ResourceWarning, module='tempfile')
        self.folder = Path(
            self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True))
        )
        self.printed = io.StringIO()
        self.enterContext(mock.patch('sys.stdout', self.printed))
        self.instead(downloads, once=made_up, sleep=lambda _: None)
        self.enterContext(mock.patch.dict(os.environ))
        os.environ.pop('GITHUB_STEP_SUMMARY', None)  # a run's own has nothing made up in it

    def put(self, name: str, text: str | bytes = '') -> Path:
        """Write a file in this test's folder, and return where it is."""
        file = self.folder / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(text if isinstance(text, bytes) else text.encode())
        return file

    def instead(self, where: object, **its: object) -> None:
        """Put these in place of what a module has, until the test is over."""
        for name, one in its.items():
            self.enterContext(mock.patch.object(where, name, one))

    def stops(self, says: str, what: Callable[..., object], *a: object) -> None:
        """Check that this ends the program, and that it says why."""
        with self.assertRaises(SystemExit) as why:
            what(*a)
        self.assertIn(says, str(why.exception.code))


def at_once(what: Callable[[], object]) -> None:
    """Have two do this at the very same time, and fail if one of them does."""
    both = threading.Barrier(2)

    def go() -> None:
        both.wait()
        what()

    with ThreadPoolExecutor(2) as pool:
        for one in [pool.submit(go) for _ in range(2)]:
            one.result()


class Commits(Case):
    """A real repo of its own in this test's folder, for what goes by commits and tags."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.at = self.folder / 'pane'
        self.at.mkdir()
        self.git('init', '-q', '-b', 'main')

    def git(self, *a: str, env: dict[str, str] | None = None, check: bool = True) -> str:
        """Run Git there, with nothing of this computer's own settings."""
        own = {
            **os.environ,
            'GIT_CONFIG_GLOBAL': os.devnull,
            'GIT_CONFIG_NOSYSTEM': '1',
            **{f'GIT_{x}_NAME': 'A' for x in ('AUTHOR', 'COMMITTER')},
            **{f'GIT_{x}_EMAIL': 'a@b' for x in ('AUTHOR', 'COMMITTER')},
            **(env or {}),
        }
        for name in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'):  # a hook has these
            own.pop(name, None)
        p = subprocess.run(
            ['git', '-C', str(self.at), *a], env=own, capture_output=True, check=False
        )
        if check and p.returncode:
            raise SystemExit(p.stderr.decode())
        return p.stdout.decode().strip()

    def commit(self, message: str, tag: str = '', **its: str) -> str:
        """Commit these files, by their names with _ for /, and return the commit's name."""
        for name, text in its.items():
            self.write(name.replace('__', '/'), text)
        self.git('add', '-A')
        self.git('commit', '-q', '--allow-empty', '-m', message)
        if tag:
            self.git('tag', tag)
        return self.git('rev-parse', 'HEAD')

    def write(self, name: str, text: str) -> None:
        """Write a file in the repo, by its path there."""
        file = self.at / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding='utf-8', newline='\n')


class Site:
    """The internet, made up: what's at each address, and which ones were asked for."""

    def __init__(self, has: Mapping[str, str | bytes | OSError]) -> None:
        """Set what's there. An error is what asking for it gives."""
        self.has = dict(has)
        self.asked: list[urllib.request.Request] = []

    def urlopen(self, what: str | urllib.request.Request, **_: object) -> io.BytesIO:
        """Give what's there, the way urllib does."""
        said = what if isinstance(what, urllib.request.Request) else urllib.request.Request(what)  # noqa: S310 - nothing is opened
        self.asked.append(said)
        its = self.has.get(said.full_url)
        if its is None:
            raise urllib.error.HTTPError(said.full_url, 404, 'nothing here', Message(), None)
        if isinstance(its, OSError):
            raise its
        return io.BytesIO(its.encode() if isinstance(its, str) else its)


class Programs:
    """Every program that a tool starts, made up: what each says, and what was started."""

    def __init__(self, does: Callable[[list[str]], str | bytes | int | None]) -> None:
        """Set what they do: give what it says, or a number for one that fails."""
        self.does = does
        self.ran: list[list[str]] = []

    def run(self, a: list[Any], **how: object) -> subprocess.CompletedProcess[Any]:
        """Do as subprocess.run does."""
        words = [str(x) for x in a]
        self.ran.append(words)
        its = self.does(words)
        code = its if isinstance(its, int) else 0
        said: str | bytes = its if isinstance(its, (str, bytes)) else ''
        if code:
            said = 'it failed'
        if how.get('text') or how.get('encoding'):
            said = said if isinstance(said, str) else said.decode()
        elif isinstance(said, str):
            said = said.encode()
        if code and how.get('check'):
            raise subprocess.CalledProcessError(code, words)
        return subprocess.CompletedProcess(words, code, said, said)

    def with_(self, *words: str) -> list[list[str]]:
        """Return the ones that were started with these words among theirs."""
        return [x for x in self.ran if all(any(w in part for part in x) for w in words)]

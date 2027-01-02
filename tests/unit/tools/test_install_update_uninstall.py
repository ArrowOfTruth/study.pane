"""Tests of tests/smoke/android/install_update_uninstall.py, without a virtual tablet."""

import hashlib
import io
import sys
import tarfile
from pathlib import Path
from typing import override
from unittest import mock

from standins import PANE, Case, Programs

sys.path.insert(0, str(PANE / 'tests/smoke/android'))
import install_update_uninstall as smoke
from device import Frozen, StoodStill

LOCK = b'{"lockfileVersion": 3}'


class Released(Case):
    """The released code, made up, and a pane beside it. Nothing is built."""

    had: list[str]  # what was in node_modules when the build began

    @override
    def setUp(self) -> None:
        super().setUp()
        self.had = []
        self.put('pane/package-lock.json', LOCK)
        self.instead(smoke, PANE=self.folder / 'pane', HERE=self.folder / 'kept')
        self.instead(smoke, git=lambda *_, **__: 'v2026.12.30.0835', build=self.build)

    def build(self, *_: str, code: Path, to: Path) -> Path:
        """Write down what the build finds there."""
        self.had = sorted(f.name for f in (code / 'node_modules').glob('*'))
        to.mkdir()
        made = to / 'unsigned.apk'
        made.write_bytes(b'an app')
        return made

    def go(self, lock: bytes = LOCK) -> None:
        """Build the released version, whose package-lock.json says this."""
        packed = io.BytesIO()
        with tarfile.open(fileobj=packed, mode='w') as its:
            about = tarfile.TarInfo('package-lock.json')
            about.size = len(lock)
            its.addfile(about, io.BytesIO(lock))
        self.instead(smoke.subprocess, run=Programs(lambda _: packed.getvalue()).run)
        self.assertEqual(smoke.released().read_bytes(), b'an app')

    def installed(self) -> None:
        """Put all that npm installs here, with the mark that says it's done."""
        self.put('pane/node_modules/esbuild')
        self.put('pane/node_modules/.made.from', hashlib.sha256(LOCK).hexdigest())

    def test_nothing_is_installed_here(self) -> None:
        """The build gets it by itself, as on a computer of GitHub's, which starts empty."""
        self.go()
        self.assertEqual(self.had, [])

    def test_only_a_part_is_here(self) -> None:
        """What npm hasn't finished isn't used."""
        self.put('pane/node_modules/esbuild')
        self.go()
        self.assertEqual(self.had, [])

    def test_all_of_it_is_here(self) -> None:
        """Then it isn't got again."""
        self.installed()
        self.go()
        self.assertEqual(self.had, ['.made.from', 'esbuild'])

    def test_it_was_built_with_something_else(self) -> None:
        """Then what's here isn't used."""
        self.installed()
        self.go(b'{"lockfileVersion": 2}')
        self.assertEqual(self.had, [])


class Stopped(Case):
    """A made-up virtual tablet that goes wrong before the first test."""

    def end(self, wrong: Frozen) -> int:
        """Return how it ends when this happens to its virtual tablet."""
        gone = mock.Mock(side_effect=wrong)
        self.instead(
            smoke.virtual, take_port=lambda: 5580, boot=mock.Mock(), started=gone, end=mock.Mock()
        )
        self.instead(smoke.build_app, sign=mock.Mock())
        self.instead(smoke, released=mock.Mock(), build=mock.Mock())
        self.instead(smoke.tablet, out=smoke.tablet.out)
        self.instead(smoke.tempfile, tempdir=str(self.folder))
        self.instead(sys, argv=['install_update_uninstall.py'])
        with self.assertRaises(SystemExit) as ended:
            smoke.main()
        return int(ended.exception.code or 0)

    def test_it_says_what_the_virtual_tablet_did(self) -> None:
        """One that stopped drawing didn't freeze."""
        self.assertEqual(self.end(Frozen('no answer')), smoke.virtual.FROZE)
        self.assertIn('STOPPED: the virtual tablet froze. no answer.', self.printed.getvalue())
        self.end(StoodStill('it waits'))
        said = 'STOPPED: the virtual tablet stopped drawing. it waits.'
        self.assertIn(said, self.printed.getvalue())

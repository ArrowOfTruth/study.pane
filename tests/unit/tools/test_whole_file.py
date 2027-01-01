"""Tests of course.data/whole_file.py: a script never leaves half a file, whatever stops it."""

import errno
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import override
from unittest import TestCase, main, mock

import whole_file

HOME = Path(whole_file.__file__).parent
WRITER = """
import sys
sys.path.insert(0, sys.argv[1])
from whole_file import whole
n = 0
while True:
    n += 1
    whole(sys.argv[2], str(n % 10) * 3_000_000)
    if n == 2:
        print('going', flush=True)
"""


class Whole(TestCase):
    """One file, in a folder of its own."""

    @override
    def setUp(self) -> None:
        """Make that folder, with a file in it."""
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.folder = Path(t.name)
        self.file = self.folder / 'a.json'
        self.file.write_text('before', encoding='utf-8')

    def names(self) -> list[str]:
        """Return what's in the folder."""
        return sorted(p.name for p in self.folder.iterdir())

    def test_it_is_on_the_disk_before_it_is_moved(self) -> None:
        """Also in a folder that isn't there yet, with its line ends as they are."""
        did = []
        fsync, replace = os.fsync, Path.replace

        def waits(f: int) -> None:
            did.append('waited')
            fsync(f)

        def moves(part: Path, to: Path) -> Path:
            did.append('moved')
            self.assertRegex(part.name, r'^b\.md\.study\.pane\.\d+\.\d+\.tmp$')
            return replace(part, to)

        to = self.folder / 'new/b.md'
        with mock.patch('os.fsync', waits), mock.patch.object(Path, 'replace', moves):
            whole_file.whole(str(to), 'ä\r\nb\n')
        self.assertEqual(did, ['waited', 'moved', 'waited'])
        self.assertEqual(to.read_bytes(), 'ä\r\nb\n'.encode())
        whole_file.whole(to, b'\x00\xff')
        self.assertEqual(to.read_bytes(), b'\x00\xff')
        self.assertEqual([p.name for p in to.parent.iterdir()], ['b.md'])

    def test_what_fails_leaves_the_one_from_before(self) -> None:
        """A full disk, a disk that breaks, and a library that stops halfway."""
        for name in ('os.fsync', 'pathlib.Path.write_bytes', 'pathlib.Path.replace'):
            full = OSError(errno.ENOSPC, 'full')
            with mock.patch(name, side_effect=full), self.assertRaises(OSError):
                whole_file.whole(self.file, 'newer')
            self.assertEqual((self.file.read_text(), self.names()), ('before', ['a.json']), name)
        with self.assertRaises(ValueError), whole_file.beside(self.file) as part:
            part.write_text('half')
            raise ValueError
        self.assertEqual((self.file.read_text(), self.names()), ('before', ['a.json']))

    def test_one_that_is_open_is_tried_again(self) -> None:
        """For a moment. After that it's said, and what's there stays."""
        replace = Path.replace
        left = [2]

        def held(part: Path, to: Path) -> Path:
            left[0] -= 1
            if left[0] >= 0:
                raise PermissionError(errno.EACCES, 'open')
            return replace(part, to)

        with mock.patch.object(Path, 'replace', held):
            whole_file.whole(self.file, 'newer')
            self.assertEqual(self.file.read_text(), 'newer')
            left[0] = 100
            with self.assertRaises(PermissionError):
                whole_file.whole(self.file, 'newest')
        self.assertEqual((self.file.read_text(), self.names()), ('newer', ['a.json']))

    def test_a_script_that_is_stopped_leaves_a_whole_one(self) -> None:
        """At any moment, as Task Manager does it. What it left beside has our name."""
        for n in range(6):
            p = subprocess.Popen(
                [sys.executable, '-c', WRITER, str(HOME), str(self.file)], stdout=subprocess.PIPE
            )
            with p:
                assert p.stdout
                self.assertEqual(p.stdout.readline().strip(), b'going')
                time.sleep(0.007 * n)  # another moment each time
                p.kill()
            text = self.file.read_text()
            self.assertEqual(text, text[:1] * 3_000_000)
        rest = [n for n in self.names() if n != 'a.json']
        self.assertTrue(all(n.startswith('a.json.study.pane.') for n in rest), rest)

    def test_its_name_is_new_and_never_too_long(self) -> None:
        """Also when one with the same number is still there."""
        to = self.folder / ('long.name.' * 18 + 'pdf')
        first = whole_file.ready(to)
        self.assertLessEqual(len(str(first)), whole_file.LONGEST)
        head, _, n = first.name.removesuffix('.tmp').rpartition('.')
        taken = first.with_name(f'{head}.{int(n) + 1}.tmp')
        taken.write_text('')
        self.assertNotIn(whole_file.ready(to), {first, taken})


if __name__ == '__main__':
    main()

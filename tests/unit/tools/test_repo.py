"""Tests of tools/common/repo.py and where.py beside it: this repo, Git in it, and what's where."""

import io
import subprocess
import sys
from unittest import mock

import repo
import where
from standins import Case, Programs


class Repo(Case):
    """Git, and the repo's files."""

    def test_git_says_why_it_failed(self) -> None:
        """Git says why it failed."""
        self.instead(repo.subprocess, run=Programs(lambda _: 1).run)
        self.stops('git push x: it failed', repo.git, 'push', 'x', 'y')
        self.assertEqual(repo.git('push', check=False), 'it failed')

    def test_what_only_gets_something_is_tried_again(self) -> None:
        """A fetch that's held up is. A push isn't: it could have arrived."""
        said = {'fetch': [b'fatal: early EOF', b''], 'push': [b'fatal: early EOF', b'']}

        def run(words: list[str], **_: object) -> subprocess.CompletedProcess[bytes]:
            its = said[words[3]].pop(0)
            return subprocess.CompletedProcess(words, int(bool(its)), b'', its)

        self.instead(repo.subprocess, run=run)
        self.assertEqual(repo.git('fetch', 'origin'), '')
        self.stops('git push origin: fatal: early EOF', repo.git, 'push', 'origin')

    def test_line_endings_do_not_count(self) -> None:
        """Line endings do not count."""
        text = [self.put(str(n), b) for n, b in enumerate((b'a\r\nb', b'a\nb'))]
        self.assertEqual(*(repo.digest(f) for f in text))
        other = [self.put(str(n), b) for n, b in enumerate((b'a\0\r\nb', b'a\0\nb'))]
        self.assertNotEqual(*(repo.digest(f) for f in other))

    def test_only_files_that_are_there(self) -> None:
        """Only files that are there."""
        self.put('here.txt')
        self.instead(repo, PANE=self.folder, git=lambda *_, **__: 'here.txt\0gone.txt\0')
        self.assertEqual(repo.files(), ['here.txt'])


class Where(Case):
    """What every script asks first."""

    def test_what_has_to_be_there(self) -> None:
        """What has to be there."""
        self.assertEqual(where.sure(0), 0)
        with self.assertRaises(LookupError):
            where.sure(None)

    def test_courses_new_and_old(self) -> None:
        """Courses new and old."""
        new = self.put('kite.101/agent/course/course.json')
        old = self.put('tide.102/.claude/course.json')
        self.put('other/readme.md')
        self.assertEqual([d.name for d in where.courses(self.folder)], ['kite.101', 'tide.102'])
        self.assertEqual(where.its(self.folder / 'kite.101', 'course.json'), new)
        self.assertEqual(where.its(self.folder / 'tide.102', 'course.json'), old)
        self.assertIsNone(where.its(self.folder / 'other', 'course.json'))

    def test_what_is_printed_comes_out_as_utf8(self) -> None:
        """What is printed comes out as UTF-8."""
        out = io.TextIOWrapper(io.BytesIO(), encoding='cp1252')
        with mock.patch.object(sys, 'stdout', out):
            where.utf8()
        self.assertEqual(out.encoding, 'utf-8')
        where.utf8()  # and nothing happens to what isn't a window's

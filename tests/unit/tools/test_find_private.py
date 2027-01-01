"""Tests of tools/release/find_private.py: nothing private goes where everyone can read it."""

import json
from collections.abc import Callable
from typing import override

import find_private
from standins import Case, Programs

BLOBS = {'h1': b'by Dr. Lark\n', 'h2': b'\0\0 by Dr. Lark \0', 'h3': b'fine'}


class Words(Case):
    """Which words are private."""

    def test_the_list_and_every_courses_own_names(self) -> None:
        """The list and every courses' own names."""
        course = {
            'code': 'kite.101',
            'name': 'KITE 101',
            'professor': 'Lark',
            'lecture_book': {'id': 'hale.2e', 'short': 'Hale'},
            'lab_book': None,
            'other_books': {'_about': 'x', 'reed.1e': {}},
            'extracurricular_sources': {
                '_about': 'x',
                'moss.vids': {'name': 'Professor Moss (Kites)'},
                'plain': {},
            },
        }
        self.put('courses/kite.101/agent/course/course.json', json.dumps(course))
        self.put('courses/tide.102/agent/course/course.json', '{"code": "tide.102"}')
        words = self.put('private.txt', '# what this is\nA Name  # why\n\nab\n')
        self.instead(find_private, WORDS=words, HOME=self.folder / 'courses')
        self.assertEqual(
            find_private.words(),
            [
                *('A Name', 'Hale', 'hale.2e', 'KITE 101', 'kite.101', 'Kites', 'Lark', 'Moss'),
                *('moss.vids', 'reed.1e', 'tide.102'),
            ],
        )

    def test_without_the_list_nothing_is_pushed(self) -> None:
        """Without the list nothing is pushed."""
        self.instead(find_private, WORDS=self.folder / 'none.txt')
        self.stops('nothing can be pushed', find_private.words)

    def test_no_words_find_nothing(self) -> None:
        """No words find nothing."""
        self.assertIsNone(find_private.finder([]).search('anything'))


class Looking(Case):
    """What's in the files, and in the commits that GitHub doesn't have yet."""

    said: dict[str, str]

    @override
    def setUp(self) -> None:
        super().setUp()
        self.said = {'rev-list': '', 'show': '', 'ls-tree': ''}

        def git(*a: str) -> str:
            if a[0] == 'hash-object':
                return f'hash of {a[1]}'
            return self.said[next(x for x in a if x in self.said)]

        self.instead(find_private, PANE=self.folder, words=lambda: ['Dr. Lark'], git=git)
        self.instead(find_private.repo, files=lambda: ['a.txt'])
        self.instead(find_private.subprocess, run=Programs(lambda a: BLOBS[a[-1]]).run)
        self.put('a.txt', 'fine')

    def test_nothing_private(self) -> None:
        """Nothing private."""
        find_private.main([])
        self.assertEqual(self.printed.getvalue(), 'Nothing private.\n')

    def test_a_word_in_a_file_and_in_its_name(self) -> None:
        """A word in a file and in its name."""
        self.put('dr.lark.txt', 'x\nby dr lark\n')
        self.instead(find_private.repo, files=lambda: ['dr.lark.txt'])
        self.assertEqual(
            find_private.look(),
            [
                'dr.lark.txt: its name has a private word: dr.lark',
                'dr.lark.txt:2: a private word: dr lark',
            ],
        )

    def test_a_kind_of_file_that_does_not_belong_here(self) -> None:
        """A kind of file that does not belong here."""
        self.put('my.key', 'x')
        self.instead(find_private.repo, files=lambda: ['my.key'])
        self.assertEqual(find_private.look(), ["my.key: that kind of file doesn't belong here"])

    def test_what_only_a_commit_still_has(self) -> None:
        """What only a commit still has."""
        self.said = {
            'rev-list': 'c1',
            'show': 'Dr. Lark <x>\nme <x>\nfix: what Dr Lark said',
            'ls-tree': '100644 blob h1\told.txt\n100644 blob h2\tpicture\n'
            '100644 blob h3\tb.txt\n100644 blob h1\tagain.txt',
        }
        self.assertEqual(
            find_private.look(),
            [
                'c1, its author: a private word: Dr. Lark',
                'c1, its message: a private word: Dr Lark',
                'old.txt (c1):1: a private word: Dr. Lark',
                'picture (c1):2: a private word: Dr. Lark',
            ],
        )

    def test_it_stops_a_push(self) -> None:
        """It stops a push."""

        def many(n: int) -> Callable[..., list[str]]:
            return lambda **_: [f'fault {i}' for i in range(n)]

        self.instead(find_private, look=many(2))
        self.stops('NOT PUSHED', find_private.stop)
        self.instead(find_private, look=many(70))
        self.stops('and 10 more', find_private.stop)

    def test_on_github_only_the_shapes(self) -> None:
        """GitHub has no list of words, and its copy has every commit: only main's are left out."""
        asked: list[tuple[str, ...]] = []

        def git(*a: str) -> str:
            asked.append(a)
            return ''

        at = '@'
        self.instead(find_private, git=git, words=lambda: self.fail('it has no list'))
        find_private.main(['shapes'])
        self.assertIn(('rev-list', 'HEAD', '--not', 'origin/main'), asked)
        self.assertIn('Nothing private', self.printed.getvalue())
        self.put('a.txt', f'me{at}example.com by Dr. Lark')
        self.stops('PUSHED ALREADY', find_private.main, ['shapes'])
        self.assertEqual(
            find_private.look(shapes=True), [f'a.txt:1: an email address: me{at}example.com']
        )

    def test_commands(self) -> None:
        """Commands."""
        (self.folder / '.git/hooks').mkdir(parents=True)
        find_private.main(['hook'])
        self.assertIn(
            'tools/release/find_private.py', (self.folder / '.git/hooks/pre-push').read_text()
        )
        self.stops('python tools/release/find_private.py', find_private.main, ['what'])

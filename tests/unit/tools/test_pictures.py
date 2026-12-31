"""Tests of tools/release/pictures.py: the pictures that the readme shows."""

import os
from typing import override

import pictures
from PIL import Image
from standins import Case

WANT = sorted(pictures.name(what, kind) for what in pictures.SHOW for kind in pictures.KINDS)


class Pictures(Case):
    """Keeping what the tests took, and sending it."""

    did: list[tuple[str, ...]]

    @override
    def setUp(self) -> None:
        super().setUp()
        self.did = []

        def git(*a: str, env: dict[str, str] | None = None) -> str:
            self.assertTrue(env is None or 'bot' in env['GIT_AUTHOR_NAME'])
            self.did.append(a)
            return f'its {a[0]}'

        self.instead(pictures, git=git)

    def test_the_later_one_counts_and_is_made_smaller(self) -> None:
        """The later one counts and is made smaller."""
        what, its = next(iter(pictures.SHOW.items()))
        kind = pictures.KINDS[0]
        file = f'{pictures.AT[kind].format(its)}.png'
        for n, (folder, color) in enumerate((('one', 'red'), ('two', 'blue'))):
            at = self.put(f'took/{folder}/{file}')
            Image.new('RGB', (3000, 1500), color).save(at)
            os.utime(at, (n, n))
        pictures.main(['keep', str(self.folder / 'took'), str(self.folder / 'kept')])
        kept = list((self.folder / 'kept').iterdir())
        self.assertEqual([f.name for f in kept], [pictures.name(what, kind)])
        with Image.open(kept[0]) as its_picture:
            self.assertEqual(its_picture.size, (1440, 720))
            pixel = its_picture.convert('RGB').getpixel((9, 9))
        assert isinstance(pixel, tuple)
        self.assertGreater(pixel[2], 200, 'the blue one')

    def test_they_are_sent_only_when_all_are_there(self) -> None:
        """They are sent only when all are there."""
        self.stops('No test took these', pictures.main, ['send', str(self.folder)])
        self.assertEqual(self.did, [])
        for name in WANT:
            self.put(name)
        pictures.main(['send', str(self.folder)])
        self.assertEqual(self.did[-1][0], 'push')
        self.assertIn(pictures.BRANCH, self.did[-1][-1])
        self.assertEqual(sum(a[0] == 'update-index' for a in self.did), len(WANT))

    def test_whether_all_are_there(self) -> None:
        """A release looks before it's too late, and sends nothing by that."""
        self.stops('No test took these', pictures.main, ['all', str(self.folder)])
        for name in WANT:
            self.put(name)
        pictures.main(['all', str(self.folder)])
        self.assertIn(f'{len(WANT)} pictures, all there', self.printed.getvalue())
        self.assertEqual(self.did, [])

    def test_they_have_the_releases_branch(self) -> None:
        """The readme shows the released version's, and never another branch's."""
        self.assertEqual(pictures.BRANCH, 'release-readme-pictures')
        readme = (pictures.PANE / 'readme.md').read_text(encoding='utf-8')
        self.assertIn(f'/{pictures.BRANCH}/', readme)
        self.assertNotIn('main-readme-pictures', readme)

    def test_commands(self) -> None:
        """Commands."""
        what = next(iter(pictures.SHOW))
        file = self.put('readme.md', f'<!-- pictures: {what} -->\nold\n<!-- end -->')
        self.instead(pictures, PANE=self.folder)
        pictures.main(['readme'])
        self.assertIn(pictures.row(what), file.read_text())
        self.stops('python tools/release/pictures.py', pictures.main, [])

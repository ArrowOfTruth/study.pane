"""Tests of tools/release/screens.py: every screen that changed since the last release."""

import json
import shutil
import subprocess
import zipfile
from pathlib import Path
from typing import override

import screens
from PIL import Image
from standins import Case

SCREENS = ('windows/look/main', 'windows/look/menu', 'tablet/home/home.main')
LINE = '- `built.{}.png`: `tests/{}` took it{}\n'


class Screens(Case):
    """Two versions' pictures, and the page of what differs."""

    @override
    def setUp(self) -> None:
        super().setUp()
        for version in ('before', 'now'):
            for n in SCREENS:
                self.take(version, n)

    def take(self, version: str, name: str, color: str = '#e3dfd4', size: int = 200) -> None:
        """Have a test take this picture: a screen with a button on it."""
        i = Image.new('RGB', (size, 100), '#ffffff')
        i.paste(color, (20, 40, 80, 60))
        at = self.folder / 'took' / version / f'{name}.png'
        at.parent.mkdir(parents=True, exist_ok=True)
        i.save(at)

    def changed(self, drawings: Path | None = None) -> list[tuple[str, str]]:
        """Keep the pictures of both as GitHub does, make the page, and return what's on it."""
        for version in ('before', 'now'):
            shutil.rmtree(self.folder / version, ignore_errors=True)
            screens.keep(self.folder / 'took' / version, self.folder / version)
        shutil.rmtree(self.folder / 'page', ignore_errors=True)
        before, now = (screens.pictures(self.folder / v) for v in ('before', 'now'))
        its = screens.page(
            self.folder / 'page', before, now, 'v2027.01.01.0900', screens.drawn(drawings)
        )
        return [(c.name, c.what) for c in its]

    def page(self) -> str:
        """Return what the page says."""
        return (self.folder / 'page' / screens.PAGE).read_text(encoding='utf-8')

    def test_one_color_in_one_screen(self) -> None:
        """One color changed in one screen: exactly that screen, before and after."""
        self.take('now', 'windows/look/menu', '#d3dfd4')
        self.assertEqual(self.changed(), [('windows/look/menu', 'changed')])
        its = self.page()
        self.assertEqual(its.count('<h3>'), 1)
        self.assertIn('before/windows/look/menu.webp', its)
        self.assertIn('after/windows/look/menu.webp', its)
        # and where: the button, from 20 of 200 across and 40 of 100 down
        self.assertIn('left:10.00%;top:40.00%;width:30.00%;height:20.00%', its)

    def test_nothing_changed(self) -> None:
        """No change gives an empty page, twice in a row."""
        for _ in range(2):
            self.assertEqual(self.changed(), [])
            self.assertIn('No screen changed', self.page())
            self.assertNotIn('<img', self.page())

    def test_what_drawing_twice_does_is_no_change(self) -> None:
        """A color a little off is the same screen, and one level more isn't."""
        for more, want in ((screens.LEVEL, 0), (screens.LEVEL + 1, 1)):
            self.take('now', SCREENS[0], f'#e3df{0xD4 + more:02x}')
            self.assertEqual(len(self.changed()), want, more)

    def test_a_round_edge_may_differ_in_more_dots(self) -> None:
        """As long as all of them are only a little off, and there aren't too many."""
        for color, dots, want in (
            (screens.EDGE, screens.EDGES, 0),
            (screens.EDGE + 1, screens.EDGES, 1),
            (screens.EDGE, screens.EDGES + 1, 1),
        ):
            self.take('now', SCREENS[0], '#808080')
            shutil.copyfile(
                self.folder / f'took/now/{SCREENS[0]}.png',
                self.folder / f'took/before/{SCREENS[0]}.png',
            )
            f = self.folder / 'took/now' / f'{SCREENS[0]}.png'
            with Image.open(f) as i:
                i.load()
            for n in range(dots):  # all in the button, 60 in a row
                i.putpixel((20 + n % 60, 40 + n // 60), (0x80 + color,) * 3)
            i.save(f)
            self.assertEqual(len(self.changed()), want, (color, dots))

    def test_a_few_dots_are_no_change(self) -> None:
        """A few dots that are far off are the same screen, and one more isn't."""
        for dots, want in ((screens.DOTS, 0), (screens.DOTS + 1, 1)):
            self.take('now', SCREENS[0])
            f = self.folder / 'took/now' / f'{SCREENS[0]}.png'
            with Image.open(f) as i:
                i.load()
            i.paste('#000000', (100, 10, 100 + dots, 11))
            i.save(f)
            self.assertEqual(len(self.changed()), want, dots)

    def test_only_a_strip_is_in_a_group_of_its_own(self) -> None:
        """One that's low, wide, and on a tablet: it's shown after all others, with why."""
        low, wide = screens.STRIP, screens.WIDE
        for name, size, want in (
            (SCREENS[2], (wide, low), screens.ONLY),
            (SCREENS[2], (wide, low + 1), 'changed'),
            (SCREENS[2], (wide - 1, low), 'changed'),
            (SCREENS[0], (wide, low), 'changed'),  # a window is drawn on another computer
        ):
            self.take('before', name, size=400)
            self.take('now', name, size=400)
            f = self.folder / f'took/now/{name}.png'
            with Image.open(f) as i:
                i.load()
            i.paste('#000000', (50, 60, 50 + size[0], 60 + size[1]))
            i.save(f)
            self.assertEqual(self.changed(), [(name, want)], size)
            self.assertEqual(screens.STRIPS in self.page(), want == screens.ONLY)
            self.assertIn(f'after/{name}.webp', self.page())
            self.take('now', name, size=400)

    def test_new_and_gone(self) -> None:
        """A new screen shows as new, and one that's no more as gone."""
        self.take('now', 'windows/look/new.one')
        (self.folder / 'took/now' / f'{SCREENS[2]}.png').unlink()
        self.assertEqual(self.changed(), [(SCREENS[2], 'gone'), ('windows/look/new.one', 'new')])
        self.assertNotIn('before/windows/look/new.one', self.page())
        self.assertNotIn('after/tablet', self.page())

    def test_another_size(self) -> None:
        """A picture of another size is another screen."""
        self.take('now', SCREENS[0], size=210)
        self.assertEqual(self.changed(), [(SCREENS[0], 'changed')])

    def test_the_drawing(self) -> None:
        """A screen that has a drawing shows it, by the readme beside it."""
        at = self.folder / 'designs'
        self.put(
            'designs/one/readme.md',
            LINE.format('main.computer', 'functional/windows/look.ts', '')
            + LINE.format('start.tablet', 'functional/android/start.py', ', as `home.main.png`')
            + LINE.format('none.computer', 'functional/windows/look.ts', ', as `menu.png`'),
        )
        for n in ('main.computer', 'start.tablet'):
            self.put(f'designs/one/mockup.{n}.png')
        for n in SCREENS:
            self.take('now', n, '#000000')
        self.assertEqual(len(self.changed(at)), 3)
        its = self.page()
        self.assertIn('drawing/windows/look/main.png', its)
        self.assertIn('drawing/tablet/home/home.main.png', its)
        self.assertNotIn('drawing/windows/look/menu', its)

    def github(self, *, kept: bool) -> None:
        """Stand in for GitHub: a run with its jobs' pictures, and the last release."""
        self.changed()
        screens.pack(self.folder / 'before', self.folder / screens.PACKED)

        def run(words: list[str]) -> subprocess.CompletedProcess[bytes]:
            to = Path(words[-1])
            to.mkdir(parents=True, exist_ok=True)
            if words[1] == 'run':
                for where in screens.WHERE:
                    shutil.copytree(self.folder / 'now' / where, to / f'screens.{where}' / where)
            else:
                shutil.copyfile(self.folder / screens.PACKED, to / screens.PACKED)
            return subprocess.CompletedProcess(words, 0, b'', b'')

        self.instead(screens.downloads, run=run)
        assets = [{'name': 'version.json'}, *([{'name': screens.PACKED}] if kept else [])]
        self.instead(
            screens.repo,
            api=lambda _: json.loads(json.dumps({'tag_name': 'v1', 'assets': assets})),
        )

    def test_the_page_from_github(self) -> None:
        """The run's pictures beside the last release's, from where GitHub has them."""
        self.take('now', SCREENS[1], '#123456')
        self.github(kept=True)
        screens.main(['page', '7', str(self.folder / 'out')])
        self.assertIn(f'changed: {SCREENS[1]}\n1 screens', self.printed.getvalue())
        self.stops("isn't empty", screens.main, ['page', '7', str(self.folder / 'out')])

    def test_the_last_release_has_none(self) -> None:
        """The first time there's nothing to compare with: the page says so, and nothing stops."""
        self.github(kept=False)
        screens.main(['page', '7', str(self.folder / 'out')])
        its = (self.folder / 'out' / screens.PAGE).read_text(encoding='utf-8')
        self.assertIn('v1, kept no pictures', its)
        self.assertNotIn('No screen changed', its)

    def test_all_in_one_file(self) -> None:
        """A release's file has every picture, and isn't made without one kind of device."""
        self.changed()
        to = self.folder / screens.PACKED
        screens.main(['pack', str(self.folder / 'now'), str(to)])
        with zipfile.ZipFile(to) as z:
            self.assertEqual(sorted(z.namelist()), sorted(f'{n}.webp' for n in SCREENS))
        shutil.rmtree(self.folder / 'now/tablet')
        self.stops('tablet', screens.main, ['pack', str(self.folder / 'now'), str(to)])

"""Tests of tests/helpers/failures.py and evidence.py: what a failed try leaves behind."""

import json
import os
import subprocess
from pathlib import Path
from typing import override
from unittest import mock

import device
import evidence
import failures
from PIL import Image
from standins import Case

KEY = 'ghs_' + 'a1' * 20  # the shape of GitHub's own, and made up


class Kept(Case):
    """The folders of failed tries, and the list of them."""

    def test_a_second_try_has_a_folder_of_its_own(self) -> None:
        """Nothing of the first is written over, and each says why it failed."""
        one = failures.new_try(self.folder, 'flick', 'tablet', 'all of it,\n' + 'x' * 900)
        two = failures.new_try(self.folder, 'flick', 'tablet', 'something else')
        self.assertEqual((one.name, two.name), ('flick.try.1', 'flick.try.2'))
        self.assertIn('x' * 900, (one / 'why.txt').read_text(encoding='utf-8'))
        self.assertEqual(
            [(x['folder'], x['try'], x['ran_again']) for x in failures.listed(self.folder)],
            [('flick.try.1', 1, None), ('flick.try.2', 2, None)],
        )

    def test_a_second_try_that_passes_is_listed(self) -> None:
        """The summary names it, though the run passes, with why the first one failed."""
        failures.new_try(self.folder, 'flick', 'tablet', 'never happened: `Play`')
        failures.new_try(self.folder, 'notes', 'windows', 'y' * 900)
        failures.ran_again(self.folder, 'flick', ok=True)
        failures.ran_again(self.folder, 'flick', ok=False)  # it's written down once
        said = failures.summary(self.folder, 'failed-tests.tablet.3')
        self.assertIn('kept in `failed-tests.tablet.3`', said)
        self.assertIn('**flick** (tablet), ran again, and passed: folder `flick.try.1`', said)
        self.assertIn('**notes** (windows), did not run again', said)
        self.assertIn("never happened: 'Play'", said)
        self.assertNotIn('y' * 301, said)

    def test_nothing_failed_says_nothing(self) -> None:
        """A run without failures has no part in the summary."""
        self.assertEqual(failures.summary(self.folder / 'none', 'x'), '')
        failures.main(['summary', str(self.folder / 'none'), 'x'])
        self.assertEqual(self.printed.getvalue(), '')

    def test_anything_like_a_key_is_taken_out(self) -> None:
        """Nothing shaped like one goes up, in words or in a file's bytes."""
        d = failures.new_try(self.folder, 'flick', 'tablet', f'said {KEY} here')
        self.put('flick.try.1/read/1.a', b'\0' + KEY.encode() + b'\0')
        with mock.patch('sys.stderr'):
            failures.main(['summary', str(self.folder), 'x'])
        self.assertNotIn(KEY, self.printed.getvalue())
        for f in d.rglob('*'):
            if f.is_file():
                self.assertNotIn(KEY.encode(), f.read_bytes(), f.name)


class Evidence(Case):
    """A made-up virtual tablet that a test just failed on."""

    broken: bool

    @override
    def setUp(self) -> None:
        super().setUp()
        self.broken = False
        self.instead(device.tablet, out=self.folder)
        self.enterContext(mock.patch.dict(os.environ, {'PANE_FAILED': str(self.folder / 'f')}))
        self.instead(
            evidence,
            sh=lambda asks: f'log of {asks[:12]}',
            adb=lambda *_, **__: b'the packed files',
            shot=lambda: Image.new('RGB', (4, 4)),
            look_now=self.look,
            ask_page=self.page,
        )
        device.memory.forget()

    def look(self, ask: str = '') -> str:
        """Give what Android reads out."""
        if self.broken:
            raise RuntimeError('no reader')
        return f'<now {ask}>'

    def page(self, *_: object) -> list[dict[str, object]]:
        """Answer as the page does."""
        if self.broken:
            raise subprocess.TimeoutExpired('node', 1)
        return [{'answers': []}]

    def test_everything_it_had_read_is_kept(self) -> None:
        """The bytes, what was read out, the commands, its pictures, and the tablet as it is."""
        self.put('old.png', 'of another try')
        before = evidence.written()
        self.put('flick.failed.phone.png', 'its own')
        device.memory.file('/a/wksht.pdf', b'%PDF one')
        device.memory.file('/a/wksht.pdf', b'%PDF one')
        device.memory.file('/a/wksht.pdf', b'%PDF two')
        device.memory.readouts.append('<before>')
        device.memory.commands.append('$ ls\nfiles')
        device.memory.screen = Image.new('RGB', (4, 4))
        d = evidence.keep('flick', 'why it failed', before)

        def text(name: str) -> str:
            return (d / name).read_text(encoding='utf-8')

        self.assertEqual(d, self.folder / 'f/flick.try.1')
        self.assertEqual(
            sorted(f.name for f in (d / 'read').iterdir()), ['1.wksht.pdf', '2.wksht.pdf']
        )
        self.assertEqual((d / 'read/1.wksht.pdf').read_bytes(), b'%PDF one')
        self.assertEqual(text('read.out.before.txt'), '<before>')
        self.assertEqual(text('commands.txt'), '$ ls\nfiles')
        self.assertEqual(text('read.out.all.txt'), '<now all>')
        self.assertEqual((d / 'saved.files.tar.gz').read_bytes(), b'the packed files')
        self.assertEqual(json.loads(text('page.json')), [{'answers': []}])
        self.assertIn('logcat', text('app.log'))
        for name in ('screen.png', 'screen.the.test.saw.last.png', 'flick.failed.phone.png'):
            self.assertTrue((d / name).is_file(), name)
        self.assertFalse((d / 'old.png').exists())

    def test_what_cannot_be_had_is_named(self) -> None:
        """One thing that fails doesn't lose the rest."""
        self.broken = True
        self.instead(evidence, adb=lambda *_, **__: b'x' * (evidence.MOST + 1))
        d = evidence.keep('flick', 'why', {})
        missing = sorted(f.name for f in d.glob('*.missing.txt'))
        self.assertEqual(
            missing,
            [
                'read.out.all.txt.missing.txt',
                'read.out.txt.missing.txt',
                'saved.files.tar.gz.missing.txt',
            ],
        )
        self.assertIn('nothing', (d / 'page.json').read_text(encoding='utf-8'))
        self.assertTrue((d / 'android.log').is_file())

    def test_a_tablet_that_froze_is_not_asked(self) -> None:
        """What's known already is kept."""
        self.broken = True
        device.memory.commands.append('$ ls')
        d = evidence.keep('flick', 'it froze', {}, answers=False)
        self.assertFalse((d / 'screen.png').exists())
        self.assertEqual(list(d.glob('*.missing.txt')), [])
        self.assertEqual((d / 'commands.txt').read_text(encoding='utf-8'), '$ ls')

    def test_without_a_folder_given_it_is_beside_the_run(self) -> None:
        """A run that's started by itself keeps them with its pictures."""
        with mock.patch.dict(os.environ, {'PANE_FAILED': ''}):
            self.assertEqual(evidence.base(), Path(self.folder) / 'failed')

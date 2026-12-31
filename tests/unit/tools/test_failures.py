"""Tests of tests/helpers/failures.py and evidence.py: what a failed try leaves behind."""

import gzip
import io
import json
import os
import re
import subprocess
import tarfile
import zipfile
from pathlib import Path
from typing import override
from unittest import mock

import device
import evidence
import failures
from PIL import Image
from standins import PANE, Case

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


def tar_of(data: bytes) -> bytes:
    """Return these bytes packed as the app's files are."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w:gz') as packed:
        member = tarfile.TarInfo('shared_prefs/sync.xml')
        member.size = len(data)
        packed.addfile(member, io.BytesIO(data))
    return out.getvalue()


def zip_of(data: bytes) -> bytes:
    """Return these bytes in a zip, as a Word file is one."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as packed:
        packed.writestr('word/document.xml', data)
    return out.getvalue()


class Packed(Case):
    """Packed files are looked into too, since what goes up is public."""

    def sweep(self) -> str:
        """Run the summary, and return what it says beside it."""
        with mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            failures.main(['summary', str(self.folder), 'x'])
        return said.getvalue()

    def test_a_key_inside_a_packed_file_leaves_it_out(self) -> None:
        """However it's packed, also twice, and that's said."""
        inside = f'token={KEY}'.encode()
        names = ['saved.files.tar.gz', 'a.docx', 'log.gz', 'twice.zip']
        packed = [tar_of(inside), zip_of(inside), gzip.compress(inside), zip_of(tar_of(inside))]
        for name, data in zip(names, packed, strict=True):
            self.put(name, data)
        said = self.sweep()
        for name in names:
            self.assertFalse((self.folder / name).exists(), name)
            note = (self.folder / f'{name}.left.out.txt').read_text(encoding='utf-8')
            self.assertIn('a key', note)
            self.assertIn(name, said)

    def test_one_that_cannot_be_opened_is_left_out(self) -> None:
        """Cut off, or of a kind nothing here opens."""
        self.put('saved.files.tar.gz', tar_of(b'x' * 5000)[:40])
        self.put('other.7z', b'7z\xbc\xaf\x27\x1c and more')
        self.sweep()
        for name in ('saved.files.tar.gz', 'other.7z'):
            self.assertFalse((self.folder / name).exists(), name)
            note = (self.folder / f'{name}.left.out.txt').read_text(encoding='utf-8')
            self.assertIn('could not be opened', note)

    def test_a_clean_one_stays_as_it_is(self) -> None:
        """Nothing in it, so it goes up unchanged."""
        data = tar_of(b'made up')
        self.put('saved.files.tar.gz', data)
        self.assertEqual(self.sweep(), '')
        self.assertEqual((self.folder / 'saved.files.tar.gz').read_bytes(), data)

    def test_a_file_beside_the_folder_is_looked_at_too(self) -> None:
        """What else goes up with it, such as the virtual tablet's own log."""
        log = self.put('shots/emulator.5580.log', f'said {KEY}')
        with mock.patch('sys.stderr'):
            failures.main(['summary', str(self.folder / 'none'), 'x', str(log), 'no/such.log'])
        self.assertNotIn(KEY, log.read_text(encoding='utf-8'))


class Workflow(Case):
    """What GitHub is told to do with the folders."""

    def test_nothing_goes_up_that_was_not_looked_at(self) -> None:
        """Each upload of failed tries waits for its own sweep to have succeeded."""
        flow = (PANE / '.github/workflows/tests.yml').read_text(encoding='utf-8')
        steps = re.split(r'(?m)^      - ', flow)
        ups = [i for i, step in enumerate(steps) if '/failed/**' in step]
        self.assertEqual(len(ups), 5)
        for i in ups:
            self.assertIn('id: swept', steps[i - 1])
            self.assertIn('failures.py summary', steps[i - 1])
            self.assertIn("if: always() && steps.swept.outcome == 'success'", steps[i])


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

    def test_where_the_app_was_when_it_did_not_respond_is_kept(self) -> None:
        """What Android wrote down then, and nothing when it wrote nothing."""

        def android(asks: str) -> str:
            return '"main" prio=5 tid=1 Runnable' if '/data/anr' in asks else ''

        self.instead(evidence, sh=lambda asks: '' if '/data/anr' in asks else 'log')
        without = evidence.keep('flick', 'why', {})
        self.assertFalse((without / 'not.responding.txt').exists())
        self.instead(evidence, sh=android)
        d = evidence.keep('flick', 'why', {})
        self.assertIn('"main"', (d / 'not.responding.txt').read_text(encoding='utf-8'))

    def test_an_app_that_did_not_respond_is_told_from_another_one(self) -> None:
        """By Android's own line about it, as it was on 2026.12.31."""
        said = (
            '[0,6693,study.pane.app,816332356,Input dispatching timed out (b6c991f '
            'study.pane.app/study.pane.app.WkshtActivity is not responding. Waited 5001ms for '
            'MotionEvent(deviceId=21, action=MOVE))]'
        )
        other = said.replace('study.pane.app', 'com.android.systemui')
        self.assertEqual(evidence.not_responding(''), '')
        self.assertEqual(evidence.not_responding(other), '')
        self.assertIn('Waited 5001ms', evidence.not_responding(f'{other}\n{said}\n'))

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

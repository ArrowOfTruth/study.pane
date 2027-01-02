"""Tests of tests/helpers/device.py: reading a file, and a kept picture, without a tablet."""

import tempfile
from pathlib import Path
from types import SimpleNamespace
from typing import override

import device
import kit
from PIL import Image
from standins import Case

AT = '/data/data/study.pane.app/files/a wksht.pdf'
END = b'\nstartxref\n9\n%%EOF\n'
WHOLE = b'%PDF-1.7\n' + b'x' * (4031 - len(END)) + END  # 4040 bytes
PART = WHOLE[:2048]


class Read(Case):
    """A made-up adb. It gives these answers, one for each time it's asked."""

    answers: list[bytes]
    asked: list[tuple[str, ...]]
    waited: float

    @override
    def setUp(self) -> None:
        super().setUp()
        self.answers, self.asked, self.waited = [], [], 0
        self.instead(device, adb=self.adb, time=SimpleNamespace(time=lambda: 0, sleep=self.sleep))

    def adb(self, *a: str) -> bytes:
        """Give the next answer."""
        self.asked.append(a)
        return self.answers.pop(0)

    def sleep(self, seconds: float) -> None:
        """Go on at once, as if it had waited."""
        self.waited += seconds

    def test_a_whole_file_is_read_once(self) -> None:
        """Its size and its bytes are asked of one open file, and nothing is printed."""
        self.answers = [b'4040\n' + WHOLE]
        self.assertEqual(device.read(AT), WHOLE)
        self.assertEqual(
            self.asked, [('exec-out', f"{{ stat -L -c %s /proc/self/fd/0 && cat; }} < '{AT}'")]
        )
        self.assertEqual((self.printed.getvalue(), self.waited), ('', 0))

    def test_an_empty_file_is_whole(self) -> None:
        """A file can have nothing in it."""
        self.answers = [b'0\n']
        self.assertEqual(device.read('/data/notes.json'), b'')

    def test_only_part_of_it_is_read_again(self) -> None:
        """Fewer bytes than its size aren't the file, and that's said."""
        self.answers = [b'4040\n' + PART, b'4040\n' + WHOLE]
        self.assertEqual(device.read(AT), WHOLE)
        self.assertEqual(
            self.printed.getvalue(),
            '  read again: a wksht.pdf came with 2048 of 4040 bytes\n',
        )

    def test_not_even_its_size_is_read_again(self) -> None:
        """Nothing at all, or only the start of its size, isn't the file either."""
        self.answers = [b'', b'40', b'4040\n' + WHOLE]
        self.assertEqual(device.read(AT), WHOLE)
        self.assertIn('0 of ? bytes', self.printed.getvalue())
        self.assertIn('0 of 40 bytes', self.printed.getvalue())

    def test_more_or_less_than_its_size_is_read_again(self) -> None:
        """Whatever isn't as long as the open file said isn't that file."""
        for size in (b'3000', b'5000'):
            self.answers = [size + b'\n' + WHOLE, b'4040\n' + WHOLE]
            self.assertEqual(device.read(AT), WHOLE)
        self.assertIn('4040 of 3000 bytes', self.printed.getvalue())

    def test_part_of_it_every_time_fails(self) -> None:
        """It's read only a few times. Then it fails with both numbers."""
        self.answers = [b'4040\n' + PART] * 9
        with self.assertRaisesRegex(AssertionError, '2048 of 4040 bytes'):
            device.read(AT)
        self.assertEqual(len(self.asked), device.READS)

    def test_one_that_is_really_cut_off_fails_at_once(self) -> None:
        """Half a file on the tablet itself is a fault of the app, and no second look hides it."""
        for data in (PART, b''):
            self.asked.clear()
            device.memory.forget()
            self.answers = [str(len(data)).encode() + b'\n' + data]
            self.instead(device, sh=lambda _: 'its folder')
            with self.assertRaisesRegex(AssertionError, f'only {len(data)} bytes.*\n.*its folder'):
                device.read(AT)
            self.assertEqual((len(self.asked), self.printed.getvalue()), (1, ''))
            self.assertEqual(list(device.memory.files), [(AT, data)])  # so the try keeps it

    def test_what_is_no_pdf_at_all_is_said_by_whoever_opens_it(self) -> None:
        """It has an end, but nothing can be read in it."""
        data = b'no such thing' + END
        self.answers = [str(len(data)).encode() + b'\n' + data]
        self.instead(kit, sh=lambda _: 'its folder')
        with self.assertRaisesRegex(AssertionError, 'is no PDF'):
            kit.saved()

    def test_what_android_says_of_one_that_is_gone(self) -> None:
        """A test can wait for a file, so one that isn't there yet is no failure."""
        self.answers = [b"stat: '/x': No such file or directory\n"]
        self.assertEqual(device.read('/x'), b"stat: '/x': No such file or directory\n")
        self.assertEqual(len(self.asked), 1)


class StartedAgain(Case):
    """A made-up virtual tablet that may have started again by itself."""

    says: dict[str, list[str]]

    @override
    def setUp(self) -> None:
        super().setUp()
        self.says = {}
        self.instead(device, sh=self.sh, time=SimpleNamespace(sleep=lambda _: None))
        self.instead(device.tablet, device='emulator-5580')

    def sh(self, asks: str) -> str:
        """Give the next answer to this, or the last one again."""
        its = self.says.get(asks.removeprefix('getprop '), [''])
        return f'{its.pop(0) if len(its) > 1 else its[0]}\n'

    def test_one_that_kept_running_goes_on(self) -> None:
        """It started when it did before."""
        self.says = {'ro.boottime.init': ['11']}
        device.still_the_same('11')

    def test_one_that_was_gone_for_a_moment_goes_on(self) -> None:
        """No answer isn't a new start."""
        self.says = {'ro.boottime.init': ['', '11'], 'sys.boot_completed': ['', '1']}
        device.still_the_same('11')

    def test_one_that_started_again_stops_the_tests(self) -> None:
        """With the reason that Android gives, also when it's still starting."""
        self.says = {
            'ro.boottime.init': ['', '22'],
            'sys.boot_completed': ['', '', '1'],
            'ro.boot.bootreason': ['kernel_panic,fatal_exception'],
        }
        with self.assertRaisesRegex(device.Restarted, 'kernel_panic,fatal_exception'):
            device.still_the_same('11')

    def test_without_a_reason_it_stops_too(self) -> None:
        """Android doesn't always say why."""
        self.says = {'ro.boottime.init': ['22'], 'sys.boot_completed': ['1']}
        with self.assertRaisesRegex(device.Restarted, r'why: \?'):
            device.still_the_same('11')


MAIN = '"main" prio=5 tid=1 Native\n  at android.graphics.HardwareRenderer.nSetStopped(Native)\n\n'
IDLE = '"RenderThread" daemon prio=7 tid=31 Native\n  native: #00 pc 000de2d7  (read+7)\n\n'


def waits(call: str, thread: str = 'RenderThread') -> str:
    """Return what Android says of a thread that waits in this call, with most lines left out."""
    return (
        f'"{thread}" daemon prio=7 tid=31 Native\n'
        '  native: #01 pc 0001f4e2  /vendor/lib64/egl/libEGL_emulation.so (qemu_pipe_read+18)\n'
        '  native: #03 pc 0000e12a  /vendor/lib64/lib_renderControl_enc.so '
        f'((anonymous namespace)::{call}+282)\n\n'
    )


class StoodStill(Case):
    """A made-up virtual tablet that may have stopped drawing."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.slept: list[float] = []
        self.instead(device, time=SimpleNamespace(sleep=self.slept.append))
        self.instead(device.tablet, device='emulator-5580')
        device.memory.forget()

    def looks(self, *threads: str) -> None:
        """Have each look at the threads find the next of these."""
        says = iter(threads)
        self.instead(device, adb=lambda *_, **__: (MAIN + next(says)).encode())
        device.still_drawing()

    def test_the_same_wait_three_times_is_the_tablet(self) -> None:
        """It says what it waited for, and every look is kept."""
        its = waits('rcCreateWindowSurface_enc')
        with self.assertRaisesRegex(device.StoodStill, 'rcCreateWindowSurface_enc'):
            self.looks(its, its, its)
        self.assertEqual(self.slept, [6, 6])
        self.assertEqual(device.memory.threads, [MAIN + its] * 3)

    def test_a_wait_that_ends_is_none(self) -> None:
        """Drawing always waits a little, also twice in a row in the same call."""
        its = waits('rcMakeCurrent_enc')
        self.looks(its, its, waits('glGenTextures_enc'))
        self.looks(its, its, IDLE)
        self.assertEqual(len(device.memory.threads), 6)

    def test_one_that_draws_is_looked_at_once(self) -> None:
        """Only the app's own drawing counts, and an app that's gone has no threads."""
        self.looks(IDLE + waits('glGenTextures_enc', 'Chrome_InProcGpuThread'))
        self.looks('')
        self.assertEqual(self.slept, [])


class Kept(Case):
    """A page that has a strip of what was there before, until it's drawn anew."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.at = tempfile.TemporaryDirectory()
        self.addCleanup(self.at.cleanup)
        self.color = 'red'
        self.instead(device.tablet, out=Path(self.at.name), w=1920, h=1200)
        self.instead(device.memory, draws=self.draws, reads=str)
        self.instead(
            device,
            screen_now=lambda: Image.new('RGB', (64, 8), self.color),
            messages=str,
            small=lambda: False,
            steady=lambda first, _: first,
            os=SimpleNamespace(environ={}),
        )

    def draws(self) -> None:
        """Draw it anew, without the strip."""
        self.color = 'white'

    def shown(self) -> tuple[object, object]:
        """Return the first dot of what a test gets, and of the picture that's saved."""
        got = device.shot('one')
        with Image.open(Path(self.at.name) / 'one.png') as i:
            return got.getpixel((0, 0)), i.getpixel((0, 0))

    def test_what_is_compared_is_drawn_anew(self) -> None:
        """The test itself still sees the moment it asked about."""
        device.os.environ[device.WHERE] = self.at.name
        self.assertEqual(self.shown(), ((255, 0, 0), (255, 255, 255)))
        self.assertEqual(
            self.printed.getvalue(),
            '  one.png: drawn anew, it was different at (0, 0, 64, 8)\n',
        )

    def test_a_page_that_was_right_says_nothing(self) -> None:
        """Only one that had a strip is in the log."""
        device.os.environ[device.WHERE] = self.at.name
        self.color = 'white'
        self.shown()
        self.assertEqual(self.printed.getvalue(), '')

    def test_any_other_picture_is_as_it_is(self) -> None:
        """Nothing is drawn for one that isn't compared."""
        self.assertEqual(self.shown(), ((255, 0, 0), (255, 0, 0)))

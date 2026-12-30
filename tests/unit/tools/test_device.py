"""Tests of tests/helpers/device.py: reading a file from the virtual tablet, without a tablet."""

from types import SimpleNamespace
from typing import override

import device
import kit
from standins import Case

AT = '/data/data/study.pane.app/files/a wksht.pdf'
WHOLE = b'%PDF-1.7\n' + b'x' * 4031  # 4040 bytes, with a line's end in it, as in a real one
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
        self.assertEqual(device.read(AT), b'')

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
        self.answers = [b'2048\n' + PART]
        self.instead(kit, sh=lambda _: 'its folder')
        with self.assertRaisesRegex(AssertionError, 'is no PDF: 2048 bytes'):
            kit.saved()
        self.assertEqual((len(self.asked), self.printed.getvalue()), (1, ''))

    def test_what_android_says_of_one_that_is_gone(self) -> None:
        """A test can wait for a file, so one that isn't there yet is no failure."""
        self.answers = [b"stat: '/x': No such file or directory\n"]
        self.assertEqual(device.read('/x'), b"stat: '/x': No such file or directory\n")
        self.assertEqual(len(self.asked), 1)

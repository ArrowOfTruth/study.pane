"""Every program of ours puts a file in its place whole: this reads the code for it.

A file that's written where it is can be empty or cut short after a crash, a full disk, or a stop,
and then syncs like that. So the pane has apps/windows/whole.ts for it, the app Store.settle and
Store.put, and the scripts course.data/whole_file.py. A new line that writes or moves a file by
itself fails here. It's only right with a line below that says why, and never for a file in the
folder that syncs. Only a device's log is one: nothing that's yours is in it, and it only gets
longer, a whole line at a time.
"""

import ast
import re
from pathlib import Path
from unittest import TestCase, main

import whole_file
from standins import PANE

TS = re.compile(
    r'\bfs(\.promises)?\.(writeFile|appendFile|rename|copyFile|cp|createWriteStream|truncate)'
    r"(Sync)?\(|\bfs(\.promises)?\.open(Sync)?\([^)]*'[wa]"
)
KOTLIN = re.compile(
    r'\.(writeText|writeBytes|appendText|appendBytes|bufferedWriter|printWriter|outputStream|'
    r'copyTo|copyRecursively|renameTo)\(|\b(FileOutputStream|FileWriter|openFileOutput)\(|'
    r'\bFiles\.(move|copy|write\w*|newOutputStream|newBufferedWriter)\(|'
    r'ParcelFileDescriptor\.open\((?!.*READ_ONLY)|RandomAccessFile\([^)]*"rw|'
    r'\bFileChannel\.open\('
)
WRITES = {'write_text', 'write_bytes', 'save', 'rename', 'copy', 'copy2', 'copyfile', 'move'}

BESIDE = "it's written beside its place, and waited for and moved from there"
LINE = "a log only gets longer, and what's cut off in it is one line, which harms none after it"
# [file, a part of the line, why it's right as it is]
RIGHT = (
    ('apps/windows/whole.ts', '', 'this is the one way itself'),
    ('course.data/whole_file.py', '', 'this is the one way itself'),
    (
        'apps/windows/backup.ts',
        'fs.promises.writeFile(to, data)',
        'in half.night, which gets its name only once all of it is on the disk',
    ),
    (
        'apps/windows/backup.ts',
        'fs.promises.rename(from, to)',
        'a whole night, which is a folder. whole.ts would hold up the windows as it waits',
    ),
    ('apps/windows/syncing/cloud.ts', 'fs.promises.copyFile(f, part)', BESIDE),
    ('apps/windows/syncing/cloud.ts', 'fs.copyFileSync(f, part)', 'only a copy to send from'),
    ('apps/windows/syncing/cloud.ts', 'fs.copyFileSync(from, to)', BESIDE),
    ('apps/windows/syncing/cloud.ts', 'fs.renameSync(f, beside(f))', "it's whole, and only moves"),
    ('apps/windows/syncing/cloud.ts', 'fs.renameSync(f, to)', "it's whole, and only moves"),
    ('apps/windows/syncing/cloud.ts', 'fs.renameSync(from, to)', "it's whole, and only moves"),
    ('apps/windows/syncing/onedrive.ts', "fs.promises.open(to, 'w')", BESIDE),
    ('apps/windows/update.ts', "fs.promises.open(part, 'w')", BESIDE),
    ('apps/windows/device.log.ts', 'fs.promises.appendFile(', LINE),
    ('apps/windows/device.log.ts', 'fs.promises.truncate(file, size)', 'to take half a line off'),
    (
        'apps/windows/device.log.ts',
        'fs.appendFileSync(this.crash,',
        "in the pane's own folder, as it ends: there's no time for more",
    ),
    ('LogDisk.kt', 'FileChannel.open(file.toPath()', LINE),
    ('Store.kt', 'part.writeText(text)', BESIDE),
    ('Store.kt', 'Files.move(', 'this is the one way itself'),
    ('Drive.kt', 'to.outputStream()', BESIDE),
    # Each stroke goes at its end, as the pen lifts. One that was cut short there fails its own
    # check, and is left out (JournalFormat). It's in the app's own folder, and never syncs
    ('FileJournalDisk.kt', 'FileChannel.open(file.toPath()', 'a journal only gets longer'),
    ('FileJournalDisk.kt', 'FileChannel.open(', BESIDE),
    ('Follow.kt', 'part.writeText(text)', BESIDE),
    ('Kept.kt', 'from.copyTo(part', BESIDE),
    ('Known.kt', 'part.writeText(text)', BESIDE),
    ('Opener.kt', 'from.copyTo(part', BESIDE),
    ('Paper.kt', 'its.from.copyTo(its.copy', BESIDE),
    (
        'Paper.kt',
        'blank = file.copyTo(',
        'in the cache, and only for as long as the wksht is open',
    ),
    ('Pass.kt', 'file.copyTo(part', 'only a copy to send from'),
    ('Saves.kt', 'ParcelFileDescriptor.open(part, MODE)', BESIDE),
    ('ShareActivity.kt', 'part.outputStream()', BESIDE),
    ('Sheets.kt', 'part.writeBytes(', BESIDE),
    ('Update.kt', 'to.outputStream()', BESIDE),
    ('course.data/cards.py', "i.save(b, 'JPEG'", 'in memory: cards.py writes it with whole()'),
    ('Waits.kt', 'part.writeText(', BESIDE),
    # What you write never goes into this file: the first save makes its own (Unsaved), and that
    # one is waited for. After a crash the page is made anew.
    ('Note.kt', 'file.writeBytes(blank(head))', 'in the cache, and made anew each time'),
)


def lines(file: Path) -> list[str]:
    """Return the lines of a file that write or move one by themselves."""
    text = file.read_text(encoding='utf-8')
    if file.suffix != '.py':
        return found(text, TS if file.suffix == '.ts' else KOTLIN)
    return python(text)


def found(text: str, what: re.Pattern[str]) -> list[str]:
    """Return the lines where one of these begins. What it's given can be on the next ones."""
    starts = {text.count('\n', 0, m.start()) for m in what.finditer(text)}
    return [text.splitlines()[n].strip() for n in sorted(starts)]


def python(text: str) -> list[str]:
    """Return those of a script, without what's in its own tests."""
    out = []
    body = [x for x in ast.parse(text).body if getattr(x, 'name', '') not in {'test', 'tests'}]
    for call in (n for x in body for n in ast.walk(x) if isinstance(n, ast.Call)):
        name = getattr(call.func, 'attr', getattr(call.func, 'id', ''))
        modes = [*call.args, *(k.value for k in call.keywords if k.arg == 'mode')]
        opens = name == 'open' and any(
            isinstance(m, ast.Constant)
            and re.fullmatch(r'[wax+][bt+]*|r[bt]*\+[bt]*', str(m.value))
            for m in modes
        )
        said = text.splitlines()[call.lineno - 1].strip()
        if name in WRITES or opens:
            out.append(said)
    return out


def came(text: str) -> list[str]:
    """Return where each file that comes from OneDrive is written first, as its caller says it."""
    typescript = r'\bdrive\.download\(\s*[^,]+,\s*([^,]+?)\s*,'
    kotlin = r'\bDrive\.download\([^{]*?\bto = ([^,]+),'
    return [str(m[1]) for way in (typescript, kotlin) for m in re.finditer(way, text)]


def files() -> list[Path]:
    """Return every file of the pane, the app, and the scripts that make what they show."""
    roots = {'apps/windows': '*.ts', 'apps/android/kotlin': '*.kt', 'course.data': '*.py'}
    return sorted(f for at, kind in roots.items() for f in (PANE / at).rglob(kind))


class WrittenWhole(TestCase):
    """The code as it is now, and lines that are planted."""

    def test_nothing_writes_a_file_where_it_is(self) -> None:
        """What does has its reason, and a reason that's for nothing anymore goes too."""
        left = set(RIGHT)
        for file in files():
            at = file.relative_to(PANE).as_posix()
            for line in lines(file):
                its = {x for x in RIGHT if at.endswith(x[0]) and x[1] in line}
                self.assertTrue(
                    its,
                    f'{at} writes or moves a file by itself: "{line}". Use whole() '
                    '(apps/windows/whole.ts, course.data/whole_file.py), or in the app '
                    'Store.settle and then Store.put.',
                )
                left -= its
        self.assertEqual(left, set(), 'these are gone from the code')

    def test_what_comes_down_is_written_beside_its_place(self) -> None:
        """Whoever has OneDrive's file written says where: never the place it's meant for."""
        seen = []
        for file in files():
            for to in came(file.read_text(encoding='utf-8')):
                seen.append(file.name)
                self.assertEqual(to, 'part', f"{file.name} writes one where it's meant to be")
        self.assertEqual({*seen}, {'cloud.ts', 'Lent.kt', 'Pass.kt'})
        self.assertEqual(came('this.drive.download(t.id, to, () => x)'), ['to'])
        self.assertEqual(came('this.drive.download(\n  t.id,\n  f(to),\n)'), ['f(to)'])
        self.assertEqual(came('Drive.download(context = c, id = i.id, to = place, x)'), ['place'])

    def test_each_way_to_write_is_seen(self) -> None:
        """In all three languages. What only reads isn't one."""
        for line in (
            'fs.writeFileSync(to, x)',
            'await fs.promises.rename(a, b)',
            "fs.openSync(to, 'w')",
            'fs.createWriteStream(to)',
        ):
            self.assertRegex(line, TS)
        for line in ('fs.readFileSync(f)', "fs.openSync(f, 'r+')", 'whole(to, x)'):
            self.assertNotRegex(line, TS)
        for line in ('file.writeText(x)', 'Files.move(a, b)', 'FileOutputStream(to)'):
            self.assertRegex(line, KOTLIN)
        self.assertEqual(found("x\nfs.openSync(\n  to,\n  'w',\n)", TS), ['fs.openSync('])
        self.assertEqual(found('RandomAccessFile(\n  to, "rw")', KOTLIN), ['RandomAccessFile('])
        for line in (
            'Store.put(a, b)',
            'line.outputStream.write(body)',
            'RandomAccessFile(f, "r")',
        ):
            self.assertNotRegex(line, KOTLIN)
        for line in (
            'p.write_text(x)',
            'doc.save(to)',
            "open(p, 'w')",
            "p.open('ab')",
            "p.open(mode='r+b')",
            'shutil.copy2(a, b)',
        ):
            self.assertEqual(python(f'def f():\n    {line}\n'), [line])
            self.assertEqual(python(f'def test():\n    {line}\n'), [])
        for line in ('p.read_text()', 'open(p)', "p.open('rb')", "s.replace('a', 'b')"):
            self.assertEqual(python(line), [])

    def test_the_names_are_the_same_everywhere(self) -> None:
        """What a script leaves half written is what the pane clears away."""
        text = (PANE / 'apps/windows/whole.ts').read_text(encoding='utf-8')
        ours = re.search(r'const OURS = /(.+)/;', text)
        assert ours
        self.assertRegex(whole_file.ready(PANE / 'a.md').name, ours[1])


if __name__ == '__main__':
    main()

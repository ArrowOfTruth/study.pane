"""Tests of tools/build/build_app.py: what it does in which order, and what stops it.

The Android tools are made up here, and so is every key: that a real build works, and what comes
out of it, is what the virtual tablets test.
"""

import hashlib
import io
import os
import shutil
import struct
import sys
import threading
import time
import urllib.request
import zipfile
from pathlib import Path
from typing import override
from unittest import mock

import build_app
from standins import Case, Programs, Site, at_once

BADGING = "package: name='study.pane.app' versionCode='7' versionName='x'"
SIGNED = 'Signer #1 certificate SHA-256 digest: ab12\n'
TREE = 'E: manifest\n  A: android:versionCode(0x1)=7\n  A: package="x"\n'


def zipped(**its: str | bytes) -> bytes:
    """Return a .zip with these, where __ in a name stands for a slash."""
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        for name, text in its.items():
            z.writestr(name.replace('__', '/'), text)
    return b.getvalue()


def native(
    *methods: tuple[str, str],
    exports: str = 'JNI_OnLoad',
    table: int = 7,
    also: tuple[int, ...] = (),
) -> bytes:
    """Return a native library that tells Android it has these methods: each one's name and type.

    Its beginning is where it's put at 4096, and what it says about itself comes last. The number
    its table goes by there is 7, and `also` are the numbers of others beside it.
    """
    names = f'\0{exports}\0'.encode()
    texts, points = names, []
    for name, kind in methods:
        for text in (name, kind):
            points.append(0x1000 + 176 + len(texts))
            texts += text.encode() + b'\0'
        points.append(0x1000)  # its code
    rows = [struct.pack('<QQQ', 0x9000 + 8 * i, 8, to) for i, to in enumerate(points)]
    rows.append(struct.pack('<QQQ', 0x8000, 7 << 32 | 6, 0))  # one from another library
    its = [(5, 0x1000 + 176), (10, len(names)), (table, 0x1000 + 176 + len(texts))]
    its += [(8, 24 * len(rows)), *((number, 0) for number in also), (0, 0)]
    said = 176 + len(texts) + 24 * len(rows)
    long = 16 * len(its)
    size = said + long
    head = b'\x7fELF\x02\x01\x01'.ljust(32, b'\0') + struct.pack('<Q', 64)
    head = head.ljust(54, b'\0') + struct.pack('<HH', 56, 2)
    parts = struct.pack('<IIQQQQQQ', 1, 4, 0, 0x1000, 0, size, size, 0)
    parts += struct.pack('<IIQQQQQQ', 2, 4, said, 0x1000 + said, 0, long, long, 0)
    end = b''.join(struct.pack('<QQ', *one) for one in its)
    return head.ljust(64, b'\0') + parts + texts + b''.join(rows) + end


def dex(*methods: tuple[str, str], loads: str = 'a') -> str:
    """Return code that loads this library and has these native methods, as dexdump says it."""
    row = "    name          : '{}'\n      type          : '{}'\n      access        : 0x{}\n"
    its = [row.format(*m, '0119 (PUBLIC STATIC NATIVE)') for m in methods]
    return f'{chr(len(loads))}{loads}\0\n' + row.format('b', '()V', '0001 (PUBLIC)') + ''.join(its)


NEEDS = ('nOpen', '(JLa/B;)I'), ('nShut', '(J)V')  # what the made-up native code looks up


class Building(Case):
    """A build with made-up tools, and a library of two parts."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.programs = Programs(self.does)
        for name in ('tools/x', 'platform/android.jar'):
            self.put(name)
        inner = zipped(**{'META-INF__proguard__a.pro': '-keep class a'})
        library = {
            'classes.jar': inner,
            'AndroidManifest.xml': '<manifest package="a.b">',
            'R.txt': 'int a 1',
            'proguard.txt': '-keep class b',
            'jni__x86_64__liba.so': native(*NEEDS),
            'jni__arm64-v8a__liba.so': native(*NEEDS),
            'jni__mips__a.so': 'code',
            'res__values__a.xml': '<x/>',
            'res__values-de__a.xml': '<x/>',
        }
        files = [
            self.put('libs/a.aar', zipped(**library)),
            self.put('libs/c.aar', zipped(**{'AndroidManifest.xml': '<manifest package="c">'})),
            self.put('libs/kotlin-stdlib.jar', zipped(a='x')),
        ]
        self.code = dex(*NEEDS)  # what R8 makes
        self.native: dict[str, bytes] = {}
        self.keys = self.folder / 'keys'
        self.instead(build_app.subprocess, run=self.programs.run)
        self.instead(
            build_app,
            TOOLS=self.folder / 'tools',
            PLATFORM=self.folder / 'platform/android.jar',
            AWAY=self.folder / 'away',
            KEYS=self.keys,
            libs=lambda: files,
            jdk=Path,
        )
        self.got: list[str] = []
        self.instead(build_app.standards, get_other=self.gets, other=self.other)
        self.pages: list[tuple[str, ...]] = []
        self.instead(build_app.build_pages, BUILT=self.folder / 'built', build=self.puts_together)

    def other(self, name: str) -> Path:
        """Return where one of the tools that come by themselves is kept."""
        return self.folder / f'others/{name}.jar'

    def gets(self, name: str) -> None:
        """Get one of those."""
        self.got.append(name)
        self.put(f'others/{name}.jar', name)

    def puts_together(self, *, kinds: tuple[str, ...]) -> None:
        """Do what build_pages.py does, which needs esbuild and has a test of its own."""
        self.pages.append(kinds)
        for name in ('app.html', 'main.js', 'main.js.map'):
            self.put(f'built/android/{name}', 'a page')

    def does(self, words: list[str]) -> str | int:
        """Do what the Android tools do."""

        def after(option: str) -> Path:
            return Path(words[words.index(option) + 1])

        program = Path(words[0]).name
        if program.startswith('aapt2') and words[1] == 'link':
            at = after('-A')
            its = {
                f'assets/{p.relative_to(at).as_posix()}': p.read_bytes()
                for p in at.rglob('*')
                if p.is_file()
            }
            after('-o').write_bytes(zipped(AndroidManifest='x', **its))
            (after('--java') / 'a').mkdir(parents=True)
            (after('--java') / 'a/R.java').write_text('class R {}')
            after('--proguard').write_text('# made in a folder\n-keep class v')
        elif program.startswith('aapt2') and words[1] == 'dump':
            return TREE if 'xmltree' in words else BADGING
        elif any('K2JVMCompiler' in w for w in words):
            after('-d').mkdir()
            (after('-d') / 'A.class').write_text(str(after('-d').name))
        elif 'instrument' in words:
            shutil.copytree(words[words.index('instrument') + 1], after('--dest'))
        elif any('r8.R8' in w for w in words):
            its = {'classes.dex': self.code, 'META-INF__services__a': 's', 'other': 'x'}
            after('--output').write_bytes(zipped(**its))
        elif program.startswith('dexdump'):
            return Path(words[1]).read_text(encoding='utf-8')
        elif program.startswith('zipalign'):
            shutil.copyfile(words[-2], words[-1])
        elif 'sign' in words:
            shutil.copyfile(words[-1], after('--out'))
        elif program == 'keytool':
            after('-keystore').write_text('a key')
        return SIGNED if '--print-certs' in words else ''

    def go(self, *a: str) -> None:
        """Run it with these words."""
        out = str(self.folder / 'out')
        with mock.patch.object(sys, 'argv', ['build_app.py', '--out', out, *a]):
            build_app.main()

    def names(self, app: str) -> set[str]:
        """Return what's in an app that was built."""
        with zipfile.ZipFile(self.folder / 'out' / app) as z:
            return set(z.namelist())

    def test_a_build(self) -> None:
        """A build."""
        self.go('--version', '7')
        has = self.names('study.pane.apk')
        self.assertLessEqual({'classes.dex', 'META-INF/services/a', 'lib/x86_64/liba.so'}, has)
        self.assertFalse({'other', 'lib/mips/a.so', 'jacoco-agent.properties'} & has)
        self.assertEqual(self.pages, [('android',)], 'its pages are put together first')
        its = {n for n in has if n.startswith('assets/page/')}
        self.assertEqual(its, {f'assets/page/{n}' for n in ('app.html', 'main.js', 'made.from')})
        self.assertIn('version 7', self.printed.getvalue())
        self.assertEqual(len(self.programs.with_('r8.R8')), 1)
        self.go('--unsigned')
        self.assertEqual(len(self.programs.with_('r8.R8')), 1, 'the same code: R8 is not needed')
        self.assertEqual(self.names('unsigned.apk'), has)
        self.put('tools.2/x')
        self.instead(build_app, TOOLS=self.folder / 'tools.2')
        self.go()
        self.assertEqual(len(self.programs.with_('r8.R8')), 2, 'another R8')

    def test_kept_code_that_was_used_lately_stays(self) -> None:
        """What R8 made goes only when nobody used it for a day, however old it is."""
        at = self.folder / 'away/build/dex'
        self.go()
        used = next(at.glob('*.zip'))
        recent = [self.put(f'away/build/dex/{n}.zip') for n in range(5)]
        unused, ended = self.put('away/build/dex/old.zip'), self.put('away/build/dex/a.123')
        long_ago = time.time() - 25 * 60 * 60
        for file in (used, unused, ended):
            os.utime(file, (long_ago, long_ago))
        self.go()  # used again, long after it was made
        self.put('tools.2/x')
        self.instead(build_app, TOOLS=self.folder / 'tools.2')
        self.go()  # another build makes its own, and looks for what can go
        left = set(at.iterdir())
        self.assertIn(used, left, 'the one in use')
        self.assertLessEqual(set(recent), left, 'the ones that were used in the last day')
        self.assertEqual({unused, ended} & left, set())

    def test_code_without_what_native_code_needs_is_no_app(self) -> None:
        """R8 left out what the native code looks up: it stops, says what, and keeps nothing."""
        good = self.code
        for how in ((), ('--unsigned',), ('--measured',)):
            self.code = dex(NEEDS[1], ('nOpen', '(La/B;J)I'))  # one with its arguments moved
            self.stops('  liba.so: nOpen (JLa/B;)I\nNo app was made', self.go, *how)
            self.assertEqual(list((self.folder / 'away/build').glob('dex/*')), [])
            self.assertEqual(list((self.folder / 'out').glob('*.apk')), [])
            self.code = good
            self.go(*how)
            self.assertEqual(len(list((self.folder / 'away/build/dex').glob('*.zip'))), 1)
            for made in ('out', 'away/build/dex'):
                shutil.rmtree(self.folder / made)

    def test_kept_code_without_it_is_made_again(self) -> None:
        """What was kept before anybody looked at it isn't used when something is left out."""
        self.go()
        kept = next((self.folder / 'away/build/dex').glob('*.zip'))
        kept.write_bytes(zipped(**{'classes.dex': dex(NEEDS[0])}))
        self.go()
        self.assertEqual(len(self.programs.with_('r8.R8')), 2)
        with zipfile.ZipFile(kept) as z:
            self.assertEqual(z.read('classes.dex').decode(), self.code)

    def test_only_the_native_code_that_is_loaded_counts(self) -> None:
        """A library that the app's code never loads can't end it."""
        self.code = dex(loads='another')
        self.go()
        self.assertIn('lib/x86_64/liba.so', self.names('study.pane.apk'))

    def test_native_code_that_cannot_be_read_stops_it(self) -> None:
        """Native code that isn't what the app's devices run is never taken for good."""
        self.stops("liba.so isn't a 64-bit", build_app.registered, 'liba.so', b'\x7fELF\x01')

    def test_native_code_whose_table_cannot_be_read_stops_it(self) -> None:
        """A table that's packed another way, all of it or a part, is never taken for none."""
        self.assertEqual(build_app.registered('liba.so', native(*NEEDS)), set(NEEDS))
        without = native(exports='Java_a_B_nOpen', also=(36,))
        self.assertEqual(build_app.registered('liba.so', without), set(), 'found by its names')
        packed = [native(*NEEDS, table=0x60000011), native()]
        packed += [native(*NEEDS, also=(number,)) for number in sorted(build_app.PACKED)]
        for so in packed:
            self.native['lib/x86_64/liba.so'] = so
            made = self.put('made.zip', zipped(**{'classes.dex': dex(NEEDS[0])}))
            self.stops(
                "What liba.so needs of the app's code", build_app.left_out, made, self.native
            )

    def test_one_for_measuring_never_has_your_key(self) -> None:
        """One for measuring never has your key."""
        self.go('--measured')
        self.assertFalse(self.keys.exists())
        self.assertIn('jacoco-agent.properties', self.names('measured.apk'))
        self.assertTrue((self.folder / 'out/measured.classes/A.class').exists())
        self.assertIn('jacoco-cli', self.got)
        manifest = next(w for x in self.programs.with_('link') for w in x if 'Manifest' in w)
        self.assertNotIn(str(build_app.HERE), manifest)

    def test_a_key_is_made_once(self) -> None:
        """A key is made once."""
        self.keys.parent.mkdir(exist_ok=True)
        plain = self.put('plain.apk', 'x')
        self.go('--sign', str(plain))
        self.assertEqual((self.folder / 'out/study.pane.apk').read_text(), 'x')
        its = (self.keys / 'password.txt').read_text()
        self.go('--sign', str(plain))
        self.assertEqual((self.keys / 'password.txt').read_text(), its)
        (self.keys / 'study.pane.jks').unlink()
        self.stops('only half of the key', self.go, '--sign', str(plain))

    def test_no_password_is_left_without_a_key(self) -> None:
        """No password is left without a key."""
        self.programs.does = lambda _: 1
        self.stops('keytool failed', build_app.key, self.keys)
        self.assertEqual(list(self.keys.iterdir()), [])

    def test_the_classes_are_kept_until_something_changes(self) -> None:
        """The classes are kept until something changes."""
        its = build_app.compiled()
        self.assertTrue((its[-1] / 'A.class').exists())
        ran = len(self.programs.ran)
        self.assertEqual(build_app.compiled(), its)
        self.assertEqual(len(self.programs.ran), ran)

    def test_what_another_build_may_be_using_stays(self) -> None:
        """Only what nobody used for a day goes, also of a build that was ended."""
        at = self.folder / 'away/build/compiled'
        used = build_app.compiled()[-1].parent
        recent, unused, ended, running = at / ('1' * 32), at / ('2' * 32), at / 'tmpa', at / 'tmpb'
        for folder in (recent, unused, ended, running):
            folder.mkdir()
        long_ago = time.time() - 25 * 60 * 60
        for folder in (used, unused, ended):
            os.utime(folder, (long_ago, long_ago))
        build_app.compiled()  # used again, long after it was made
        self.put('apps/android/kotlin/A.kt')
        self.instead(build_app, HERE=self.folder / 'apps/android')
        self.put('apps/android/AndroidManifest.xml')
        self.put('apps/android/res/values/a.xml')
        new = build_app.compiled()[-1].parent
        self.assertEqual(set(at.iterdir()), {used, recent, running, new})

    def test_two_that_compile_at_once_both_get_the_classes(self) -> None:
        """Two that compile at once both get the classes: the later one takes the first's."""
        real, others = build_app.code, []

        def code(t: Path, jars: list[Path]) -> None:
            real(t, jars)
            if not others:  # another one begins and ends meanwhile
                others.append('begun')
                others.append(build_app.compiled())

        self.instead(build_app, code=code)
        its = build_app.compiled()
        self.assertEqual(its, others[1])
        self.assertTrue((its[-1] / 'A.class').exists())
        self.assertEqual(len(list((self.folder / 'away/build/compiled').iterdir())), 1)

    def test_a_readme_is_no_part_of_the_app(self) -> None:
        """A readme is no part of the app."""
        self.instead(build_app, PANE=self.folder, HERE=self.folder / 'apps/android', SHARED=[])
        self.put('tools/build/build_app.py')
        self.put('apps/android/kotlin/A.kt')
        was = build_app.fingerprint()
        self.put('apps/android/readme.md', 'what the folder is for')
        self.assertEqual(build_app.fingerprint(), was)

    def test_what_is_in_an_app(self) -> None:
        """What is in an app."""
        its = {'a': '1', 'META-INF__X.RSA': 'key'}
        one = self.put('one.apk', zipped(**its, AndroidManifest='x'))
        self.assertEqual(
            set(build_app.parts(one)), {'a', 'AndroidManifest', 'AndroidManifest.xml'}
        )
        other = self.put(
            'other.apk', zipped(AndroidManifest='x', a='1', **{'META-INF__Y.SF': 'y'})
        )
        self.assertEqual(build_app.contents(one), build_app.contents(other), 'the same app')
        self.assertEqual((build_app.version(one), build_app.signer(one)), (7, 'ab12'))
        self.go('--parts', str(one))
        self.assertIn(f'all of it: {build_app.contents(one)}', self.printed.getvalue())

    def test_whether_an_app_is_the_one_the_code_makes(self) -> None:
        """Whether an app is the one the code makes."""
        self.assertEqual(build_app.check(self.folder / 'none.apk'), 'has not been built')
        self.assertIn('damaged', build_app.check(self.put('a.apk', 'x')))
        self.assertIn('before the check', build_app.check(self.put('a.apk', zipped(a='x'))))
        for made, says in (('old', 'is older than its code'), (build_app.fingerprint(), '')):
            app = self.put('a.apk', zipped(assets__page__made__from=made))
            with mock.patch.object(zipfile.ZipFile, 'read', lambda *_, m=made: m.encode()):
                self.assertEqual(build_app.check(app), says)

    def test_what_stops_it(self) -> None:
        """What stops it."""
        self.instead(build_app, TOOLS=self.folder / 'none')
        self.stops('is missing: install', self.go)
        self.put('apps/shared/page/style.css', ':root {}')
        self.instead(build_app, PANE=self.folder)
        self.stops("can't read its colors", build_app.look, self.folder)

    def test_only_what_it_is_built_with(self) -> None:
        """Only what it is built with."""
        self.go('--libs')
        self.assertEqual(self.got, ['kotlin-compiler', 'junit'])
        self.assertIn('3 parts of the library', self.printed.getvalue())


class Library(Case):
    """Getting a part of Google's library."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.site = Site({'https://repo1.maven.org/maven2/g/x/a/1/a-1.jar': b'its file'})
        self.waits: list[float] = []
        self.instead(urllib.request, urlopen=self.site.urlopen)
        self.instead(build_app.downloads, sleep=self.waits.append)
        self.instead(build_app, LIBS=self.folder / 'libs')
        self.line = f'g.x:a:1 jar {hashlib.sha256(b"its file").hexdigest()}'

    def test_it_is_got_once(self) -> None:
        """It is got once."""
        file = build_app.lib(self.line)
        self.assertEqual(file.read_bytes(), b'its file')
        self.assertEqual(build_app.lib(self.line), file)
        self.assertEqual(len(self.site.asked), 1)

    def test_two_builds_at_once_get_it_once(self) -> None:
        """The second waits for the first, and then finds it there."""
        self.instead(build_app, HERE=self.put('libs.txt', f'# the parts\n{self.line}\n').parent)
        gives = self.site.urlopen

        def slowly(what: str, **more: object) -> io.BytesIO:
            answer = gives(what, **more)
            threading.Event().wait(0.3)  # so the other one is there too
            return answer

        self.instead(urllib.request, urlopen=slowly)
        at_once(build_app.libs)
        self.assertEqual(len(self.site.asked), 1)
        self.assertEqual([f.read_bytes() for f in build_app.libs()], [b'its file'])

    def test_another_file_is_refused(self) -> None:
        """Another file is refused."""
        self.stops("isn't the file libs.txt names", build_app.lib, 'g.x:a:1 jar 0')
        self.assertEqual(list((self.folder / 'libs').iterdir()), [])

    def test_when_maven_refuses(self) -> None:
        """Google's copy of it is asked, and its file has to be the one that libs.txt names."""
        central = f'{build_app.downloads.MAVEN}g/x/a/1/a-1.jar'
        copy = f'{build_app.downloads.MIRROR}g/x/a/1/a-1.jar'
        self.instead(build_app.downloads, refusing=threading.Event())
        self.site.has = {central: OSError('refused'), copy: b'another file'}
        with self.assertRaisesRegex(SystemExit, "isn't the file"):
            build_app.lib(self.line)
        self.assertEqual([x.full_url for x in self.site.asked].count(copy), 1)
        self.assertEqual(list((self.folder / 'libs').iterdir()), [])
        self.site.has[copy] = b'its file'
        self.assertEqual(build_app.lib(self.line).read_bytes(), b'its file')

    def test_a_site_that_is_gone(self) -> None:
        """A site that is gone for a moment is asked again. A file that isn't there never is."""
        with self.assertRaises(OSError):
            build_app.lib('androidx.a:a:1 jar 0')
        self.assertEqual((len(self.site.asked), self.waits), (1, []))
        self.assertIn('dl.google.com', self.site.asked[0].full_url)
        self.site.has[self.site.asked[0].full_url] = OSError('gone')
        with self.assertRaises(OSError):
            build_app.lib('androidx.a:a:1 jar 0')
        self.assertEqual(self.waits, [10, 20, 45])

"""Build the study pane's Android app, to try it.

What tablets get is the package on GitHub, made after every test has passed (package.py).

    python build_app.py            build and sign it, in build/ of the folder for what is tried
                                   (AWAY in where.py)
    python build_app.py --out DIR  build it somewhere else
    python build_app.py --version N  with this version number (for tests)
    python build_app.py --unsigned    without signing it: unsigned.apk
    python build_app.py --sign FILE   sign that one: study.pane.apk
    python build_app.py --measured    one that writes down which of its lines run, for measuring
                                      the tests: measured.apk, with measured.classes/ beside it. It
                                      never goes out
    python build_app.py --parts FILE  what a built app has in it, for comparing two (see parts)

Needs the Android SDK in C:/Android (platforms/android-37.2, build-tools/37.0.0) and a JDK 24 or
newer on the path. No Gradle: it runs aapt2, Kotlin's compiler, javac, R8, zipalign, and apksigner
itself. Kotlin's compiler comes by itself: standards.lock.json in tools/code.standards/ says which
one. The wksht screen uses Google's PDF library: libs.txt names every part of it, with its
fingerprint. The app's pages are the pane's own, put together by build_pages.py with
apps/android/page/tablet.ts and in.vid.ts in place of preload.ts, so a change to the pane's main
screen or its vid player shows in the app at its next build. Each build carries a fingerprint of
everything it was made from, which check compares with the code as it is now.

The app is signed with the key in the keys/ folder of the pane in use, made the first time. Android
only installs an update signed with the same key, so if that folder is lost, the app has to be
removed from the tablet and installed again. It stays out of git, and off the tablet.
"""

import argparse
import concurrent.futures
import contextlib
import hashlib
import os
import re
import secrets
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import build_pages  # it puts the folders of the next three on the path
import downloads
import standards
from where import AWAY, EXE, LIVE, sure

PANE = Path(__file__).resolve().parents[2]
HERE = PANE / 'apps/android'  # the app's own folder
SDK = Path(os.environ.get('ANDROID_HOME', 'C:/Android'))
TOOLS, PLATFORM = SDK / 'build-tools/37.0.0', SDK / 'platforms/android-37.2/android.jar'
KEYS = Path(
    os.environ.get('PANE_KEYS') or LIVE / 'keys'
    # the one key, also for a copy for working on the code. On GitHub's computers the tests make
    # one of their own, and only the last step has this one
)
MEASURES = 'jacoco-agent.properties'  # what only the app has that's built with --measured
# which key that is: the fingerprint Android goes by, and no secret
SIGNER = '17a73818e58abf29c271c6dac5ce4599cea76c040d4c5b36a9bb5b537eddfe9b'
LIBS = SDK / 'pane.libs'  # not in the repo or OneDrive: got again from libs.txt when it's missing
ABIS = ('arm64-v8a', 'x86_64')  # the tablet, and the emulator the app is tested on
SHARED = [
    f
    for d in ('page', 'rules')
    for f in sorted((PANE / 'apps/shared' / d).iterdir())
    if f.is_file()
]  # what the app's pages are made from, with apps/android/page/


def run(*a: Path | int | str) -> str:
    """Run a program, and stop with what it said if it fails."""
    p = subprocess.run([str(x) for x in a], capture_output=True, text=True, check=False)
    if p.returncode:
        sys.exit(f'{Path(str(a[0])).name} failed:\n{p.stdout}{p.stderr}')
    return p.stdout


def jdk(name: str) -> Path:
    """Return a program of the JDK that `java` belongs to."""
    p = subprocess.run(
        ['java', '-XshowSettings:properties', '-version'],
        capture_output=True,
        text=True,
        check=False,
    )
    return (
        Path(sure(re.search(r'java\.home = (.+)', p.stderr))[1].strip()) / 'bin' / f'{name}{EXE}'
    )


def key(keys: Path) -> tuple[Path, Path]:
    """Return the signing key and the file with its password.

    Made once, and never replaced.
    """
    store, pw = keys / 'study.pane.jks', keys / 'password.txt'
    if store.exists() != pw.exists():
        sys.exit(
            f'{keys} has only half of the key. Restore the other file from OneDrive; a new '
            'key could not update the app.'
        )
    if not store.exists():
        keys.mkdir(parents=True, exist_ok=True)
        pw.write_text(secrets.token_urlsafe(24), encoding='ascii')
        try:
            run(
                jdk('keytool'),
                '-genkeypair',
                '-keystore',
                store,
                '-storepass:file',
                pw,
                '-alias',
                'pane',
                '-keyalg',
                'RSA',
                '-keysize',
                '3072',
                '-validity',
                '18250',
                '-dname',
                'CN=Study Pane',
            )
        except SystemExit:
            pw.unlink()  # no key was made, so its password is no use
            raise
        print(f'made a new signing key in {keys}')
    return store, pw


def lib(line: str) -> Path:
    """One part of Google's PDF library, checked against its fingerprint."""
    coord, ext, sha = line.split()
    g, n, v = coord.split(':')
    f = LIBS / f'{g}.{n}-{v}.{ext}'
    if not f.exists():
        LIBS.mkdir(parents=True, exist_ok=True)
        host = (
            'https://dl.google.com/android/maven2'
            if g.startswith(('androidx', 'com.google.android'))
            else 'https://repo1.maven.org/maven2'
        )
        b = downloads.get(f'{host}/{g.replace(".", "/")}/{n}/{v}/{n}-{v}.{ext}')
        if hashlib.sha256(b).hexdigest() == sha:
            tmp = f.with_suffix('.tmp')
            tmp.write_bytes(b)
            tmp.replace(f)
    if not f.exists() or hashlib.sha256(f.read_bytes()).hexdigest() != sha:
        sys.exit(f"{coord} isn't the file libs.txt names")
    return f


def libs() -> list[Path]:
    """Every part of it, got if it isn't here yet.

    Two builds at once would write the same files, so the second waits, and then finds them there.
    """
    lines = [
        x
        for x in (HERE / 'libs.txt').read_text(encoding='utf-8').splitlines()
        if x and not x.startswith('#')
    ]
    LIBS.mkdir(parents=True, exist_ok=True)
    with standards.alone(LIBS / 'get.lock'), concurrent.futures.ThreadPoolExecutor(8) as x:
        return list(x.map(lib, lines))


def unpack(t: Path) -> tuple[list[Path], list[Path], list[str], list[str], dict[str, bytes]]:
    """Return the library's code, screens' parts, rules, and native code, ready for the build."""
    files = libs()
    jars: list[Path] = []
    res: list[Path] = []
    packages: list[str] = []
    rules: list[str] = []
    native: dict[str, bytes] = {}
    for i, f in enumerate(files):
        with zipfile.ZipFile(f) as z:
            names = z.namelist()
            inner = (
                [n for n in names if n == 'classes.jar' or re.fullmatch(r'libs/[^/]+\.jar', n)]
                if f.suffix == '.aar'
                else ['']  # the file itself
            )
            for k, n in enumerate(inner):
                j = t / f'jars/{i:03}.{k}.{f.stem}.jar'
                j.parent.mkdir(exist_ok=True)
                j.write_bytes(z.read(n) if n else f.read_bytes())
                jars.append(j)
                with (
                    zipfile.ZipFile(j) as y
                ):  # what each part asks R8 to leave alone; the ones for this R8 have no "upto"
                    rules += [
                        y.read(m).decode()
                        for m in y.namelist()
                        if re.match(
                            r'META-INF/(proguard|com\.android\.tools/r8(?!.*upto)[^/]*)/.+\.pro$',
                            m,
                        )
                    ]
            if f.suffix == '.jar':
                continue
            rules += [z.read(n).decode() for n in names if n == 'proguard.txt']
            for n in names:
                m = re.fullmatch(r'jni/([^/]+)/(.+\.so)', n)
                if m and m[1] in ABIS:
                    native[f'lib/{m[1]}/{m[2]}'] = z.read(n)
            inres = [n for n in names if n.startswith('res/') and not n.endswith('/')]
            package = sure(
                re.search(r'package="([^"]+)"', z.read('AndroidManifest.xml').decode())
            )[1]
            if 'R.txt' in names and z.read('R.txt').strip():
                packages.append(package)
            if inres:
                d = t / f'res/{i:03}'
                for n in inres:
                    if re.match(
                        r'res/values-(?!v\d|land|sw|w\d|h\d|large|small|xlarge|port|ldrtl)', n
                    ):
                        continue  # other languages, and dark
                    (d / n).parent.mkdir(parents=True, exist_ok=True)
                    (d / n).write_bytes(z.read(n))
                res.append(d)
    return jars, res, packages, rules, native


def page(to: Path) -> None:
    """Put the app's pages in it (tools/build/build_pages.py), without their source maps."""
    build_pages.build(kinds=('android',))
    shutil.copytree(build_pages.BUILT / 'android', to, ignore=shutil.ignore_patterns('*.map'))
    (to / 'made.from').write_text(fingerprint(), encoding='ascii')


def look(res: Path) -> None:
    """Give the app the pages' own colors and corners as its resources.

    So there is one list of them (apps/shared/page/style.css).
    """
    css = (PANE / 'apps/shared/page/style.css').read_text(encoding='utf-8')
    colors = re.findall(r'^\s*--([\w-]+): (#(?:[0-9a-f]{3}){1,2});', css, re.MULTILINE)
    corners = re.findall(r'^\s*--(round|big): (\d+)px;', css, re.MULTILINE)
    if len(colors) < 10 or len(corners) != 2:
        sys.exit("apps/shared/page/style.css changed: look() here can't read its colors")
    lines = [f'  <color name="{n.replace("-", "_")}">{color}</color>' for n, color in colors] + [
        f'  <dimen name="{n}">{px}dp</dimen>' for n, px in corners
    ]
    (res / 'values/look.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        + '\n'.join(lines)
        + '\n</resources>\n',
        encoding='utf-8',
    )


def fingerprint() -> str:
    """One hash of everything the app is made from.

    Line endings don't count: git can change them. Nor does a folder's readme.md, which isn't in
    the app.
    """
    h = hashlib.sha256(build_pages.how().encode())
    for f in [
        *SHARED,
        PANE / 'tools/build/build_app.py',
        *sorted(
            (
                p
                for p in HERE.rglob('*')
                if p.is_file()
                and p.name != 'readme.md'
                and not {'signing', '__pycache__'} & set(p.relative_to(HERE).parts)
            ),
            key=lambda p: p.relative_to(HERE).as_posix(),
        ),
    ]:
        h.update(
            f'{f.relative_to(PANE).as_posix()}\n'.encode() + f.read_bytes().replace(b'\r\n', b'\n')
        )
    return h.hexdigest()


def check(apk: Path) -> str:
    """What's wrong with the built app, in plain words, or nothing."""
    if not apk.exists():
        return 'has not been built'
    try:
        with zipfile.ZipFile(apk) as z:
            made = z.read('assets/page/made.from').decode()
    except (KeyError, zipfile.BadZipFile):
        return 'is from before the check, or damaged'
    return '' if made == fingerprint() else 'is older than its code'


def has_tests(apk: Path) -> bool:
    """Say whether an app is one with the tests that run inside it, so it never goes out."""
    try:
        with zipfile.ZipFile(apk) as z:
            return MEASURES in z.namelist()
    except (OSError, zipfile.BadZipFile):  # it isn't there yet, or it's no app at all
        return False


def parts(apk: Path) -> dict[str, str]:
    """Return { each part of a built app: its hash }.

    Its signature, version, and the parts' order don't count. The same code gives the same parts on
    every computer, so this says whether two apps are the same one.
    """
    out = {}
    with zipfile.ZipFile(apk) as z:
        for n in z.namelist():
            if not re.fullmatch(r'META-INF/[^/]+\.(MF|SF|RSA|EC)', n):
                out[n] = hashlib.sha256(z.read(n)).hexdigest()
    says = run(TOOLS / f'aapt2{EXE}', 'dump', 'xmltree', '--file', 'AndroidManifest.xml', apk)
    out['AndroidManifest.xml'] = hashlib.sha256(
        re.sub(r'(?m)^.*:version(Code|Name)\(.*\n', '', says).encode()
    ).hexdigest()
    return out


def contents(apk: Path) -> str:
    """One hash of all its parts."""
    return hashlib.sha256(
        '\n'.join(f'{n} {h}' for n, h in sorted(parts(apk).items())).encode()
    ).hexdigest()


def version(apk: Path) -> int:
    """Return an app's version number."""
    return int(
        sure(
            re.search(r"versionCode='(\d+)'", run(TOOLS / f'aapt2{EXE}', 'dump', 'badging', apk))
        )[1]
    )


def signer(apk: Path) -> str:
    """Which key an app is signed with."""
    said = run(jdk('java'), '-jar', TOOLS / 'lib/apksigner.jar', 'verify', '--print-certs', apk)
    return str(sure(re.search(r'certificate SHA-256 digest: (\w+)', said))[1])


def sign(plain: Path, to: Path, keys: Path = KEYS) -> None:
    """Sign a built app with the key in this folder."""
    store, pw = key(keys)
    with tempfile.TemporaryDirectory() as t:
        new = Path(t) / 'signed.apk'
        run(
            jdk('java'),
            '-jar',
            TOOLS / 'lib/apksigner.jar',
            'sign',
            '--ks',
            store,
            '--ks-pass',
            f'file:{pw}',
            '--out',
            new,
            plain,
        )
        run(jdk('java'), '-jar', TOOLS / 'lib/apksigner.jar', 'verify', '--Werr', new)
        shutil.copyfile(new, to)


def resources(
    t: Path, manifest: Path, number: int, extra: list[Path], packages: list[str]
) -> None:
    """Make the app's screens' parts, pages, and manifest into a.apk, still without its code.

    What the code calls each of them by is put in gen/, and what R8 has to keep for them in
    views.pro.
    """
    aapt = TOOLS / f'aapt2{EXE}'
    shutil.copytree(HERE / 'res', t / 'ours')
    look(t / 'ours')
    folders = {t / f'{d.name}.zip': d / 'res' for d in extra} | {t / 'res.zip': t / 'ours'}
    with concurrent.futures.ThreadPoolExecutor(6) as x:
        list(x.map(lambda to: run(aapt, 'compile', '--dir', folders[to], '-o', to), folders))
    run(
        *(aapt, 'link', '-I', PLATFORM, '--manifest', manifest, '-A', t / 'assets'),
        *('-o', t / 'a.apk', '--auto-add-overlay', '--java', t / 'gen'),
        *('--version-code', number, '--version-name', time.strftime('%Y.%m.%d %H:%M')),
        *('--extra-packages', ':'.join(sorted(set(packages))), '--proguard', t / 'views.pro'),
        *(x for made in folders for x in ('-R', made)),
    )


def code(t: Path, jars: list[Path]) -> None:
    """Compile the app into classes/, and what aapt2 wrote: the names of the resources, in Java."""
    standards.get_other('kotlin-compiler')
    kotlin = sorted((HERE / 'kotlin').rglob('*.kt'))
    names = [*(t / 'gen').rglob('*.java')]
    to, needs = t / 'classes', [PLATFORM, *jars]
    run(*standards.kotlin([*kotlin, *names], needs, to))
    (t / 'src.txt').write_text('\n'.join(f'"{f.as_posix()}"' for f in names), encoding='utf-8')
    run(
        *(jdk('javac'), '--release', '17', '-nowarn', '-Xlint:-options', '-encoding', 'utf-8'),
        *('-cp', os.pathsep.join(map(str, [*needs, to])), '-d', to, f'@{t / "src.txt"}'),
    )


def compiled() -> list[Path]:
    """Return what the app's code is compiled with, and its own classes: detekt reads those too.

    It's kept until something it's made from changes, and then for as long as anyone uses it:
    another folder of the code may be compiling with it right now. So each use marks it, and only
    what nobody used for a day goes.
    """
    h = hashlib.sha256(PLATFORM.as_posix().encode() + standards.LOCK.read_bytes())
    for f in sorted(
        f
        for part in ('kotlin', 'res', 'AndroidManifest.xml', 'libs.txt')
        for f in (HERE / part, *(HERE / part).rglob('*'))
        if f.is_file()
    ):
        h.update(f.relative_to(HERE).as_posix().encode() + f.read_bytes())
    kept = AWAY / 'build/compiled' / h.hexdigest()[:32]
    if not kept.is_dir():
        kept.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=kept.parent, ignore_cleanup_errors=True) as temporary:
            t, new = Path(temporary) / 'made', Path(temporary) / 'kept'
            (t / 'assets').mkdir(parents=True)
            jars, res, packages, _, _ = unpack(t)
            resources(t, HERE / 'AndroidManifest.xml', 1, res, packages)
            code(t, jars)
            day_ago = time.time() - 24 * 60 * 60
            for old in (*kept.parent.glob('?' * 32), *kept.parent.glob('tmp*')):
                try:
                    unused = old.stat().st_mtime < day_ago
                except FileNotFoundError:  # another run has just removed it
                    continue
                if unused:
                    shutil.rmtree(old, ignore_errors=True)
            new.mkdir()
            for part in ('jars', 'classes'):
                (t / part).replace(new / part)
            try:
                new.replace(kept)
            except OSError:  # another run has put the same there meanwhile
                if not kept.is_dir():
                    raise
    os.utime(kept)  # used now: the time it was made says nothing about that
    return [PLATFORM, *sorted((kept / 'jars').glob('*.jar')), kept / 'classes']


def measured(t: Path, jars: list[Path], to: Path) -> list[str]:
    """Have the app's classes write down what runs (JaCoCo), and keep them as they were in `to`.

    The numbers are read with those.
    """
    agent, cli = standards.other('jacoco-agent'), standards.other('jacoco-cli')
    for name in ('jacoco-agent', 'jacoco-cli'):
        standards.get_other(name)
    shutil.rmtree(to, ignore_errors=True)
    shutil.copytree(t / 'classes', to)
    run(jdk('java'), '-jar', cli, 'instrument', to, '--dest', t / 'measured')
    shutil.rmtree(t / 'classes')
    (t / 'measured').replace(t / 'classes')
    kotlin = [jar for jar in jars if 'kotlin-stdlib' in jar.name]
    made = t / 'measure'
    run(*standards.kotlin([*(HERE / 'measure').rglob('*.kt')], [PLATFORM, agent, *kotlin], made))
    shutil.copytree(made, t / 'classes', dirs_exist_ok=True)
    tests = t / 'inside'
    needs = [PLATFORM, *jars, to]
    sources = [*(PANE / 'tests/integration/android').rglob('*.kt')]
    run(*standards.kotlin(sources, needs, tests))
    shutil.copytree(tests, t / 'classes', dirs_exist_ok=True)
    jars.append(agent)
    return ['-keep class study.pane.measure.** { *; }', '-keep class org.jacoco.** { *; }']


# other ways to pack the addresses in a native library, by their numbers in its list of parts: REL,
# RELR, and Android's own REL, RELA, and RELR
PACKED = {17, 36, 0x6000000F, 0x60000011, 0x6FFFE000}


def registered(library: str, so: bytes) -> set[tuple[str, str]]:
    """Return the methods that native code tells Android it has: each one's name and type.

    It gives a list of them when it's loaded, and Android ends the app when one isn't in its code.
    In the file that's a table: where the name is, where the type is, and where the code is. The
    addresses are read as Android itself does, from what the file says has to be put in when it's
    loaded. A library without JNI_OnLoad has no such table: Android finds its code by its name. One
    that has it, but whose table isn't here or is packed another way, stops the build: half a list
    would let everything through.
    """
    if so[:5] != b'\x7fELF\x02':
        sys.exit(f"{library} isn't a 64-bit library, so what it needs can't be read")
    start, size, count = *struct.unpack_from('<Q', so, 32), *struct.unpack_from('<HH', so, 54)
    parts = [struct.unpack_from('<IIQQQQQQ', so, start + i * size) for i in range(count)]
    loaded = [(at, offset, long) for kind, _, offset, at, _, long, *_ in parts if kind == 1]
    said = {
        tag: value
        for kind, _, offset, _, _, long, *_ in parts
        if kind == 2
        for tag, value in struct.iter_unpack('<QQ', so[offset : offset + long])
    }

    def where(address: int) -> int:
        """Return where in the file an address is, or the file's end when it isn't in it."""
        its = (offset + address - at for at, offset, long in loaded if at <= address < at + long)
        return next(its, len(so))

    def text(address: int) -> str:
        its = where(address)
        return so[its : so.find(b'\0', its)].decode('ascii', 'replace')

    table = where(said.get(7, -1))
    points = {
        at: to
        for at, how, to in struct.iter_unpack('<QQQ', so[table : table + said.get(8, 0)])
        if not how >> 32  # not one that's looked up in another library
    }
    its = {(text(to), text(points[at + 8])) for at, to in points.items() if at + 8 in points}
    methods = {
        (name, kind)
        for name, kind in its
        if re.fullmatch(r'[\w$]+', name) and re.fullmatch(r'\([\w/$;\[]*\)[\w/$;\[]+', kind)
    }
    names = where(said.get(5, -1))  # of what it gives to others, and gets from them
    if b'\0JNI_OnLoad\0' in so[names : names + said.get(10, 0)] and (
        not methods or PACKED & said.keys()
    ):
        sys.exit(
            f"What {library} needs of the app's code couldn't be read, so whether R8 left some of "
            'it out is not known. No app was made. registered() in tools/build/build_app.py has '
            'to learn how this library packs its addresses.'
        )
    return methods


def left_out(made: Path, native: dict[str, bytes]) -> str:
    """Say what isn't in the code R8 made, but has to be for a native library, or nothing.

    Only the libraries that this code loads count. R8 can't see what native code looks up by name,
    and the rules that tell it so aren't always followed.
    """
    with zipfile.ZipFile(made) as z, tempfile.TemporaryDirectory() as t:
        names = [n for n in z.namelist() if n.endswith('.dex')]
        said = ''.join(run(TOOLS / f'dexdump{EXE}', z.extract(n, t)) for n in names)
        codes = [z.read(n) for n in names]
    has = set(
        re.findall(r"name +: '(.+)'\n +type +: '(.+)'\n +access +: \w+ \(.*\bNATIVE\b", said)
    )
    lines = set()  # the same for each kind of processor
    for path, so in native.items():
        file = Path(path).name
        name = file.removeprefix('lib').removesuffix('.so').encode()
        if any(bytes([len(name)]) + name + b'\0' in code for code in codes):
            lines |= {f'  {file}: {" ".join(m)}' for m in registered(file, so) - has}
    return '\n'.join(sorted(lines))


def dex(t: Path, jars: list[Path], native: dict[str, bytes]) -> None:
    """Return the app's code as Android runs it, made small by R8.

    That takes most of a build, so what it made last is kept: with only a page changed, it isn't
    made again. What it's kept by is everything R8 is given. For the same code it should give the
    same thing, but once it left out what the native code needs. So what it made is looked at
    before it's kept, and again each time it's used.

    Another folder of the code may be reading any of it right now. So each use marks it, and only
    what nobody used for a day goes.
    """
    h = hashlib.sha256(TOOLS.name.encode() + PLATFORM.read_bytes())
    for f in sorted((t / 'classes').rglob('*.class')):
        h.update(f.relative_to(t / 'classes').as_posix().encode() + f.read_bytes())
    for f in [HERE / 'keep.pro', t / 'libs.pro', t / 'views.pro', *jars]:
        b = f.read_bytes()
        h.update(
            hashlib.sha256(re.sub(rb'(?m)^#.*$', b'', b) if f.suffix == '.pro' else b).digest()
        )  # its remarks name the folder of this build
    kept = AWAY / 'build/dex' / f'{h.hexdigest()[:32]}.zip'
    # used now: the time it was made says nothing about that
    with contextlib.suppress(FileNotFoundError):
        os.utime(kept)
    if kept.exists() and left_out(kept, native):
        kept.unlink(missing_ok=True)
    if not kept.exists():
        run(
            jdk('java'),
            '-Xmx3g',
            '-cp',
            TOOLS / 'lib/d8.jar',
            'com.android.tools.r8.R8',
            '--release',
            '--min-api',
            '30',
            '--lib',
            PLATFORM,
            '--output',
            t / 'dex.zip',
            '--pg-conf',
            HERE / 'keep.pro',
            '--pg-conf',
            t / 'libs.pro',
            '--pg-conf',
            t / 'views.pro',
            t / 'app.jar',
            *jars,
        )
        if missing := left_out(t / 'dex.zip', native):
            sys.exit(
                'R8 left out what the native code needs, so the app would close by itself:\n'
                f'{missing}\nNo app was made, and nothing of it is kept. Build it again. If it '
                'stays, name the class in apps/android/keep.pro.'
            )
        kept.parent.mkdir(parents=True, exist_ok=True)
        day_ago = time.time() - 24 * 60 * 60
        for old in kept.parent.glob('*'):  # also what an ended build left half made
            try:
                unused = old.stat().st_mtime < day_ago
            except FileNotFoundError:  # another run has just removed it
                continue
            if unused:
                old.unlink(missing_ok=True)
        new = kept.with_suffix(f'.{os.getpid()}')
        shutil.copyfile(t / 'dex.zip', new)
        new.replace(kept)
    else:
        shutil.copyfile(kept, t / 'dex.zip')


def main() -> None:
    """Do what the command line asks for."""
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument('--out', type=Path)
    p.add_argument(
        '--version', type=int, default=int(time.time() // 60)
    )  # minutes, so each build is newer than the last
    p.add_argument('--parts', type=Path)
    p.add_argument('--unsigned', action='store_true')
    p.add_argument('--measured', action='store_true')
    p.add_argument('--sign', type=Path)
    p.add_argument('--libs', action='store_true')  # only get what it's built with
    a = p.parse_args()
    if a.libs:
        for name in ('kotlin-compiler', 'junit'):
            standards.get_other(name)
        return print(len(libs()), "parts of the library are here, and Kotlin's compiler")
    if a.parts:
        print(
            '\n'.join(f'{h} {n}' for n, h in sorted(parts(a.parts).items()))
            + f'\nall of it: {contents(a.parts)}'
        )
        return None
    a.out = (a.out or AWAY / 'build').resolve()
    keys = KEYS
    if a.measured:
        keys = AWAY / 'measure.keys'  # never yours: this app can be looked into
    if a.sign:
        a.out.mkdir(parents=True, exist_ok=True)
        return sign(a.sign, a.out / 'study.pane.apk', keys)
    for f in (TOOLS, PLATFORM):
        if not f.exists():
            sys.exit(
                f'{f} is missing: install the Android SDK packages named at the top of this file'
            )
    if not a.unsigned:
        key(keys)
    with tempfile.TemporaryDirectory() as temporary:
        t = Path(temporary)
        page(t / 'assets/page')
        jars, res, packages, rules, native = unpack(t)
        manifest = HERE / 'AndroidManifest.xml'
        if a.measured:
            its = (
                '<provider android:name="study.pane.measure.Measure" '
                'android:authorities="study.pane.app.measure" android:exported="false" '
                '/>\n  <provider android:name="study.pane.app.Odd" '
                'android:authorities="study.pane.odd" android:exported="false" '
                '/>\n  </application>\n  <instrumentation '
                'android:name="study.pane.app.Inside" android:targetPackage="study.pane.app" />'
            )
            (t / 'AndroidManifest.xml').write_text(
                manifest.read_text(encoding='utf-8').replace('</application>', its),
                encoding='utf-8',
            )
            manifest = t / 'AndroidManifest.xml'
        resources(t, manifest, a.version, res, packages)
        code(t, jars)
        if a.measured:
            rules += measured(t, jars, a.out / 'measured.classes')
        with zipfile.ZipFile(t / 'app.jar', 'w') as z:
            for f in (t / 'classes').rglob('*.class'):
                z.write(f, f.relative_to(t / 'classes').as_posix())
        (t / 'libs.pro').write_text('\n'.join(rules), encoding='utf-8')
        dex(t, jars, native)
        with zipfile.ZipFile(t / 'a.apk', 'a', zipfile.ZIP_DEFLATED) as z:
            with zipfile.ZipFile(t / 'dex.zip') as y:
                for n in y.namelist():
                    if n.endswith('.dex') or n.startswith(
                        'META-INF/services/'
                    ):  # the services are how Kotlin finds Android's main thread
                        z.writestr(n, y.read(n))
            if a.measured:
                z.writestr(MEASURES, 'output=none\nsessionid=app\n')
            for n, so in sorted(native.items()):
                z.writestr(n, so)
        run(TOOLS / f'zipalign{EXE}', '-f', '-P', '16', '4', t / 'a.apk', t / 'b.apk')
        a.out.mkdir(parents=True, exist_ok=True)
        to = a.out / (
            'unsigned.apk' if a.unsigned else 'measured.apk' if a.measured else 'study.pane.apk'
        )
        if a.unsigned:
            shutil.copyfile(t / 'b.apk', to)
        else:
            sign(t / 'b.apk', to, keys)
    print(f'{to}: {to.stat().st_size // 1024} KB, version {a.version}')
    return None


if __name__ == '__main__':
    main()

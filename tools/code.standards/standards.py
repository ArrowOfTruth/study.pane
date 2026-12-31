"""Check the code against the published standards, with the tools everyone uses for that.

    python tools/code.standards/standards.py get      install the tools that are missing
    python tools/code.standards/standards.py check [FOLDER]    every check on that repo. Without a
        name: this one
    python tools/code.standards/standards.py check --only ruff ty    only these checks
    python tools/code.standards/standards.py check [FOLDER] --pushed COMMIT    before a push: the
        files as that commit has them, whatever else is in the folder, with that commit's own
        settings if they're in it. Kotlin's checks take a minute, so they're only run when a commit
        that GitHub doesn't have yet changes what they look at. GitHub runs them all
    python tools/code.standards/standards.py fix [FOLDER]    the layout, and what a tool can
        correct safely
    python tools/code.standards/standards.py coverage [FOLDER] --since COMMIT    how many branches
        the tests reach, by language and by file, and whether that's enough (see below)
    python tools/code.standards/standards.py coverage [FOLDER] --since COMMIT --released    the
        same, and if nothing's wrong, keep these numbers as the last release's
    python tools/code.standards/standards.py coverage [FOLDER] --since COMMIT --list    write the
        list of lines that no test reaches (see below)
    python tools/code.standards/standards.py test     plant a fault for each check, which has to
        find it

Which standard each language goes by, and which rules are off and why, is in the shared rules'
standards.md. The settings are in tools/code.standards/settings/, a file for each tool. The other
repos are checked with the same ones.

Nothing counts as only a warning. An exception is one line, with its reason beside it.

coverage judges what tests/helpers/covered.py measured, and measures nothing itself: run the tests
with that first. It's an error when a language of the repo has fewer than 90 in a hundred of its
branches reached, or less than at the last release, and when a line that's new or changed since
COMMIT, committed or not, is reached by no test (diff-cover). The last release's numbers are in
.github/coverage.at.last.release.json of the repo. Only --released writes that file, which then
goes into a commit: never by hand, so it only ever goes up. After a release, with what the night
measured (tools/release/github.py night brings it here): coverage --since <the last release's
commit> --released. The night itself judges since the last release that was judged (tools/release/
judged.py), and a release takes only code that it found good.

The first release that this judged had old code that no test reaches. Those lines are in
.github/lines.without.a.test.json, for that one release only (the human developer, 2026.12.29): by
file and by what the line says, with how often it's there. It counts since the commit in ONCE, and
since any other one it lets nothing through. It's an error when it has more in it than main's, and
when a line in it is covered now or is gone, so it has to be taken out. coverage --since <that
commit> --list writes it: all of them while main has none, and after that only what's left. The
90% isn't touched by it.

Some of those lines are reached now and then, by chance: when a file happens to go away in the very
moment it's looked at. So a line counts as covered only once each of the last 3 nights that
measured reached it (the human developer, 2026.12.30). In one or two of them: it's named, it stays
in the list, and it's no error. What can't be told is never counted as covered:
- with fewer than 3 such nights known, no line is
- lines that say the same in one file are told apart by their places. One that moved is known again
  by what Git says changed. One that was taken out, while another says the same, can be that one,
  so it counts as missed for as long as a night that missed it is among the 3
- judging the numbers of an earlier night again is no other night
What the earlier nights missed is in NIGHTS, beside what ran (judged.py nights). --tonight FILE
says that this is a new measurement, and writes what it missed. Since the commit in ONCE, where the
list does let lines through, none of this holds: there, one that's reached is an error at once.

The tools are never part of what goes out. npm's are in node_modules/ (package.json), Python's in
an environment of their own (standards.txt), and the rest in the folder for what is only here
(standards.lock.json has where each comes from, and its fingerprint).
"""

import argparse
import concurrent.futures
import contextlib
import dataclasses
import hashlib
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.request
import zipfile
from collections import Counter
from collections.abc import Callable, Generator, Sequence
from pathlib import Path
from types import ModuleType
from typing import TYPE_CHECKING, Any, cast
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
from repo import AWAY, PANE, digest, of_commit

if TYPE_CHECKING:  # covered.py uses this script, so what it has is only named here
    from covered import Files

if sys.platform == 'win32':
    import _winapi
    import msvcrt
else:
    import fcntl

HERE = Path(__file__).resolve().parent
WINDOWS = os.name == 'nt'
MODULES = PANE / 'node_modules'
ENVIRONMENT = AWAY / 'envs/standards'
SCRIPTS = ENVIRONMENT / ('Scripts' if WINDOWS else 'bin')
OTHERS = AWAY / 'standards'
LOCK = HERE / 'standards.lock.json'
NEEDS = HERE / 'standards.txt'
SETTINGS = HERE / 'settings'  # each tool is given the path of its own
STAMP = '.made.from'
LEAST = 90  # of a hundred branches, in each language of each repo (the user, 2026.12.27)
RECORD = '.github/coverage.at.last.release.json'  # what each language had then
LISTED = '.github/lines.without.a.test.json'  # what no test reaches, for one release only
ONCE = '235963c4a3dcb88280d9388f6854e30d53b08f6d'  # the one it counts since: v2026.12.27.1938
MAIN = 'refs/remotes/origin/main'
LAST = 3  # nights in a row that have to reach a listed line before it counts as covered
TAKE_OUT = 'Take it out: --list does'
NIGHTS = 'nights.json'  # what the nights before missed, as judged.py gets it
HUNK = re.compile(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@', re.MULTILINE)
SHARED = (  # the folders of this repo with a script that another repo's can use
    'course.data',
    'tools/build',
    'tools/code.standards',
    'tools/common',
    'tools/release',
    'tests/helpers',
)
COMPILING = threading.Lock()  # two checks read the compiled app, and only one may make it

# Kotlin's compiler and Android Lint still use a part of Java that will go one day
# What detekt says when it can't tell what the code means: then it passes over a lot
GUESSED = 'compiler errors found during analysis'
UNSAFE_IS_KNOWN = '--sun-misc-unsafe-memory-access=allow'
KOTLIN_TARGET = '17'  # which Java's classes Kotlin's are like

# Files that others made, or that a tool writes. Nobody here can correct them.
NOT_OURS = re.compile(r'(^|/)(package-lock|seconds\.per\.test|updates\.held)\.json$|^notices/')

# What the shared scripts write into a course, and which one does. It's theirs to lay out. Not here
# is what a person writes: the course's own script, its workflow, and course.json
WRITTEN = {
    r'^agent/.+\.deps\.json$': 'deps.py',
    r'^agent/.+\.moments\.json$': 'moments.py',
    r'^agent/.+\.places\.json$': 'places.py',
    r'^agent/.+\.times\.json$': 'answer_times.py',
    r'^agent/.+\.figures\.json$': 'wksht_tools.py, which begins it and adds to it',
    r'^agent/course/sources\.json$': 'sources.py',
    r'^agent/course/slide\.tests\.json$': 'slide_tests.py',
    r'^agent/course/transcript\.tests\.json$': 'transcript_tests.py',
    r'^agent/course/wksht\.tests\.json$': 'wksht_tests.py',
    r'^product/.+\.html$': 'the builders of the study guides and the maps',
}
NOBODYS = re.compile('|'.join([NOT_OURS.pattern, *WRITTEN]))

# What Kotlin's checks look at, and what decides what they say
KOTLINS = ('ktfmt', 'detekt', 'lint')
KOTLIN = re.compile(
    r'\.kts?$|^apps/android/(?!page/)|^tools/build/build_app\.py$|^tools/code\.standards/'
)

# How each tool is told that a line is an exception, and what a reason looks like after it.
EXCEPTIONS = re.compile(
    r"""
      (?P<python>\#\s*(?:noqa|ty:\s*ignore|type:\s*ignore|pragma:\s*no\s+cover)[^#\n]*)
    | (?P<script>(?:oxlint|eslint)-disable[\w-]*[^\n*]*)
    | (?P<types>@ts-expect-error[^\n]*)
    | (?P<style>stylelint-disable[\w-]*[^\n*]*)
    | (?P<page>\[html-validate-disable[^\]]*\])
    | (?P<layout>prettier-ignore[^\n]*)
    | (?P<kotlin>@(?:file:)?Suppress(?:Lint)?\([^)]*\))
    | (?P<android>\btools:ignore=)
    """,
    re.VERBOSE,
)
REASON = re.compile(r'(--|//|:\s*[^\d\s]|\#|\().*\w{3,}.*\s+\w+')
BESIDE = re.compile(r'[^\n]*//.*\w{3,}.*\s+\w+')  # after Kotlin's, whose own ( is no reason
ABOVE = re.compile(r'<!--(?:(?!-->).)*\w{3,}(?:(?!-->).)*\s+\w+(?:(?!-->).)*-->\s*$', re.DOTALL)


@dataclasses.dataclass(frozen=True)
class Check:
    """One tool, the files it looks at, and how it's started."""

    name: str
    standard: str
    files: re.Pattern[str]
    command: Callable[[Path, list[str]], list[list[str]]]
    fix: Callable[[Path, list[str]], list[list[str]]] | None = None


def fingerprint(file: Path) -> str:
    """Give a file's SHA-256."""
    return hashlib.sha256(file.read_bytes()).hexdigest()


def run(command: Sequence[str | Path], at: Path) -> tuple[int, str]:
    """Run a command in a folder. Give how it ended, and all it said."""
    ended = subprocess.run(
        [str(part) for part in command],
        cwd=at,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding='utf-8',
        errors='replace',
        env={
            **os.environ,
            'NO_COLOR': '1',
            'PYTHONUTF8': '1',
            'JAVA_OPTS': UNSAFE_IS_KNOWN,
            'OXLINT_TSGOLINT_PATH': by_types(),
        },
        check=False,
    )
    return ended.returncode, ended.stdout


def by_types() -> str:
    """Give the program that Oxlint asks about types. By itself it's only found from this repo."""
    return str(next(MODULES.glob('@oxlint-tsgolint/*/tsgolint*'), 'tsgolint'))


# ---- where each tool is


def lock() -> dict[str, dict[str, str]]:
    """Read where the tools come from that are in neither npm nor PyPI."""
    return cast('dict[str, dict[str, str]]', json.loads(LOCK.read_text(encoding='utf-8')))


def other(name: str) -> Path:
    """Give where such a tool's file is kept."""
    said = lock()[name]
    return OTHERS / said['url'].format(version=said['version']).rsplit('/', 1)[1]


def kotlinc() -> Path:
    """Give the folder with Kotlin's compiler, which comes packed."""
    return OTHERS / other('kotlin-compiler').stem


def actionlint() -> Path:
    """Give actionlint's program, which comes packed."""
    return OTHERS / ('actionlint.exe' if WINDOWS else 'actionlint')


def npm(package: str, script: str) -> list[str]:
    """Give the command for a tool from npm: its own script, started by Node."""
    return ['node', str(MODULES / package / script)]


def python(name: str) -> str:
    """Give a program of the tools' own Python environment."""
    return str(SCRIPTS / (f'{name}.exe' if WINDOWS else name))


# ---- getting them


def stale(folder: Path, *made_from: Path) -> str:
    """Give the fingerprint a folder should have been made from, or nothing if it was."""
    wanted = '\n'.join(fingerprint(file) for file in made_from)
    stamp = folder / STAMP
    same = stamp.is_file() and stamp.read_text(encoding='ascii') == wanted
    return '' if same else wanted


def finish(code: int, said: str, what: str) -> None:
    """Stop with an error if getting something failed."""
    if code:
        sys.exit(f'{what} could not be installed:\n{said[-2000:]}')


@contextlib.contextmanager
def alone(file: Path) -> Generator[None]:
    """Wait until no other program holds this file, and hold it meanwhile.

    The system lets go of it when the program ends, however that ends.
    """
    with file.open('ab') as held:
        if sys.platform == 'win32':
            while True:
                try:
                    msvcrt.locking(held.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError:  # another one has it
                    time.sleep(0.5)
        else:
            fcntl.flock(held, fcntl.LOCK_EX)
        yield


def get_npm() -> None:
    """Install npm's, exactly as package-lock.json has them. None of their scripts are run.

    Two at once would remove each other's files, so the second waits, and then finds them there.
    """
    if not stale(MODULES, PANE / 'package-lock.json'):
        return
    with alone(MODULES.with_name('node_modules.lock')):
        install_npm()


def install_npm() -> None:
    """Install them, unless another program just did."""
    wanted = stale(MODULES, PANE / 'package-lock.json')
    if wanted:
        program = shutil.which('npm')
        if program is None:
            sys.exit('npm is missing. It comes with Node.js.')
        quiet = ('--ignore-scripts', '--no-audit', '--no-fund')
        finish(*run([program, 'ci', *quiet], PANE), 'The tools from npm')
        (MODULES / STAMP).write_text(wanted, encoding='ascii')


def get_python() -> None:
    """Install Python's in an environment of their own. The second of two at once waits, too."""
    if not stale(ENVIRONMENT, NEEDS):
        return
    ENVIRONMENT.parent.mkdir(parents=True, exist_ok=True)
    with alone(ENVIRONMENT.with_name(f'{ENVIRONMENT.name}.lock')):
        install_python()


def install_python() -> None:
    """Install them, unless another program just did."""
    wanted = stale(ENVIRONMENT, NEEDS)
    if wanted:
        finish(*run([sys.executable, '-m', 'venv', ENVIRONMENT], PANE), "The tools' environment")
        install = [python('python'), '-m', 'pip', 'install', '-q', '--disable-pip-version-check']
        # only what the list names: what's in it has waited (updates.py), and another part hasn't
        finish(*run([*install, '--no-deps', '-r', NEEDS], PANE), "Python's tools")
        finish(*run([python('python'), '-m', 'pip', 'check'], PANE), "What Python's tools need")
        (ENVIRONMENT / STAMP).write_text(wanted, encoding='ascii')


def download(url: str) -> bytes:
    """Get what's at an address, again after a while if the connection fails."""
    for wait in (5, 15, 45):
        try:
            with urllib.request.urlopen(url, timeout=120) as answer:  # noqa: S310 - only what standards.lock.json names
                return bytes(answer.read())
        except OSError as wrong:
            print(f'{url}: {wrong}. Trying again in {wait} seconds', flush=True)
            time.sleep(wait)
    with urllib.request.urlopen(url, timeout=120) as answer:  # noqa: S310 - the same
        return bytes(answer.read())


def get_other(name: str) -> None:
    """Download one of the rest, unless the right one is here already.

    Two at once would write the same file, so the second waits, and then finds it there.
    """
    OTHERS.mkdir(parents=True, exist_ok=True)
    with alone(OTHERS / f'{name}.lock'):
        install_other(name)


def install_other(name: str) -> None:
    """Download it, unless another program just did."""
    said, file = lock()[name], other(name)
    if not file.is_file() or fingerprint(file) != said['sha256']:
        url = said['url'].format(version=said['version'])
        content = download(url)
        if hashlib.sha256(content).hexdigest() != said['sha256']:
            sys.exit(f"{url} isn't the file that standards.lock.json names")
        part = file.with_suffix('.part')
        part.write_bytes(content)
        part.replace(file)
    if name == 'kotlin-compiler' and not kotlinc().is_dir():
        with tempfile.TemporaryDirectory(dir=OTHERS, ignore_cleanup_errors=True) as folder:
            with zipfile.ZipFile(file) as packed:
                packed.extractall(folder)  # noqa: S202 - its fingerprint was just checked
            (Path(folder) / 'kotlinc').rename(kotlinc())
    if name.startswith('actionlint'):
        program = actionlint()
        if file.suffix == '.zip':
            with zipfile.ZipFile(file) as packed:
                content = packed.read(program.name)
        else:
            with tarfile.open(file) as packed:
                held = packed.extractfile(program.name)
                content = held.read() if held else b''
        # Windows refuses to write a program that runs, as another repo's check can have it do
        if not program.is_file() or program.read_bytes() != content:
            program.write_bytes(content)
            program.chmod(0o755)


def get(*, kotlin: bool = True) -> None:
    """Install what's missing, all at once. kotlin: also what only Kotlin's checks need.

    Two repos can be pushed at the same moment, so the second waits, and then finds it all there.
    """
    not_here = 'actionlint-linux' if WINDOWS else 'actionlint-windows'
    names = [name for name in lock() if name != not_here]
    if not kotlin:
        names = [name for name in names if name.startswith('actionlint')]
    OTHERS.mkdir(parents=True, exist_ok=True)
    with alone(OTHERS / 'get.lock'), concurrent.futures.ThreadPoolExecutor(8) as pool:
        jobs = [pool.submit(get_npm), pool.submit(get_python)]
        jobs += [pool.submit(get_other, name) for name in names]
        for job in jobs:
            job.result()


# ---- what each check runs


def places(at: Path) -> list[str]:
    """Give the folders a repo's scripts import each other from, for ty."""
    found = sorted({file.parent for file in ours(at, re.compile(r'\.py$'))})
    shared = [PANE / folder for folder in SHARED] if at != PANE else []
    if at != PANE:  # and a course's script uses the ones that all courses share
        shared += PANE.parent.glob('*/.claude/scripts')
        shared += PANE.parent.glob('.claude/scripts')  # on GitHub, this repo is inside that one
    return [part for folder in [*found, *shared] for part in ('--extra-search-path', str(folder))]


def platform(at: Path) -> list[str]:
    """Give which system ty takes the code to be for: this repo's runs on each, so the one it's on.

    The other repos' scripts are for Windows alone, also when a container checks them.
    """
    return [] if at == PANE else ['--python-platform', 'win32']


def with_friends(classpath: Sequence[Path]) -> list[str]:
    """Give the options for reaching into what others call internal.

    The tests reach into the app's own classes, which are in folders. And the wksht screen reaches
    into a few parts of Google's PDF library: Java never minded, and Kotlin does, unless it's named
    as a friend. All of that library is marked as experimental, and Kotlin wants to be told that
    this is known.
    """
    pdf = [jar for jar in classpath if '.androidx.pdf.' in jar.name]
    friends = [*pdf, *(folder for folder in classpath if folder.suffix != '.jar')]
    return [
        *([f'-Xfriend-paths={",".join(map(str, friends))}'] if friends else []),
        *(['-opt-in=androidx.pdf.ExperimentalPdfApi'] if pdf else []),
    ]


def kotlin(files: Sequence[str | Path], classpath: Sequence[Path], to: Path) -> list[str]:
    """Give the command that compiles Kotlin, with every warning as an error.

    The files can be Java's too, as aapt2 writes them: those are read, and compiled by javac.
    """
    listed = to.with_suffix('.txt')  # a command can only be so long
    listed.write_text('\n'.join(f'"{Path(file).as_posix()}"' for file in files), encoding='utf-8')
    return [
        *(
            'java',
            '-Xmx2g',
            UNSAFE_IS_KNOWN,
            '-cp',
            str(kotlinc() / 'lib/kotlin-compiler.jar'),
        ),
        'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
        *('-Werror', '-Wextra', '-no-stdlib', '-no-reflect', '-no-jdk'),
        *(
            '-jvm-target',
            KOTLIN_TARGET,
            '-cp',
            os.pathsep.join(map(str, classpath)),
            '-d',
            str(to),
        ),
        *with_friends(classpath),
        f'@{listed}',
    ]


def builder() -> ModuleType:
    """Give the script that builds the app. It uses this one too, so it's not at the top."""
    sys.path.insert(0, str(PANE / 'tools/build'))
    return importlib.import_module('build_app')


def lint(at: Path, files: list[str]) -> list[list[str]]:
    """Give the command for Android Lint, which is told what the app is made of in a file.

    It's a part of Android's own tools. Whoever builds with Gradle gets such a file from that.
    """
    app = builder()
    with COMPILING:
        compiled = app.compiled()[1:] if at == PANE else []
    folder = Path(files[0]).parent
    parts = [('manifest', 'file', Path(files[0]))]
    parts += [('resource', 'file', file) for file in sorted((at / folder / 'res').rglob('*.*'))]
    parts += [('src', 'file', file) for file in sorted((at / folder / 'kotlin').rglob('*.kt'))]
    parts += [('classpath', 'jar', part) for part in compiled]
    root = ET.Element('project')
    ET.SubElement(root, 'sdk', dir=app.SDK.as_posix())
    ET.SubElement(root, 'root', dir=at.as_posix())
    number = re.sub(r'\D*(\d+).*', r'\1', app.PLATFORM.parent.name)
    module = {'name': 'app', 'android': 'true', 'compile-sdk-version': number}
    its = ET.SubElement(root, 'module', module)
    for name, kind, file in parts:
        ET.SubElement(its, name, {kind: (at / file).as_posix()})
    listed = AWAY / 'build' / f'lint.{hashlib.sha256(str(at).encode()).hexdigest()[:8]}.xml'
    listed.parent.mkdir(parents=True, exist_ok=True)
    ET.ElementTree(root).write(listed, encoding='utf-8')
    program = app.SDK / 'cmdline-tools/latest/bin' / ('lint.bat' if WINDOWS else 'lint')
    options = ('-Wall', '-Werror', '--exitcode', '--offline', '--quiet', '--nolines')
    settings = ('--config', str(SETTINGS / 'lint.xml'))
    return [[str(program), '--project', str(listed), *settings, *options]]


def detekt(at: Path, files: list[str]) -> list[list[str]]:
    """Give the command for detekt, which has to know what the code it reads is compiled with."""
    classpath = [kotlinc() / 'lib/kotlin-stdlib.jar']
    if at == PANE:
        with COMPILING:
            app = builder().compiled()
        classpath = [other('junit'), other('jacoco-agent'), *app]
    settings = SETTINGS / 'detekt.yml'
    friends = with_friends(classpath)
    # The tests' stand-ins would be taken for the real classes everywhere else. The app's tests use
    # Android's of the syncing's, and not the app's own parts of those
    all_of = {file: file.replace('\\', '/') for file in files}
    apart = re.compile(
        r'(^|/)tests/(unit/android|integration/syncing|helpers/android\.stand\.ins)/'
    )
    app_too = re.compile(r'(^|/)tests/(unit/android|helpers/android\.stand\.ins)/')
    sync = re.compile(r'(^|/)tests/(integration/syncing|helpers/android\.stand\.ins)/')
    parts = [
        [file for file, name in all_of.items() if not apart.search(name)],
        [file for file, name in all_of.items() if app_too.search(name)],
        [file for file, name in all_of.items() if sync.search(name)],
    ]
    return [
        [
            *java('detekt'),
            *('--all-rules', '--build-upon-default-config', '--config', str(settings)),
            *('--fail-on-severity', 'info', '--analysis-mode', 'full', '--parallel'),
            *('--jvm-target', KOTLIN_TARGET, '--classpath', os.pathsep.join(map(str, classpath))),
            *('--input', os.pathsep.join(part)),
            *(['--', *friends] if friends else []),
        ]
        for part in parts
        if part
    ]


def java(name: str, *a: str) -> list[str]:
    """Give the command for a tool that's one .jar."""
    return ['java', *a, '-jar', str(other(name))]


def measuring(what: str) -> list[str]:
    """Give Java's option for writing down what runs of the app, if it's asked for (covered.py)."""
    to = os.environ.get('PANE_MEASURED')
    if to is None:
        return []
    get_other('jacoco-agent')
    file = Path(to) / f'kotlin/{what}.{os.getpid()}.exec'
    return [f'-javaagent:{other("jacoco-agent")}=destfile={file},includes=study.pane.app.*']


def prettier() -> list[str]:
    """Give the command for Prettier with its settings."""
    settings = ('--config', str(SETTINGS / 'prettier.json'), '--ignore-path', os.devnull)
    return [*npm('prettier', 'bin/prettier.cjs'), '--log-level=warn', *settings]


RUFF = ('--config', str(SETTINGS / 'ruff.toml'))
TY = ('--config-file', str(SETTINGS / 'ty.toml'))
CHECKS = (
    Check(
        'ruff',
        'PEP 8 and PEP 257: mistakes and descriptions',
        re.compile(r'\.py$'),
        lambda _, files: [[python('ruff'), 'check', *RUFF, *files]],
        lambda _, files: [[python('ruff'), 'check', '--fix', *RUFF, *files]],
    ),
    Check(
        'ruff-format',
        'PEP 8: layout',
        re.compile(r'\.py$'),
        lambda _, files: [[python('ruff'), 'format', '--check', *RUFF, *files]],
        lambda _, files: [[python('ruff'), 'format', *RUFF, *files]],
    ),
    Check(
        'ty',
        'PEP 484: types',
        re.compile(r'\.py$'),
        lambda at, files: [
            [python('ty'), 'check', '--error-on-warning', *TY, *platform(at), *places(at), *files]
        ],
    ),
    Check(
        'typescript',
        'types, in the strict mode',
        re.compile(r'(^|/)tsconfig[^/]*\.json$|\.ts$'),
        lambda _, files: [
            [*npm('typescript', 'bin/tsc'), '-p', file] for file in files if file.endswith('.json')
        ],
    ),
    Check(
        'oxlint',
        "Google's guide for JavaScript and TypeScript: mistakes",
        re.compile(r'\.(ts|js|mjs|cjs)$'),
        lambda _, files: [
            [
                *npm('oxlint', 'bin/oxlint'),
                *('-c', str(SETTINGS / 'oxlint.json')),
                *('--deny-warnings', '--report-unused-disable-directives'),
                *(['--type-aware'] if any(file.endswith('.ts') for file in files) else []),
                *files,
            ]
        ],
        lambda _, files: [
            [
                *npm('oxlint', 'bin/oxlint'),
                *('-c', str(SETTINGS / 'oxlint.json'), '--fix'),
                *files,
            ]
        ],
    ),
    Check(
        'prettier',
        "Google's guides for JavaScript, HTML, and CSS: layout",
        # the made-up courses' maps and guides stay as their builders write them
        re.compile(r'^(?!.*made\.up/pages/).*\.(ts|js|mjs|cjs|css|html|json|ya?ml)$'),
        lambda _, files: [[*prettier(), '--check', *files]],
        lambda _, files: [[*prettier(), '--write', *files]],
    ),
    Check(
        'stylelint',
        "Google's CSS guide",
        re.compile(r'\.css$'),
        lambda _, files: [
            [
                *npm('stylelint', 'bin/stylelint.mjs'),
                *('--config', str(SETTINGS / 'stylelint.json'), '--max-warnings=0'),
                *files,
            ]
        ],
        lambda _, files: [
            [
                *npm('stylelint', 'bin/stylelint.mjs'),
                *('--config', str(SETTINGS / 'stylelint.json'), '--fix'),
                *files,
            ]
        ],
    ),
    Check(
        'html-validate',
        "Google's HTML guide, and WHATWG's standard",
        re.compile(r'\.html$'),
        lambda _, files: [
            [
                *npm('html-validate', 'bin/html-validate.mjs'),
                *('--config', str(SETTINGS / 'html.validate.json'), '--max-warnings=0'),
                *files,
            ]
        ],
    ),
    Check(
        'ktfmt',
        "Google's Kotlin guide: layout",
        re.compile(r'\.kts?$'),
        lambda _, files: [
            [*java('ktfmt'), '--google-style', '--dry-run', '--set-exit-if-changed', *files]
        ],
        lambda _, files: [[*java('ktfmt'), '--google-style', *files]],
    ),
    Check(
        'detekt',
        "Google's Kotlin guide: mistakes, names, and descriptions",
        re.compile(r'\.kts?$'),
        detekt,
    ),
    Check(
        'lint',
        "Android's own rules, on the app as a whole",
        re.compile(r'(^|/)apps/android/AndroidManifest\.xml$'),
        lint,
    ),
    Check(
        'actionlint',
        "GitHub's workflow syntax",
        re.compile(r'^\.github/workflows/[^/]+\.ya?ml$'),
        lambda _, files: [[str(actionlint()), '-no-color', *files]],
    ),
    Check(
        'zizmor',
        "security of GitHub's workflows",
        re.compile(r'^\.github/(workflows|actions/.+)/[^/]+\.ya?ml$'),
        lambda _, files: [
            [
                python('zizmor'),
                *('--offline', '--no-progress', '--persona', 'pedantic'),
                *('--config', str(SETTINGS / 'zizmor.yml')),
                *files,
            ]
        ],
    ),
)
REASONS = 'reasons'
WORKFLOWS = 'workflows'
WORDS, DAYS = 6, 14  # of a workflow's name, and for what a run keeps (the user, 2026.12.29)
GITHUBS = re.compile(r'(actions|github)/')  # actions that GitHub itself makes
REVIEWED = re.compile(
    r"@[0-9a-f]{40}['\"]? +# not GitHub's: by .*\w.*, approved \d{4}\.\d\d\.\d\d\b"
)


# ---- checking


def top(at: Path) -> Path:
    """Give the folder a repo's files are in. A course's history is in another one."""
    code, said = run(['git', 'rev-parse', '--show-toplevel'], at)
    if code:
        sys.exit(f'{at} is not a repo: {said}')
    return Path(said.strip()).resolve()


def ours(at: Path, which: re.Pattern[str]) -> list[Path]:
    """Give the files of a repo that were written here and have such a name."""
    listed = ('ls-files', '-z', '-co', '--exclude-standard')
    code, said = run(['git', '-c', 'core.quotepath=off', *listed], at)
    if code:
        sys.exit(f'{at} is not a repo: {said}')
    names = sorted({name for name in said.split('\0') if name and not NOBODYS.search(name)})
    root = top(at)
    return [root / name for name in names if which.search(name) and (root / name).is_file()]


def named(at: Path, files: list[Path]) -> list[str]:
    """Give files as the tools are told them: from the repo's top, with forward slashes."""
    return [file.relative_to(at).as_posix() for file in files]


def explained(text: str, found: re.Match[str]) -> bool:
    """Say whether an exception has its reason: beside it, and in Android's XML right above."""
    if found['kotlin']:
        return BESIDE.match(text, found.end()) is not None
    if found['android']:  # a comment can't be inside a tag, so it's before the whole of it
        return ABOVE.search(text[: text.rindex('<', 0, found.start())]) is not None
    rest = text[found.start() + 1 :].split('\n', 1)[0]
    return REASON.search(rest) is not None


def unexplained(at: Path) -> str:
    """Find every exception without a reason."""
    wrong: list[str] = []
    root = top(at)
    for file in ours(at, re.compile(r'\.(py|ts|js|mjs|css|html|xml|kts?|ya?ml)$')):
        if file == Path(__file__).resolve():
            continue  # it has the patterns themselves
        text = file.read_text(encoding='utf-8')
        for found in EXCEPTIONS.finditer(text):
            if not explained(text, found):
                name = file.relative_to(root).as_posix()
                number = text.count('\n', 0, found.start()) + 1
                line = text.splitlines()[number - 1].strip()
                wrong.append(f'{name}:{number}: an exception without its reason: {line}')
    return '\n'.join(wrong)


def workflow_faults(at: Path) -> str:
    """Find what breaks our own rules for GitHub's workflows, which no tool knows.

    Whether a repo itself keeps its runs for 14 days is a setting of it. No key that a workflow can
    have may read that one, so the hook before a push asks for it (the shared commits.py).
    """
    wrong: list[str] = []
    root = top(at)
    for file in ours(at, re.compile(r'^\.github/(workflows|actions/.+)/[^/]+\.ya?ml$')):
        name, text = file.relative_to(root).as_posix(), file.read_text(encoding='utf-8')
        said = re.search(r'(?m)^name:\s*(.*?)\s*(?: #.*)?$', text)
        title = said[1].strip('\'"') if said else ''
        if '/workflows/' in name and not 0 < len(title.split()) <= WORDS:
            wrong.append(f'{name}: its name has to be there, in at most {WORDS} words: "{title}"')
        for number, line in enumerate(text.splitlines(), 1):
            uses = re.match(r'\s*(?:- )?[\'"]?uses[\'"]?:\s*[\'"]?(?P<it>[^\s\'"]+)', line)
            it = uses['it'] if uses else './'
            known = it.startswith('./') or GITHUBS.match(it) is not None
            if not known and not REVIEWED.search(line):
                wrong.append(
                    f"{name}:{number}: {it} isn't GitHub's own. It needs the human "
                    "developer's review, its full commit, and beside it: # not GitHub's: by "
                    '<who>, approved <YYYY.MM.DD>'
                )
            days = re.match(r'\s*[\'"]?retention-days[\'"]?:\s*(.*?)\s*(?: #.*)?$', line)
            asked = days[1].strip('\'"') if days else '1'
            if not asked.isdecimal() or not 0 < int(asked) <= DAYS:
                wrong.append(f'{name}:{number}: at most {DAYS} days, as a number: {line.strip()}')
        for step in re.split(r'(?m)^\s*- (?=[\w\'"]+:)', text):
            if 'actions/upload-artifact@' in step and 'retention-days' not in step:
                first = step.splitlines()[0]
                wrong.append(f'{name}: it has to say for how many days (retention-days): {first}')
    return '\n'.join(wrong)


# the checks that no tool has, and what each is about
OWN: dict[str, tuple[str, Callable[[Path], str]]] = {
    REASONS: ('every exception says why', unexplained),
    WORKFLOWS: ("our own rules for GitHub's workflows", workflow_faults),
}


def untyped(root: Path, files: list[str]) -> list[str]:
    """Give the .ts files that no tsconfig.json takes in: tsc says nothing of those."""
    had = set()
    for file in files:
        if file.endswith('.json'):
            command = [*npm('typescript', 'bin/tsc'), '-p', file, '--listFilesOnly']
            had |= {Path(line).resolve() for line in run(command, root)[1].splitlines()}
    return [
        f'{file}: no tsconfig.json takes it in, so nothing looks at its types'
        for file in files
        if file.endswith('.ts') and (root / file).resolve() not in had
    ]


def look(check: Check, at: Path) -> tuple[bool, str]:
    """Run one check on a repo. Give whether all is well, and what was said if not."""
    root = top(at)
    files = named(root, ours(at, check.files))
    commands = check.command(at, files) if files else []
    with concurrent.futures.ThreadPoolExecutor() as pool:
        ended = pool.map(run, commands, [root] * len(commands))
        said = [text for code, text in ended if code or GUESSED in text]
    if check.name == 'typescript':
        said += untyped(root, files)
    return not said, '\n'.join(said)


def check_all(at: Path, only: Sequence[str]) -> bool:
    """Run the checks on a repo, all at once, and say how each went."""
    chosen = [check for check in CHECKS if not only or check.name in only]
    wrong = 0
    with concurrent.futures.ThreadPoolExecutor(os.cpu_count() or 4) as pool:
        jobs = [(check, pool.submit(look, check, at)) for check in chosen]
        for check, job in jobs:
            well, said = job.result()
            print(f'{"ok   " if well else "ERROR"} {check.name}: {check.standard}', flush=True)
            if not well:
                wrong += 1
                print('\n'.join(f'    {line}' for line in said.splitlines()), flush=True)
    for name, (about, look_for) in OWN.items():
        if only and name not in only:
            continue
        said = look_for(at)
        wrong += bool(said)
        print(f'{"ERROR" if said else "ok   "} {name}: {about}')
        if said:
            print('\n'.join(f'    {line}' for line in said.splitlines()))
    return not wrong


def link(at: Path, to: Path) -> None:
    """Have a folder be found in a second place too, without copying it."""
    if sys.platform == 'win32':
        _winapi.CreateJunction(str(to), str(at))  # for a link, Windows wants more rights
    else:
        at.symlink_to(to)


def check_pushed(at: Path, commit: str, only: Sequence[str]) -> bool:
    """Check the files of a commit, in a folder of their own. Give whether all is well."""
    new = ('log', '--format=', '--name-only', '-z', '-m', commit, '--not', '--remotes=origin')
    kotlin = any(KOTLIN.search(name) for name in git(at, *new).split('\0'))
    names = [check.name for check in CHECKS if kotlin or check.name not in KOTLINS] + [*OWN]
    names = [name for name in names if not only or name in only]
    itself = Path(__file__).resolve().relative_to(PANE).as_posix()
    here = ('-C', str(at))
    its_own = bool(git(at, 'ls-tree', commit, '--', f':(top){itself}'))

    def wanted(name: str) -> bool:
        return its_own or any(check.files.search(name) for check in CHECKS)

    AWAY.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(
        dir=AWAY, prefix='pushed.', ignore_cleanup_errors=True
    ) as folder:
        to = Path(folder).resolve() / 'code'
        to.mkdir()
        for name, content in of_commit(here, commit, wanted):
            (to / name).parent.mkdir(parents=True, exist_ok=True)
            (to / name).write_bytes(content)
        git(to, 'init', '-q')
        git(to, '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', 'add', '-Af', '.')
        if not its_own:
            get(kotlin=kotlin)
            return check_all(to, names)
        modules = to / MODULES.name
        if not stale(MODULES, to / 'package-lock.json'):
            link(modules, MODULES)
        try:
            command = [sys.executable, '-X', 'utf8', str(to / itself), 'check', '--only', *names]
            where = {**os.environ, 'PANE_AWAY': str(AWAY)}
            return not subprocess.run(command, cwd=to, env=where, check=False).returncode
        finally:
            if modules.is_symlink() or modules.is_junction():
                modules.unlink()  # only the link, before the folder around it goes


def fix_all(at: Path, only: Sequence[str]) -> None:
    """Have the tools correct what they can. One after the other: they write the same files."""
    root = top(at)
    for check in CHECKS:
        if check.fix and (not only or check.name in only):
            files = named(root, ours(at, check.files))
            for command in check.fix(at, files) if files else []:
                run(command, root)
            print(f'done  {check.name}')


# ---- what the tests reach


def measurer() -> ModuleType:
    """Give the script that measures. It uses this one too, so it's not at the top."""
    sys.path.insert(0, str(PANE / 'tests/helpers'))
    return importlib.import_module('covered')


def git(at: Path, *a: str) -> str:
    """Ask Git about a repo. Only what it answers: its warnings aren't part of that."""
    ended = subprocess.run(
        ['git', '-c', 'core.quotepath=off', *a],
        cwd=at,
        capture_output=True,
        text=True,
        encoding='utf-8',
        check=False,
    )
    if ended.returncode:
        sys.exit(f'git {a[0]}: {ended.stderr.strip()}')
    return ended.stdout


def changed(at: Path, since: str) -> list[str]:
    """Give the files with lines that are new or changed since a commit, committed or not."""
    base = git(at, 'merge-base', since, 'HEAD').strip()
    said = iter(git(at, 'diff', '--numstat', '-z', '--find-renames', base).split('\0'))
    names = []
    for one in said:
        if one:
            new, _, name = one.split('\t')
            if not name:  # renamed: the old name and the new one come by themselves
                next(said)
                name = next(said)
            if new not in {'0', '-'}:  # nothing new in it, or not text
                names.append(name)
    listed = git(top(at), 'ls-files', '-z', '--others', '--exclude-standard')
    return sorted({*names, *filter(None, listed.split('\0'))})


def hundredths(ran: int, all_: int) -> int:
    """Give how much of all that is, in hundredths of one in a hundred, rounded down.

    Down, so that 89.999 in a hundred is never taken for 90.
    """
    return 10000 * ran // all_ if all_ else 10000


def too_few(
    reached: dict[str, tuple[int, int]], has: set[str], released: dict[str, float]
) -> list[tuple[str, bool]]:
    """Judge each language's branches. Give what's to be said, and whether it's an error.

    reached: for each language that was measured, how many branches ran, and how many there are.
    has: the languages the repo has code in. released: what the last release had of each.
    """
    said = []
    for language in sorted(has | set(reached)):
        if language not in reached:
            said.append((f'{language}: nothing was measured of it, so none of it counts', True))
            continue
        ran, all_ = reached[language]
        part = hundredths(ran, all_)
        last = round(100 * released.get(language, 0))
        why = []
        if part < 100 * LEAST:
            why.append(f'{LEAST}% is the least: {-(-LEAST * all_ // 100) - ran} more to reach')
        if part < last:
            why.append(f'lower than the last release, which had {last / 100:.2f}%')
        had = f' (the last release had {last / 100:.2f}%)' if last and not why else ''
        says = f'{language}: {part / 100:.2f}% of {all_} branches{had}'
        said.append((', and '.join([says, *why]), bool(why)))
    return said


def lowered(at: Path, since: str, released: dict[str, float], has: set[str]) -> list[str]:
    """Find numbers of the last release that are lower than they were at a commit."""
    if not git(at, 'ls-tree', since, '--', f':(top){RECORD}'):
        return []
    had = cast('dict[str, float]', json.loads(git(at, 'show', f'{since}:{RECORD}')))
    return [
        f'{RECORD}: it had {part}% for {language} at {since}, and now says '
        f'{released.get(language, 0)}%. Only a release writes it, and never lower'
        for language, part in had.items()
        if language in has and released.get(language, 0) < part
    ]


def lcov(languages: 'dict[str, Files]') -> str:
    """Write which lines ran, as covered.py put them together, in the form diff-cover reads."""
    return ''.join(
        f'SF:{name}\n'
        + ''.join(f'DA:{number},{int(ran)}\n' for number, ran in sorted(its.lines.items()))
        + 'end_of_record\n'
        for files in languages.values()
        for name, its in files.items()
    )


def diff_cover(at: Path, since: str, numbers: str) -> dict[str, list[int]]:
    """Give the lines that are new or changed since a commit and that didn't run, by file."""
    get_python()  # diff-cover, if it isn't here yet
    root = top(at)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        ran, found = Path(folder) / 'numbers.info', Path(folder) / 'found.json'
        ran.write_text(numbers, encoding='utf-8')
        command = [python('diff-cover'), str(ran), f'--compare-branch={since}']
        # a course's history is in another folder than its files
        where = {'GIT_DIR': git(at, 'rev-parse', '--absolute-git-dir').strip()}
        ended = subprocess.run(
            [*command, '--include-untracked', '--quiet', '--format', f'json:{found}'],
            cwd=root,
            env={**os.environ, **where, 'GIT_WORK_TREE': str(root), 'PYTHONUTF8': '1'},
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            check=False,
        )
        # it leaves an empty file behind when it fails
        if ended.returncode:
            sys.exit(f'diff-cover said nothing:\n{(ended.stdout + ended.stderr)[-2000:]}')
        said = json.loads(found.read_text(encoding='utf-8'))
    return {
        name: its['violation_lines']
        for name, its in said['src_stats'].items()
        if its['violation_lines']
    }


def spans(numbers: list[int]) -> str:
    """Say line numbers in a few words: 3, 5-8."""
    runs: list[list[int]] = []
    for number in sorted(numbers):
        if runs and number == runs[-1][1] + 1:
            runs[-1][1] = number
        else:
            runs.append([number, number])
    return ', '.join(str(a) if a == b else f'{a}-{b}' for a, b in runs)


# a line that no test reaches, by its file and what it says: without that, the whole file
type Lines = Counter[tuple[str, str | None]]


@dataclasses.dataclass
class Missed:
    """The new and changed code that no test is seen to reach."""

    older: list[str]  # files whose numbers are of older code, which say nothing
    whole: dict[str, str]  # files without any number, each with what's said of it
    lines: dict[str, list[int]]

    def said(self) -> list[str]:
        """Say all of it."""
        lines = [f'{name}: {spans(numbers)}' for name, numbers in sorted(self.lines.items())]
        whole = [f'{name}: {what}' for name, what in self.whole.items()]
        return [*sorted([*self.older, *whole]), *lines]

    def by_text(self, root: Path) -> Lines:
        """Count the lines by what they say, wherever they stand."""
        its: Lines = Counter((name, None) for name in self.whole)
        for name, numbers in self.lines.items():
            text = (root / name).read_text(encoding='utf-8').split('\n')
            its.update((name, text[number - 1].strip()) for number in numbers)
        return its

    def places(self, root: Path) -> 'Places':
        """Give where the lines are, by what they say."""
        its: Places = {(name, None): {0} for name in self.whole}
        for name, numbers in self.lines.items():
            text = (root / name).read_text(encoding='utf-8').split('\n')
            for number in numbers:
                its.setdefault((name, text[number - 1].strip()), set()).add(number)
        return its

    def without(self, listed: Lines, root: Path) -> 'Missed':
        """Give what's left once the listed lines are let through."""
        more = self.by_text(root) - listed
        lines = {}
        for name, numbers in self.lines.items():
            text = (root / name).read_text(encoding='utf-8').split('\n')
            if its := [n for n in numbers if (name, text[n - 1].strip()) in more]:
                lines[name] = its
        whole = {name: what for name, what in self.whole.items() if (name, None) in more}
        return Missed(self.older, whole, lines)


def unreached(at: Path, since: str, languages: 'dict[str, Files]') -> Missed:
    """Find the new and changed lines that no test is seen to reach."""
    covered, root = measurer(), top(at)
    missed = Missed([], {}, {})
    names = changed(at, since)
    for name in names:
        file = root / name
        if Path(name).suffix not in covered.LANGUAGES or name.endswith('.d.ts'):
            continue
        language = covered.counted(root, name)
        if not language:
            if not covered.is_test(root, name) and file.is_file():
                missed.whole[name] = 'nothing measures it, so no test is seen to reach it'
        elif language in languages and file.is_file():  # else that's said for the language
            ran = covered.code_that_ran(root, language)
            if {its[name] for its in ran if name in its} != {digest(file)}:
                missed.older.append(
                    f'{name}: the numbers are not of the code as it is now: '
                    'covered.py clear, and measure again'
                )
            # JaCoCo leaves out a file with nothing in it that can run, such as only constants
            elif name not in languages[language] and language != 'Kotlin':
                missed.whole[name] = 'nothing was measured of it'
    # on Windows, diff-cover gives a name in small letters
    real = {name.lower(): name for name in names}
    lines = diff_cover(at, since, lcov(languages))
    missed.lines = {real.get(name.lower(), name): numbers for name, numbers in lines.items()}
    return missed


class List:
    """The lines without a test that one release lets through."""

    def __init__(self, text: str) -> None:
        """Read it, as the file has it."""
        its = cast('dict[str, object]', json.loads(text))
        self.base = str(its['base'])
        self.files = cast('dict[str, dict[str, object]]', its['files'])
        self.lines: Lines = Counter()
        for name, one in self.files.items():
            if one.get('whole'):
                self.lines[name, None] = 1
            for line, n in cast('dict[str, int]', one.get('lines', {})).items():
                self.lines[name, line] = n


def of_main(at: Path) -> tuple[Lines | None, str]:
    """Give the list that main has, if it has one, and what stands in the way of knowing that."""
    if not git(at, 'remote').strip():
        return None, ''  # a repo that was never handed out: a container's
    if run(['git', 'rev-parse', '--verify', '--quiet', MAIN], at)[0]:
        return None, f"{LISTED}: main isn't here to compare the list with: git fetch origin main"
    if not git(at, 'ls-tree', MAIN, '--', f':(top){LISTED}'):
        return None, ''
    return List(git(at, 'show', f'{MAIN}:{LISTED}')).lines, ''


def called(name: str, line: str | None) -> str:
    """Name an entry of the list."""
    return f'{name}: {"the whole file" if line is None else line}'


def is_once(at: Path, since: str) -> bool:
    """Say whether that commit is the one that the list counts since."""
    if git(at, 'rev-parse', f'{since}^{{commit}}').strip() == ONCE:
        return True
    # a container has none of the history, and calls the commit by its first letters
    return (
        not git(at, 'remote').strip() and len(since) >= len(ONCE[:12]) and ONCE.startswith(since)
    )


def moved(diff: str, number: int) -> int | None:
    """Give where a line is now, by Git's diff of its file. None: it was changed or taken out."""
    by = 0
    for its in HUNK.finditer(diff):
        old, had, new, has = (1 if x is None else int(x) for x in its.groups())
        first = old if had else old + 1  # for none, Git names the line before
        if number < first:
            break
        if number < first + had:
            return None
        by = (new + has if has else new + 1) - (first + had)
    return number + by


# where the lines are that say the same in one file. A whole file is at 0
type Places = dict[tuple[str, str | None], set[object]]


@dataclasses.dataclass
class Night:
    """What one night missed of the listed lines."""

    url: str
    places: Places

    @classmethod
    def of(cls, at: Path, its: dict[str, Any]) -> 'Night':
        """Read it, with each line's place as it is now."""
        places: Places = {}
        for name, lines in its['missed'].items():
            diff = git(at, 'diff', '-U0', its['commit'], '--', f':(top){name}')
            for number, line in lines:
                now = moved(diff, number) if number else 0
                # one that's not there anymore keeps a place of its own: it can be elsewhere now
                place = (its['commit'], number) if now is None else now
                places.setdefault((name, line), set()).add(place)
        return cls(its['url'], places)


@dataclasses.dataclass
class Spare:
    """What of the list isn't needed now."""

    out: Lines  # what has to be taken out
    wrong: list[str]
    chance: list[str]  # and what was only reached by chance, as far as can be told


def nights_before(at: Path) -> list[dict[str, Any]]:
    """Return what the nights before missed, the newest first."""
    file = measurer().where(top(at)) / NIGHTS
    if not file.is_file():
        return []
    return cast('list[dict[str, Any]]', json.loads(file.read_text(encoding='utf-8')))


def spare(at: Path, listed: Lines, there: Missed, *, measured: bool) -> Spare:
    """Tell what's covered or gone from what was reached by chance, by the last nights.

    there: what isn't reached since the commit in ONCE. measured: these numbers are a night of
    their own, and not in the ones before.
    """
    root, places, its = top(at), there.places(top(at)), Spare(Counter(), [], [])
    before = [Night.of(at, x) for x in nights_before(at)[: LAST - measured]]
    known = len(before) + measured
    few = f'. Only {known} of the {LAST} nights it takes {"is" if known == 1 else "are"} known'
    for key, n in listed.items():
        now = places.get(key, set())
        if len(now) >= n:
            continue
        gone = max(n - here(root / key[0], key[1]), 0)
        still = now.union(*(x.places.get(key, set()) for x in before))
        reached = n - len(still) if known == LAST else 0
        if out := max(gone, reached):
            its.out[key] = out
            why = 'is gone' if out == gone else f'was reached in each of the last {LAST} nights'
            its.wrong.append(f'{LISTED}: {called(*key)} ({out} of {n}) {why}. {TAKE_OUT}')
        if left := n - len(now) - out:
            too = [x.url for x in before if len(x.places.get(key, set())) < n]
            its.chance.append(
                f'{called(*key)} ({left} of {n}): now{", and in " if too else ""}'
                f'{" and ".join(too)}{few if known < LAST else ""}'
            )
    return its


def here(file: Path, line: str | None) -> int:
    """Count how often a file has a line. Without one: whether it's there at all."""
    if not file.is_file():
        return 0
    if line is None:
        return 1
    return sum(x.strip() == line for x in file.read_text(encoding='utf-8').split('\n'))


def keep_night(
    at: Path, to: Path, its: List, there: Missed, languages: 'dict[str, Files]'
) -> bool:
    """Write what was missed of the listed lines, for the nights to come. Give whether it could.

    Not when that isn't known: numbers of other code, or none of a language, miss nothing.
    """
    root = top(at)
    needs = {measurer().counted(root, name) for name in its.files} - {''}
    if there.older or not needs <= set(languages):
        return False
    missed: dict[str, list[tuple[object, str | None]]] = {}
    for (name, line), places in there.places(root).items():
        if (name, line) in its.lines:
            missed.setdefault(name, []).extend((x, line) for x in places)
    commit = git(at, 'rev-parse', 'HEAD').strip()
    to.write_text(json.dumps({'commit': commit, 'missed': missed}), encoding='utf-8')
    return True


def judge_list(
    at: Path, missed: Missed, since: str, languages: 'dict[str, Files]', tonight: Path | None
) -> Missed:
    """Judge the list itself, and let through what it may. What's wrong with it is in older."""
    root = top(at)
    if not (root / LISTED).is_file():
        return missed
    its = List((root / LISTED).read_text(encoding='utf-8'))
    if its.base != ONCE:
        wrong = f'{LISTED}: it names {its.base}, and it only counts for {ONCE}'
        return dataclasses.replace(missed, older=[*missed.older, wrong])
    wrong = [
        f'{LISTED}: {name}: a whole file needs its reason ("why")'
        for name, one in its.files.items()
        if one.get('whole') and not one.get('why')
    ]
    had, unknown = of_main(at)
    wrong += [unknown] if unknown else []
    if had is not None:
        wrong += [
            f"{LISTED}: {called(*key)} ({its.lines[key]}, and main's has {had[key]}). "
            'It can only get shorter'
            for key in its.lines - had
        ]
    now = is_once(at, since)
    there = missed if now else unreached(at, ONCE, languages)
    kept = tonight is not None and keep_night(at, tonight, its, there, languages)
    if now:  # it lets lines through, so none of its places may be free for another one
        wrong += [
            f'{LISTED}: {called(*key)} ({n} of {its.lines[key]}) is reached now, or is gone. '
            f'{TAKE_OUT}'
            for key, n in (its.lines - there.by_text(root)).items()
        ]
    else:
        spares = spare(at, its.lines, there, measured=kept)
        wrong += spares.wrong
        if spares.chance:
            print(f'ok    reached by chance, as far as can be told, so they stay in {LISTED}:')
            print('\n'.join(f'    {x}' for x in spares.chance))
    left = missed.without(its.lines, root) if now else missed
    if now and not wrong:
        n = sum((missed.by_text(root) & its.lines).values())
        print(f'{n} new and changed lines that no test reaches are in {LISTED}, for this release')
    return dataclasses.replace(left, older=[*left.older, *wrong])


def write_list(at: Path, since: str) -> bool:
    """Write the list of lines that no test reaches. Give whether that could be done."""
    root = top(at)
    if not is_once(at, since):
        print(f'ERROR {LISTED} is for one release only: it only counts for {ONCE}')
        return False
    missed = unreached(at, since, measurer().measured(root))
    had, unknown = of_main(at)
    if missed.older or unknown:
        print('ERROR no list was written:', *missed.older, unknown, sep='\n    ')
        return False
    lines = missed.by_text(root)
    file = root / LISTED
    old = {}
    if file.is_file():
        its_own = List(file.read_text(encoding='utf-8'))
        old = its_own.files
        if nights_before(at):  # then what was only reached by chance is known, and stays
            lines |= its_own.lines - spare(at, its_own.lines, missed, measured=False).out
    if had is not None:
        lines &= had
    files: dict[str, dict[str, object]] = {}
    for (name, line), n in sorted(lines.items(), key=lambda one: (one[0][0], one[0][1] or '')):
        its = files.setdefault(name, {})
        if why := old.get(name, {}).get('why'):
            its['why'] = why
        if line is None:
            its.update({'whole': True, 'why': its.get('why', '')})
        else:
            cast('dict[str, int]', its.setdefault('lines', {}))[line] = n
    file.parent.mkdir(exist_ok=True)
    text = json.dumps({'base': ONCE, 'files': files}, indent=2, ensure_ascii=False)
    file.write_text(text + '\n', encoding='utf-8', newline='\n')
    print(f'{sum(lines.values())} lines in {len(files)} files are in {LISTED}')
    return True


def coverage(at: Path, since: str, *, release: bool = False, tonight: Path | None = None) -> bool:
    """Say what the tests reach of a repo, and judge it. Give whether all is well.

    tonight: these numbers are a measurement of their own, and what they missed goes there.
    """
    covered, root = measurer(), top(at)
    if run(['git', 'rev-parse', '--verify', '--quiet', f'{since}^{{commit}}'], at)[0]:
        sys.exit(f'No commit is called {since}')
    languages = covered.measured(root)
    covered.listed(languages)
    has = {covered.counted(root, name) for name in named(root, ours(at, re.compile(r'\.\w+$')))}
    has.discard('')
    record = root / RECORD
    released = json.loads(record.read_text(encoding='utf-8')) if record.is_file() else {}
    reached = {
        language: covered.share(files.values())[:2] for language, files in languages.items()
    }
    print()
    wrong = 0
    for says, error in too_few(reached, has, released):
        wrong += error
        print(f'{"ERROR" if error else "ok   "} {says}')
    for says in lowered(at, since, released, has):
        wrong += 1
        print(f'ERROR {says}')
    lines = judge_list(at, unreached(at, since, languages), since, languages, tonight).said()
    wrong += bool(lines)
    if lines:
        print(f'ERROR new and changed lines since {since} that no test is seen to reach:')
        print('\n'.join(f'    {line}' for line in lines))
    else:
        print(f'ok    every new and changed line since {since} is reached by a test')
    if not released:
        print(f'No release has kept its numbers yet ({RECORD}), so {LEAST}% is all that is asked')
    if release and wrong:
        print('Nothing was kept as the last release, since there are errors')
    elif release:
        now = {language: hundredths(ran, all_) / 100 for language, (ran, all_) in reached.items()}
        record.parent.mkdir(exist_ok=True)
        text = json.dumps(dict(sorted({**released, **now}.items())), indent=2)
        record.write_text(text + '\n', encoding='utf-8', newline='\n')
        print(f'Kept as the last release in {RECORD}: commit it')
    return not wrong


# ---- its own test

INJECTED = """name: a
on: pull_request_target
jobs:
  a:
    runs-on: ubuntu-latest
    steps:
      - run: echo ${{ github.event.pull_request.title }}
"""
UNSAFE = """/** A. */
fun a(b: String?): Int = b!!.length
"""
DEBUGGABLE = """<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="a.b">
  <application android:debuggable="true" android:label="A" />
</manifest>
"""
UNUSED = """fun a(): Int {
  val b = 1
  return 2
}
"""
PLANTED = {
    'ruff': ('a.py', 'import os\n'),
    'ruff-format': ('a.py', '"""A."""\n\nx = {  "a":1 }\n'),
    'ty': ('a.py', '"""A."""\n\nx: int = "a"\n'),
    'oxlint': ('a.js', 'var a = 1;\nif (a == 2) debugger;\n'),
    'prettier': ('a.css', 'a{color:red}\n'),
    'stylelint': ('a.css', 'a {\n  colr: red;\n}\n'),
    'html-validate': ('a.html', '<!DOCTYPE html>\n<html><body><img src="a.png"></body></html>\n'),
    'ktfmt': ('A.kt', 'class A { val  a = 1 }\n'),
    'detekt': ('A.kt', UNSAFE),
    'lint': ('apps/android/AndroidManifest.xml', DEBUGGABLE),
    'actionlint': ('.github/workflows/a.yml', 'on: push\njobs:\n  a:\n    runs-on: nowhere\n'),
    'zizmor': (
        '.github/workflows/a.yml',
        INJECTED,
    ),
    REASONS: ('a.py', '"""A."""\n\nx = 1  # noqa: E501\n'),
    WORKFLOWS: ('.github/workflows/a.yml', 'name: a name with far more words than six\n'),
}
TYPES = {
    'tsconfig.json': '{"compilerOptions": {"strict": true, "noEmit": true, "types": []}}\n',
    'a.ts': 'export const a: number = "a";\n',
}
LEFT_OUT = {
    'tsconfig.json': TYPES['tsconfig.json'].replace('}}', '}, "include": ["b"]}'),
    'b/b.ts': 'export const b = 1;\n',
    'a.ts': TYPES['a.ts'],
}
FORGOTTEN = {
    'tsconfig.json': TYPES['tsconfig.json'],
    'a.ts': 'const a = async () => 1;\n\na();\nexport {};\n',
}
MORE = {  # { a check, and what more it has to find: (the fault, what it says of it) }
    'typescript, in a file left out': (LEFT_OUT, 'a.ts: no tsconfig.json takes it in'),
    'oxlint, by the types': (FORGOTTEN, 'no-floating-promises'),
}


def planted(name: str, files: dict[str, str]) -> str:
    """Give what's wrong when a check doesn't find the fault that was planted for it."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        at = Path(folder).resolve()
        run(['git', 'init', '-q'], at)
        for file, text in files.items():
            (at / file).parent.mkdir(parents=True, exist_ok=True)
            (at / file).write_text(text, encoding='utf-8', newline='\n')
        if name == 'kotlin':
            library = kotlinc() / 'lib/kotlin-stdlib.jar'
            code, said = run(kotlin([at / 'A.kt'], [library], at / 'out'), at)
            return '' if code and 'unused' in said else f'{name} found nothing: {said}'
        if name in OWN:
            return '' if OWN[name][1](at) else f'{name} found nothing'
        its = next(check for check in CHECKS if check.name == name.split(',', maxsplit=1)[0])
        well, said = look(its, at)
        if name == 'ruff' and not well:  # and with the history in one folder, the files in another
            with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as history:
                (at / '.git').rename(Path(history) / '.git')
                run(['git', 'config', 'core.worktree', at.as_posix()], Path(history))
                well, said = look(its, Path(history))
        broken = re.search(r'(?i)cannot find module|traceback|no such file|panic', said)
        if name in MORE and MORE[name][1] not in said:
            return f'{name} did not find it: {said}'
        return f'{name} found nothing, or did not start: {said}' if well or broken else ''


def planted_line() -> str:
    """Give what's wrong when diff-cover doesn't find a new line that didn't run."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        at = Path(folder).resolve()
        file = at / 'a.py'
        run(['git', 'init', '-q'], at)
        file.write_text('a = 1\n', encoding='utf-8')
        run(['git', 'add', 'a.py'], at)
        who = ('-c', 'user.name=a', '-c', 'user.email=a@a.invalid', '-c', 'commit.gpgsign=false')
        run(['git', *who, '-c', 'core.hooksPath=none', 'commit', '-qm', 'a'], at)
        file.write_text('a = 1\nb = 2\nc = 3\n', encoding='utf-8')
        numbers = 'SF:a.py\nDA:1,1\nDA:2,1\nDA:3,0\nend_of_record\n'
        found = diff_cover(at, 'HEAD', numbers)
        return '' if found == {'a.py': [3]} else f'diff-cover did not find it: {found}'


def test() -> None:
    """Plant one fault for each check, and see that it's found."""
    get()
    faults = {name: {file: text} for name, (file, text) in PLANTED.items()}
    faults |= {
        'typescript': TYPES,
        'kotlin': {'A.kt': UNUSED},
        **{name: files for name, (files, _) in MORE.items()},
    }
    missing = {*(check.name for check in CHECKS), *OWN} - set(faults)
    wrong = [f'no fault is planted for {name}' for name in sorted(missing)]
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        wrong += [said for said in pool.map(planted, faults, faults.values()) if said]
    wrong += filter(None, [planted_line()])
    print('\n'.join(wrong) or f'standards.py: each of {len(faults) + 1} planted faults was found')
    sys.exit(1 if wrong else 0)


def main() -> None:
    """Do what the command line asks for."""
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument('what', choices=['get', 'check', 'fix', 'coverage', 'test'])
    parser.add_argument('folder', nargs='?', type=Path, default=PANE)
    parser.add_argument('--only', nargs='+', default=[])
    parser.add_argument('--pushed', metavar='COMMIT', help='for check: the files as it has them')
    parser.add_argument('--since', help='for coverage: the commit that new lines are told by')
    parser.add_argument('--released', action='store_true', help='for coverage: keep the numbers')
    parser.add_argument('--tonight', metavar='FILE', type=Path, help='for coverage: see above')
    parser.add_argument('--list', action='store_true', help='for coverage: write the list')
    asked = parser.parse_args()
    if asked.what == 'coverage' and not asked.since:
        parser.error('coverage needs --since COMMIT, such as the last release, or origin/main')
    if asked.pushed and asked.what != 'check':
        parser.error('--pushed is for check')
    if asked.what == 'test':
        test()
    if asked.pushed:
        sys.exit(not check_pushed(asked.folder.resolve(), asked.pushed, asked.only))
    get(kotlin=asked.what != 'check' or bool(ours(asked.folder.resolve(), KOTLIN)))
    if asked.what == 'check' and not check_all(asked.folder.resolve(), asked.only):
        sys.exit(1)
    if asked.what == 'fix':
        fix_all(asked.folder.resolve(), asked.only)
    at = asked.folder.resolve()
    if asked.what == 'coverage' and asked.list:
        sys.exit(not write_list(at, asked.since))
    if asked.what == 'coverage' and not coverage(
        at, asked.since, release=asked.released, tonight=asked.tonight
    ):
        sys.exit(1)


if __name__ == '__main__':
    main()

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
    python tools/code.standards/standards.py coverage [FOLDER] [--since COMMIT]    report how
        much of the code the tests reach (see below)
    python tools/code.standards/standards.py test     plant a fault for each check, which has to
        find it

Which standard each language goes by, and which rules are off and why, is in the shared rules'
standards.md. The settings are in tools/code.standards/settings/, a file for each tool. The other
repos are checked with the same ones.

Nothing counts as only a warning. An exception is one line, with its reason beside it.

coverage reports what tests/helpers/covered.py measured, and measures nothing itself: run the
tests with that first. It says how many of the branches in each folder are reached, and which
lines changed in the last 7 days, or since COMMIT, committed or not, are reached by no test
(diff-cover). It's a report, and nothing waits for it: however little is reached, it ends well,
also when it can't be made, which it then says. It's written as Markdown, for a run's summary on
GitHub (the night, in .github/workflows/tests.yml).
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
import zipfile
from collections.abc import Callable, Generator, Sequence
from pathlib import Path, PurePosixPath
from types import ModuleType
from typing import TYPE_CHECKING, cast
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
import downloads
from repo import AWAY, PANE, digest, of_commit

if TYPE_CHECKING:  # covered.py uses this script, so what it has is only named here
    from covered import Files, Reached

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


def getting(command: Sequence[str | Path], minutes: float) -> tuple[int, str]:
    """Run a command that downloads something, as run does. When it's held up, it's run again."""
    ended = downloads.run(command, minutes, together=True, cwd=PANE)
    return ended.returncode, ended.stdout.decode('utf-8', 'replace')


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


def own_modules() -> None:
    """Take out a link in the place of the tools, before npm writes there.

    A copy of the code can share another one's, by a link. npm would
    empty the folder that the link leads to, and every other copy would be without its tools.
    """
    if MODULES.is_symlink() or MODULES.is_junction():
        MODULES.unlink()  # only the link


def install_npm() -> None:
    """Install them, unless another program just did."""
    wanted = stale(MODULES, PANE / 'package-lock.json')
    if wanted:
        program = shutil.which('npm')
        if program is None:
            sys.exit('npm is missing. It comes with Node.js.')
        own_modules()
        quiet = ('--ignore-scripts', '--no-audit', '--no-fund')
        finish(*getting([program, 'ci', *quiet], 4), 'The tools from npm')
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
        finish(*getting([*install, '--no-deps', '-r', NEEDS], 2), "Python's tools")
        finish(*run([python('python'), '-m', 'pip', 'check'], PANE), "What Python's tools need")
        (ENVIRONMENT / STAMP).write_text(wanted, encoding='ascii')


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
        content = downloads.get(url)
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


def get(*, kotlin: bool = True, checking: bool = False) -> None:
    """Install what's missing, all at once. kotlin: also what only Kotlin's checks need.

    checking: only what a check uses. What reads the measured numbers is got by who measures.

    Two repos can be pushed at the same moment, so the second waits, and then finds it all there.
    """
    not_here = {'actionlint-linux' if WINDOWS else 'actionlint-windows'}
    not_here |= {'jacoco-cli'} if checking else set()
    names = [name for name in lock() if name not in not_here]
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
        # the compiler has ASM in it, which the syncing's tests change the app's classes with
        asm = kotlinc() / 'lib/kotlin-compiler.jar'
        classpath = [other('junit'), other('jacoco-agent'), *app, asm]
    settings = SETTINGS / 'detekt.yml'
    friends = with_friends(classpath)
    # The tests' stand-ins would be taken for the real classes everywhere else. The app's tests use
    # Android's of the syncing's, and not the app's own parts of those
    all_of = {file: file.replace('\\', '/') for file in files}
    apart = re.compile(
        r'(^|/)tests/(unit/android|integration/syncing|helpers/android\.stand\.ins)/'
    )
    app_too = re.compile(
        # with the one file of the tests inside the app that one of these tests
        r'(^|/)tests/((unit/android|helpers/android\.stand\.ins)/|integration/android/.*/Its\.kt$)'
    )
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
DAYS = 14  # for what a run keeps (the human developer, 2026.12.29)
# A workflow's name says who it's for, on which branches it runs, what starts it, and what it does
# (the human developer, 2027.01.01). T and a number is one that was made for that ticket alone.
# Always is each push to those branches, and JIT, just in time, is when someone starts it
TITLE = re.compile(
    r'\[Audience-(?P<audience>Agents|Humans|Mixed|T[1-9]\d*)\]'
    r'\[Branches-(?P<branches>All|T[1-9]\d*|!?[A-Z][a-z]+(?: !?[A-Z][a-z]+)*)\]'
    r'\[When-(?P<when>Always|Nightly|JIT)\]'
    r'\[What-(?P<what>[A-Z0-9][A-Za-z0-9]*(?: [A-Z0-9][A-Za-z0-9]*)*)\]'
)
SHAPE = (
    '[Audience-Agents, Humans, Mixed, or T and a ticket][Branches-All, or each one, as in Main or '
    '!Release, or the same T][When-Always, Nightly, or JIT][What-It Does], with nothing between'
)
# The one that keeps its older name, and why: GitHub starts on demand only what the default branch
# has, which is release. It goes once a release has had mixed.all.jit.all.tests.yml there, which
# is the work ci/t178-workflow-names
OLDER = ('tests.yml', 'Test the study pane')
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


def misnamed(file: str, title: str) -> str:
    """Return what's wrong with what a workflow or its file is called, or ''."""
    if (file, title) == OLDER:
        return ''
    its = TITLE.fullmatch(title)
    branches = its['branches'].split() if its else []
    tickets = [x for x in (its['audience'], *branches) if re.fullmatch(r'T\d+', x)] if its else []
    if (
        not its
        or len(set(branches)) < len(branches)
        or (len(branches) > 1 and 'All' in branches)
        or '!All' in branches
        or (tickets and (len(tickets), len(set(tickets))) != (2, 1))
    ):
        return f'its name has to be {SHAPE}: "{title}"'
    parts = ' '.join(its.groups()).replace('!', 'not ')
    wants = f'{parts.lower().replace(" ", ".")}.yml'
    return '' if file == wants else f'its file has to be {wants}, as its name says'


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
        if '/workflows/' in name and (why := misnamed(file.name, title)):
            wrong.append(f'{name}: {why}')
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
            get(kotlin=kotlin, checking=True)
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


def week_ago(at: Path) -> str:
    """Give the last commit that's 7 days old. In a younger repo: its first one."""
    old = git(at, 'rev-list', '-1', '--first-parent', '--before=7.days.ago', 'HEAD').strip()
    return old or git(at, 'rev-list', '--first-parent', '--max-parents=0', 'HEAD').strip()


def by_folder(languages: 'dict[str, Files]') -> list[str]:
    """Say how much of the branches in each folder is reached, a line each."""
    folders: dict[str, list[Reached]] = {}
    for files in languages.values():
        for name, its in files.items():
            folders.setdefault(PurePosixPath(name).parent.as_posix(), []).append(its)
    out = []
    for folder, its in sorted(folders.items()):
        _, all_, part = measurer().share(its)
        out.append(
            f'- {"the top folder" if folder == "." else folder}: {part:.2f}% of {all_} branches'
        )
    return out


def reported(at: Path, since: str) -> list[str]:
    """Write the report, a line each. since: '' for the last 7 days."""
    covered, root = measurer(), top(at)
    if since and run(['git', 'rev-parse', '--verify', '--quiet', f'{since}^{{commit}}'], at)[0]:
        sys.exit(f'No commit is called {since}')
    languages = covered.measured(root)
    has = {covered.counted(root, name) for name in named(root, ours(at, re.compile(r'\.\w+$')))}
    none = [f'- {x}: nothing was measured of it' for x in sorted(has - {''} - set(languages))]
    missed = unreached(at, since or week_ago(at), languages).said()
    changed_in = f'since {since}' if since else 'in the last 7 days'
    return [
        'A report: nothing waits for it.',
        '',
        *by_folder(languages),
        *none,
        '',
        f'### Lines changed {changed_in} that no test reaches',
        '',
        *([f'- {x}' for x in missed] or ['Every changed line is reached by a test.']),
    ]


def coverage(at: Path, since: str = '') -> None:
    """Report what the tests reach of a repo. It never fails: if it can't be made, it says so."""
    print('## What the tests reach\n')
    try:
        print('\n'.join(reported(at, since)))
    except (Exception, SystemExit) as e:  # noqa: BLE001 - whatever it is, it's only a report
        print(f'No report could be made: {e}')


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
    WORKFLOWS: ('.github/workflows/a.yml', 'name: a name that says nothing of when\n'),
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
    get(checking=True)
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
    parser.add_argument('--since', help='for coverage: not the last 7 days, but since this commit')
    asked = parser.parse_args()
    if asked.pushed and asked.what != 'check':
        parser.error('--pushed is for check')
    if asked.what == 'test':
        test()
    if asked.pushed:
        sys.exit(not check_pushed(asked.folder.resolve(), asked.pushed, asked.only))
    get(
        kotlin=asked.what != 'check' or bool(ours(asked.folder.resolve(), KOTLIN)),
        checking=asked.what in ('check', 'fix'),
    )
    if asked.what == 'check' and not check_all(asked.folder.resolve(), asked.only):
        sys.exit(1)
    if asked.what == 'fix':
        fix_all(asked.folder.resolve(), asked.only)
    if asked.what == 'coverage':
        coverage(asked.folder.resolve(), asked.since or '')


if __name__ == '__main__':
    main()

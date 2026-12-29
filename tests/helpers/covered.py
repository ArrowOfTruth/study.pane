"""How much of the code the tests reach, with the tools everyone uses for that.

    python tests/helpers/covered.py run [--in FOLDER] <command>     run a command, such as
        python tests/run.py unit, and write down which branches of the code it reaches, beside
        what's there already. --in: the command tests the scripts of that repo, not of this one
    python tests/helpers/covered.py here              what this computer can run: every test but
        the virtual tablets'
    python tests/helpers/covered.py report [FOLDER]   how much that comes to, file by file
    python tests/helpers/covered.py missing <FILE>    which branches of a file no test reaches
    python tests/helpers/covered.py clear [FOLDER]    forget what was measured
    python tests/helpers/covered.py pack FILE         put what was measured in one file, to take it
        to another computer
    python tests/helpers/covered.py unpack FILE ...   add what was measured on others to what's
        here
    python tests/helpers/covered.py test

c8 measures JavaScript, JaCoCo Kotlin, and coverage.py Python. All count branches: both ways of
every if, and not only its line. FOLDER is another repo with scripts, to measure its Python and
JavaScript.

This measures, and puts together what was measured. Whether that's enough, and whether what's new
is reached, is for tools/code.standards/standards.py coverage to say.

What counts: our code, also what no test ran. Not the tests, and what only runs them: in this repo
all of tests/ but MEASURED. In another one every <name>_tests.py that has beside it its <name>.py,
or a script <name>.js with dots where the test has underscores, and made_up_course.py, the made-up
course such tests run on. A script that's only called a test, with no script beside it that it
tests, is a tool that checks the user's work: it counts. Another repo's numbers are in a folder of
their own, covered.<its name>/. In the numbers' folders it's also written down which code ran.

What ran is written in PANE_MEASURED, or in covered/ of the folder for what is tried (AWAY in
tools/common/where.py). A part of it can come from another computer: names of files count from the
repo's folder. The tests that need nothing but the tools can run in a container, which puts its
numbers here: tools/environments/container.py coverage.

The virtual tablets need an app that's made for measuring (container.py build android measured, or
here):

    python tools/build/build_app.py --measured --out DIR
    python tests/helpers/covered.py run python tests/run.py local tablet --apk DIR/measured.apk

Code that no test can reach is marked with its reason, for coverage.py as "pragma: no cover", and
for c8 as "c8 ignore next".
"""

import argparse
import collections
import dataclasses
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from collections.abc import Iterable
from pathlib import Path, PurePath
from typing import cast
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/build'))
import build_pages
import covers
import standards
from repo import AWAY, PANE, digest
from where import utf8

HERE = Path(__file__).resolve().parent
STARTS = PANE / 'tests/helpers/measured'  # Python loads what's in it at every start
SCRIPTS = ('apps/windows/**/*.ts', 'apps/shared/**/*.ts', 'apps/android/page/*.ts')
PYTHON = (
    'course.data',
    'tools/build',
    'tools/code.standards',
    'tools/common',
    'tools/environments',
    'tools/release',
    'tests/helpers',
)  # each by itself: a script that nothing ran is only looked for in the folder named
MEASURED = ('covered.py', 'passed_tests.py')  # of tests/helpers: the rest only runs the tests
KOTLIN = 'apps/android/kotlin'
PARTS = ('javascript', 'kotlin', 'python')  # the folders with what ran, one for each language
LANGUAGES = {
    '.py': 'Python',
    '.kt': 'Kotlin',
    '.js': 'JavaScript',  # and what's written with types: the record of a release keeps the name
    '.mjs': 'JavaScript',
    '.cjs': 'JavaScript',
    '.ts': 'JavaScript',
}


@dataclasses.dataclass
class Reached:
    """What the tests reached of one file: for each line, its branches, and how many ran."""

    lines: dict[int, bool] = dataclasses.field(default_factory=dict)
    branches: dict[int, tuple[int, int]] = dataclasses.field(default_factory=dict)

    def sums(self) -> tuple[int, int]:
        """Return how many branches ran, and how many there are."""
        its = self.branches.values()
        return sum(ran for ran, _ in its), sum(all_ for _, all_ in its)


Files = dict[str, Reached]


def where(repo: Path = PANE) -> Path:
    """Return the folder for what ran. Another repo's numbers never go in with this one's."""
    own = 'covered' if repo == PANE else f'covered.{repo.name}'
    return Path(os.environ.get('PANE_MEASURED') or AWAY / own).resolve()


def is_test(repo: Path, name: str) -> bool:
    """Say whether a file of code only tests, or helps the tests: then it doesn't count."""
    if repo == PANE:
        return name.startswith('tests/') and name not in {f'tests/helpers/{m}' for m in MEASURED}
    file = repo / name
    base = file.name.removesuffix('_tests.py')
    # a page's script has dots in its name, which Python's can't have
    tested = (file.with_name(n) for n in (f'{base}.py', f'{base.replace("_", ".")}.js'))
    return file.name == 'made_up_course.py' or (
        file.name.endswith('_tests.py') and any(one.is_file() for one in tested)
    )


def counted(repo: Path, name: str) -> str:
    """Say which language's number a file of the repo counts in: '' if it counts in none."""
    language = LANGUAGES.get(PurePath(name).suffix, '')
    if not language or name.endswith('.d.ts') or is_test(repo, name):
        return ''
    if repo != PANE:
        return language
    if language == 'Kotlin':
        return language if name.startswith(f'{KOTLIN}/') else ''
    if language == 'Python':
        return language if any(name.startswith(f'{part}/') for part in PYTHON) else ''
    return language if any(PurePath(name).full_match(kind) for kind in SCRIPTS) else ''


def left_out(repo: Path = PANE) -> list[str]:
    """Return the Python that coverage.py isn't to measure."""
    if repo != PANE:
        found = (file for file in sorted(repo.rglob('*.py')))
        return [f.as_posix() for f in found if is_test(repo, f.relative_to(repo).as_posix())]
    its = [file.name for file in HERE.glob('*.py') if file.name not in MEASURED]
    return [f'{HERE.as_posix()}/{name}' for name in [*sorted(its), '*/*']]


def note_code(repo: Path) -> None:
    """Write down which code is about to run: numbers of older code say nothing about it now."""
    its = collections.defaultdict[str, dict[str, str]](dict)
    root = standards.top(repo)
    for file in standards.ours(repo, re.compile(r'\.\w+$')):
        name = file.relative_to(root).as_posix()
        if language := counted(repo, name):
            its[language][name] = digest(file)
    for language, files in its.items():
        # in the language's own folder, which is what a container hands over
        to = where(repo) / language.lower() / f'code.{time.time_ns()}.{os.getpid()}.txt'
        to.write_text(json.dumps(files), encoding='utf-8')


def code_that_ran(repo: Path, language: str) -> list[dict[str, str]]:
    """Return what was written down of a language's code, for each time something was measured."""
    found = sorted((where(repo) / language.lower()).rglob('code.*.txt'))
    return [json.loads(file.read_text(encoding='utf-8')) for file in found]


def measuring(repo: Path = PANE) -> dict[str, str]:
    """Return the environment in which everything that's started writes down what it runs."""
    to = where(repo)
    for part in PARTS:
        (to / part).mkdir(parents=True, exist_ok=True)
    standards.get_python()  # coverage.py, if it isn't here yet or standards.txt says another
    packages = subprocess.run(
        [standards.python('python'), '-c', 'import coverage; print(coverage.__path__[0])'],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    settings = to / 'coverage.ini'
    measured = PYTHON if repo == PANE else ('.',)
    settings.write_text(
        '[run]\nbranch = true\nparallel = true\n'
        # another Python than coverage.py's own says in every output that it has no C tracer
        'disable_warnings = no-ctracer\n'
        f'data_file = {(to / "python/.coverage").as_posix()}\n'
        'source =\n'
        + ''.join(f'    {(repo / part).as_posix()}\n' for part in measured)
        + 'omit =\n'
        + ''.join(f'    {part}\n' for part in left_out(repo))
        # else a script that nothing ran is only found in a folder with an __init__.py
        + '[report]\ninclude_namespace_packages = true\n',
        encoding='utf-8',
    )
    note_code(repo)
    return {
        **os.environ,
        'PANE_MEASURED': str(to),
        'NODE_V8_COVERAGE': str(to / 'javascript'),
        'COVERAGE_PROCESS_START': str(settings),
        'PYTHONPATH': os.pathsep.join([str(STARTS), str(Path(packages).parent)]),
        'PYTHONUTF8': '1',
    }


def run(command: list[str], repo: Path = PANE) -> int:
    """Run a command, measured. Return how it ended."""
    if command[:1] == ['python']:
        command = [sys.executable, *command[1:]]
    return subprocess.run(command, env=measuring(repo), check=False).returncode


def pack(to: Path) -> None:
    """Put what was measured in one file: thousands of small ones take minutes to send."""
    with tarfile.open(to, 'w:gz') as tar:
        for part in PARTS:
            tar.add(where() / part, part)


def unpack(files: list[Path]) -> None:
    """Add what was measured elsewhere, each in folders of its own, so none replaces another's."""
    for file in files:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            with tarfile.open(file) as tar:
                tar.extractall(folder, filter='data')
            for part in PARTS:
                to = where() / part / file.name.removesuffix('.tar.gz')
                shutil.rmtree(to, ignore_errors=True)
                shutil.copytree(Path(folder) / part, to)


def quiet(*command: str | Path, at: Path = PANE) -> str:
    """Run one of the tools. Return what it says."""
    ended = subprocess.run(
        [str(part) for part in command],
        cwd=at,
        capture_output=True,
        text=True,
        encoding='utf-8',
        check=False,
    )
    if ended.returncode:
        sys.exit(f'{command[0]} {command[1]}:\n{(ended.stdout + ended.stderr)[-3000:]}')
    return ended.stdout + ended.stderr


def lcov(text: str, repo: Path = PANE) -> Files:
    """Read what c8 and coverage.py say, in the form that lcov has."""
    files: Files = {}
    its, counts = Reached(), collections.defaultdict[int, list[bool]](list)
    for line in text.splitlines():
        what, _, said = line.partition(':')
        if what == 'SF':
            name = Path(said)
            name = name.relative_to(repo) if name.is_absolute() else name
            its, counts = Reached(), collections.defaultdict(list)
            files[name.as_posix().replace('\\', '/')] = its
        elif what == 'DA':
            number, ran = said.split(',')[:2]
            its.lines[int(number)] = ran != '0'
        elif what == 'BRDA':
            number, ran = said.split(',', 1)[0], said.rsplit(',', 1)[1]  # what's between is words
            counts[int(number)].append(ran not in {'0', '-'})
        elif line == 'end_of_record':
            its.branches = {n: (sum(rans), len(rans)) for n, rans in counts.items()}
    return files


# Says which of the files it's given hold only types: nothing is left once Node has taken those out
ONLY_TYPES = """
const fs = require('node:fs');
const {stripTypeScriptTypes} = require('node:module');
const {parse} = require('internal/deps/acorn/acorn/dist/acorn');
const bare = node => node.type === 'ExportNamedDeclaration' && !node.declaration
  && !node.specifiers.length;
const how = {ecmaVersion: 'latest', sourceType: 'module'};
console.log(JSON.stringify(process.argv.slice(1).filter(file =>
  parse(stripTypeScriptTypes(fs.readFileSync(file, 'utf8')), how).body.every(bare))));
"""


def only_types(names: list[str], repo: Path = PANE) -> list[str]:
    """Return the scripts with nothing in them that can run, only types."""
    typed = [name for name in names if name.endswith('.ts')]
    if not typed:
        return []
    node = ('node', '--expose-internals', '--no-warnings', '-e', ONLY_TYPES)
    return cast('list[str]', json.loads(quiet(*node, *typed, at=repo)))


def scripts_of(repo: Path) -> list[str]:
    """Return the scripts of another repo that count: c8 is told each one by name."""
    root = standards.top(repo)
    files = standards.ours(repo, re.compile(r'\.[mc]?[jt]s$'))
    names = (file.relative_to(root).as_posix() for file in files)
    return [name for name in names if counted(repo, name) == 'JavaScript']


def javascript(at: Path, made: Path, repo: Path = PANE) -> Files:
    """Put together what ran of our scripts."""
    found = sorted((at / 'javascript').rglob('coverage-*.json'))
    if not found:
        return {}
    if empty := [kind for kind in SCRIPTS if not any(PANE.glob(kind))]:
        sys.exit(f'No script of ours is in {empty}: what nothing ran would not be counted')
    one = made / 'v8'
    one.mkdir()
    if repo == PANE:
        joined = one / 'all.json'
        quiet('node', '--expose-internals', HERE / 'covered.ts', at / 'javascript', joined)
        kinds = list(SCRIPTS)
    else:
        kinds = scripts_of(repo)
        if not kinds:  # c8 would count everything it finds
            return {}
        # c8 reads one folder, and a container hands its numbers over in a folder of their own
        for number, file in enumerate(found):
            shutil.copy(file, one / f'coverage-{number}.json')
    quiet(
        *standards.npm('c8', 'bin/c8.js'),
        'report',
        *('--temp-directory', one, '--reports-dir', made, '--reporter', 'lcovonly'),
        *('--all', '--src', repo),
        *(part for kind in kinds for part in ('--include', kind)),
        at=repo,
    )
    files = lcov((made / 'lcov.info').read_text(encoding='utf-8'), repo)
    # c8 takes a file of types for a script that never ran: it has nothing to reach
    return files | {name: Reached() for name in only_types(sorted(files), repo)}


def python(at: Path, made: Path, repo: Path) -> Files:
    """Put together what ran of our Python."""
    parts = [str(f) for f in (at / 'python').rglob('.coverage.*')]
    if not parts:
        return {}
    settings = made / 'coverage.ini'
    settings.write_text(
        f'[run]\nbranch = true\n[paths]\nours =\n    {repo.as_posix()}\n'
        f'    */{repo.name}/{repo.name}\n    */sources/{repo.name}\n'
        # what a container calls this repo, whatever its folder is called here
        + ('    */sources/study.pane\n' if repo == PANE else '')
        # a script that ran and has been removed since
        + '[report]\nignore_errors = true\n',
        encoding='utf-8',
    )
    tool = [standards.python('coverage')]
    # in a folder, it takes the files that are named after this one
    both = (f'--rcfile={settings}', f'--data-file={made / ".coverage"}')
    # their folders: hundreds of names make a command that's too long for Windows
    folders = sorted({str(Path(part).parent) for part in parts})
    quiet(*tool, 'combine', '--keep', '--quiet', *both, *folders)
    quiet(*tool, 'lcov', '--quiet', *both, '-o', made / 'python.info')
    return lcov((made / 'python.info').read_text(encoding='utf-8'), repo)


def kotlin(at: Path, made: Path) -> Files:
    """Put together what ran of the app's Kotlin."""
    ran = sorted((at / 'kotlin').rglob('*.exec'))
    if not ran:
        return {}
    standards.get_other('jacoco-cli')
    ours = made / 'classes'
    shutil.copytree(standards.builder().compiled()[-1], ours)
    for names in ours.rglob('R*.class'):  # the names of the resources, as Android's tools write
        if re.fullmatch(r'R(\$\w+)?\.class', names.name):
            names.unlink()
    said = quiet(
        *('java', '-jar', standards.other('jacoco-cli'), 'report', *ran),
        *('--classfiles', ours, '--sourcefiles', PANE / KOTLIN, '--xml', made / 'jacoco.xml'),
    )
    # syncing has stand-ins for a few of the app's classes, which aren't the app
    stands = {
        name
        for file in (PANE / 'tests').rglob('*.kt')
        for name in re.findall(r'\b(?:class|object) (\w+)', file.read_text(encoding='utf-8'))
    }
    others = set(re.findall(r'class study/pane/app/(\w+)\S* does not match', said)) - stands
    if others:
        sys.exit(f"What ran isn't the app that's here: {', '.join(sorted(others))}")
    return jacoco((made / 'jacoco.xml').read_text(encoding='utf-8'))


def jacoco(text: str) -> Files:
    """Read what JaCoCo says."""
    files: Files = {}
    for package in ET.fromstring(text).iter('package'):  # noqa: S314 - JaCoCo just wrote it here
        for source in package.iter('sourcefile'):
            file = f'{KOTLIN}/{package.get("name")}/{source.get("name")}'
            if not (PANE / file).exists():
                continue  # Kotlin's own library, where it's copied into the app's code
            its = files[file] = Reached()
            for line in source.iter('line'):
                number, missed, ran = (int(line.get(k, '0')) for k in ('nr', 'mb', 'cb'))
                its.lines[number] = line.get('ci') != '0'
                if missed + ran:
                    its.branches[number] = ran, missed + ran
    return files


def measured(repo: Path = PANE) -> dict[str, Files]:
    """Return what ran in each language."""
    at = where(repo)
    made = at / 'made'
    shutil.rmtree(made, ignore_errors=True)
    made.mkdir(parents=True)
    its = {'JavaScript': javascript(at, made, repo)}
    if repo == PANE:
        its['Kotlin'] = kotlin(at, made)
    its['Python'] = python(at, made, repo)
    return {language: files for language, files in its.items() if files}


def share(reached: Iterable[Reached]) -> tuple[int, int, float]:
    """Return how many branches ran, how many there are, and that in a hundred."""
    sums = [one.sums() for one in reached]
    ran, all_ = sum(a for a, _ in sums), sum(b for _, b in sums)
    return ran, all_, 100 * ran / all_ if all_ else 100


def listed(languages: dict[str, Files]) -> None:
    """Print what ran of each file, and how much each language comes to."""
    for language, files in languages.items():
        print(f'\n{language:58}{"branches":>9}{"reached":>9}')
        for name, its in sorted(files.items()):
            _, all_, part = share([its])
            print(f'  {name:56}{all_:9}{part:8.1f}%')
        ran, all_, _ = share(files.values())
        part = 10000 * ran // all_ / 100 if all_ else 100  # down, as standards.py judges it
        print(f'{language}: {part:.2f}% of {all_} branches, {all_ - ran} not reached')


def report(repo: Path = PANE) -> None:
    """Say how much is reached. Whether that's enough is for standards.py coverage to say."""
    listed(measured(repo))


def missing(name: str) -> None:
    """Say which branches of a file no test reaches."""
    for files in measured().values():
        for file, its in files.items():
            if not file.endswith(name):
                continue
            text = (PANE / file).read_text(encoding='utf-8').splitlines()
            print(file)
            for number, line in enumerate(text, 1):
                ran, all_ = its.branches.get(number, (0, 0))
                never = not its.lines.get(number, True)
                if never or ran < all_:
                    print(f'{number:5} {"never" if never else f"{ran}/{all_}":>6}  {line[:110]}')


def here() -> bool:
    """Run every test that this computer can, measured, at the same time where that's possible."""
    environment = measuring()
    commands = [
        ['tests/run.py', *(x for kind in covers.TYPES for x in (kind, 'windows'))],
        ['tests/run.py', 'unit', 'android'],
        ['tests/run.py', 'integration', 'syncing', '0', '300'],
        ['tools/release/github.py', 'own'],
        ['tests/helpers/covers.py', 'test'],
        ['tests/helpers/kinds.py', 'test'],
        ['tools/code.standards/standards.py', 'test'],
    ]
    standards.builder().compiled()  # more than one of them needs it
    logs = where() / 'logs'
    logs.mkdir(exist_ok=True)
    started = []
    for command in commands:
        log = logs / f'{Path(command[0]).stem}.{command[1]}.txt'
        with log.open('w', encoding='utf-8') as to:
            started.append(
                (
                    log,
                    subprocess.Popen(
                        [sys.executable, *command],
                        cwd=PANE,
                        env=environment,
                        stdout=to,
                        stderr=subprocess.STDOUT,
                    ),
                )
            )
    well = True
    for log, one in started:
        ended = one.wait()
        well = well and not ended
        print(f'{"ERROR" if ended else "ok   "} {log}', flush=True)
    return well


def test() -> None:
    """Check it on made-up code, one of each kind, with a branch that nothing reaches."""
    read = lcov('SF:a/b.js\nDA:1,3\nDA:2,0\nBRDA:1,0,0,3\nBRDA:1,1,0,0\nend_of_record\n')
    assert read['a/b.js'].lines == {1: True, 2: False}, read
    assert share(read.values()) == (1, 2, 50), read
    read = jacoco(
        '<report name="x"><package name="study/pane/app"><sourcefile name="Ink.kt"><line nr="4" '
        'mi="0" ci="3" mb="1" cb="3"/><line nr="5" mi="2" ci="0" mb="0" cb="0"/></sourcefile>'
        '<sourcefile name="NotOurs.kt"/></package></report>'
    )
    assert len(read) == 1, read
    its = read[f'{KOTLIN}/study/pane/app/Ink.kt']
    assert (its.lines, its.branches) == ({4: True, 5: False}, {4: (3, 4)}), read
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        types, code = Path(temporary, 'types.ts'), Path(temporary, 'code.ts')
        types.write_text("import type {A} from './a.ts';\nexport interface B extends A {}\n")
        code.write_text("import type {A} from './a.ts';\nexport const b: A | null = null;\n")
        said = only_types([types.as_posix(), code.as_posix(), 'a.js'])
        assert said == [types.as_posix()], said
    build_pages.build()
    print(quiet('node', '--expose-internals', HERE / 'covered.ts', 'test').strip())
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temporary:
        repo = Path(temporary) / 'repo'
        (repo / '.claude').mkdir(parents=True)
        script = repo / '.claude/a.py'
        script.write_text(
            'import subprocess, sys\nif len(sys.argv) > 1:\n    print("two")\nelse:\n'
            '    subprocess.run([sys.executable, __file__, "again"])\n'
            'for x in []:\n    print(x)\n'
            'subprocess.run(["node", __file__.removesuffix("py") + "js"], check=True)\n',
            encoding='utf-8',
        )
        (repo / '.claude/a.js').write_text(
            'if (process.argv.length > 9) {\n  console.log("many");\n'
            '} else {\n  console.log("few");\n}\n',
            encoding='utf-8',
        )
        # in a folder without an __init__.py, with a name that only sounds like a test's
        (repo / '.claude/b').mkdir()
        (repo / '.claude/b/never_tests.py').write_text('if 1:\n    pass\n', encoding='utf-8')
        (repo / '.claude/a_tests.py').write_text('', encoding='utf-8')
        subprocess.run(['git', 'init', '-q', str(repo)], check=True)
        os.environ['PANE_MEASURED'] = str(Path(temporary) / 'measured')
        try:
            assert run(['python', str(script)], repo) == 0
            both = measured(repo)
            all_of = both['Python']
            its = all_of['.claude/a.py']
            noted = code_that_ran(repo, 'Python')
        finally:
            del os.environ['PANE_MEASURED']
        assert sorted(all_of) == ['.claude/a.py', '.claude/b/never_tests.py'], all_of
        assert noted == [{name: digest(repo / name) for name in all_of}], noted
        # both ways of the if, the second one in a script that the first one started
        assert its.branches == {2: (2, 2), 6: (1, 2)}, its
        assert not its.lines[7], its
        page = both['JavaScript']['.claude/a.js']
        assert not page.lines[2] and page.lines[4], page  # of the script, only one way ran
        assert page.sums()[0] < page.sums()[1], page
    print('covered.py: all right')


WORDS = ('run', 'here', 'report', 'missing', 'clear', 'pack', 'unpack', 'test')


def main() -> None:
    """Do what's asked."""
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument('what', choices=WORDS)
    p.add_argument('rest', nargs=argparse.REMAINDER)
    a = p.parse_args()
    folder = Path(a.rest[0]).resolve() if a.rest and a.what in {'report', 'clear'} else PANE
    if a.what == 'run' and a.rest[:1] == ['--in']:
        sys.exit(run(a.rest[2:], Path(a.rest[1]).resolve()))
    elif a.what == 'run':
        sys.exit(run(a.rest))
    elif a.what == 'here':
        sys.exit(0 if here() else 1)
    elif a.what == 'report':
        report(folder)
    elif a.what == 'missing':
        missing(a.rest[0])
    elif a.what == 'clear':
        shutil.rmtree(where(folder), ignore_errors=True)
    elif a.what == 'pack':
        pack(Path(a.rest[0]))
    elif a.what == 'unpack':
        unpack([Path(file) for file in a.rest])
    else:
        test()


if __name__ == '__main__':
    utf8()
    main()

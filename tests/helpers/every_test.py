"""Whether every unit test, and every test inside the Android app, ran and passed at once.

    python tests/helpers/every_test.py              how many there are of each kind
    python tests/helpers/every_test.py <folder>     and which of them didn't run, or didn't pass at
        the first try, by what the runners wrote in there

A check that leaves tests out looks just like a good one. So the check of each push counts
them at its end (.github/workflows/agents.not.main.not.release.always.baseline.tests.yml).
What there is comes from the tests' own files, read as text, and never from the lists that the
runners go by: a test that a runner doesn't know is one that's missing here.

What ran is written down by what runs it, in the folder that PANE_RAN names: Node.js and JUnit in
their own form (*.xml), and python.py (tools.*.json). A virtual tablet's tests are in the file of
PANE_RESULTS (results.jsonl), and each try that failed is beside it (failures.py), also when the
tablet itself was lost. A test may run on several computers, and one that's left out on Linux, such
as what only Windows does, has to have passed on another.
"""

import ast
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections.abc import Iterator
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools/common'))
import failures
from where import utf8

TESTS = Path(__file__).resolve().parents[1]
PANE, APP, TOOLS, INSIDE = (
    "the pane's unit tests",
    "the app's unit tests",
    "the tools' unit tests",
    'the tests inside the app',
)
KINDS = (PANE, APP, TOOLS, INSIDE)
Names = dict[str, set[str]]  # of each kind, the names of its tests


def in_typescript(text: str) -> set[str]:
    """Return the names of the tests in a file of the pane's. ${...} in one can be anything."""
    starts = r'(?m)^\s*(?:void |await )?test\('
    quoted = r"""\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`([^`]*)`)"""
    said = {
        next(x for x in m.groups() if x is not None) for m in re.finditer(starts + quoted, text)
    }
    calls = len(re.findall(starts, text))
    if len(said) != calls:
        raise ValueError(f'{calls} tests, and {len(said)} names of their own')
    return {re.sub(r'\\(.)', r'\1', x) for x in said}


def in_kotlin(text: str) -> set[str]:
    """Return the names of the tests in a file of the app's."""
    marked = re.findall(r'(?m)^\s*@(?:\w+\.)*(?:Parameterized|Repeated)?Test\b', text)
    its = re.findall(
        r'(?m)^\s*@(?:\w+\.)*(?:Parameterized|Repeated)?Test\b'
        r'(?:(?!^\s*@(?:\w+\.)*(?:Parameterized|Repeated)?Test\b)[\s\S])*?'
        r'\bfun (?:`([^`]+)`|(\w+))\(',
        text,
    )
    names: set[str] = {a or b for a, b in its}
    if len(names) != len(marked):
        raise ValueError(f'{len(marked)} tests, and {len(names)} names of their own')
    return names


def in_python(text: str) -> set[str]:
    """Return the tests in a file of the tools', each as <class>.<name>."""
    return {
        f'{c.name}.{f.name}'
        for c in ast.parse(text).body
        if isinstance(c, ast.ClassDef)
        for f in c.body
        if isinstance(f, ast.FunctionDef) and f.name.startswith('test')
    }


def in_the_app(text: str) -> set[str]:
    """Return the tests that run inside the app, by what Inside.kt starts for each name."""
    return {f'inside_{n}' for n in re.findall(r'(?m)^\s*"(\w+)" to \{ on ->', text)}


def there(tests: Path = TESTS) -> Names:
    """Return every test there is."""

    def each(at: str, pattern: str) -> Iterator[tuple[str, str]]:
        for f in sorted((tests / at).rglob(pattern)):
            yield f.stem, f.read_text(encoding='utf-8')

    return {
        PANE: {f'{f}: {n}' for f, x in each('unit/pane', '*.ts') for n in in_typescript(x)},
        APP: {f'{f}: {n}' for f, x in each('unit/android', '*.kt') for n in in_kotlin(x)},
        TOOLS: {f'{f}: {n}' for f, x in each('unit/tools', 'test_*.py') for n in in_python(x)},
        INSIDE: {n for _, x in each('integration/android', 'Inside.kt') for n in in_the_app(x)},
    }


def in_xml(f: Path) -> Iterator[tuple[str, str, bool | None]]:
    """Return what a report says of each test: its kind, name, and whether it passed.

    None: it was left out there.
    """
    for x in ET.parse(f).getroot().iter('testcase'):  # noqa: S314 - our own runners wrote it
        went = None if x.find('skipped') is not None else True
        if x.find('failure') is not None or x.find('error') is not None:
            went = False
        if (of := x.get('file')) is not None:  # Node.js says it, and JUnit doesn't
            yield PANE, f'{Path(of.replace("\\", "/")).stem}: {x.get("name")}', went
        else:  # each of the values that one test is given is a line of its own
            name = re.sub(r'\([^()]*\)(?:\[\d+\])?$', '', x.get('name') or '')
            yield APP, f'{(x.get("classname") or "").rsplit(".", 1)[-1]}: {name}', went


def ran(at: Path) -> tuple[Names, Names]:
    """Return the tests that passed, and those of which a try failed, by what's in a folder."""
    good: Names = {k: set() for k in KINDS}
    bad: Names = {k: set() for k in KINDS}
    for f in at.rglob('*.xml'):
        for kind, name, went in in_xml(f):
            if went is not None:
                (good if went else bad)[kind].add(name)
    for f in at.rglob('tools.*.json'):
        for name in json.loads(f.read_text(encoding='utf-8')):
            file, _, rest = name.partition('.')
            good[TOOLS].add(f'{file}: {rest}')
    for f in at.rglob('results.jsonl'):
        for line in f.read_text(encoding='utf-8').splitlines():
            for name, went in json.loads(line)['how'].items():
                (good if went else bad)[INSIDE].add(name)
    bad[INSIDE] |= {x['test'] for x in failures.listed(at)}
    return good, bad


def missing(is_there: set[str], passed: set[str]) -> list[str]:
    """Return the tests that are there and didn't pass."""

    def has(name: str) -> bool:
        if '${' not in name:
            return name in passed
        any_of = '.*'.join(map(re.escape, re.split(r'\$\{[^}]*\}', name)))
        return any(re.fullmatch(any_of, x) for x in passed)

    return sorted(n for n in is_there if not has(n))


def judge(is_there: Names, good: Names, bad: Names) -> tuple[list[str], list[str]]:
    """Return what to say of each kind, and what's wrong."""
    said: list[str] = []
    wrong: list[str] = []
    for kind in KINDS:
        its = is_there[kind]
        left = missing(its, good[kind])
        said.append(f'{kind}: {len(its)} there are, {len(its) - len(left)} passed')
        if not its:
            wrong.append(f'{kind}: none was found, so nothing was looked at')
        wrong += [f'{kind}, passed nowhere: {n}' for n in left]
        wrong += [f'{kind}, a try of it failed: {n}' for n in sorted(bad[kind])]
    return said, wrong


def main(a: list[str]) -> int:
    """Do what the command says. Return how it ended."""
    if len(a) > 1 or a[:1] == ['--help']:
        sys.exit(__doc__)
    if not a:
        for kind, its in there().items():
            print(f'{kind}: {len(its)}')
        return 0
    said, wrong = judge(there(), *ran(Path(a[0])))
    print('\n'.join(said))
    for x in wrong:
        print(f'ERROR {x}')
    return 1 if wrong else 0


if __name__ == '__main__':
    utf8()
    sys.exit(main(sys.argv[1:]))

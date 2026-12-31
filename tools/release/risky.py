"""What in a change needs the human developer's yes, before main can have it.

    python tools/release/risky.py [<commit> [<since>]]    what's risky in it, by which rule, and
        where. Left out: the commit here, since it left main. It ends with an error when there is
        anything
    python tools/release/risky.py name [<commit> [<since>]]    the name of that very change. A yes
        is for that: it stays the same when the change is only moved onto a newer main, and when
        changelog.md is written, which github.py check does after a yes
    python tools/release/risky.py past <how many>    how many of main's last commits it would have
        held back, each by itself, and by which rule

What's in main can be released by itself, so this is where a person decides (the human developer,
2026.12.30). Risky is what risk.json says, which has a line for every file, and:

- a test that's gone, or one of its checks that's gone or isn't the same anymore, unless it only
  moved. A number that's another one in a test, since it can be a limit or how long it waits.
- a new exception to a check, such as noqa, in any file.
- a part or a tool that wasn't used before. A newer version of one in use isn't risky.
- a file it can't tell anything of: one that no line of the list has, or one of a test that isn't
  text.

GitHub gives the mark that main asks for only when nothing here is risky, or the yes is there
(tests.yml). It goes by the list that main has, and not by the change's own.

What this can't do: it sees files and lines, and not what they mean. A change to what's shown can
still lose something, and then it's for the tests to find. And until the agents have an account of
their own on GitHub, whoever can push can also change the workflow that asks: it's a rule, and no
lock.
"""

import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import installed
import repo
from repo import PANE, git
from where import utf8

LIST = PANE / 'tools/release/risk.json'
SAYS = json.loads(LIST.read_text(encoding='utf-8'))
RULES: dict[str, dict[str, Any]] = SAYS['rules']
TESTS = SAYS['tests']
NAMES = [re.compile(x) for x in TESTS['names']]
CHECKS, EXCEPTIONS = re.compile(TESTS['checks']), re.compile(TESTS['exceptions'])
LINES = {rule: [re.compile(x) for x in its.get('lines', [])] for rule, its in RULES.items()}
# what no name of a change goes by: this one file. It comes from the commits' titles by itself, and
# one that was written by hand is refused (changelog.py)
WRITTEN = 'changelog.md'
PRODUCT = ('apps/', 'course.data/')  # where the rules' lines are looked for
QUOTED = re.compile(r"""'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*\"""")
UNKNOWN = 'no line of the list has it'
# the files that name versions, and how the parts are found in each
PARTS = {
    'libs.txt': re.compile(r'(?m)^([\w.-]+:[\w.-]+):\S+ '),
    'standards.txt': re.compile(r'(?m)^([\w.-]+)=='),
    'requirements.txt': re.compile(r'(?m)^([\w.-]+)'),
}
type Risk = tuple[str, str, str]  # the rule, the file, and what in it


def fits(name: str) -> str:
    """Return the rule a file falls under: '' for one that's known, and unknown for no line."""
    if name.endswith('.md'):  # only words, wherever it is
        return ''
    best: tuple[int, str] = (-1, UNKNOWN)
    every = {**{k: v.get('files', []) for k, v in RULES.items()}, '': SAYS['known']}
    every['tests'] = TESTS['files']
    for rule, files in every.items():
        for x in files:
            if (name == x or (x.endswith('/') and name.startswith(x))) and len(x) > best[0]:
                best = len(x), rule
    return best[1]


def named(name: str, text: str) -> set[str] | None:
    """Return the parts a file names, or None when it names none."""
    file = name.rsplit('/', 1)[-1]
    if file in PARTS:
        return set(PARTS[file].findall(text))
    if file == 'package.json':
        its = json.loads(text or '{}')
        return {k for x, v in its.items() if x.endswith('ependencies') for k in v}
    if file == 'package-lock.json':
        return {k for k in json.loads(text or '{}').get('packages', {}) if k}
    if file in ('standards.lock.json', 'set.up.json'):
        return set(json.loads(text or '{}'))
    return None


def besides(name: str, text: str) -> str:
    """Return what a file says besides the versions of the parts it names."""
    file = name.rsplit('/', 1)[-1]
    if file == 'package.json':
        its = {k: v for k, v in json.loads(text or '{}').items() if not k.endswith('ependencies')}
        return json.dumps(its, sort_keys=True)
    if named(name, text) is not None:
        return ''
    its = text.encode()
    for version in installed.VERSIONS:
        its = re.sub(version, b'', its)
    return its.decode()


def checks(text: str) -> Counter[str]:
    """Return every check in a test, whole, however many lines it has and wherever they break.

    One whose end isn't found goes on to the end of the file, so nothing after it changes unseen.
    """
    out: Counter[str] = Counter()
    # what's in quotes stays, and its brackets don't count
    bare = QUOTED.sub(lambda m: '"' * len(m[0]), text)
    at = 0
    while m := CHECKS.search(bare, at):
        deep, at = 0, m.start()
        for c in bare[m.start() :]:
            deep += {'(': 1, '[': 1, '{': 1, ')': -1, ']': -1, '}': -1}.get(c, 0)
            if deep < 0 or (deep == 0 and c in '\n;'):
                break
            at += 1
        at = max(at, m.end())
        whole = ' '.join(text[m.start() : at].split())
        out[re.sub(r' ?([()\[\]{},.]) ?', r'\1', whole).replace(',)', ')')] += 1
    return out


def lines(text: str) -> Counter[str]:
    """Return a file's lines, without what's only words about the code."""
    its = (' '.join(x.split()) for x in text.splitlines())
    return Counter(x for x in its if x and not x.startswith(('//', '#', '*', '/*')))


def less(was: Counter[str], now: Counter[str]) -> list[str]:
    """Return what there's less of than before."""
    return list((was - now).elements())


def runs(text: str) -> dict[tuple[str, str], set[str]]:
    """Return which tests covers.json says each file of the pane and the app can break."""
    out: dict[tuple[str, str], set[str]] = {}
    for kind, its in json.loads(text).items():
        if kind == 'about':
            continue
        groups = its.get('groups', {})

        def flat(names: list[str], groups: dict[str, list[str]] = groups) -> set[str]:
            return {x for n in names for x in (flat(groups[n[1:]]) if n[0] == '+' else {n})}

        for file, names in its['files'].items():
            out[kind, file] = flat(names) | set(its.get('always', []))
    return out


def fewer(name: str, old: str, new: str) -> list[Risk]:
    """Return for which files fewer tests run than before. One that had no line had every test."""
    was, now = runs(old), runs(new)
    out: list[Risk] = []
    for at, tests in sorted(now.items()):
        what = f'for {at[1]}, on {at[0]},'
        if at not in was:
            out.append(('checks', name, f'{what} no longer every test runs'))
        elif less_ := was[at] - tests:
            out.append(('checks', name, f'{what} no longer runs {", ".join(sorted(less_))}'))
    return out


def in_tests(was: dict[str, str], now: dict[str, str]) -> list[Risk]:
    """Return what the tests lost: whole ones, checks, and numbers. One that moved is there."""
    out: list[Risk] = []
    every = sorted({*was, *now})

    def found(its: dict[str, str], what: re.Pattern[str]) -> set[str]:
        return {x for text in its.values() for x in what.findall(text)}

    gone = {x for what in NAMES for x in found(was, what) - found(now, what)}
    here = sum((checks(x) for x in now.values()), Counter())
    left = sum((checks(x) for x in was.values()), Counter()) - here
    for name in every:
        old, new = was.get(name, ''), now.get(name, '')
        if name not in now:
            out.append(('checks', name, 'the file is gone'))
        out += [
            ('checks', name, f'the test {x} is gone')
            for x in sorted(gone)
            if any(x in what.findall(old) for what in NAMES)
        ]
        if name.endswith('kinds.json') and old and new:
            a, b = (json.loads(x).get('tests', {}) for x in (old, new))
            lost = {(k, t) for k in a for t in a[k]} - {(k, t) for k in b for t in b[k]}
            out += [('checks', name, f'{k} has no {t} anymore') for k, t in sorted(lost)]
        if name.endswith('covers.json') and old and new:
            out += fewer(name, old, new)
        for x, n in (checks(old) & left).items():
            left[x] -= n
            out.append(('checks', name, f'a check is gone or another one: {x}'))
        plain = {re.sub(r'\d+', '0', x): x for x in less(lines(new), lines(old))}
        for x in less(lines(old), lines(new)):
            other = plain.get(re.sub(r'\d+', '0', x))
            if other is not None and not CHECKS.search(x):
                out.append(('checks', name, f'a number is another one: {x} -> {other}'))
    return out


def exceptions(text: str) -> Counter[str]:
    """Return each exception to a check, with its reason: where it stands doesn't matter."""
    its = (' '.join(x.split()) for x in text.splitlines())
    return Counter(x[m.start() :] for x in its if (m := EXCEPTIONS.search(x)))


def of(was: dict[str, str | None], now: dict[str, str | None]) -> list[Risk]:
    """Return what's risky between the files as they were and as they are now.

    Only the ones that changed. None is a file that isn't text.
    """
    out: list[Risk] = []
    tests: tuple[dict[str, str], dict[str, str]] = {}, {}
    gone: Counter[str] = Counter()
    for name, text in was.items():
        gone += exceptions(text or '') - exceptions(now.get(name) or '')
    for name in sorted({*was, *now}):
        old, new, rule = was.get(name, ''), now.get(name, ''), fits(name)
        if (old is None or new is None) and rule in ('', 'tests'):
            if rule or name.startswith(PRODUCT):
                out.append(('checks' if rule else 'unknown', name, "it isn't text"))
            continue
        a, b = old or '', new or ''
        parts, had = named(name, b), named(name, a) or set()
        if parts is not None:
            out += [('parts', name, f'{x} is new') for x in sorted(parts - had)]
        if a and b and besides(name, a) == besides(name, b):
            continue  # only versions
        if rule == 'tests':
            for its, text in zip(tests, (a, b), strict=True):
                if name in (was if its is tests[0] else now):
                    its[name] = text
        elif rule == UNKNOWN:
            out.append(('unknown', name, UNKNOWN))
        elif rule:
            out.append((rule, name, ''))
        elif parts is not None and besides(name, b):
            out.append(('checks', name, 'more than the parts changed in it'))
        elif name.startswith(PRODUCT):
            differs = [*less(lines(a), lines(b)), *less(lines(b), lines(a))]
            out += [
                (k, name, x)
                for k, what in LINES.items()
                for x in differs
                if any(w.search(x) for w in what)
            ]
        if not name.endswith(('.md', LIST.name)):
            fresh = exceptions(b) - exceptions(a)
            moved = fresh & gone
            gone -= moved
            out += [('checks', name, f'an exception: {x}') for x in (fresh - moved).elements()]
    return [*out, *in_tests(*tests)]


def files(commit: str, names: set[str]) -> dict[str, str | None]:
    """Return these files as a commit has them. None is one that isn't text."""
    out: dict[str, str | None] = {}
    for name, says in repo.of_commit(('-C', str(PANE)), commit, names.__contains__):
        try:
            text = None if b'\0' in says else says.decode('utf-8').replace('\r\n', '\n')
        except UnicodeDecodeError:
            text = None
        out[name] = text
    return out


def start(commit: str) -> str:
    """Return the commit that a change begins after: where it left main."""
    return git('merge-base', commit, 'origin/main')


def risks(commit: str, since: str) -> list[Risk]:
    """Return what's risky in all that changed between two commits."""
    said = git('diff', '--name-only', '--no-renames', '-z', since, commit)
    names = {x for x in said.split('\0') if x}
    return of(files(since, names), files(commit, names)) if names else []


def name_of(commit: str, since: str) -> str:
    """Return the name of a change: the same wherever in the files it stands, and only then.

    Only what's in changelog.md isn't looked at (WRITTEN).
    """
    how = ('--no-ext-diff', '--no-textconv', '--no-renames', '--no-color', '--full-index')
    how = (*how, '--binary', '-U3', '--diff-algorithm=myers', '--src-prefix=a/', '--dst-prefix=b/')
    all_ = ('--', ':(top)', f':(top,exclude,literal){WRITTEN}')
    text = git('-c', 'core.quotepath=on', 'diff', *how, since, commit, *all_)
    text = re.sub(r'(?m)^@@ .*$', '@@', text)
    # which files Git goes from and to says where a text moved as well. What isn't text is below it
    text = re.sub(r'(?m)^index [0-9a-f]+\.\.[0-9a-f]+', 'index', text)
    return hashlib.sha256(text.encode()).hexdigest()[:20]


def told(its: list[Risk]) -> str:
    """Return it in words, a rule at a time."""
    out = []
    for rule in dict.fromkeys(x[0] for x in its):
        out.append(f'{RULES[rule]["is"] if rule in RULES else "what the list does not know"}:')
        out += [f'  {f}{": " if what else ""}{what[:160]}' for r, f, what in its if r == rule]
    return '\n'.join(out)


def past(count: int) -> str:
    """Return what this would have held back of main's last commits, each by itself."""
    its = git('rev-list', '--first-parent', '-n', str(count), 'origin/main').split()
    held: dict[str, set[str]] = {}
    out = []
    for c in reversed(its):
        found = risks(c, f'{c}^')
        for rule in {x[0] for x in found}:
            held.setdefault(rule, set()).add(c)
        said = '; '.join(f'{r}: {f} {w[:70]}'.strip() for r, f, w in found[:3])
        out.append(f'{"yes" if found else "-":4}{git("log", "-1", "--format=%h %s", c)}  [{said}]')
    any_ = set().union(*held.values()) if held else set()
    out.append(f'{len(any_)} of {len(its)} would wait for a yes')
    out += [f'  {k}: {len(v)}' for k, v in sorted(held.items())]
    return '\n'.join(out)


def main(a: list[str]) -> None:
    """Say it."""
    if a[:1] == ['past'] and len(a) == 2 and a[1].isdigit():
        print(past(int(a[1])))
        return
    just = a[:1] == ['name']
    rest = a[1:] if just else a
    if len(rest) > 2 or (rest and rest[0].startswith('-')):
        sys.exit(__doc__)
    commit = git('rev-parse', '--verify', f'{rest[0] if rest else "HEAD"}^{{commit}}')
    since = git('rev-parse', '--verify', f'{rest[1]}^{{commit}}') if rest[1:] else start(commit)
    if just:
        print(name_of(commit, since))
        return
    its = risks(commit, since)
    print(told(its) or 'Nothing in it is risky.')
    if its:
        sys.exit(1)


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

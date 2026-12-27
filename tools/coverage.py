"""What the tests really run, on every platform: which branches of the code no test reaches, and which tests reach nothing that another one doesn't (2026.12.25).

    python tools/coverage.py make           a copy of the code with a numbered mark in every branch, in pane.cover/ of the folder for what is tried (AWAY in course.tools/where.py)
    python tools/coverage.py here           make it, and run on it what this computer can: the unit tests, the tools' own tests, and the rounds of syncing
    python tools/coverage.py github         make it, and have GitHub run the windows and the virtual tablets on it (branch test/measure-code-no-test-reaches), then take up what they reached
    python tools/coverage.py report [FILE]  what isn't reached, file by file, and each test's own share. FILE: every branch of that one
    python tools/coverage.py test

The code itself is never changed. In the copy, a mark is a call that writes down its number the first time it's come by: cover(n) in the scripts (coverage.marks/marks.js, with Node's own parser), and Cov.at(n)
in the Android app (coverage.marks/Marks.java, with Java's). Python tells which lines ran by itself (coverage.marks/sitecustomize.py). Nothing had to be installed for it.
A run on the copy never counts for a release (tested.py): the app and the code aren't the ones that go out. So it's run after a new feature, not every time.
"""

import collections
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import look
import repo
from repo import AWAY, PANE

HERE = Path(__file__).resolve().parent / 'coverage.marks'
BRANCH = 'test/measure-code-no-test-reaches'
TOP = AWAY / 'pane.cover'
COPY, HITS = TOP / 'study.pane', TOP / 'hits'
SCRIPTS, JAVA = (
    ('windows/*.js', 'windows/page/*.js', 'shared/page/*.js', 'android/page/*.js'),
    'android/java/study/pane/app/*.java',
)
FIRST = 100000  # the Android app's marks begin here
NOT = ('tests', 'android/signing')
PYTHON = ('course.tools/*.py', 'windows/*.py', 'android/*.py', 'tools/*.py')


def change(name, *pairs):
    """Change a file of the copy. Each piece has to be there once, or this script is behind."""
    f = COPY / name
    t = f.read_text(encoding='utf-8')
    for old, new in pairs:
        if t.count(old) != 1:
            sys.exit(
                f'{name} changed: coverage.py looks for {old!r}, and it is there {t.count(old)} times'
            )
        t = t.replace(old, new)
    f.write_text(t, encoding='utf-8', newline='\n')


def make():
    """The copy, with its marks. { number: (file, line, what's there) } is kept beside it."""
    shutil.rmtree(COPY, ignore_errors=True)
    for n in repo.files():
        (COPY / n).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(PANE / n, COPY / n)
    (TOP / 'study.pane.places.json').write_text(
        json.dumps({'live': str(TOP / 'live'), 'away': str(AWAY)}), encoding='utf-8'
    )
    js = [f.relative_to(COPY).as_posix() for p in SCRIPTS for f in sorted(COPY.glob(p))]
    java = [f.relative_to(COPY).as_posix() for f in sorted(COPY.glob(JAVA))]
    run = lambda *a: (
        subprocess.run(
            [str(x) for x in a],
            cwd=COPY,
            check=True,
            capture_output=True,
            text=True,
            encoding='utf-8',
        ).stdout
    )
    marks = {
        n: (f, line, says)
        for f, its in json.loads(
            run('node', '--expose-internals', HERE / 'marks.js', 1, *js)
        ).items()
        for n, line, says in its
    }
    for x in run('java', HERE / 'Marks.java', FIRST, *java).splitlines():
        n, f, line, says = x.split('\t', 3)
        marks[int(n)] = (f, int(line), says)
    shutil.copyfile(HERE / 'Cov.java', COPY / 'android/java/study/pane/app/Cov.java')
    for f, at in (
        ('MainActivity', 'final class Bridge {'),
        ('Typed', 'final class Kept {'),
    ):  # the pages in the app tell it theirs
        change(
            f'android/java/study/pane/app/{f}.java',
            (
                at,
                f'{at} @android.webkit.JavascriptInterface public void cover(int n) {{ Cov.at(n); }}',
            ),
        )
    change(
        'windows/main.js',
        (
            '`(${f})(...${JSON.stringify(args)})`',
            "`globalThis.cover??=n=>console.debug('cover '+n);(${f})(...${JSON.stringify(args)})`",
        ),
    )  # what it sends into Chrome's PDF viewer has marks too
    change('tests/runners/sync.py', ("'Note', 'Paper')", "'Note', 'Paper', 'Cov')"))
    change(
        'tests/runners/inside.the.pane.js',
        (
            'const out=[]; const T0',
            "app.on('web-contents-created',(e,w)=>w.on('console-message',d=>{const m=/^cover (\\d+)$/.exec(d.message);if(m)fs.appendFileSync(path.join(process.env.PANE_COVER,'windows.'+path.basename(process.env.PT_CASE,'.js')+'.txt'),m[1]+'\\n')}));\nconst out=[]; const T0",
        ),
    )
    change(
        'tests/runners/tablet.py',
        (
            "    log = sh('logcat -d -s AndroidRuntime:E pane:W')\n",
            "    log = sh('logcat -d -s AndroidRuntime:E pane:W')\n    if os.environ.get('PANE_COVER'):\n        its = f'/data/data/{APP}/cover.txt'\n"
            "        with open(Path(os.environ['PANE_COVER']) / f'tablet.{t.__name__}.txt', 'a') as f:\n            f.write(sh(f'cat {its} 2>/dev/null; rm -f {its}'))\n",
        ),
    )
    flow = COPY / '.github/workflows/tests.yml'
    t = flow.read_text(encoding='utf-8')
    t, b = re.subn(
        r'(?m)^env: \{ PYTHONUTF8: 1 \}',
        'env: { PYTHONUTF8: 1, PANE_COVER: "${{ github.workspace }}/hits" }',
        t,
    )
    t, c = re.subn(
        r'path: "\$\{\{ runner\.temp \}\}/results\.jsonl"',
        'path: "${{ github.workspace }}/hits/*.txt"',
        t,
    )
    if (b, c) != (1, 2):
        sys.exit('tests.yml changed: coverage.py no longer knows it')
    flow.write_text(t, encoding='utf-8', newline='\n')
    (COPY / 'hits').mkdir()
    (COPY / 'hits/readme.md').write_text('What the tests reached.\n', encoding='utf-8')
    HITS.mkdir(exist_ok=True)
    (TOP / 'marks.json').write_text(json.dumps(marks), encoding='utf-8')
    print(f'{len(marks)} branches in {len({m[0] for m in marks.values()})} files: {COPY}')
    return marks


def here():
    """What this computer can run at once with anything else: the unit tests, the tools' own, and syncing."""
    make()
    for f in HITS.glob('*.txt'):
        if not f.name.startswith(('windows.', 'tablet.')):
            f.unlink()
    env = {
        **os.environ,
        'PANE_COVER': str(HITS),
        'PANE_COVER_TOP': str(COPY),
        'PYTHONPATH': str(HERE),
        'PYTHONUTF8': '1',
        'PANE_RESULTS': str(TOP / 'results.jsonl'),
    }
    made = subprocess.run(
        [sys.executable, str(COPY / 'tests/made.up/made_up.py')],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    each = {
        'unit': ['node', '--test', *map(str, sorted((COPY / 'tests/unit').glob('*.js')))],
        'own': [sys.executable, str(COPY / 'tools/github.py'), 'own'],
        'sync': [sys.executable, str(COPY / 'tests/runners/sync.py'), '0', '40'],
        'covers': [sys.executable, str(COPY / 'tests/runners/covers.py'), 'test'],
    }
    runs = {
        k: subprocess.Popen(
            a,
            env={**env, 'STUDY_PANE_COURSES': made},
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
        )
        for k, a in each.items()
    }
    for k, p in runs.items():
        says = p.communicate()[0].decode('utf-8', 'replace')
        print(
            f'{"ok   " if not p.returncode else "ERROR"} {k}',
            *([] if not p.returncode else re.findall(r'(?m)^(?:✖|ERROR|\w*Error).*', says)[:12]),
            sep='\n      ',
        )


def github():
    """The windows and the tablets, on GitHub, all of them on the copy."""
    import github as g

    make()
    now = {k: g.tested.code(k) for k in g.tested.RUN}
    look.stop()  # the copy is this same code
    with tempfile.TemporaryDirectory() as t:
        env = {
            'GIT_INDEX_FILE': str(Path(t) / 'index'),
            'GIT_WORK_TREE': str(COPY),
            'GIT_DIR': repo.git('rev-parse', '--absolute-git-dir'),
        }
        git = lambda *a: subprocess.run(
            ['git', *a],
            cwd=COPY,
            env={**os.environ, **env},
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
        git('add', '-A', '-f', '.')
        sent = git(
            'commit-tree',
            git('write-tree'),
            '-p',
            repo.git('rev-parse', 'origin/main'),
            '-m',
            'test: measure which code no test reaches\n\nA copy of the code with a mark in every branch of it. Never merged or released: tools/coverage.py says how it works.\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>',
        )
    repo.git('push', '-q', 'origin', f'{sent}:refs/heads/{BRANCH}')
    try:
        run, _ = g.start(
            BRANCH,
            sent,
            'measure which code no test reaches',
            g.ask(
                {k: v['app'] for k, v in now.items()},
                {k: list(v['tests']) for k, v in now.items()},
                g.times(),
                False,
            ),
        )
        take(run)
    finally:
        repo.git('push', '-q', 'origin', '--delete', BRANCH)


def take(run):
    import github as g

    for f in [*HITS.glob('windows.*'), *HITS.glob('tablet.*')]:
        f.unlink()
    with tempfile.TemporaryDirectory() as t:
        for a in g.api(f'actions/runs/{run}/artifacts?per_page=100')['artifacts']:
            if a['name'].startswith('test-results.'):
                g.gh(
                    'run',
                    'download',
                    str(run),
                    '-R',
                    repo.REPO,
                    '-n',
                    a['name'],
                    '-D',
                    str(Path(t) / a['name']),
                )
        for f in Path(t).rglob('*.txt'):
            with (HITS / f.name).open('a', encoding='utf-8') as to:
                to.write(f.read_text(encoding='utf-8'))


def reached():
    """{ test: the marks it came by }."""
    return {
        f.stem: {int(x) for x in f.read_text(encoding='utf-8').split()}
        for f in sorted(HITS.glob('*.txt'))
        if not f.name.startswith('python.')
    }


def lines():
    """The scripts' own lines: { file: (all of them that can run, the ones that did) }."""
    ran, out = collections.defaultdict(set), {}
    for f in HITS.glob('python.*.txt'):
        for x in f.read_text(encoding='utf-8').splitlines():
            n, k = x.split('\t')
            ran[n.lower()].add(int(k))
    for p in PYTHON:
        for f in sorted(COPY.glob(p)):
            n, can = f.relative_to(COPY).as_posix(), set()
            codes = [compile(f.read_text(encoding='utf-8'), str(f), 'exec')]
            for c in codes:
                can |= {k for _, _, k in c.co_lines() if k}
                codes += [k for k in c.co_consts if hasattr(k, 'co_lines')]
            out[n] = can, ran[n.lower()] & can
    return out


def platform(test):
    return (
        'computer'
        if test.startswith('windows.')
        else 'tablet'
        if test.startswith('tablet.')
        else 'phone'
        if test == 'phone'
        else test
    )


def report(only=None):
    marks = {
        int(n): m for n, m in json.loads((TOP / 'marks.json').read_text(encoding='utf-8')).items()
    }
    by = reached()
    who = collections.defaultdict(set)
    for t, its in by.items():
        for n in its:
            who[n].add(t)
    files = collections.defaultdict(list)
    for n, m in marks.items():
        files[m[0]].append(n)
    if only:
        for n in sorted(n for f, its in files.items() if f.endswith(only) for n in its):
            w = {platform(t) for t in who[n]}
            print(
                f'{marks[n][1]:5} {"  ".join(k if k in w else "-" * len(k) for k in ("unit", "computer", "tablet", "sync"))}  {marks[n][2]}'
            )
        return
    print(f'{"":52}{"branches":>9}{"reached":>9}   unit  computer  tablet  sync')
    all_ = [0, 0]
    for f, its in sorted(files.items()):
        got = {
            k: sum(any(platform(t) == k for t in who[n]) for n in its)
            for k in ('unit', 'computer', 'tablet', 'sync')
        }
        some = sum(bool(who[n]) for n in its)
        all_[0] += len(its)
        all_[1] += some
        print(
            f'{f.replace("android/java/study/pane/app/", "app: "):52}{len(its):9}{some * 100 // max(1, len(its)):8}% {got["unit"]:6}{got["computer"]:10}{got["tablet"]:8}{got["sync"]:6}'
        )
    print(f'{"all of it":52}{all_[0]:9}{all_[1] * 100 / all_[0]:8.1f}%\n')
    for f, (can, ran) in lines().items():
        print(f'{f:52}{len(can):9}{len(ran) * 100 // max(1, len(can)):8}% lines')
    print('\nWhat only one test reaches, and the seconds it takes on GitHub:')
    import github as g

    took = g.times()
    for t, its in sorted(by.items(), key=lambda x: len([n for n in x[1] if len(who[n]) == 1])):
        print(
            f'{t:26}{len(its):6}  alone {sum(len(who[n]) == 1 for n in its):4}  {took.get(t.split(".", 1)[-1], "")}'
        )


def test():
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        a = t / 'a.js'
        a.write_text(
            "'use strict';\nconst f = x => x ? { a: 1 } : null, g = async x => { if (x) return 1; return x || 2; };\nswitch (f(1).a) { case 1: g(); break; default: g(2); }\nmodule.exports = [f, g];\n",
            encoding='utf-8',
        )
        its = json.loads(
            subprocess.run(
                ['node', '--expose-internals', str(HERE / 'marks.js'), '5', str(a)],
                check=True,
                capture_output=True,
                text=True,
            ).stdout
        )[str(a)]
        says = subprocess.run(
            [
                'node',
                '-e',
                f'const [f] = require({json.dumps(str(a))}); if (f(1).a !== 1 || f(0) !== null || (function () {{ return this }})() === undefined) throw 1',
            ],
            env={**os.environ, 'PANE_COVER': str(t)},
            capture_output=True,
            text=True,
        )
        assert not says.returncode, says.stderr
        got = {int(x) for x in (t / 'unit.txt').read_text().split()}
        missed = [m[2] for m in its if m[0] not in got]
        assert its[0][0] == 5 and missed == ['return 1; return x || 2; };', 'g(2); }'], missed
        b = t / 'B.java'
        b.write_text(
            'class B {\n    interface S { int a(int x) throws java.io.IOException; }\n    int k; B() { this(1); }\n    B(int x) { super(); if (x > 0) k = 2; else k = 3; }\n    static int f(int y) { switch (y) { case 1 -> y++; default -> { } } return switch (y) { case 2 -> 7; default -> 8; }; }\n'
            '    public static void main(String[] a) throws Exception { S s = x -> x + 1; Runnable r = () -> new B(); Runnable q = () -> System.gc(); r.run(); for (int i = 0; i < 2; i++) s.a(i); if (f(1) != 7 || s.a(1) != 2) throw new Exception(); }\n}\n',
            encoding='utf-8',
        )
        n = subprocess.run(
            ['java', str(HERE / 'Marks.java'), '50', str(b)],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.splitlines()
        c = t / 'Cov.java'
        c.write_text(
            (HERE / 'Cov.java')
            .read_text(encoding='utf-8')
            .replace('package study.pane.app;', '')
            .replace('/sync.txt', '/b.txt'),
            encoding='utf-8',
        )
        for x in (['javac', '-d', str(t), str(b), str(c)], ['java', '-cp', str(t), 'B']):
            p = subprocess.run(
                x, env={**os.environ, 'PANE_COVER': str(t)}, capture_output=True, text=True
            )
            assert not p.returncode, p.stderr + b.read_text(encoding='utf-8')
        got = {int(x) for x in (t / 'b.txt').read_text().split()}
        missed = [x.split('\t')[3] for x in n if int(x.split('\t')[0]) not in got]
        assert len(missed) == 4 and any(x.startswith('System.gc()') for x in missed), missed
    print('coverage.py: all right')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    a = sys.argv[1:]
    if a[:1] == ['report'] and len(a) < 3:
        report(*a[1:])
    elif a[:1] == ['take'] and len(a) == 2:
        take(a[1])
    elif a in (['make'], ['here'], ['github'], ['test']):
        {'make': make, 'here': here, 'github': github, 'test': test}[a[0]]()
    else:
        sys.exit(__doc__)

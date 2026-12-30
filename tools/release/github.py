"""The study pane's tests and its Android app, on GitHub's computers.

    python tools/release/github.py check <branch> "<what changed>"        send the commits here to
        that branch, and have what's left tested on them. All of it passed: the app comes back
    python tools/release/github.py check <branch> "<what changed>" --all  every test again
    python tools/release/github.py check <branch> "<what changed>" front lasso    only these

    python tools/release/github.py repeat <branch> <test> [times]         one of the virtual
        tablet's tests, this many times on each of 16 of them, to catch what fails only now and
        then

    python tools/release/github.py tries <run> [--json]    every try of a test that failed in a
        run, also of one that then passed, and where its files are. check ends with the same list.
        --json: for a program, a list of { test, on, try, why, ran_again, folder, kept, run }

    python tools/release/github.py plan          on GitHub: what this push needs, for
        .github/workflows/tests.yml
    python tools/release/github.py measured      one name for all the code that's measured, and all
        that measures it
    python tools/release/github.py own           the tools' own tests
    python tools/release/github.py hash          one name for this very code
    python tools/release/github.py test

seconds.per.test.json has how long each test took there, so the virtual tablets all end at about
the same time.

What changed is the title of the run on GitHub, so say it in words that still mean something months
from now: "class notes by date, and the course map with a column for each exam".

The branch is named for the work that's on it, as <type>/<what-it-does>, such as
feat/computer-syncs-without-onedrives-program: the types are those of the commits (TYPES), and it's
the same branch for as long as that work goes on. A name that only says it's a test or a try is
refused (named).

Commit first, on main here, in small commits. A check sends those very commits to the branch, and
starts the tests on them, once find_private.py has found nothing private. It never overwrites the
branch: a correction is one more commit. What comes back is written down here as if they had run
here, so it's the same rule wherever a test ran. When every test has passed on the last commit,
GitHub lets main have it: push main, and the branch can go. GitHub refuses a push to main of any
commit that hasn't been marked as tested (GATE, by the last job of .github/workflows/tests.yml).
The push runs whatever hasn't passed on that very code yet, and then releases it. A push to a
branch alone tests nothing: it's how unfinished work is kept safe.

Before main can have a commit, its code is also checked against the published standards, and every
test runs a second time, measured, to see how much of the code they all reach. That needs an app
made for measuring, which writes down what runs of it: it's signed with a key that's gone with its
computer, and is never the one that's kept as tested. Its 16 virtual tablets come after the first
16, once those have passed. The same code is only measured once. What the tests reach comes back
here, for standards.py coverage and the container's judge.

Only GitHub's standard computers, which are free for a public repo. Never a larger one, and never
this computer as one of them: anyone could have it run something.
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tests/helpers'))
import covered
import failures
import find_private
import kinds
import passed_tests as tested
from repo import DEV, PANE, REPO, digest, files, git
from where import utf8

ABOUT = {
    'pens': 'pens and erasing',
    'wksht': 'the wksht screen',
    'reader': 'txtbk and study guides',
    'lists': 'main screen and class notes',
    'drive': 'OneDrive and updates',
    'semester': 'six courses in the middle of a semester',
}  # tests/<type>/android/<this>.py
TIMES = '.github/seconds.per.test.json'
# the mark that main waits for: this name is in main's protection on GitHub too
GATE = 'tested, so main can have it'
# whether the virtual tablet runs there too. It needs a public repo's computers, with 4 processors
# and 16 GB: with 2 and 8 it froze
TABLET: bool = True
TABLETS, SHORT = (
    16,
    150,
    # virtual tablets at once, each on a computer of its own, and how many seconds of tests are
    # worth another one. GitHub gives 20 computers at a time (docs.github.com, Actions limits):
    # syncing, the windows, the installer, and the smoke test have the other four
)
PASSED = 'android-app-that-passed-every-test'  # what the run leaves then
REACHED = 'what-the-tests-reach'  # and this, once it's measured
TYPES = [
    'feat',
    'fix',
    'build',
    'chore',
    'ci',
    'docs',
    'style',
    'refactor',
    'perf',
    'test',
    'revert',
]  # the same as a commit's
VAGUE = {
    'test',
    'tests',
    'testing',
    'try',
    'trial',
    'check',
    'release',
    'before',
    'after',
    'update',
    'updates',
    'change',
    'changes',
    'misc',
    'work',
    'wip',
    'stuff',
    'new',
    'fix',
    'fixes',
    'temp',
}  # say nothing about the work by themselves
SIGNED = '\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>'


# ---- on both sides


def about(name: str) -> str:
    """Return what a test is about: the file it's in.

    One at a phone's size (phone_) goes with the same one at a tablet's, or its name says it.
    """
    n = name.removeprefix('phone_')
    at = {
        m: f.stem
        for f in sorted((PANE / 'tests').glob('*/android/*.py'))
        for m in re.findall(r'(?m)^def (\w+)\(\)', f.read_text(encoding='utf-8'))
    }
    return {'pen': 'pens', 'book': 'reader'}.get(n) or next(
        (k for k in ABOUT if k == n or at.get(n) == k), 'wksht'
    )


def tablets(names: list[str], took: dict[str, int], most: int = TABLETS) -> list[dict[str, Any]]:
    """Virtual tablets that all end at about the same time.

    The longest test first, each to the tablet with the least to do. On a tablet they go in the
    order of what they're about, and its name says what's tested on it.
    """
    t, kinds = lambda n: took.get(n, 90), list(ABOUT)
    line = sorted(names, key=lambda n: (-t(n), n))
    on = [[] for _ in range(min(most, len(line), -(-sum(map(t, line)) // SHORT)))]
    for n in line:
        min(on, key=lambda its: sum(map(t, its))).append(n)
    on = sorted(
        (sorted(its, key=lambda n: (kinds.index(about(n)), -t(n), n)) for its in on),
        key=lambda its: (kinds.index(about(its[0])), its),
    )

    def says(its: list[str]) -> str:
        return ', '.join(dict.fromkeys(ABOUT[about(n)] for n in its))

    return [
        {
            'n': i + 1,
            'name': f'Android tablet {i + 1}: {says(x)} ({", ".join(x)})',
            'names': ' '.join(x),
        }
        for i, x in enumerate(on)
    ]


def measured_tablets(took: dict[str, int]) -> list[dict[str, Any]]:
    """Virtual tablets for every test again, measured, with those that run inside the app."""
    inside = kinds.inside()
    out = []
    for x in tablets([*tested.code('tablet')['tests'], *inside], took):
        its = x['names'].split()
        own = [n for n in its if n in inside]
        words = kinds.words([n for n in its if n not in inside], 'android').split()
        if own:
            words += ['integration', 'android', *own]
        name = x['name'].replace(':', ', measured:', 1)
        out.append({'n': x['n'], 'name': name, 'names': ' '.join(words)})
    return out


def ask(
    now: dict[str, str], left: dict[str, list[str]], took: dict[str, Any], final: bool = True
) -> dict[str, Any]:
    """Return what to have tested.

    final: with these, everything has passed, so the app is signed at the end.
    """
    return {
        'windows': left['windows'],
        'tablet': tablets(left['tablet'], took),
        'app': bool(left['tablet']) or final,
        'final': final,
        'code': now,
    }


def times() -> dict[str, Any]:
    """Return how long each test took."""
    f = PANE / TIMES
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}


# ---- on GitHub


def on_windows(names: list[str]) -> str:
    """Return what to give run.py for these tests of the pane.

    The ones without a window always run before the others. By themselves they have to be named.
    """
    if windows := kinds.words([n for n in names if n != 'unit'], 'windows'):
        return windows
    scripts = 'integration syncing cloud syncing'  # and not the app's rounds, which it has too
    return f'unit pane performance pane {scripts}' if names else ''


def plan() -> None:
    """Say what a run has to test, and share it out over the computers."""
    if asks := os.environ.get('ASK', ''):  # a push to main sets it too, with nothing in it
        a = json.loads(asks)
    else:  # a push to main: nothing, if this very code has passed
        now = {k: tested.code(k) for k in tested.RUN}
        done = os.environ.get('PASSED') == 'true'
        a = ask(
            {k: v['app'] for k, v in now.items()},
            {
                k: [] if done or (k == 'tablet' and not TABLET) else list(v['tests'])
                for k, v in now.items()
            },
            times(),
            False,
        )
        a['app'] = not done
    # the numbers of this very code can be there from an earlier run. Then they're only judged
    measure = a['final'] and os.environ.get('MEASURED') != 'true'
    out = {
        'measure': str(measure).lower(),
        'measured': json.dumps(measured_tablets(times()) if measure else []),
        'windows': on_windows(a['windows']),
        'tablet': json.dumps(
            [{**x, 'names': kinds.words(x['names'].split(), 'android')} for x in a['tablet']]
        ),
        'app': str(a['app']).lower(),
        'final': str(a['final']).lower(),
        'made': tested.load('tests/helpers/made.up/made_up.py', PANE).stamp()[:32],
    }  # which made-up courses
    with Path(os.environ['GITHUB_OUTPUT']).open('a', encoding='utf-8') as g:
        g.write(''.join(f'{k}={v}\n' for k, v in out.items()))
    print(json.dumps(out, indent=1))


def own() -> None:
    """Run the tools' own tests.

    All of them, then an error if one found a fault.
    """
    bad = 0
    for f in (
        'tests/helpers/python.py',
        'tools/release/github.py',
        'tests/helpers/passed_tests.py',
        'tools/release/find_private.py',
        'tools/build/build_pages.py',
        'tools/build/package.py',
        'tests/helpers/covered.py',
        'tools/release/pictures.py',
        'course.data/cards.py',
        'course.data/places.py',
        'course.data/moments.py',
        'course.data/answer_times.py',
        'tools/build/updates.py',
        'tests/helpers/clear.py',
    ):
        p = subprocess.run(
            [
                *(sys.executable, '-X', 'utf8', str(PANE / f)),
                *([] if f.endswith('/python.py') else ['test']),  # that one runs unit/tools/
            ],
            cwd=PANE,
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            check=False,
        )
        print(f'{"ERROR" if p.returncode else "ok   "} {f}', flush=True)
        if p.returncode:
            bad = 1
            print('\n'.join('    ' + x for x in (p.stdout + p.stderr).splitlines()[-25:]))
    sys.exit(bad)


def code_hash() -> str:
    """One name for this very code, all the tests with it."""
    return hashlib.sha256(
        json.dumps({k: tested.code(k) for k in tested.RUN}, sort_keys=True).encode()
    ).hexdigest()[:32]


def measured_code() -> str:
    """One name for all the code that's measured, and all that measures it.

    So all but the words, and what only GitHub reads.
    """
    h = hashlib.sha256()
    for name in files():
        if not name.endswith('.md') and not name.startswith('.github/'):
            h.update(f'{name} {digest(PANE / name)}\n'.encode())
    return h.hexdigest()[:32]


# ---- here


def gh(*a: str, check: bool = True) -> str:
    """Run GitHub's own program, and return what it says."""
    p = subprocess.run(['gh', *a], capture_output=True, check=False)
    if check and p.returncode:
        sys.exit(f'gh {" ".join(a[:2])}: {p.stderr.decode("utf-8", "replace").strip()[:400]}')
    return p.stdout.decode('utf-8', 'replace') if not p.returncode else ''


def api(path: str) -> dict[str, Any]:
    """Ask GitHub, again if it's gone for a moment."""
    for left in range(5, -1, -1):  # it can be gone for a moment
        got = gh('api', f'repos/{REPO}/{path}', check=not left)
        if got:
            return json.loads(got)
        time.sleep(10)
    return {}


def wrong(job: dict[str, Any]) -> list[str]:
    """Return what a job's log says went wrong."""
    log = re.sub(
        r'\x1b\[[0-9;]*m',
        '',
        gh(
            'api', '--allow-escape-sequences', f'repos/{REPO}/actions/jobs/{job}/logs', check=False
        ),
    )
    lines = [re.sub(r'^\ufeff?[\dT:.-]+Z ', '', x.rstrip()) for x in log.splitlines()]
    return [
        x[:400]
        for x in lines
        if re.match(r'FAIL |     \S+s FAIL |STOPPED|ERROR|\w*Error: |✖ |##\[error\]', x)
    ][:40]


def runs(sha: str) -> list[dict[str, Any]]:
    """Return the runs of the tests on a commit."""
    return [
        r
        for r in api(f'actions/runs?head_sha={sha}')['workflow_runs']
        if r['path'].split('@')[0].endswith('/tests.yml')
    ]


def tries(run: int) -> list[dict[str, Any]]:
    """Return every try of a test that failed in a run, also of one that then passed.

    From what each job kept (failures.py). folder: the try's own, in what's called kept.
    """
    out: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory() as temporary:
        for a in api(f'actions/runs/{run}/artifacts?per_page=100')['artifacts']:
            if a['name'].startswith('failed-tests.'):
                to = Path(temporary) / a['name']
                gh('run', 'download', str(run), '-R', REPO, '-n', a['name'], '-D', str(to))
                out += [{**x, 'kept': a['name'], 'run': run} for x in failures.listed(to)]
    return sorted(out, key=lambda x: (x['on'], x['test'], x['kept'], x['try']))


def said(its: list[dict[str, Any]]) -> str:
    """Return the list of failed tries, in words, or '' when there was none."""
    if not its:
        return ''
    lines = [f'Tries of tests that failed, also of those that then passed ({len(its)}):']
    for x in its:
        lines += [
            f'  {x["test"]} ({x["on"]}), {failures.after(x)}: {failures.first_line(x["why"])}',
            f'    gh run download {x["run"]} -R {REPO} -n {x["kept"]}, folder {x["folder"]}',
        ]
    return '\n'.join(lines)


# the run a check has started, for what it says last
LAST: list[int] = []


def listing(run: int) -> str:
    """Return a run's list of failed tries, or one line when it can't be had.

    It comes after a check has done all else, and must not change how that went.
    """
    try:
        return said(tries(run))
    except (Exception, SystemExit) as e:  # noqa: BLE001 - gh() ends the program when it fails
        return (
            f'The list of failed tries could not be had ({" ".join(str(e).split())}). Later: '
            f'python tools/release/github.py tries {run}'
        )


def start(branch: str, sha: str, changed: str, asks: dict[str, Any]) -> tuple[int, bool]:
    """Have these tests (ask) run on that commit, and wait for them.

    The commit is on the branch there. Each part is told as soon as it has ended. Returns (the
    run's id, whether all of it passed).
    """
    had, run = {r['id'] for r in runs(sha)}, None
    gh(
        'workflow',
        'run',
        'tests.yml',
        '-R',
        REPO,
        '--ref',
        branch,
        '-f',
        f'what={changed}',
        '-f',
        f'ask={json.dumps(asks)}',
    )
    for _ in range(30):
        run = next((r for r in runs(sha) if r['id'] not in had), None)
        if run is not None:
            break
        time.sleep(4)
    if run is None:
        sys.exit(
            'GitHub did not start the tests. See https://www.githubstatus.com, and whether '
            'the free time of this month is used up: github.com, Settings, Billing.'
        )
    print(run['html_url'], flush=True)
    told = set()
    while True:
        run = api(f'actions/runs/{run["id"]}')
        for j in api(f'actions/runs/{run["id"]}/jobs?per_page=100')['jobs']:
            if j['status'] == 'completed' and j['id'] not in told:
                told.add(j['id'])
                if j['conclusion'] != 'skipped':
                    took = time.mktime(
                        time.strptime(j['completed_at'], '%Y-%m-%dT%H:%M:%SZ')
                    ) - time.mktime(time.strptime(j['started_at'], '%Y-%m-%dT%H:%M:%SZ'))
                    print(
                        f'{j["conclusion"]:9} {j["name"]} ({took / 60:.0f} min)',
                        *(
                            []
                            if j['conclusion'] == 'success'
                            else [f'    {x}' for x in wrong(j['id'])]
                        ),
                        sep='\n' if j['conclusion'] != 'success' else '',
                        flush=True,
                    )
        if run['status'] == 'completed':
            return int(run['id']), str(run['conclusion']) == 'success'
        time.sleep(15)


def repeat(branch: str, name: str, times: str = '8') -> bool:
    """One test, over and over on every virtual tablet there.

    How it went counts for nothing but itself.
    """
    if wrong := named(branch):
        sys.exit(wrong)
    if name not in tested.code('tablet')['tests']:
        sys.exit(f'No such test: {name}')
    find_private.stop()
    git('push', '-q', 'origin', f'HEAD:refs/heads/{branch}')
    each = [
        {
            'n': n,
            'name': f'Android tablet {n}: {name}, {times} times',
            'names': f'{name} --times {int(times)}',
        }
        for n in range(1, TABLETS + 1)
    ]
    run, ok = start(
        branch,
        git('rev-parse', 'HEAD'),
        f'look for what makes the test {name} fail now and then: {TABLETS * int(times)} times',
        {'windows': '', 'tablet': each, 'app': True, 'final': False},
    )
    print(
        'It never failed.'
        if ok
        else f'What it left: gh run download {run} -R {REPO} -p "failed-tests*"'
    )
    return not ok


def yours() -> int:
    """Look last whether the pane gets along with your own courses.

    The tests run on made-up ones.
    """
    env = {k: v for k, v in os.environ.items() if k != 'STUDY_PANE_COURSES'}
    if subprocess.run(
        ['node', '--test', str(PANE / tested.YOURS)],
        env=env,
        stdout=subprocess.DEVNULL,
        check=False,
    ).returncode:
        print(
            'The pane as it is now does not get along with your own courses: node --test '
            f'{(PANE / tested.YOURS).as_posix()} says why.'
        )
        return 1
    print('Next, unless there is more to do: git push origin main')
    return 0


def named(branch: str) -> str:
    """What's wrong with a branch's name, or ''.

    Whoever reads only that, in a list, months from now, has to know what the work was.
    """
    m = re.fullmatch(rf'({"|".join(TYPES)})/([a-z0-9]+(?:-[a-z0-9]+)*)', branch)
    if not m or len(branch) > 70:
        return (
            'A branch is named <type>/<what-it-does>, in lowercase with hyphens, at '
            f'most 70 characters. Types: {", ".join(TYPES)}.'
        )
    if len(words := m[2].split('-')) < 3 or len(set(words) - VAGUE) < 2:
        return (
            "That doesn't say what the work is. Name what it does, and to what, such as "
            'feat/computer-syncs-without-onedrives-program.'
        )
    return ''


def changes() -> list[str]:
    """Return the files here that aren't committed as they are."""
    return [
        *git('diff', '--name-only', 'HEAD').splitlines(),
        *git('ls-files', '-o', '--exclude-standard').splitlines(),
    ]


def keep(message: str) -> None:
    """Commit what a tool here wrote by itself, if it wrote anything."""
    if changes():
        git('add', '-A')
        git('commit', '-q', '-m', message + SIGNED)


def passed(sha: str) -> bool:
    """Whether GitHub has seen this very commit pass, so that main can have it."""
    said = gh(
        'api', f'repos/{REPO}/commits/{sha}/status', check=False
    )  # nothing, for one that GitHub doesn't have
    return any(
        c['context'] == GATE and c['state'] == 'success'
        for c in json.loads(said or '{}').get('statuses', [])
    )


def check(branch: str, changed: str, names: list[str]) -> int:
    """Test the code as it is there.

    branch: named for the work (named). changed: what's new in it, in words. names: only these
    tests, or --all.
    """
    if wrong := named(branch):
        sys.exit(wrong)
    if ' ' not in changed.strip():
        sys.exit(
            'Say what changed first, in words: it is the title of the run on GitHub, and of '
            'its commit.'
        )
    if not DEV:
        sys.exit('Only from a copy for working on the code (tools/common/where.py).')
    if open_ := [n for n in changes() if n != TIMES]:
        sys.exit(
            f"Commit it first, since what's tested is what goes into main: {', '.join(open_)}"
        )
    keep('test: how long each test took on GitHub, so the tablets share them evenly')
    subprocess.run(
        [sys.executable, '-X', 'utf8', str(PANE / 'tools/build/updates.py'), 'latest'], check=True
    )  # GitHub does the same first: a run is always on the newest of everything
    keep('build: the newest versions of what the pane is built with')
    git('fetch', '-q', 'origin')
    if git('merge-base', 'HEAD', 'origin/main') != git('rev-parse', 'origin/main'):
        sys.exit("GitHub's main has commits that aren't here: git pull --ff-only first.")
    now, record, build = {k: tested.code(k) for k in tested.RUN}, tested.read(), tested.builder()
    left = {
        k: list(now[k]['tests']) if names else tested.left(k, record.get(k, {}), now[k])
        for k in now
    }
    final = True
    if names and names != ['--all']:
        some = {k: [n for n in v if n in names] for k, v in left.items()}
        if unknown := set(names) - {n for v in some.values() for n in v}:
            sys.exit(f'No such test: {", ".join(sorted(unknown))}')
        final = all(set(tested.left(k, record.get(k, {}), now[k])) <= set(some[k]) for k in now)
        left = some
    sha = git('rev-parse', 'HEAD')
    done = (
        not names
        and not any(left.values())
        and tested.contents() == record.get('tablet', {}).get('apk')
    )
    if done and passed(sha):
        print('Every test has passed on this very code, and the app is here.')
        return yours()
    here = [] if TABLET else left['tablet']  # these run on this computer, on the same app
    if here:
        left = {**left, 'tablet': []}
    for k, v in left.items():
        print(
            f'{k}: {len(v)} of {len(now[k]["tests"])}'
            + (f' ({", ".join(v)})' if 0 < len(v) < 12 else '')
        )
    find_private.stop()
    git('push', '-q', 'origin', f'HEAD:refs/heads/{branch}')
    todo = ask({k: v['app'] for k, v in now.items()}, left, times(), final)
    if done:  # only words changed, or a tool: its own tests, and then main can have it
        todo['app'] = False
    run, ok = start(branch, sha, changed.strip(), todo)
    LAST[:] = [run]
    with tempfile.TemporaryDirectory() as temporary:
        t = Path(temporary)
        for a in api(f'actions/runs/{run}/artifacts?per_page=100')['artifacts']:
            if a['name'].startswith(('test-results.', PASSED, REACHED)):
                gh(
                    'run',
                    'download',
                    str(run),
                    '-R',
                    REPO,
                    '-n',
                    a['name'],
                    '-D',
                    str(t / a['name']),
                )
        lines = [
            x
            for f in sorted(t.glob('test-results.*/*'))
            for x in f.read_text(encoding='utf-8').splitlines()
        ]
        other = tested.take(lines)
        if other:
            print(f"The code here changed meanwhile, so {len(other)} results don't count.")
        took = times()
        took.update({n: s for x in map(json.loads, lines) for n, s in x.get('took', {}).items()})
        if took != times():
            (PANE / TIMES).write_text(
                json.dumps(took, indent=1, sort_keys=True) + '\n', encoding='utf-8', newline='\n'
            )
        for name in ('study.pane.apk', 'unsigned.apk'):
            f = t / PASSED / name
            if f.exists() and tested.contents() != build.contents(
                f
            ):  # what's here already has been tested on
                tested.APK.parent.mkdir(parents=True, exist_ok=True)
                if name == 'unsigned.apk':  # GitHub doesn't have the key yet
                    build.sign(f, tested.APK)
                else:
                    shutil.copyfile(f, tested.APK)
                break
        if reached := [*(t / REACHED).glob('*.tar.gz')]:
            shutil.rmtree(covered.where(), ignore_errors=True)  # it was of other code
            covered.unpack(reached)
            print(f'What the tests reach is in {covered.where()}')
    record = tested.read()
    for k, v in now.items():
        print(tested.say(k, record.get(k, {}), v))
    rest = {k: tested.left(k, record.get(k, {}), now[k]) for k in now}
    if ok and not any(rest.values()):
        return yours()
    if ok and here and not rest['windows']:
        print(
            'Everything GitHub runs has passed. The virtual tablet is tested here: '
            f'{tested.RUN["tablet"]}. Then: a push to main'
        )
        return 0
    return 1


def test() -> None:
    """Check this script on made-up cases."""
    for good in (
        'feat/computer-syncs-without-onedrives-program',
        'fix/calendar-opens-again-on-android',
        'test/measure-code-no-test-reaches',
    ):
        assert not named(good), good
    for bad in (
        'tests-before-release',
        'main',
        'test/tests-before-release',
        'feat/update',
        'feat/new-changes-test',
        'Feat/Computer-syncs-by-itself',
        'feat/computer syncs itself',
        'feat/' + 'a-' * 40 + 'b',
    ):
        assert named(bad), bad
    names = list(tested.code('tablet')['tests'])
    t = tablets(names, {})
    assert (
        tablets([], {}) == []
        and len(t) <= TABLETS
        and sorted(n for x in t for n in x['names'].split()) == sorted(names)
    ), 'each test once'
    assert [
        about(n)
        for n in (
            'rub',
            'phone_pen',
            'phone_downloads',
            'phone_vid',
            'phone_book',
            'front',
            'phone_front',
            'drops',
        )
    ] == ['pens', 'pens', 'drive', 'wksht', 'reader', 'lists', 'lists', 'wksht']
    assert tablets(['rub', 'flick'], {'rub': 9, 'flick': 8}) == [
        {'n': 1, 'name': 'Android tablet 1: pens and erasing (rub, flick)', 'names': 'rub flick'}
    ]
    took = {n: 20 + i * 37 % 150 for i, n in enumerate(sorted(names))}
    each = [sum(took[n] for n in x['names'].split()) for x in tablets(names, took)]
    assert len(each) <= TABLETS and max(each) < sum(took.values()) / TABLETS + max(
        took.values()
    ), 'none has much more to do than the others'
    its = measured_tablets({})
    every = ' '.join(x['names'] for x in its).split()
    assert len(its) <= TABLETS and {*names, *kinds.inside()} <= set(every), 'measured too'
    assert all('Android tablet' in x['name'] and ', measured: ' in x['name'] for x in its)
    flow = (PANE / '.github/workflows/tests.yml').read_text(encoding='utf-8')
    assert flow.count(f"-f context='{GATE}'") == 1, 'the last job of tests.yml gives that mark'
    a = ask({'windows': 'w', 'tablet': 't'}, {'windows': ['x'], 'tablet': []}, {})
    assert a['app'] and a['tablet'] == [] and a['windows'] == ['x'], (
        'the app is signed at the end, whatever was left'
    )
    print('github.py: all right')


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a[:1] == ['check']:
        LAST.clear()
        went = check(*([*a, '', ''])[1:3], a[3:])
        for line in filter(None, map(listing, LAST)):
            print(line)
        sys.exit(went)
    if a[:1] == ['tries'] and len(a) in (2, 3) and a[2:] in ([], ['--json']):
        its = tries(int(a[1]))
        print(json.dumps(its, indent=1) if a[2:] else said(its) or 'No try of a test failed.')
        return
    if a[:1] == ['repeat'] and len(a) in (3, 4):
        sys.exit(repeat(*a[1:]))
    does = {
        'plan': plan,
        'own': own,
        'test': test,
        'hash': lambda: print(code_hash()),
        'measured': lambda: print(measured_code()),
    }
    if len(a) != 1 or a[0] not in does:
        sys.exit(__doc__)
    does[a[0]]()


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

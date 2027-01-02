"""The study pane's tests and its Android app, on GitHub's computers.

    python tools/release/github.py check [<branch>]       before main: the quick checks of the
        commits here, and then they're pushed to that branch, or to the one that's checked out.
        GitHub checks each push by itself, and this gives the link of that run. Nothing is sent
        before the quick checks pass (quick)

    python tools/release/github.py final <branch> "<what changed>"        before a release: every
        test on the commit here, as it is, and its packages kept for 14 days
    python tools/release/github.py night         what the last run of the night said: which tests
        failed or needed a second try, and whether a release is offered. What the tests reach
        comes back with it, and how long each test took

    python tools/release/github.py repeat <branch> <test> [times]         one of the virtual
        tablet's tests, this many times on each of 16 of them, to catch what fails only now and
        then

    python tools/release/github.py tries <run> [--json]    every try of a test that failed in a
        run, also of one that then passed, and where its files are. final ends with the same list.
        --json: for a program, a list of { test, on, try, why, ran_again, folder, kept, id, run }

    python tools/release/github.py plan          on GitHub: what this run has to do, for
        .github/workflows/tests.yml
    python tools/release/github.py measured      one name for all the code that's measured, and all
        that measures it
    python tools/release/github.py made          one name for the made-up courses that this code
        makes, by which they're kept
    python tools/release/github.py share 2/9     what the second of nine virtual tablets runs at a
        push, for the check of each push (CHECK)
    python tools/release/github.py at_once       in a run that was started again: whether what
        failed before was a test
    python tools/release/github.py older         in a release: end an earlier one that still waits
        for Approve, since release has moved on
    python tools/release/github.py approved <environment>    in a release, and a practice one: stop
        unless somebody pressed Approve for it
    python tools/release/github.py own           the tools' own tests, side by side
    python tools/release/github.py quick         the quick checks of the commit here, unless this
        very code has passed them: check and final do it themselves before they send anything
    python tools/release/github.py test

seconds.per.test.json has how long each test took there, so the virtual tablets all end at about
the same time. night learns it from the last run of the night.

What changed is in the title of a run that's asked for (titled), so say it in words that still mean
something months from now: "class notes by date, and the course map with a column for each exam".

The branch has the name of the work that's on it, <type>/t<ticket>-<words>, such as
feat/t34-class-notes-by-date: the type is a commit's, or one more that the hook before a push
knows, which has the only list. The number after the t is the ticket's number, and it's the same
branch for as long as that work goes on. A name that only says it's a test or a try is refused
(named).

Every push to a branch where something is worked on starts the same check by itself: the code
checks, every unit test of the pane, the app, and the tools, a look for anything private, and
every test inside the app. Nobody picks tests, and no list says what a change touches. When each
test there is has passed at the first try (every_test.py), the commit gets the mark that main asks
for (MARK). GitHub refuses a push to main of any commit without it. A newer push to the branch ends
the check of the one before, and a push is never overwritten: a correction is one more commit.
What needs a tablet or a window from the outside runs at night, and before a release.

check is only for what's quicker to find here, in about two minutes: the code checks and the
tools' own tests. A plain git push is checked just the same.

Every night, all of main is tested, if it or one of the newest parts changed. GitHub goes only by
the timers of the default branch, which is release, so there's nothing but a timer there
(.github/workflows/agents.main.nightly.start.all.tests.yml): it starts what main itself says a
night is. A release is a push to the branch release (may_be_released.py,
.github/workflows/humans.release.always.publish.release.yml), of a commit on which every test has
passed in one run: the night's, or a final pass. That run marks it, and what goes out is the very
packages it made.

The tests that run inside the app (tests/integration/android/) need a build with them in it, which
never goes out: build_app.py --measured. Every push runs all of them, on 9 virtual tablets
(SHARES). A final pass and the night do too, on at most 10 more than they have (WITHIN).

At night, and only then, every test runs a second time, measured, to see how much of the code they
all reach. That needs that same build, which writes down what runs of it: it's signed with a key
that's gone with its computer, and is never the one that's kept as tested. Its 16 virtual tablets
come after the first ones, once those have passed. The same code is only measured once. That's a
report (standards.py coverage), in the run's summary: nothing waits for it, and no release asks for
it. What the tests reach comes back here with night, for the same report here.

Only GitHub's standard computers, which are free for a public repo. Never a larger one, and never
this computer as one of them: anyone could have it run something.
"""

import hashlib
import io
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile
from collections.abc import Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tests/helpers'))
import changelog
import covered
import downloads
import failures
import find_private
import installed
import kinds
import may_be_released
import package
import passed_tests as tested
import temporary
from repo import DEV, PANE, REPO, TRIAL, digest, files, forward, git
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
# what the check of each push gives a commit once every part of it passed at the first try. main's
# protection asks for it by this name
MARK = 'the check of this push has passed'
CHECK = 'agents.not.main.not.release.always.baseline.tests.yml'  # what runs at each push
# every test there is. GitHub starts on demand only what it knows from the default branch, which is
# release. So this keeps its old name until a release has had STARTER, which only starts it
FULL, STARTER = 'tests.yml', 'mixed.all.jit.all.tests.yml'
# a release's own, and as it was called before: one that waits can still be by that name
RELEASES = ('humans.release.always.publish.release.yml', 'release.yml')
WAITS = 'waits for Approve'  # how the name of the job in a release starts that Approve is for
# the kinds of tests that need a virtual tablet, and what run.py wants before a name of each
ON_TABLETS = {'tablet': '', 'inside': 'integration android '}
TABLETS, SHORT = (  # GitHub's computers have 4 processors and 16 GB: with 2 and 8 it froze
    16,
    150,
    # virtual tablets at once, each on a computer of its own, and how many seconds of tests are
    # worth another one
)
WITHIN = 10  # and at most so many more for the tests inside the app, once its build is there
# GitHub gives 40 computers at a time with Pro, and 20 without (docs.github.com, Actions limits,
# 2027.01.02). Beside the tablets, a run has at most five: the smoke test, the windows, the
# installer, syncing, and the standards
GIVEN, BESIDE = 40, 5
# No tablet has more seconds of tests inside the app than this on a slow computer of GitHub's,
# which takes one and a half times as long
LONGEST, SLOW = 700, 1.5
SHARES = 9  # and so many for them at each push, when nothing else is on a tablet (CHECK)
PASSED = 'android-app-that-passed-every-test'  # what the run leaves then
OFFER = 'what-a-release-would-bring'  # and this, at night
NIGHT = ', the run of the night'  # how tests.yml ends such a run's name
REACHED = 'what-the-tests-reach'  # and this, once it's measured
# the scripts that test themselves, with their command test. The rest is in tests/unit/tools/
ITSELF = (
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
)
TESTING = (
    'run ',
    'check ',
    'look for ',
    'count ',
)  # how a step's name starts that tests something
PARTS = 8  # tests/unit/tools/ is divided into so many, and so many programs run at once, at most
QUICK = (  # what runs here before anything is sent, and how it's called
    ('the code checks', ('tools/code.standards/standards.py', 'check')),
    ("the tools' own tests", ('tools/release/github.py', 'own')),
)
CHECKED = TRIAL / 'quick.checks.json'  # { the name of code that passed them: when }
KEPT = 200  # of so many, the newest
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


def within(names: list[str], took: dict[str, int], most: int = WITHIN) -> list[dict[str, Any]]:
    """Virtual tablets for the tests that run inside the app. It's a build of its own for them."""
    return [
        {
            'n': x['n'],
            'name': f'Android tablet, from inside the app {x["n"]}: {x["names"]}',
            'names': f'integration android {x["names"]}',
        }
        for x in tablets(names, took, most)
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
    """Return what to have tested. final: it's every test there is, on a commit as it is."""
    return {
        'windows': left['windows'],
        'tablet': tablets(left['tablet'], took),
        'inside': within(left['inside'], took),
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
    # and not the app's rounds, which it has too
    scripts = 'integration syncing cloud every.step syncing'
    return f'unit pane performance pane {scripts}' if names else ''


def plan() -> None:
    """Say what a run has to do, and share it out over the computers.

    KIND says what kind of run it is: asked (only what ASK says), final (every test on a commit as
    it is), night (the same, on the newest of everything, and once more to measure and report how
    much of the code they reach), or rehearsal (no test at all).
    NEWER is whether there are newer parts than the commit has. Then nothing is marked: what
    passed isn't that commit.
    """
    kind = os.environ.get('KIND') or 'asked'
    every = kind in ('final', 'night') and os.environ.get('SAME') != 'true'
    idle = kind != 'asked' and not every
    mark = every and os.environ.get('NEWER') != 'true'
    if kind == 'asked' and (asks := os.environ.get('ASK', '')):
        a = json.loads(asks)
    else:
        now = {k: tested.code(k) for k in tested.RUN}
        a = ask(
            {k: v['app'] for k, v in now.items()},
            {k: [] if idle else list(v['tests']) for k, v in now.items()},
            times(),
            mark,
        )
        a['app'] = not idle
    if every:  # it presses a real key, so on somebody's own computer it only runs when it's named
        a['windows'] = [*a['windows'], tested.KEY]
    report = every and kind == 'night'
    # the numbers of this very code can be there from an earlier night. Then they're only reported
    measure = report and os.environ.get('MEASURED') != 'true'
    out = {
        'idle': str(idle).lower(),
        'every': str(every).lower(),
        'ready': str(mark).lower(),
        'report': str(report).lower(),
        'measure': str(measure).lower(),
        'measured': json.dumps(measured_tablets(times()) if measure else []),
        'windows': on_windows(a['windows']),
        'tablet': json.dumps(
            [{**x, 'names': kinds.words(x['names'].split(), 'android')} for x in a['tablet']]
        ),
        'inside': json.dumps(a['inside']),
        'app': str(a['app']).lower(),
        'final': str(a['final']).lower(),
        'made': made(),
    }
    with Path(os.environ['GITHUB_OUTPUT']).open('a', encoding='utf-8') as g:
        g.write(''.join(f'{k}={v}\n' for k, v in out.items()))
    print(json.dumps(out, indent=1))


def share(part: str) -> str:
    """Return what one of the tablets of a push runs, such as the second of nine (2/9).

    It's what run.py wants, or '' when there's less to do than there are tablets.
    """
    n, of = map(int, part.split('/'))
    if of != SHARES or not 1 <= n <= of:
        sys.exit(f'There are {SHARES} parts, and {part} is none of them')
    each = within([*tested.code('inside')['tests']], times(), of)
    return str(each[n - 1]['names']) if n <= len(each) else ''


def failed_before(run: int, attempt: int) -> list[str]:
    """Return what was tested and failed in the earlier attempts of a run, a line each.

    A run can be started again for what failed in it. When that was a computer or a download, it
    counts as if it had gone well at once. When it was a test or a check, it doesn't: one that
    fails and then passes is a fault to look into. The steps that test something are the ones
    whose name starts with one of TESTING.
    """
    return [
        f'{j["name"]}: {s["name"]}, in attempt {n}'
        for n in range(1, attempt)
        for j in api(f'actions/runs/{run}/attempts/{n}/jobs?per_page=100')['jobs']
        for s in j.get('steps', [])
        if s['conclusion'] == 'failure' and s['name'].startswith(TESTING)
    ]


def at_once() -> None:
    """Stop, if anything was tested and failed in an earlier attempt of the run this is in."""
    its = failed_before(int(os.environ['GITHUB_RUN_ID']), int(os.environ['GITHUB_RUN_ATTEMPT']))
    if its:
        sys.exit('\n'.join(['Not at the first try, so this commit gets no mark:', *its]))
    print('Nothing that was tested failed in an earlier attempt.')


def older() -> None:
    """End each release from before the one this is in, unless it goes out already.

    release has moved on, so Approve could do nothing for it anymore (elsewhere in package.py).
    One that was approved and began is left alone: it always ends by itself.
    """
    mine = int(os.environ['GITHUB_RUN_ID'])
    its = api('actions/runs?branch=release&event=push&per_page=100')['workflow_runs']
    for run in its:
        known = run['path'].split('@')[0].rpartition('/')[2] in RELEASES
        if not known or run['id'] >= mine or run['status'] == 'completed':
            continue
        jobs = api(f'actions/runs/{run["id"]}/jobs?per_page=100')['jobs']
        last = next((x['status'] for x in jobs if x['name'].startswith(WAITS)), '')
        if last in ('in_progress', 'completed'):
            continue
        path = f'repos/{REPO}/actions/runs/{run["id"]}/cancel'
        ended = gh('api', '-i', '-X', 'POST', path, check=False)  # -i: a yes has no words
        says = (
            'Ended, since a newer release is asked for'
            if ended
            else "It couldn't be ended, but Approve would release nothing there anymore"
        )
        print(f'{says}: https://github.com/{REPO}/actions/runs/{run["id"]}')


def approved(where: str) -> None:
    """Stop, unless somebody approved the run this is in, for this environment of GitHub.

    GitHub itself holds the job back until then. But an environment that lost its reviewer lets
    everything through at once, and then it ends here.
    """
    its: Any = api(f'actions/runs/{os.environ["GITHUB_RUN_ID"]}/approvals')  # a list
    who = [
        x['user']['login']
        for x in its
        if x['state'] == 'approved' and where in [y['name'] for y in x['environments']]
    ]
    if not who:
        sys.exit(
            f'Nobody pressed Approve for {where}, so this ends here. The environment has to have '
            f'its required reviewer: https://github.com/{REPO}/settings/environments'
        )
    print(f'Approved by {who[-1]}.')


def made() -> str:
    """Return one name for the made-up courses that this code makes."""
    return str(tested.load('tests/helpers/made.up/made_up.py', PANE).stamp()[:32])


def script(a: Sequence[str], env: Mapping[str, str] | None = None) -> tuple[int, str]:
    """Run one of the scripts here. Return how it ended, and all it said."""
    p = subprocess.run(
        [sys.executable, '-X', 'utf8', str(PANE / a[0]), *a[1:]],
        cwd=PANE,
        env=env,
        capture_output=True,
        text=True,
        encoding='utf-8',
        errors='replace',
        check=False,
    )
    return p.returncode, p.stdout + p.stderr


def own_tests() -> list[tuple[str, ...]]:
    """Return what each of the tools' own tests starts: the parts, and every script by itself."""
    parts = [f'{n}/{PARTS}' for n in range(1, PARTS + 1)]
    its = [('tests/helpers/python.py', '--part', part) for part in parts]
    return [*its, *((f, 'test') for f in ITSELF)]


def own() -> None:
    """Run the tools' own tests, side by side.

    All of them, then an error if one found a fault. Each is a program of its own, with folders of
    its own, and what it said is told in one piece.
    """
    bad = 0
    if why := changelog.wrong():
        bad = 1
        print(f'ERROR {why}', flush=True)
    its = own_tests()
    at_once = min(PARTS, os.cpu_count() or 1)
    with temporary.own() as where, ThreadPoolExecutor(at_once) as pool:
        went = pool.map(lambda a: script(a, where), its)
        for a, (code, said) in zip(its, went, strict=True):
            name = a[0] if a[1] == 'test' else f'tests/unit/tools/, part {a[2]}'
            print(f'{"ERROR" if code else "ok   "} {name}', flush=True)
            if code:
                bad = 1
                print('\n'.join('    ' + x for x in said.splitlines()[-60:]))
    sys.exit(bad)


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
    if a[0] == 'api' or a[:2] == ('run', 'download'):  # these only read, so again if held up
        to = Path(a[a.index('-D') + 1]) if '-D' in a else None
        p = downloads.run(['gh', *a], anew=to)
    else:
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


def runs(sha: str, flow: str = FULL) -> list[dict[str, Any]]:
    """Return the runs of a workflow on a commit."""
    return [
        r
        for r in api(f'actions/runs?head_sha={sha}')['workflow_runs']
        if r['path'].split('@')[0].endswith(f'/{flow}')
    ]


def leavings(run: int, *names: str) -> list[dict[str, Any]]:
    """Return what a run left whose name starts with one of these. GitHub lists 100 at a time."""
    out: list[dict[str, Any]] = []
    for page in itertools.count(1):
        its = api(f'actions/runs/{run}/artifacts?per_page=100&page={page}')['artifacts']
        out += its
        if len(its) < 100:
            break
    return [x for x in out if x['name'].startswith(names)]


def fetch(one: int, to: Path) -> None:
    """Unpack one thing that a run left, by its number.

    A job that's started again leaves what failed under the same name as before, and by a name gh
    gets only one of the two, without a word about the other.
    """
    path = f'repos/{REPO}/actions/artifacts/{one}/zip'
    p = downloads.run(['gh', 'api', path])
    if p.returncode:
        sys.exit(f'gh api {path}: {p.stderr.decode("utf-8", "replace").strip()[:400]}')
    with zipfile.ZipFile(io.BytesIO(p.stdout)) as z:
        z.extractall(to)


def tries(run: int) -> list[dict[str, Any]]:
    """Return every try of a test that failed in a run, also of one that then passed.

    From what each job kept (failures.py), in every attempt of the run. folder: the try's own, in
    what's called kept and has this id.
    """
    out: list[dict[str, Any]] = []
    with tempfile.TemporaryDirectory() as temporary:
        for a in leavings(run, 'failed-tests.'):
            to = Path(temporary) / str(a['id'])
            fetch(a['id'], to)
            its = {'kept': a['name'], 'id': a['id'], 'run': run}
            out += [{**x, **its} for x in failures.listed(to)]
    return sorted(out, key=lambda x: (x['on'], x['test'], x['kept'], x['id'], x['try']))


def said(its: list[dict[str, Any]]) -> str:
    """Return the list of failed tries, in words, or '' when there was none."""
    if not its:
        return ''
    lines = [f'Tries of tests that failed, also of those that then passed ({len(its)}):']
    for x in its:
        path, to = f'repos/{REPO}/actions/artifacts/{x["id"]}/zip', f'{x["kept"]}.{x["id"]}.zip'
        lines += [
            f'  {x["test"]} ({x["on"]}), {failures.after(x)}: {failures.first_line(x["why"])}',
            f'    gh api {path} > {to}, folder {x["folder"]}',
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


def start(branch: str, sha: str, changed: str, asks: dict[str, Any] | None) -> tuple[int, bool]:
    """Have these tests (ask) run on that commit, and wait for them. None: a final pass.

    The commit is on the branch there. Each part is told as soon as it has ended. Returns (the
    run's id, whether all of it passed).
    """
    had, run = {r['id'] for r in runs(sha)}, None
    gh(
        'workflow',
        'run',
        FULL,
        '-R',
        REPO,
        '--ref',
        branch,
        '-f',
        f'what={changed}',
        '-f',
        'kind=final' if asks is None else f'ask={json.dumps(asks)}',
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
    kind = next((k for k in ON_TABLETS if name in tested.code(k)['tests']), '')
    if not kind:
        sys.exit(f'No such test: {name}')
    find_private.stop()
    git('push', '-q', 'origin', f'HEAD:refs/heads/{branch}')
    each = [
        {
            'n': n,
            'name': f'Android tablet {n}: {name}, {times} times',
            'names': f'{ON_TABLETS[kind]}{name} --times {int(times)}',
        }
        for n in range(1, TABLETS + 1)
    ]
    sha, often = git('rev-parse', 'HEAD'), TABLETS * int(times)
    run, ok = start(
        branch,
        sha,
        titled(f'repeat {name}', branch, sha, f'{often} times, for what fails it now and then'),
        {'windows': '', 'tablet': [], 'inside': [], kind: each, 'app': True, 'final': False},
    )
    print(
        'It never failed.' if ok else f'What it left: python tools/release/github.py tries {run}'
    )
    return not ok


def yours() -> None:
    """Stop, if the pane doesn't get along with your own courses: the tests run on made-up ones."""
    env = {k: v for k, v in os.environ.items() if k != 'STUDY_PANE_COURSES'}
    if subprocess.run(
        ['node', '--test', str(PANE / tested.YOURS)],
        env=env,
        stdout=subprocess.DEVNULL,
        check=False,
    ).returncode:
        sys.exit(
            'Nothing was sent. The pane as it is now does not get along with your own courses: '
            f'node --test {(PANE / tested.YOURS).as_posix()} says why.'
        )


def on_github(branch: str) -> bool:
    """Say whether GitHub has a branch of exactly this name."""
    ref = f'refs/heads/{branch}'
    said = git('ls-remote', '--heads', 'origin', ref)
    return any(x.split('\t')[-1] == ref for x in said.splitlines())


def named(branch: str) -> str:
    """What's wrong with a branch's name, or ''.

    Whoever reads only that, in a list, months from now, has to know what the work was. A name of
    the old form, with eight random characters at the end, is only for a branch that GitHub has
    already: work that began under it keeps it.
    """
    start, words = '[a-z]+/', r'(?P<words>[a-z0-9]+(?:-[a-z0-9]+)*?)'
    new = re.fullmatch(rf'{start}t[1-9][0-9]*-{words}(?:-[a-z])?', branch)
    old = re.fullmatch(rf'{start}{words}-[a-hjkmnp-z2-9]{{8}}(?:-[a-z])?', branch)
    m = new or (old if old and on_github(branch) else None)
    if not m or len(branch) > 70:
        return (
            'A branch is named <type>/t<ticket>-<words>, such as fix/t21-known-bugs: the '
            "ticket's number after a small t, then what the work is, in lowercase with hyphens, "
            'at most 70 characters. A name with eight random characters at the end is only taken '
            'for a branch that GitHub has already.'
        )
    if not set(m['words'].split('-')) - VAGUE:
        return (
            "That doesn't say what the work is. Name what it does, and to what, such as "
            'feat/t34-class-notes-by-date.'
        )
    return ''


def titled(does: str, branch: str, sha: str, changed: str) -> str:
    """Return the title of a run: what it does, the work's name, the commit, and what changed."""
    return f'{does}: {branch} @{sha[:7]}, {changed.strip()}'


def changes() -> list[str]:
    """Return the files here that aren't committed as they are."""
    return [
        *git('diff', '--name-only', 'HEAD').splitlines(),
        *git('ls-files', '-o', '--exclude-standard').splitlines(),
    ]


def keep(message: str, footers: list[str] | None = None) -> None:
    """Commit what a tool here wrote by itself, if it wrote anything."""
    if changes():
        git('add', '-A')
        # Git takes only the last paragraph for footers
        git('commit', '-q', '-m', f'{message}\n\n' + '\n'.join([*(footers or []), SIGNED.strip()]))


def passed(sha: str, mark: str = MARK) -> bool:
    """Whether this very commit has a mark on GitHub: by itself, that its check has passed."""
    said = gh(
        'api', f'repos/{REPO}/commits/{sha}/status', check=False
    )  # nothing, for one that GitHub doesn't have
    return any(
        c['context'] == mark and c['state'] == 'success'
        for c in json.loads(said or '{}').get('statuses', [])
    )


def quick() -> None:
    """Stop, unless the quick checks pass on the commit that's here.

    They're side by side, and each says all it found. What passed is written down by the name that
    Git has for all of the code, so it's there for every copy of it, and isn't checked twice. The
    changelog also goes by the commits before this one, so it's always looked at.
    """
    if why := changelog.wrong():
        sys.exit(why)
    name = git('rev-parse', 'HEAD^{tree}')
    had = json.loads(CHECKED.read_text(encoding='utf-8')) if CHECKED.is_file() else {}
    if name in had:
        print(f'The quick checks passed on this very code before, {had[name]}.', flush=True)
        return
    print(f'First here: {" and ".join(what for what, _ in QUICK)}.', flush=True)
    wrong = []
    with ThreadPoolExecutor(len(QUICK)) as pool:
        for (what, _), (code, said) in zip(
            QUICK, pool.map(script, [a for _, a in QUICK]), strict=True
        ):
            print(f'{"ERROR" if code else "ok   "} {what}', flush=True)
            if code:
                wrong.append(what)
                found = [x for x in said.splitlines() if x[:5] != 'ok   ']
                print('\n'.join('    ' + x for x in found), flush=True)
    if wrong:
        sys.exit(f'Nothing was sent, since there are faults in {" and ".join(wrong)}.')
    if git('rev-parse', 'HEAD^{tree}') != name:
        sys.exit("Nothing was sent: there's another commit here than when the checks began.")
    if open_ := changes():  # in a check, only how long the tests took
        print(f"They passed. It isn't written down: {', '.join(open_)} isn't committed.")
        return
    had = json.loads(CHECKED.read_text(encoding='utf-8')) if CHECKED.is_file() else {}
    kept = [*had.items(), (name, time.strftime('%Y.%m.%d %H:%M'))][-KEPT:]
    CHECKED.parent.mkdir(parents=True, exist_ok=True)
    new = CHECKED.with_suffix(f'.{os.getpid()}.new')  # another check can be writing its own
    new.write_text(json.dumps(dict(kept), indent=1) + '\n', encoding='utf-8')
    new.replace(CHECKED)


def reach(at: Path) -> None:
    """Take up what the tests reach of the code, from this folder, if a run measured it."""
    if reached := [*at.glob('*.tar.gz')]:
        shutil.rmtree(covered.where(), ignore_errors=True)  # it was of other code
        covered.unpack(reached)
        print(f'What the tests reach is in {covered.where()}')


def behind() -> bool:
    """Whether what's here lacks something of GitHub's main, and isn't an urgent correction.

    That one goes on from release, and has nothing of main that release lacks: it would be
    released with it untested. The hook before the push looks once more, by the branch's name.
    """
    left = git('merge-base', 'HEAD', 'origin/main')
    if left == git('rev-parse', 'origin/main'):
        return False
    release = git('rev-parse', 'origin/release')
    goes_on = git('merge-base', 'HEAD', 'origin/release') == release
    return not (goes_on and git('merge-base', left, 'origin/release') == left)


def check(branch: str = '') -> None:
    """Check here what's quick, and push. GitHub checks the push by itself.

    What's pushed is the commit of the copy that this script is in, wherever it was started, and
    the run tests that very commit. branch: named for the work (named), or the one checked out.
    """
    branch = branch or git('branch', '--show-current')
    if wrong := named(branch):
        sys.exit(wrong)
    if not DEV:
        sys.exit('Only from a copy for working on the code (tools/common/where.py).')
    if open_ := [n for n in changes() if n != TIMES]:
        sys.exit(f"Commit it first, since what's checked is a commit: {', '.join(open_)}")
    refs = [f'Refs: {branch}']
    keep('test: how long each test took on GitHub, so the tablets share them evenly', refs)
    subprocess.run(
        [sys.executable, '-X', 'utf8', str(PANE / 'tools/build/updates.py'), 'latest'], check=True
    )  # what goes into main is built with the newest of everything
    parts, safer = newer()
    keep('build: the newest versions of what the pane is built with' + parts, [*safer, *refs])
    git('fetch', '-q', 'origin')
    if behind():
        sys.exit("GitHub's main has commits that aren't here: git merge origin/main first.")
    changelog.main([])
    keep('docs: write in the changelog what changed since the last version', refs)
    find_private.stop()
    quick()
    yours()
    sha = git('rev-parse', 'HEAD')
    git('push', '-q', 'origin', f'{sha}:refs/heads/{branch}')
    print('Once its check has passed: git push origin HEAD:main\n')
    print(f'{sha[:7]}, of {PANE}, is on {branch}. {its_run(sha)}')


def its_run(sha: str) -> str:
    """Return the link of the check that a push of this commit started."""
    for _ in range(30):
        if its := runs(sha, CHECK):
            return f'GitHub checks it: {its[0]["html_url"]}'
        time.sleep(4)
    sys.exit(
        f'GitHub started no check of {sha}. See https://www.githubstatus.com, and whether '
        f'.github/workflows/{CHECK} is in that commit.'
    )


def learn(run: int) -> None:
    """Take up how long each test took in a run, so the tablets share them evenly."""
    took = times()
    with tempfile.TemporaryDirectory() as t:
        for a in leavings(run, 'test-results.', 'ran.inside.'):  # of all tests, or of a push
            gh('run', 'download', str(run), '-R', REPO, '-n', a['name'], '-D', f'{t}/{a["name"]}')
        for f in sorted(x for x in Path(t).glob('*/**/*') if x.is_file() and x.suffix != '.json'):
            for x in map(json.loads, f.read_text(encoding='utf-8').splitlines()):
                took.update(x.get('took', {}))
    if took != times():
        text = json.dumps(took, indent=1, sort_keys=True) + '\n'
        (PANE / TIMES).write_text(text, encoding='utf-8', newline='\n')
        print(f'How long each test took is in {TIMES}, which the next check commits.')


def newer() -> tuple[str, list[str]]:
    """Return the newer parts in the files here, as the body of their commit, and its footers.

    There's a footer for each that corrects a security fault, or can (offer.py): the changelog has
    those.
    """
    import offer  # noqa: PLC0415 - it asks GitHub, and only a check of newer parts needs it

    why = [
        (f'{part}, from {was} to {now}', offer.corrects(part, was, now))
        for part, was, now in installed.newer('HEAD', None)
    ]
    lines = [says + (f': {x}' if x else '') for says, x in why]
    safer = [f'{package.SECURITY}: {says}: {x}' for says, x in why if 'security' in x]
    return ''.join(['\n\n', '\n'.join(lines)]) if lines else '', safer


def stands() -> str:
    """Return where release is on GitHub, or the last version while it isn't there yet."""
    there = git('ls-remote', 'origin', 'refs/heads/release').split('\t')[0]
    return there or git('rev-parse', f'{installed.last()}^{{commit}}')


def final(branch: str, changed: str) -> int:
    """Have every test run on the commit here, as it is, so it can be released.

    It's one of main's, or an urgent correction that goes on from release. Nothing is written or
    committed first: what's released is this very commit.
    """
    if wrong := named(branch):
        sys.exit(wrong)
    if ' ' not in changed.strip():
        sys.exit("Say what's in it, in words: it is the title of the run on GitHub.")
    if open_ := [n for n in changes() if n != TIMES]:
        sys.exit(f'Commit it first, since that very commit is tested: {", ".join(open_)}')
    git('fetch', '-q', '--tags', 'origin')
    sha = git('rev-parse', 'HEAD')
    if not forward(stands(), sha):
        sys.exit('release has commits that this lacks, so it could not go on to this one.')
    if why := changelog.wrong():
        sys.exit(why)
    number, version, why = may_be_released.passed(sha)
    if why:
        find_private.stop()
        quick()
        git('push', '-q', 'origin', f'{sha}:refs/heads/{branch}')
        number, ok = start(branch, sha, titled('test all', branch, sha, changed), None)
        LAST[:] = [number]
        if not ok:
            print(
                "It isn't marked. Only what failed, again: "
                f'gh run rerun {number} --failed -R {REPO}'
            )
            return 1
        _, version, why = may_be_released.passed(sha)
        if why:
            sys.exit(why)
    print(f'Every test passed on {sha} at the first try, in run {number}: version {version}.')
    changelog.main(['next'])
    print(f'\n{may_be_released.YES}.')
    print(f'To ask for that: git push origin {sha[:12]}:refs/heads/release')
    print("Its run then waits, and says what's in it. Give the human developer its link.")
    return 0


def night() -> None:
    """Say how the last run of the night went, and what a release would bring by it.

    With the tests that failed or needed a second try, as github.py tries has them.
    """
    said = json.loads(
        gh(
            *('run', 'list', '-R', REPO, '--workflow', FULL, '--branch', 'main'),
            *(
                '--limit',
                '50',
                '--json',
                'databaseId,url,conclusion,headSha,createdAt,displayTitle',
            ),
        )
    )
    said = [x for x in said if x['displayTitle'].endswith(NIGHT)]
    if not said:
        print('There has been no run of the night yet.')
    for its in said:
        run, went = its['databaseId'], its['conclusion'] or 'still runs'
        with tempfile.TemporaryDirectory() as t:
            gh('run', 'download', str(run), '-R', REPO, '-n', OFFER, '-D', f'{t}/n', check=False)
            offer = [f.read_text(encoding='utf-8') for f in Path(t).glob('n/*.md')]
        print(f'{its["createdAt"]} {its["headSha"][:7]} {went}: {its["url"]}')
        if offer or went != 'success':
            print('\n'.join([listing(run) or 'No try of a test failed.', *offer]))
            with tempfile.TemporaryDirectory() as t:
                what = ('-n', REACHED, '-D', f'{t}/n')
                gh('run', 'download', str(run), '-R', REPO, *what, check=False)
                reach(Path(t, 'n'))
            learn(run)
            return
        print(
            'Nothing had changed since the night before, so nothing was tested.'
        )  # one more back


def test() -> None:
    """Check this script on made-up cases."""
    for good in (
        'fix/t21-known-bugs',
        'feat/t34-class-notes-by-date',
        'fix/t7-calendar-opens-again-b',
    ):
        assert not named(good), good
    for bad in (
        'tests-before-release',
        'main',
        'test/t5-tests-before-release',
        'feat/t5-update',
        'feat/class-notes-by-date',
        'feat/t5',
        'Feat/t5-class-notes',
        'feat/t5-class notes',
        'feat/t5-' + 'a-' * 40 + 'a',
    ):
        assert named(bad), bad
    title = titled('test all', 'fix/t21-known-bugs', '4230eca' + 'a' * 33, 'kites fly ')
    assert title == 'test all: fix/t21-known-bugs @4230eca, kites fly', title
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
    marks = re.findall(r'-f context=(.*?) -f ', flow)
    assert marks == [f"'{may_be_released.READY}'"], 'the last job gives that one, and no other'
    a = ask({'windows': 'w', 'tablet': 't'}, {'windows': ['x'], 'tablet': [], 'inside': []}, {})
    assert a['app'] and a['tablet'] == a['inside'] == [] and a['windows'] == ['x'], (
        'the app is signed at the end, whatever was left'
    )
    own = sorted(kinds.inside())
    apart = within(own, {})
    assert len(apart) <= WITHIN, 'the rest of the computers have other tests'
    assert TABLETS + WITHIN + BESIDE <= GIVEN, 'more computers at a time than GitHub gives'
    took = times()
    longest = max(sum(took.get(n, 90) for n in x['names'].split()[2:]) for x in within(own, took))
    assert longest * SLOW < LONGEST, f'{longest} s on one tablet: WITHIN has to be more'
    every = [n for x in apart for n in x['names'].removeprefix('integration android ').split()]
    assert sorted(every) == own, 'each test inside the app once'
    print('github.py: all right')


def main(a: list[str]) -> None:
    """Do what the command says."""
    if a[:1] == ['check'] and len(a) <= 2:
        check(*a[1:])
        return
    if a[:1] == ['final'] and len(a) == 3:
        LAST.clear()
        went = final(*a[1:])
        for line in filter(None, map(listing, LAST)):
            print(line)
        sys.exit(went)
    if a[:1] == ['tries'] and len(a) in (2, 3) and a[2:] in ([], ['--json']):
        its = tries(int(a[1]))
        print(json.dumps(its, indent=1) if a[2:] else said(its) or 'No try of a test failed.')
        return
    if a[:1] == ['approved'] and len(a) == 2:
        approved(a[1])
        return
    if a[:1] == ['share'] and len(a) == 2:
        print(share(a[1]))
        return
    if a[:1] == ['repeat'] and len(a) in (3, 4):
        sys.exit(repeat(*a[1:]))
    does = {
        'plan': plan,
        'own': own,
        'at_once': at_once,
        'older': older,
        'quick': quick,
        'night': night,
        'test': test,
        'measured': lambda: print(measured_code()),
        'made': lambda: print(made()),
    }
    if len(a) != 1 or a[0] not in does:
        sys.exit(__doc__)
    does[a[0]]()


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

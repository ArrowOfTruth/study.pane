"""The study pane's tests and its Android app, on GitHub's computers.

    python tools/github.py check                 send the code as it is, and wait for what's left to be tested. All of it passed: the app comes back
    python tools/github.py check --all           every test again
    python tools/github.py check front lasso     only these

    python tools/github.py plan                  on GitHub: what this push needs, for .github/workflows/tests.yml
    python tools/github.py own                   the tools' own tests
    python tools/github.py hash                  one name for this very code
    python tools/github.py test

times.json has how long each test took there, so the virtual tablets all end at about the same time.

A check goes to the branch test, with .github/ask.json saying which tests are left (tested.py), once look.py has found nothing private. What comes back is written down here as if
they had run here, so it's the same rule wherever a test ran. main isn't touched. A push to main runs whatever hasn't passed on that very code yet.

Only GitHub's standard computers, which are free for a public repo. Never a larger one, and never this computer as one of them: anyone could have it run something.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import look
import tested
from repo import DEV, PANE, REPO, commit, git

ASK, TIMES = '.github/ask.json', '.github/times.json'
TABLET = False  # whether the virtual tablet runs there too. Not yet: a private repo's computers have 2 processors and 8 GB, and it froze or ended in every part that was over (2026.12.25). A public repo's have 4 and 16
TABLETS, SHORT = 8, 420  # virtual tablets at once, each on a computer of its own, and how many seconds of tests are worth another one
MESSAGE = '''chore: test this

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>'''


# ---- on both sides

def shares(names, took, most=TABLETS):
    """These tests, shared out so that all the tablets end at about the same time: the longest ones first, each to the one with the least to do."""
    t = lambda n: took.get(n, 90)
    out = [[] for _ in range(max(1, min(most, len(names), -(-sum(map(t, names)) // SHORT))))] if names else []
    for n in sorted(names, key=lambda n: (-t(n), n)):
        min(out, key=lambda x: sum(map(t, x))).append(n)
    return out


def ask(now, left, took, final=True):
    """What to have tested. final: with these, everything has passed, so the app is signed at the end."""
    return {'windows': left['windows'], 'tablet': shares(left['tablet'], took), 'app': bool(left['tablet']) or final, 'final': final, 'code': now}


def times():
    f = PANE / TIMES
    return json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}


# ---- on GitHub

def plan():
    f = PANE / ASK
    if f.exists():
        a = json.loads(f.read_text(encoding='utf-8'))
    else:  # a push to main: nothing, if this very code has passed
        now = {k: tested.code(k) for k in tested.RUN}
        done = os.environ.get('PASSED') == 'true'
        a = ask({k: v['app'] for k, v in now.items()}, {k: [] if done or k == 'tablet' and not TABLET else list(v['tests']) for k, v in now.items()}, times(), False)
        a['app'] = not done
    out = {'windows': ' '.join(a['windows']), 'tablet': json.dumps([{'n': i + 1, 'names': ' '.join(x)} for i, x in enumerate(a['tablet'])]), 'app': str(a['app']).lower(), 'final': str(a['final']).lower(),
           'made': tested.load('tests/made_up.py', PANE).stamp()[:32]}  # which made-up courses
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as g:
        g.write(''.join(f'{k}={v}\n' for k, v in out.items()))
    print(json.dumps(out, indent=1))


def own():
    """The tools' own tests. All of them, then an error if one found a fault."""
    bad = 0
    for f in ('tools/github.py', 'tools/tested.py', 'tools/put.py', 'tools/look.py', 'tools/package.py', 'source/cards.py', 'source/places.py', 'source/updates.py'):
        p = subprocess.run([sys.executable, '-X', 'utf8', str(PANE / f), 'test'], cwd=PANE, capture_output=True, text=True, encoding='utf-8', errors='replace')
        print(f"{'ERROR' if p.returncode else 'ok   '} {f}", flush=True)
        if p.returncode:
            bad = 1
            print('\n'.join('    ' + x for x in (p.stdout + p.stderr).splitlines()[-25:]))
    sys.exit(bad)


def code_hash():
    """One name for this very code, all the tests with it."""
    import hashlib
    return hashlib.sha256(json.dumps({k: tested.code(k) for k in tested.RUN}, sort_keys=True).encode()).hexdigest()[:32]


# ---- here

def gh(*a, check=True):
    p = subprocess.run(['gh', *a], capture_output=True)
    if check and p.returncode:
        sys.exit(f"gh {' '.join(a[:2])}: {p.stderr.decode('utf-8', 'replace').strip()[:400]}")
    return p.stdout.decode('utf-8', 'replace') if not p.returncode else ''


def api(path):
    for left in range(5, -1, -1):  # it can be gone for a moment
        got = gh('api', f'repos/{REPO}/{path}', check=not left)
        if got:
            return json.loads(got)
        time.sleep(10)


def wrong(job):
    """What a job's log says went wrong."""
    log = re.sub(r'\x1b\[[0-9;]*m', '', gh('api', '--allow-escape-sequences', f'repos/{REPO}/actions/jobs/{job}/logs', check=False))
    lines = [re.sub(r'^\ufeff?[\dT:.-]+Z ', '', x.rstrip()) for x in log.splitlines()]
    return [x[:400] for x in lines if re.match(r'FAIL |     \S+s FAIL |STOPPED|ERROR|\w*Error: |✖ |##\[error\]', x)][:40]


def wait(sha):
    """Wait for the run of this commit, saying how each part went as soon as it has ended. (its id, whether all of it passed)."""
    run = None
    for _ in range(30):
        run = next((r for r in api(f'actions/runs?head_sha={sha}')['workflow_runs'] if r['name'] == 'tests'), None)
        if run:
            break
        time.sleep(4)
    if not run:
        sys.exit('GitHub did not start the tests. See https://www.githubstatus.com, and whether the free time of this month is used up: github.com, Settings, Billing.')
    print(run['html_url'], flush=True)
    told = set()
    while True:
        run = api(f"actions/runs/{run['id']}")
        for j in api(f"actions/runs/{run['id']}/jobs?per_page=100")['jobs']:
            if j['status'] == 'completed' and j['id'] not in told:
                told.add(j['id'])
                if j['conclusion'] != 'skipped':
                    took = time.mktime(time.strptime(j['completed_at'], '%Y-%m-%dT%H:%M:%SZ')) - time.mktime(time.strptime(j['started_at'], '%Y-%m-%dT%H:%M:%SZ'))
                    print(f"{j['conclusion']:9} {j['name']} ({took / 60:.0f} min)", *([] if j['conclusion'] == 'success' else [f'    {x}' for x in wrong(j['id'])]), sep='\n' if j['conclusion'] != 'success' else '', flush=True)
        if run['status'] == 'completed':
            return run['id'], run['conclusion'] == 'success'
        time.sleep(15)


def check(names):
    """Test the code as it is there. names: only these, or --all."""
    if not DEV:
        sys.exit('Only from a copy for working on the code (source/where.py).')
    now, record, build = {k: tested.code(k) for k in tested.RUN}, tested.read(), tested.builder()
    left = {k: list(now[k]['tests']) if names else tested.left(k, record.get(k, {}), now[k]) for k in now}
    final = True
    if names and names != ['--all']:
        some = {k: [n for n in v if n in names] for k, v in left.items()}
        if unknown := set(names) - {n for v in some.values() for n in v}:
            sys.exit(f"No such test: {', '.join(sorted(unknown))}")
        final = all(set(tested.left(k, record.get(k, {}), now[k])) <= set(some[k]) for k in now)
        left = some
    if not names and not any(left.values()) and tested.contents() == record.get('tablet', {}).get('apk'):
        print('Every test has passed on this very code, and the app is here. Next: tools/put.py')
        return 0
    here = [] if TABLET else left['tablet']  # these run on this computer, on the same app
    if here:
        left = {**left, 'tablet': []}
    for k, v in left.items():
        print(f'{k}: {len(v)} of {len(now[k]["tests"])}' + (f" ({', '.join(v)})" if 0 < len(v) < 12 else ''))
    sent = commit(BRANCH, MESSAGE, {ASK: json.dumps(ask({k: v['app'] for k, v in now.items()}, left, times(), final), indent=1) + '\n'})
    look.stop()
    git('push', '-q', '--force', '--no-verify', 'origin', BRANCH)  # it has just been looked through
    run, ok = wait(sent)
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        for a in api(f'actions/runs/{run}/artifacts?per_page=100')['artifacts']:
            if a['name'].startswith(('results.', 'signed')):
                gh('run', 'download', str(run), '-R', REPO, '-n', a['name'], '-D', str(t / a['name']))
        lines = [x for f in sorted(t.glob('results.*/*')) for x in f.read_text(encoding='utf-8').splitlines()]
        other = tested.take(lines)
        if other:
            print(f"The code here changed meanwhile, so {len(other)} results don't count.")
        took = times()
        took.update({n: s for x in map(json.loads, lines) for n, s in x.get('took', {}).items()})
        if took != times():
            (PANE / TIMES).write_text(json.dumps(took, indent=1, sort_keys=True) + '\n', encoding='utf-8', newline='\n')
        for name in ('study.pane.apk', 'unsigned.apk'):
            f = t / 'signed' / name
            if f.exists() and tested.contents() != build.contents(f):  # what's here already has been tested on
                tested.APK.parent.mkdir(parents=True, exist_ok=True)
                if name == 'unsigned.apk':  # GitHub doesn't have the key yet
                    build.sign(f, tested.APK)
                else:
                    shutil.copyfile(f, tested.APK)
                break
    record = tested.read()
    for k in now:
        print(tested.say(k, record.get(k, {}), now[k]))
    rest = {k: tested.left(k, record.get(k, {}), now[k]) for k in now}
    if ok and not any(rest.values()):
        print('Next: tools/put.py')
        return 0
    if ok and here and not rest['windows']:
        print(f'Everything GitHub runs has passed. The virtual tablet is tested here: {tested.RUN["tablet"]}. Then: tools/put.py')
        return 0
    return 1


BRANCH = 'test'


def test():
    s = shares(['a', 'b', 'c', 'd'], {'a': 500, 'b': 300, 'c': 300, 'd': 10})
    assert sorted(map(sorted, s)) == [['a', 'd'], ['b', 'c']] or len(s) == 3, s
    assert shares([], {}) == [] and shares(['a'], {}) == [['a']] and len(shares([f't{i}' for i in range(66)], {})) == TABLETS
    assert sorted(n for x in shares([f't{i}' for i in range(66)], {}) for n in x) == sorted(f't{i}' for i in range(66)), 'each test once'
    a = ask({'windows': 'w', 'tablet': 't'}, {'windows': ['x'], 'tablet': []}, {})
    assert a['app'] and a['tablet'] == [] and a['windows'] == ['x'], 'the app is signed at the end, whatever was left'
    print('github.py: all right')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    a = sys.argv[1:]
    if a[:1] == ['check']:
        sys.exit(check(a[1:]))
    if a in (['plan'], ['test'], ['hash'], ['own']):
        {'plan': plan, 'own': own, 'test': test, 'hash': lambda: print(code_hash())}[a[0]]()
    else:
        sys.exit(__doc__)

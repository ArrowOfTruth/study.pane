"""Say whether a commit may be released, and as which version. Whatever is wrong is a line.

    python tools/release/may_be_released.py <commit> <where release was>    before a push to
        release (the hook), and at the start of .github/workflows/release.yml
    python tools/release/may_be_released.py <commit>    in a rehearsal: as if release stood where
        it does on GitHub, or at the last version while it isn't there yet. One of what's out
        already goes on as well, and says so
    python tools/release/may_be_released.py run <commit>    the number of the run it passed in

A release is a push to the branch release, which always is at the version that's out. So:

- release only moves forward, to a commit that has everything it had.
- main has everything that release has. An urgent correction starts from release, and is merged
  into main right after it's out. Until it is, nothing else can be released.
- every test has passed on this very commit, in one run, which marked it (READY). GitHub's own
  computers give that mark, and nobody else's counts. The packages of that run are what goes out.
- it's in main, or was marked so main can have it: nothing in it was risky, or the human developer
  said yes to it (risky.py). That's where a person decides, also for an urgent correction. What's
  in main can go out by itself.
- no test had to be tried a second time, unless why it does is known (tests/helpers/
  known.tries.json).
- the last version is a day old, unless something could be lost until this is out, or it corrects
  a security fault (the footers Urgent and Security, changelog.py).
- something that's installed changed since the last version (installed.py).
"""

import datetime as dt
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import installed
import package
from repo import PANE, REPO, git
from where import utf8

READY = (
    'every test passed, so it can be released'  # the mark, which the last job of tests.yml gives
)
GATE = 'tested, so main can have it'  # and the one that main's protection asks for, by this name
BOT = 'github-actions[bot]'
FLOW = '.github/workflows/tests.yml'
BRANCH = 'release'
NONE = '0' * 40
SAME = "nothing that's installed changed since"
UNSAID = "it isn't in main, and nobody said that main can have it"
DAILY = 'there is one release a day at most, and the last one is'
DAY = dt.timedelta(days=1)
KNOWN = PANE / 'tests/helpers/known.tries.json'


def api(path: str) -> Any:  # noqa: ANN401 - whatever GitHub answers
    """Ask GitHub, and return nothing when it doesn't know."""
    p = subprocess.run(['gh', 'api', f'repos/{REPO}/{path}'], capture_output=True, check=False)
    return json.loads(p.stdout.decode('utf-8')) if not p.returncode else None


def forward(old: str, new: str) -> bool:
    """Say whether a commit has everything that another has. One that isn't here has nothing."""
    p = subprocess.run(
        ['git', '-C', str(PANE), 'merge-base', '--is-ancestor', old, new],
        capture_output=True,
        check=False,
    )
    return p.returncode == 0


def allowed(commit: str) -> bool:
    """Say whether main has a commit, or can have it: then a person has seen what's risky in it."""
    if forward(commit, 'origin/main'):
        return True
    marks = api(f'commits/{commit}/statuses?per_page=100') or []
    its = next((x for x in marks if x['context'] == GATE), None)
    return its is not None and (its['state'], its['creator']['login']) == ('success', BOT)


def tried_again(run: int) -> list[str]:
    """Return the tests that were tried again in a run without anyone knowing why they have to."""
    import github  # noqa: PLC0415 - it needs this file itself

    known = json.loads(KNOWN.read_text(encoding='utf-8'))['tests']
    return sorted({x['test'] for x in github.tries(run)} - set(known))


def now() -> dt.datetime:
    """Return the time it is, as a version has it."""
    return dt.datetime.now(dt.UTC)


def too_soon(tag: str, new: str) -> bool:
    """Say whether the last version is less than a day old, and nothing since can't wait."""
    made = dt.datetime.strptime(tag, 'v%Y.%m.%d.%H%M').replace(tzinfo=dt.UTC)
    since = f'{tag}..{new}'
    waits = not any(package.footers(x, since, git) for x in (package.URGENT, package.SECURITY))
    return now() - made < DAY and waits


def passed(commit: str) -> tuple[int, str, str]:
    """Return the run in which every test passed on this commit, its version, and what's wrong."""
    marks = api(f'commits/{commit}/statuses?per_page=100') or []
    its = next((x for x in marks if x['context'] == READY), None)  # the newest one comes first
    if its is None:
        return 0, '', 'Not every test has passed on this very commit: github.py final'
    if its['state'] != 'success' or its['creator']['login'] != BOT:
        return 0, '', f"The mark that it passed isn't GitHub's own: {its['creator']['login']}"
    run = re.fullmatch(
        rf'https://github\.com/{re.escape(REPO)}/actions/runs/(\d+)', its['target_url']
    )
    version = re.search(r'\bversion (\d{4}\.\d{3,4}\.\d{1,4})$', its['description'] or '')
    said = (api(f'actions/runs/{run[1]}') if run else None) or {}
    if not run or not version or said.get('path', '').split('@')[0] != FLOW:
        return 0, '', 'The mark that it passed leads to no run of the tests, or names no version'
    if said['head_sha'] != commit or said['conclusion'] != 'success':
        return (
            0,
            '',
            f'Its run was of another commit, or something in it failed: {its["target_url"]}',
        )
    return int(run[1]), package.tag_of(version[1])[1:], ''


def wrong(new: str, old: str) -> tuple[str, list[str]]:
    """Return the version a commit would be released as, and why it can't be."""
    out: list[str] = []
    if old == NONE:
        return '', ["release isn't there yet: it starts at the last version, not at a new one"]
    if not forward(old, new):
        out.append(f'release only moves forward, and this has not everything of {old[:12]}')
    if new == old:
        out.append('release is there already')
    if not forward(old, 'origin/main'):
        out.append(f'main lacks something that release has ({old[:12]}): merge it into main first')
    if not allowed(new):
        out.append(f'{UNSAID} (risky.py)')
    run, version, why = passed(new)
    out += [why] if why else []
    if run and (again := tried_again(run)):
        out.append(f'tried a second time, and nobody knows why: {", ".join(again)}')
    tag = installed.last(new)
    if tag and version and version <= tag[1:]:
        out.append(f"its packages, {version}, aren't newer than {tag[1:]}, which is out")
    if tag and too_soon(tag, new):
        out.append(f'{DAILY} {tag[1:]}')
    if tag and installed.code(tag) == installed.code(new) and not installed.newer(tag, new):
        out.append(f'{SAME} {tag[1:]}')
    return version, out


def stands(last: str) -> str:
    """Return where release is on GitHub, or the last version while it isn't there yet."""
    there = git('ls-remote', 'origin', f'refs/heads/{BRANCH}').split('\t')[0]
    return there or git('rev-parse', f'{last}^{{commit}}')


def main(a: list[str]) -> None:
    """Say it. It ends with an error when the commit may not be released."""
    if a[:1] == ['run'] and len(a) == 2:
        number, _, why = passed(git('rev-parse', a[1]))
        if why:
            sys.exit(why)
        print(number)
        return
    if len(a) not in (1, 2) or a[0].startswith('-'):
        sys.exit(__doc__)
    new = git('rev-parse', f'{a[0]}^{{commit}}')
    version, why = wrong(new, a[1] if len(a) == 2 else stands(installed.last(new)))
    if len(a) == 1 and (later := [x for x in why if x.startswith((SAME, DAILY, UNSAID))]):
        for x in later:
            print(f'A release would be refused, since {x}. The rest is rehearsed all the same.')
        why = [x for x in why if x not in later]
    if why:
        sys.exit('\n'.join([f'{new[:12]} may not be released:', *(f'- {x}' for x in why)]))
    if not forward(new, 'origin/main'):
        print("main doesn't have this commit yet: merge it into main as soon as it's out.")
    print(f'version {version}')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

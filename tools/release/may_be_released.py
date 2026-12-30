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
- something that's installed changed since the last version (installed.py).

It can't see whether the human developer said yes. The hook before a push asks for that, and
GitHub itself, once an approval is asked for in the environment that has the key.
"""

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
BOT = 'github-actions[bot]'
FLOW = '.github/workflows/tests.yml'
BRANCH = 'release'
NONE = '0' * 40
SAME = "nothing that's installed changed since"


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
    _, version, why = passed(new)
    out += [why] if why else []
    tag = installed.last(new)
    if tag and version and version <= tag[1:]:
        out.append(f"its packages, {version}, aren't newer than {tag[1:]}, which is out")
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
    if len(a) == 1 and (same := [x for x in why if x.startswith(SAME)]):
        print(f'A release would be refused, since {same[0]}. The rest is rehearsed all the same.')
        why = [x for x in why if x not in same]
    if why:
        sys.exit('\n'.join([f'{new[:12]} may not be released:', *(f'- {x}' for x in why)]))
    if not forward(new, 'origin/main'):
        print("main doesn't have this commit yet: merge it into main as soon as it's out.")
    print(f'version {version}')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

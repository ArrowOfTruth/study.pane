"""Whether a night has judged how much of a commit's code the tests reach, and how it went.

    python tools/release/judged.py <commit>          say it. An error unless it was enough
    python tools/release/judged.py since [<commit>]  the release that the night judges what's new
        since: the last one in that commit that was judged itself

Only the night measures that (.github/workflows/tests.yml, kind night). So a release takes only
code that a night has judged (may_be_released.py), but for what can't wait: a commit since the last
release with the footer Urgent or Security. That goes out without it, and the next night judges it,
together with all that's new since the release before.

- It goes by the code, and not by the commit: all but the words and what only GitHub reads, without
  the versions of what others made. A night can have newer ones than the commit it's on.
- The numbers it may not go under, and the list of lines without a test, count as code here.
- What counts is how that one job of a run on main ended. GitHub alone writes that. A mark on a
  commit is never asked for, since whoever can push here can set one. A run on a branch doesn't
  count either: the workflow can be another one there.
- When the same code was judged more than once, the newest time counts.
"""

import functools
import hashlib
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import installed
import package
import repo
import risky
from repo import PANE, REPO, api, forward, git
from where import utf8

FLOW = '.github/workflows/tests.yml'
JOB = 'judge how much of the code the tests reach'  # the part of a night that does, by its name
OWN = 'tools/release/judged.py'  # a version without it had a final pass that measured
# what only GitHub reads, but for what the judge goes by
JUDGES = ('.github/coverage.at.last.release.json', '.github/lines.without.a.test.json')
RUNS = 'actions/workflows/tests.yml/runs?branch=main&event=workflow_dispatch&per_page=100'


def counts(name: str) -> bool:
    """Say whether a file is part of the code that's judged, or of what it's judged by."""
    return name in JUDGES or not (name.endswith('.md') or name.startswith('.github/'))


def bare(name: str, says: bytes) -> bytes:
    """Return what a file says, without the versions of what others made."""
    try:
        return risky.besides(name, says.decode('utf-8')).encode()
    except UnicodeDecodeError:  # a picture, for one
        return says


@functools.cache
def code(commit: str) -> str:
    """One name for the code of a commit that a night judges."""
    h = hashlib.sha256()
    for name, says in sorted(repo.of_commit(('-C', str(PANE)), commit, counts)):
        h.update(f'{name} {hashlib.sha256(bare(name, says)).hexdigest()}\n'.encode())
    return h.hexdigest()


def on_this(commit: str) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """Return main's runs of the same code, each with its part that judges, or {} without one."""
    its = [
        x
        for x in (api(RUNS) or {}).get('workflow_runs', [])
        if x['head_branch'] == 'main'
        and x['path'].split('@')[0] == FLOW
        and forward(x['head_sha'], 'origin/main')  # and no tag that's called main
        and code(x['head_sha']) == code(git('rev-parse', f'{commit}^{{commit}}'))
    ]
    out = []
    for run in its:
        jobs = (api(f'actions/runs/{run["id"]}/jobs?per_page=100') or {}).get('jobs', [])
        out.append((run, next((x for x in jobs if x['name'] == JOB), {})))
    return out


def wrong(commit: str) -> str:
    """Return why a commit's code can't count as judged, or '' when it was enough."""
    its = on_this(commit)
    ended = [(job, run) for run, job in its if job.get('conclusion') in ('success', 'failure')]
    if ended:
        job, run = max(ended, key=lambda x: x[0]['completed_at'])
        if job['conclusion'] == 'success':
            return ''
        return (
            f'a night found that the tests reach too little of this very code: {run["html_url"]}'
        )
    none = 'no night has judged how much of this very code the tests reach'
    for run, _ in its:
        if run['status'] != 'completed':
            return f'{none}. One still runs: {run["html_url"]}'
        if run['conclusion'] != 'success':
            return (
                f'{none}. Something failed before that in {run["html_url"]}. Only that, again: '
                f'gh run rerun {run["id"]} --failed -R {REPO}'
            )
    return (
        f"{none}. The next one does once it's in main, or now: "
        'gh workflow run tests.yml --ref main -f kind=night'
    )


def cannot_wait(commit: str) -> bool:
    """Say whether something since the last release could be lost, or corrects a security fault."""
    tag = installed.last(commit)
    its = (package.URGENT, package.SECURITY)
    return bool(tag) and any(package.footers(x, f'{tag}..{commit}', git) for x in its)


def since(commit: str) -> str:
    """Return the last release in a commit whose code was judged.

    One that couldn't wait wasn't, so what was new in it is still judged after it.
    """
    for tag in git('tag', '--list', 'v2*', '--sort=-refname', '--merged', commit).split():
        if not git('ls-tree', '--full-tree', tag, OWN) or not wrong(tag):
            return tag
    sys.exit(f'No release before {commit} has been judged')


def main(a: list[str]) -> None:
    """Say it."""
    if a[:1] == ['since'] and len(a) < 3:
        print(since(a[1] if len(a) == 2 else 'HEAD'))
        return
    if len(a) != 1 or a[0].startswith('-'):
        sys.exit(__doc__)
    if why := wrong(a[0]):
        sys.exit(why)
    print('A night found that the tests reach enough of this very code.')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

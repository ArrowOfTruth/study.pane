"""Whether a night has judged how much of a commit's code the tests reach, and how it went.

    python tools/release/judged.py <commit>          say it. An error unless it was enough
    python tools/release/judged.py since [<commit>]  the release that the night judges what's new
        since: the last one in that commit that was judged itself
    python tools/release/judged.py nights <file> [<run>]    write what the last nights missed of
        the lines that are listed as without a test, for standards.py coverage. run: this one's
        number, which only takes the ones before it

Only the night measures that (.github/workflows/tests.yml, kind night). So a release takes only
code that a night has judged (may_be_released.py), but for what can't wait: a commit since the last
release with the footer Urgent or Security. That goes out without it, and the next night judges it,
together with all that's new since the release before.

A newer part that others made is one of those only when a flaw is known that it corrects (the human
developer, 2026.12.30): offer.py calls nearly every one security, since it can't be told. Known is
one that GitHub's list of flaws has, or that the part's own notes name, by its number: CVE-, a
year, and four digits or more, or GHSA- and three times four letters or digits. It counts only
where offer.py puts it in the footer, and nowhere else: not in a title, or in our own words on a
version.

- It goes by the code, and not by the commit: all but the words and what only GitHub reads, without
  the versions of what others made. A night can have newer ones than the commit it's on.
- The numbers it may not go under, and the list of lines without a test, count as code here.
- What counts is how that one job of a run on main ended. GitHub alone writes that. A mark on a
  commit is never asked for, since whoever can push here can set one. A run on a branch doesn't
  count either: the workflow can be another one there.
- When the same code was judged more than once, the newest time counts.
- What a night missed is kept by the part that judges (NIGHTS), also when it found a fault. It's
  only taken from runs of that workflow on main, too. When GitHub can't be asked, no night is
  known, and then no listed line counts as covered.
"""

import functools
import hashlib
import json
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
import downloads
import installed
import package
import repo
from repo import PANE, REPO, api, forward, git
from where import utf8

FLOW = '.github/workflows/tests.yml'
JOB = 'judge how much of the code the tests reach'  # the part of a night that does, by its name
OWN = 'tools/release/judged.py'  # a version without it had a final pass that measured
# what only GitHub reads, but for what the judge goes by
JUDGES = ('.github/coverage.at.last.release.json', '.github/lines.without.a.test.json')
NIGHTS = 'listed-lines-that-a-night-missed'  # what the part that judges keeps, for nights to come
KEPT = 'tonight.json'  # and the file in it
LAST = 3  # as many as standards.py looks at
FLAW = r'(?:CVE-\d{4}-\d{4,}|GHSA(?:-[23456789cfghjmpqrvwx]{4}){3})'  # a flaw's number
KNOWN = (  # what offer.py says of a newer part that corrects a known one
    re.compile(rf'it corrects a security fault: {FLAW}(?:, {FLAW})*'),
    re.compile(rf'its notes say ".*(?<![\w-]){FLAW}(?![\w-]).*", which counts as security'),
)
PART = re.compile(r'.+?, from \S+ to \S+: (.+)')  # a newer part's footer, as github.py writes it
# what names nothing but the versions of what others made
VERSIONS = (
    'libs.txt',
    'standards.txt',
    'requirements.txt',
    'package-lock.json',
    'standards.lock.json',
    'set.up.json',
)
RUNS = 'actions/workflows/tests.yml/runs?branch=main&event=workflow_dispatch&per_page=100'


def counts(name: str) -> bool:
    """Say whether a file is part of the code that's judged, or of what it's judged by."""
    return name in JUDGES or not (name.endswith('.md') or name.startswith('.github/'))


def bare(name: str, says: bytes) -> bytes:
    """Return what a file says, without the versions of what others made."""
    file = name.rsplit('/', 1)[-1]
    if file in VERSIONS:
        return b''
    if file == 'package.json':
        its = json.loads(says or b'{}').items()
        return json.dumps(
            {k: v for k, v in its if not k.endswith('ependencies')}, sort_keys=True
        ).encode()
    for version in installed.VERSIONS:
        says = re.sub(version, b'', says)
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
        if on_main(x) and code(x['head_sha']) == code(git('rev-parse', f'{commit}^{{commit}}'))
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


def on_main(run: dict[str, Any]) -> bool:
    """Say whether a run is one of our workflow's that was started on main."""
    return bool(
        run['head_branch'] == 'main'
        and run['path'].split('@')[0] == FLOW
        and forward(run['head_sha'], 'origin/main')  # and no tag that's called main
    )


def nights(before: int) -> list[dict[str, Any]]:
    """Return what the last nights missed of the listed lines, the newest first.

    It ends at one that can't be read: that one may have missed what the ones before it reached.
    """
    said = (api(f'actions/artifacts?name={NIGHTS}&per_page=100') or {}).get('artifacts', [])
    numbers = {x['workflow_run']['id'] for x in said if not x['expired']}
    out: list[dict[str, Any]] = []
    for number in sorted((x for x in numbers if x < before), reverse=True):
        run = api(f'actions/runs/{number}')
        if not run:
            break
        if run['event'] != 'workflow_dispatch' or not on_main(run):
            continue
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
            to = Path(t) / 'its'
            what = ('-R', REPO, '-n', NIGHTS, '-D', str(to))
            got = downloads.run(['gh', 'run', 'download', str(number), *what], anew=to)
            if got.returncode:
                break
            its = json.loads((to / KEPT).read_text(encoding='utf-8'))
        if its['commit'] == run['head_sha']:
            out.append({**its, 'url': run['html_url']})
        if len(out) == LAST:
            break
    return out


def cannot_wait(commit: str) -> bool:
    """Say whether something since the last release could be lost, or corrects a security fault."""
    tag = installed.last(commit)
    its = (package.URGENT, package.SECURITY)
    return bool(tag) and any(package.footers(x, f'{tag}..{commit}', git) for x in its)


def known_flaw(why: str) -> bool:
    """Say whether what offer.py says of a newer part is that it corrects a known flaw."""
    return any(x.fullmatch(why) for x in KNOWN)


def goes_without(commit: str) -> bool:
    """Say whether a release goes out before a night has judged how much its tests reach.

    That's what's urgent, a security fault that a footer of our own names, and a newer part that
    corrects a known flaw.
    """
    if not (tag := installed.last(commit)):
        return False
    new = f'{tag}..{commit}'
    # each in one line, or the rest of a long one would look like a footer of our own
    said = git('log', f'--format=%(trailers:key={package.SECURITY},valueonly,unfold)', new)
    its = [x.strip() for x in said.splitlines() if x.strip()]
    parts = [PART.fullmatch(x) for x in its]
    return bool(package.footers(package.URGENT, new, git)) or any(
        part is None or known_flaw(part[1]) for part in parts
    )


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
    if a[:1] == ['nights'] and len(a) in (2, 3):
        to, its = Path(a[1]), nights(int(a[2]) if len(a) == 3 else sys.maxsize)
        to.parent.mkdir(parents=True, exist_ok=True)
        to.write_text(json.dumps(its), encoding='utf-8')
        print(f'What {len(its)} nights before missed is in {to}')
        return
    if len(a) != 1 or a[0].startswith('-'):
        sys.exit(__doc__)
    if why := wrong(a[0]):
        sys.exit(why)
    print('A night found that the tests reach enough of this very code.')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

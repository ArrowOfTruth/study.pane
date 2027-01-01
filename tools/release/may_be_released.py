"""Say whether every test passed on a commit, and as which version it would go out.

    python tools/release/may_be_released.py <commit>        before a push to release (the hook), at
        the start of .github/workflows/humans.release.always.publish.release.yml, and in a practice
        release
    python tools/release/may_be_released.py run <commit>    the number of the run it passed in

A release goes out when two things are true, and nothing else is asked:

1. Every test passed on this very commit, in one run, at the first try. This says so. A final pass
   counts (github.py final), and so does the run of the night, when it was of this commit. GitHub's
   own computers mark the commit then (READY), and nobody else's mark counts. The packages of that
   run are what goes out.
2. The human developer pressed Approve on GitHub. GitHub sees to that, and no program here: the
   environment packages, which has the key, holds the last job back until then.

What isn't looked at here is refused where it would happen. GitHub only moves release forward, and
only to a commit with that mark. An older version, or one in which nothing changed, never goes out
(package.py). How often a release is offered, offer.py says.
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import package
from repo import REPO, api, git
from where import utf8

READY = (
    'every test passed, so it can be released'  # the mark, which the last job of tests.yml gives
)
BOT = 'github-actions[bot]'
FLOW = '.github/workflows/tests.yml'
YES = 'It goes out once the human developer presses Approve on GitHub, and nothing else is asked'


def second_tries(run: int, attempt: int) -> list[str]:
    """Return what failed in a run and then passed, in its last attempt or an earlier one.

    A computer that went away, or a download, may have another try. A test may not.
    """
    import github  # noqa: PLC0415 - it needs this file itself

    return [*sorted({x['test'] for x in github.tries(run)}), *github.failed_before(run, attempt)]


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
    if again := second_tries(int(run[1]), said['run_attempt']):
        return 0, '', f'Every test passed, but not at the first try: {", ".join(again)}'
    return int(run[1]), package.tag_of(version[1])[1:], ''


def main(a: list[str]) -> None:
    """Say it. It ends with an error when not every test has passed."""
    number_only = a[:1] == ['run']
    if len(a) != 1 + number_only or a[-1].startswith('-'):
        sys.exit(__doc__)
    commit = git('rev-parse', f'{a[-1]}^{{commit}}')
    number, version, why = passed(commit)
    if why:
        sys.exit(f'{commit[:12]} may not be released. {why}')
    if number_only:
        print(number)
        return
    print(f'Every test passed on {commit} at the first try, in run {number}.\nversion {version}')


if __name__ == '__main__':
    utf8()
    main(sys.argv[1:])

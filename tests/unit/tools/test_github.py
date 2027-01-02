"""Tests of tools/release/github.py: having the tests run on GitHub, and what comes back.

GitHub, Git, and the app are all made up here.
"""

import functools
import io
import json
import os
import re
import subprocess
import unittest
import zipfile
from pathlib import Path
from typing import Any, override
from unittest import mock

import github
import python
import run
from standins import PANE, Case, Commits, Programs

BRANCH = 'feat/t12-computer-syncs'
NOW: dict[str, dict[str, Any]] = {
    'windows': {'app': 'w', 'tests': {'a': '1', 'b': '2'}},
    'tablet': {'app': 't', 'tests': {'front': '3', 'rub': '4'}},
    'inside': {'app': 't', 'tests': {'inside_film': '5'}},
}


def job(n: int, name: str, went: str, status: str = 'completed') -> dict[str, Any]:
    """Return one part of a run, as GitHub says it."""
    return {
        'id': n,
        'name': name,
        'status': status,
        'conclusion': went,
        'started_at': '2026-12-28T10:00:00Z',
        'completed_at': '2026-12-28T10:03:00Z',
    }


SCRIPT, CODE = github.script, github.tested.code
LAST = {'all', 'gate'}  # the jobs of tests.yml that need every test to have passed
PREPARE = {'plan', 'made-up', 'risk'}  # and the ones that test nothing themselves
# what comes after the mark, a rehearsal, which has a run of its own, and the report of what is
# reached: they hand nothing over, and no mark waits for the report
BESIDE = {'offer', 'tonight', 'rehearsal', 'practice', 'allow', 'coverage'}


def jobs(flow: str) -> dict[str, tuple[set[str], str]]:
    """Return each job of a workflow, by its text: the jobs it names in needs, and its if."""
    out: dict[str, tuple[set[str], str]] = {}
    inside = flow.split('\njobs:\n', 1)[1]
    for part in re.split(r'(?m)^  (?=[\w-]+:)', inside)[1:]:
        needs = re.search(r'(?m)^    needs:\s*(\[[^\]]*\]|[\w-]+)', part)
        when = re.search(r'(?m)^    if: *(.*)', part)
        its: set[str] = set(re.findall(r'[\w-]+', needs[1])) if needs else set()
        out[part.split(':', 1)[0]] = its, str(when[1]) if when else ''
    return out


def not_waited_for(flow: str) -> list[str]:
    """Find what lets a job of LAST go on although a test failed, was stopped, or still runs."""
    its = jobs(flow)
    tests = set(its) - LAST - PREPARE - BESIDE
    wrong = [f'{last} does not wait for {n}' for last in LAST for n in tests - its[last][0]]
    # with cancelled() or failure() in it, an if is also looked at after a job that failed
    for last in LAST - {'gate'}:
        wrong += [
            f'{last} goes on after {x}'
            for x in ('cancelled', 'failure')
            if f'!{x}()' not in its[last][1]
        ]
    gate = flow[flow.index('\n  gate:') :]
    # it always runs, and looks itself at how each of the jobs in its needs ended
    if "join(needs.*.result, ' ')" not in gate or '*failure*|*cancelled*) exit 1' not in gate:
        wrong.append('gate does not look at how they ended')
    return sorted(wrong)


def packed(tries: list[dict[str, Any]]) -> bytes:
    """Return the failed tries of a job as GitHub hands them over."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w') as z:
        for x in tries:
            z.writestr(f'{x["folder"]}/failure.json', json.dumps(x['entry']))
            z.writestr(f'{x["folder"]}/app.log', 'what it said')
    return out.getvalue()


class GitHub(Case):
    """A made-up GitHub: the runs it has, and what each says."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.started: list[list[str]] = []
        self.never = False
        self.went = 'success'
        self.log = ''
        self.lines: list[dict[str, Any]] = []
        self.app = ''
        self.reached = False
        self.failed: list[dict[str, Any]] = []
        self.earlier: list[dict[str, Any]] = []  # the same, from the run's first attempt
        self.more = 0  # so many other files that the run left, before those
        self.lost = ''  # an artifact that can't be downloaded
        self.waits: list[float] = []
        self.looks = 0
        self.programs = Programs(self.gh)
        self.instead(github.subprocess, run=self.programs.run)
        self.instead(github.time, sleep=self.waits.append)
        self.enterContext(mock.patch.dict(os.environ))
        os.environ.pop('ASK', None)

    def gh(self, words: list[str]) -> str | bytes | int:
        """Answer as GitHub's program does."""
        if self.lost and self.lost in words[-1]:
            return 1
        if words[1:2] == ['api'] and words[-1].endswith('/zip'):
            return packed(self.earlier if '/artifacts/21/' in words[-1] else self.failed)
        if words[0] != 'gh':
            return 0
        if words[1:3] == ['workflow', 'run']:
            self.started.append(words)
        if words[1:3] == ['run', 'download']:
            self.download(words[words.index('-n') + 1], Path(words[-1]))
        if words[1] != 'api':
            return ''
        return self.api(words[-1])

    def download(self, name: str, to: Path) -> None:
        """Give what a run left."""
        to.mkdir(parents=True)
        if name == github.PASSED:
            if self.app:
                (to / self.app).write_text('the app')
        elif name == github.REACHED:
            if self.reached:
                (to / 'what.the.tests.reach.tar.gz').write_text('numbers')
        else:
            (to / 'results').write_text('\n'.join(map(json.dumps, self.lines)))

    def api(self, path: str) -> str | int:
        """Answer one question."""
        if '/logs' in path:
            return self.log
        if 'head_sha' in path:
            runs = [{'id': 1, 'path': '.github/workflows/other.yml@main'}]
            if not self.never:
                link = {'html_url': 'https://github.com/x/runs/8'}
                runs.append({'id': 8, 'path': f'.github/workflows/{github.CHECK}@x', **link})
            if self.started and not self.never:
                runs.append(
                    {
                        'id': 7,
                        'path': '.github/workflows/tests.yml@main',
                        'html_url': 'https://github.com/x/runs/7',
                    }
                )
            return json.dumps({'workflow_runs': runs})
        if path.endswith('/jobs?per_page=100'):
            jobs = [
                job(1, 'the windows', self.went),
                job(2, 'not needed', 'skipped'),
                job(3, 'the app', '', 'queued'),
            ]
            return json.dumps({'jobs': jobs})
        if '/artifacts' in path:
            names = ['picture'] * self.more
            names += ['test-results.windows', github.PASSED, github.REACHED, 'failed-tests.x']
            its = [{'name': n, 'id': 90 + i} for i, n in enumerate(names)]
            # one of the first attempt has the same name, and can come first or last
            its += [{'name': 'failed-tests.x', 'id': 21}] if self.earlier else []
            page = int((re.findall(r'[?&]page=(\d+)', path) or ['1'])[0])
            return json.dumps({'artifacts': its[100 * (page - 1) : 100 * page]})
        if path.endswith('/actions/runs/7'):
            self.looks += 1
            status = 'completed' if self.looks > 1 else 'in_progress'
            return json.dumps({'id': 7, 'status': status, 'conclusion': self.went})
        return 1


class Running(GitHub):
    """Starting a run, and waiting for it."""

    def test_it_tells_each_part_once(self) -> None:
        """It tells each part once."""
        self.assertEqual(github.start(BRANCH, 'abc', 'what changed', {}), (7, True))
        said = self.printed.getvalue()
        self.assertIn('https://github.com/x/runs/7', said)
        self.assertEqual(said.count('success   the windows (3 min)'), 1)
        self.assertNotIn('not needed', said)

    def test_it_says_what_went_wrong(self) -> None:
        """It says what went wrong."""
        self.went = 'failure'
        self.log = '2026-12-28T10:00:00.1Z \x1b[31mFAIL front: x\x1b[0m\n2026-12-28T10:00:00Z ok'
        self.assertEqual(github.start(BRANCH, 'abc', 'what changed', {}), (7, False))
        self.assertIn('    FAIL front: x\n', self.printed.getvalue())

    def test_github_starts_nothing(self) -> None:
        """Github starts nothing."""
        self.never = True
        self.stops('GitHub did not start the tests', github.start, BRANCH, 'abc', 'x', {})
        self.assertEqual(len(self.waits), 30)

    def test_github_is_gone_for_a_moment(self) -> None:
        """Github is gone for a moment."""
        said = iter([1, '{"a": 1}'])
        self.programs.does = lambda _: next(said)
        self.assertEqual(github.api('x'), {'a': 1})
        self.programs.does = lambda _: 1
        self.stops('gh api', github.api, 'x')

    def test_whether_a_commit_has_passed(self) -> None:
        """Whether a commit has passed."""
        self.assertFalse(github.passed('abc'), 'GitHub does not have it')
        its = {'statuses': [{'context': github.MARK, 'state': 'success'}]}
        self.programs.does = lambda _: json.dumps(its)
        self.assertTrue(github.passed('abc'))
        self.assertFalse(
            github.passed('abc', github.may_be_released.READY), 'no release can have it'
        )


class Checking(GitHub):
    """The quick checks, and a push, from the commits here."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.pushed: list[tuple[str, ...]] = []
        self.open: list[str] = []
        self.behind = False
        self.on = BRANCH
        self.put(github.TIMES, '{}')
        self.instead(github, PANE=self.folder, DEV=True, git=self.git, changes=lambda: self.open)
        self.instead(github.find_private, stop=lambda: None)
        self.wrote: list[list[str]] = []
        self.instead(github.changelog, main=self.wrote.append, wrong=lambda: self.stale)
        self.stale = ''
        self.instead(github, newer=lambda: ('', []))
        self.quick = 0
        self.instead(github, quick=self.passes_here)
        self.instead(github.tested, code=NOW.__getitem__)

    def git(self, *a: str) -> str:
        """Answer as Git does."""
        if a[0] == 'push':
            self.pushed.append(a)
        if a[0] == 'branch':
            return self.on
        return 'behind' if self.behind and a[0] == 'merge-base' else 'abc'

    def passes_here(self) -> None:
        """Take the place of the quick checks: they come before anything is sent."""
        self.assertEqual((self.pushed, self.started), ([], []))
        self.quick += 1

    def asked(self) -> dict[str, Any]:
        """Return what GitHub was asked to test."""
        return json.loads(self.started[-1][-1].removeprefix('ask='))

    def title(self) -> str:
        """Return what the run was called."""
        return next(x for x in self.started[-1] if x.startswith('what=')).removeprefix('what=')

    def test_it_pushes_and_gives_the_link(self) -> None:
        """The quick checks, then the push of this very commit, and the run that it started."""
        github.main(['check', BRANCH])
        self.assertEqual([x[-1] for x in self.pushed], [f'abc:refs/heads/{BRANCH}'])
        self.assertNotIn('--force', self.pushed[0])
        said = self.printed.getvalue()
        self.assertIn(f'abc, of {self.folder}, is on {BRANCH}.', said, 'which copy it was')
        self.assertTrue(said.endswith('GitHub checks it: https://github.com/x/runs/8\n'), said)
        self.assertIn('Once its check has passed: git push origin HEAD:main\n', said)
        self.assertEqual((self.started, self.quick), ([], 1), 'nothing is asked for')
        self.assertEqual(self.wrote, [[]], 'the changelog is written first')

    def test_the_branch_that_is_checked_out(self) -> None:
        """Without a name it's the one here, and never main."""
        github.main(['check'])
        self.assertEqual(self.pushed[0][-1], f'abc:refs/heads/{BRANCH}')
        self.on = 'main'
        self.stops('A branch is named', github.main, ['check'])
        self.assertEqual(len(self.pushed), 1)

    def test_a_fault_found_here_sends_nothing(self) -> None:
        """Not when the quick checks find something, nor when your own courses don't open."""
        self.programs.does = lambda a: int('--test' in a)
        self.stops('does not get along', github.check)

        def stops() -> None:
            raise SystemExit('Nothing was sent')

        self.instead(github, quick=stops)
        self.stops('Nothing was sent', github.check)
        self.assertEqual(self.pushed, [])

    def test_github_starts_no_check(self) -> None:
        """It says so, and doesn't wait without end."""
        self.never = True
        self.stops('GitHub started no check', github.check)
        self.assertEqual(len(self.waits), 30)

    def test_what_stops_it(self) -> None:
        """What stops it."""
        self.stops('A branch is named', github.check, 'main')
        self.behind = True
        self.stops("commits that aren't here", github.check)
        self.open = ['a.py']
        self.stops('Commit it first', github.check)
        self.instead(github, DEV=False)
        self.stops('Only from a copy', github.check)
        self.assertEqual(self.pushed, [])

    def test_how_long_each_test_took(self) -> None:
        """It's learned from a run, and nothing is written when it's known already."""
        self.lines = [{'took': {'a': 12}}, {'how': {}}]
        github.learn(7)
        at = self.folder / github.TIMES
        self.assertEqual(json.loads(at.read_text()), {'a': 12})
        self.assertIn('How long each test took', self.printed.getvalue())
        at.write_text('{"a":12}')
        github.learn(7)
        self.assertEqual(at.read_text(), '{"a":12}')

    def test_what_a_tool_wrote_is_committed(self) -> None:
        """What a tool wrote is committed."""
        did: list[tuple[str, ...]] = []
        self.instead(github, git=lambda *a: did.append(a))
        github.keep('build: x')
        self.assertEqual(did, [])
        self.open = [github.TIMES]
        github.keep('build: x')
        self.assertEqual([a[0] for a in did], ['add', 'commit'])
        github.keep('build: x\n\nwhy', ['Security: y'])
        self.assertIn('build: x\n\nwhy\n\nSecurity: y\nCo-', did[-1][-1], 'one last paragraph')

    def test_one_test_again_and_again(self) -> None:
        """One test again and again."""
        self.assertFalse(github.repeat(BRANCH, 'front', '2'))
        self.assertEqual(self.quick, 0, 'a fault that shows now and then is looked for at once')
        its = self.asked()['tablet']
        self.assertEqual((len(its), its[0]['names']), (github.TABLETS, 'front --times 2'))
        self.assertRegex(self.title(), rf'^repeat front: {BRANCH} @\w+, \d+ times, for what fails')
        self.assertIn('It never failed', self.printed.getvalue())
        self.went, self.looks = 'failure', 0
        self.started.clear()
        self.assertTrue(github.repeat(BRANCH, 'front'))
        self.assertIn(
            'What it left: python tools/release/github.py tries 7', self.printed.getvalue()
        )
        self.looks = 0
        self.started.clear()
        github.repeat(BRANCH, 'inside_film', '3')
        self.assertEqual(self.asked()['tablet'], [], "that app doesn't have it")
        self.assertEqual(
            self.asked()['inside'][0]['names'], 'integration android inside_film --times 3'
        )
        self.stops('No such test', github.repeat, BRANCH, 'zz')
        self.stops('A branch is named', github.repeat, 'main', 'front')


class Behind(Commits):
    """What has to be in a branch before its check, in a real repo."""

    def test_all_of_main_or_for_an_urgent_correction_all_of_release(self) -> None:
        """An urgent correction has nothing of main that release lacks."""
        self.instead(github, git=self.git)
        released = self.commit('feat: what is out')
        self.commit('feat: kites')
        newest = self.commit('feat: tides')
        self.git('update-ref', 'refs/remotes/origin/main', newest)
        self.git('update-ref', 'refs/remotes/origin/release', released)
        self.assertFalse(github.behind(), 'it has all of main')
        self.git('switch', '-q', '--detach', 'HEAD~1')
        self.commit('fix: begun at an older main')
        self.assertTrue(github.behind())
        self.git('switch', '-q', '--detach', released)
        self.commit('fix: urgent')
        self.assertFalse(github.behind(), 'it goes on from release')
        self.git('update-ref', 'refs/remotes/origin/release', newest)
        self.assertTrue(github.behind(), 'a newer one is out')


class Quick(Case):
    """The quick checks that run here, before anything is sent."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.tree, self.open = 'one', list[str]()
        self.bad, self.stale = '', ''
        self.ran: list[str] = []
        self.instead(github, CHECKED=self.folder / 'there/quick.json', changes=lambda: self.open)
        self.instead(github, git=lambda *_: self.tree, script=self.script)
        self.instead(github.changelog, wrong=lambda: self.stale)

    def script(self, a: tuple[str, ...]) -> tuple[int, str]:
        """Say how one of them went."""
        self.ran.append(' '.join(a))
        bad = bool(self.bad) and self.bad in a[0]
        return int(bad), 'ok    ruff: fine\nERROR ty: planted' if bad else 'ok    all'

    def test_each_runs_once_on_the_same_code(self) -> None:
        """Both run, and not again until something in the code is another."""
        its = [
            'tools/code.standards/standards.py check',
            'tools/release/github.py own',
        ]
        github.main(['quick'])
        self.assertEqual(sorted(self.ran), its)
        self.assertIn('ok    the code checks\n', self.printed.getvalue())
        github.main(['quick'])
        self.assertEqual(len(self.ran), 2)
        self.assertIn('passed on this very code before', self.printed.getvalue())
        self.tree = 'two'
        github.quick()
        self.assertEqual(sorted(self.ran), sorted(its * 2))
        self.assertEqual(list(json.loads(github.CHECKED.read_text())), ['one', 'two'])

    def test_a_planted_fault(self) -> None:
        """It says what was found and in which, and that code hasn't passed."""
        for self.bad in ('standards.py', 'github.py'):
            self.stops('Nothing was sent, since there are faults in', github.quick)
        self.assertEqual(len(self.ran), 4, 'both are always looked at to the end')
        said = self.printed.getvalue()
        self.assertIn('    ERROR ty: planted\n', said)
        self.assertNotIn('ruff', said)
        self.assertFalse(github.CHECKED.exists())

    def test_the_changelog_goes_by_the_history(self) -> None:
        """The same files with other commits before them can lack something in it."""
        github.quick()
        self.stale = "changelog.md isn't what the commits say"
        self.stops(self.stale, github.quick)

    def test_code_that_changed_meanwhile(self) -> None:
        """Another commit, or a file that's open: what passed isn't what the commit has."""
        names = iter(['one', 'another'])
        self.instead(github, git=lambda *_: next(names))
        self.stops("there's another commit here", github.quick)
        self.instead(github, git=lambda *_: 'one')
        self.open = [github.TIMES]
        github.quick()
        self.assertFalse(github.CHECKED.exists())

    def test_only_the_newest_are_kept(self) -> None:
        """The list never grows without end."""
        self.instead(github, KEPT=2)
        for self.tree in ('one', 'two', 'three'):
            github.quick()
        self.assertEqual(list(json.loads(github.CHECKED.read_text())), ['two', 'three'])

    def test_a_script_is_started_from_the_repo(self) -> None:
        """What it said comes back whole, with how it ended."""
        programs = Programs(lambda _: 3)
        self.instead(github.subprocess, run=programs.run)
        self.enterContext(mock.patch.object(github, 'script', SCRIPT))
        self.assertEqual(github.script(('a/b.py', 'own')), (3, 'it failedit failed'))
        self.assertEqual(programs.ran[0][-2:], [str(PANE / 'a/b.py'), 'own'])


class Final(Checking):
    """A final pass, before a release."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.passes: tuple[int, str, str] = 0, '', 'Not every test has passed'
        self.after: tuple[int, str, str] = 7, '2026.12.06.0917', ''
        self.ahead = True
        self.instead(
            github.may_be_released,
            passed=lambda _: self.after if self.started else self.passes,
        )
        self.instead(github, forward=lambda *_: self.ahead)
        self.instead(github.installed, last=lambda: 'v1')

    def final(self) -> int:
        """Run it."""
        return github.final(BRANCH, 'the computer syncs')

    def test_every_test_on_the_commit_as_it_is(self) -> None:
        """It has GitHub run a final pass, commits nothing, and says which version it is."""
        self.assertEqual(self.final(), 0)
        self.assertEqual(self.started[-1][-1], 'kind=final')
        title = f'what=test all: {BRANCH} @abc, the computer syncs'
        self.assertIn(title, self.started[-1], 'as every run is called')
        self.assertEqual(self.wrote, [['next']], 'the changelog is only read')
        self.assertIn('in run 7: version 2026.12.06.0917', self.printed.getvalue())
        self.assertEqual(self.pushed[0][-1], f'abc:refs/heads/{BRANCH}')

    def test_it_says_that_approve_is_the_yes(self) -> None:
        """Nothing is asked before the push, and what's in it goes with the link of its run."""
        self.final()
        said = self.printed.getvalue()
        yes = 'once the human developer presses Approve on GitHub, and nothing else is asked.\n'
        self.assertIn(yes, said)
        self.assertLess(said.index(yes), said.index('git push origin abc:refs/heads/release'))

    def test_where_release_is(self) -> None:
        """Where it is on GitHub, or at the last version while it isn't there yet."""
        says = {'ls-remote': 'abc\trefs/heads/release', 'rev-parse': 'the last version'}
        self.instead(github, git=lambda *a: says[a[0]])
        self.assertEqual(github.stands(), 'abc')
        says['ls-remote'] = ''
        self.assertEqual(github.stands(), 'the last version')

    def test_one_that_passed_already(self) -> None:
        """It isn't tested twice, so the night's run counts."""
        self.passes = self.after
        self.assertEqual(self.final(), 0)
        self.assertEqual((self.started, self.pushed, self.quick), ([], [], 0))

    def test_a_fault_found_here_sends_no_final_pass(self) -> None:
        """Nothing is sent before the quick checks have passed."""

        def stops() -> None:
            raise SystemExit('Nothing was sent')

        self.instead(github, quick=stops)
        self.stops('Nothing was sent', self.final)
        self.assertEqual((self.started, self.pushed), ([], []))

    def test_one_that_fails(self) -> None:
        """It isn't marked, and says how only what failed is run again."""
        self.went = 'failure'
        self.assertEqual(self.final(), 1)
        self.assertIn('gh run rerun 7 --failed', self.printed.getvalue())
        self.went, self.looks, self.after = 'success', 0, (0, '', 'no mark')
        self.started.clear()
        self.pushed.clear()
        self.stops('no mark', self.final)

    def test_what_stops_a_final_pass(self) -> None:
        """What stops it."""
        self.stops('A branch is named', github.final, 'release', 'the computer syncs')
        self.stops("Say what's in it", github.final, BRANCH, 'syncing')
        self.stale = "changelog.md isn't what the commits say"
        self.stops("isn't what the commits say", self.final)
        self.ahead = False
        self.stops('release has commits that this lacks', self.final)
        self.open = ['a.py']
        self.stops('Commit it first', self.final)
        self.assertEqual((self.started, self.pushed), ([], []))


class Approving(Case):
    """What a release does about Approve."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.ended: list[str] = []
        self.runs = [
            {'id': 30, 'status': 'queued'},  # one asked for after this one
            {'id': 20, 'status': 'in_progress'},
            {'id': 10, 'status': 'waiting'},
            {'id': 5, 'status': 'completed'},
        ]
        for its in self.runs:
            its['path'] = f'.github/workflows/{github.RELEASES[0]}'
        # something else that a push to release would start, and that waits as well
        self.runs.append({'id': 9, 'status': 'waiting', 'path': '.github/workflows/a.yml'})
        self.last = 'waiting'  # how the job that releases is, in the run from before
        self.ends = True
        self.approvals: list[dict[str, Any]] = []
        self.instead(github, api=self.api, gh=self.gh)
        os.environ['GITHUB_RUN_ID'] = '20'

    def api(self, path: str) -> Any:  # noqa: ANN401 - as GitHub has it
        """Answer as GitHub does."""
        if path.endswith('/approvals'):
            self.assertEqual(path, 'actions/runs/20/approvals')
            return self.approvals
        if path == 'actions/runs?branch=release&event=push&per_page=100':
            return {'workflow_runs': self.runs}
        self.assertEqual(path, 'actions/runs/10/jobs?per_page=100', 'no other is looked at')
        jobs = [job(1, 'see whether it may', 'success')]
        if self.last:
            jobs.append(job(2, f'{github.WAITS}: release version 1', '', self.last))
        return {'jobs': jobs}

    def gh(self, *a: str, check: bool = True) -> str:
        """End a run, unless GitHub won't."""
        self.assertFalse(check)
        self.assertEqual(a[:4], ('api', '-i', '-X', 'POST'))
        self.ended.append(a[4])
        return 'HTTP/2.0 202 Accepted' if self.ends else ''

    def test_an_older_one_that_waits_is_ended(self) -> None:
        """Also one that hasn't come that far yet. Never this one, or one asked for later."""
        for self.last in ('waiting', 'queued', ''):
            self.ended.clear()
            github.main(['older'])
            self.assertEqual(self.ended, [f'repos/{github.REPO}/actions/runs/10/cancel'])
        self.assertIn('Ended, since a newer release is asked for', self.printed.getvalue())

    def test_one_by_the_older_name_is_ended_too(self) -> None:
        """A release can wait for 30 days, so also while its workflow gets another name."""
        its = next(x for x in self.runs if x['id'] == 10)
        its['path'] = f'.github/workflows/{github.RELEASES[1]}@release'
        github.main(['older'])
        self.assertEqual(self.ended, [f'repos/{github.REPO}/actions/runs/10/cancel'])

    def test_one_that_goes_out_already_is_left_alone(self) -> None:
        """Once it was approved and began, it always ends by itself."""
        for self.last in ('in_progress', 'completed'):
            github.main(['older'])
        self.assertEqual(self.ended, [])

    def test_one_that_cannot_be_ended_holds_nothing_up(self) -> None:
        """It could release nothing anymore, and that's said."""
        self.ends = False
        github.main(['older'])
        self.assertIn("couldn't be ended", self.printed.getvalue())

    def test_only_what_somebody_approved_goes_on(self) -> None:
        """An environment that lost its reviewer lets the job through at once: it stops here."""
        its = {
            'state': 'approved',
            'user': {'login': 'somebody'},
            'environments': [{'name': 'packages'}],
        }
        bad: tuple[list[dict[str, Any]], ...] = (
            [],
            [{**its, 'state': 'rejected'}],
            [{**its, 'environments': [{'name': 'practice-release'}]}],
        )
        for self.approvals in bad:
            self.stops('Nobody pressed Approve', github.main, ['approved', 'packages'])
        self.approvals = [its]
        github.main(['approved', 'packages'])
        self.assertIn('Approved by somebody.', self.printed.getvalue())

    def test_the_job_is_known_by_its_name(self) -> None:
        """The workflow calls the job that waits by the words that older looks for."""
        flow = (PANE / '.github/workflows' / github.RELEASES[0]).read_text(encoding='utf-8')
        named = re.findall(r'(?m)^    name: ["\']?(.*)', flow)
        self.assertEqual([x.startswith(github.WAITS) for x in named], [False, False, True])


class Night(GitHub):
    """What the run of the night said."""

    def test_what_it_said(self) -> None:
        """How it went, and whether a release is offered."""
        its = {
            'createdAt': '2026-12-31T09:17:00Z',
            'headSha': 'abcdef0123',
            'conclusion': 'failure',
            'url': 'https://github.com/x/runs/9',
            'databaseId': 9,
            'displayTitle': 'test all: main @abcdef0123, the run of the night',
        }
        asked = {**its, 'url': 'one asked for', 'displayTitle': 'test all: main @abcdef0123'}

        def does(words: list[str]) -> str:
            if words[2] == 'download' and words[3] == '9':
                Path(words[-1]).mkdir()
                if github.REACHED in words:
                    Path(words[-1], 'what.the.tests.reach.tar.gz').write_bytes(b'')
                else:
                    its = Path(words[-1], 'offer.md')
                    its.write_text('A release is offered.', encoding='utf-8')
            return json.dumps(runs)

        there = self.put('covered/python/old').parents[1]
        took: list[list[str]] = []
        learned: list[int] = []
        self.instead(github.covered, unpack=lambda x: took.append([f.name for f in x]))
        self.enterContext(mock.patch.object(github.covered, 'where', lambda: there))
        runs, listed = [asked, its], ['', 'rub failed']
        self.instead(github, listing=lambda _: listed.pop(0) if listed else '')
        self.instead(github, learn=learned.append)
        self.programs.does = does
        github.main(['night'])
        said = self.printed.getvalue()
        self.assertIn(
            'abcdef0 failure: https://github.com/x/runs/9\nNo try of a test failed.\n', said
        )
        self.assertIn('failed.\nA release is offered.', said)
        self.assertNotIn('one asked for', said)
        self.assertEqual((took, there.exists()), ([['what.the.tests.reach.tar.gz']], False))
        self.assertEqual(learned, [9])
        self.assertIn('What the tests reach is in', said, 'in place of the numbers of older code')
        self.assertTrue(self.programs.with_('--branch', 'main', 'tests.yml'))
        its['conclusion'] = ''
        github.main(['night'])
        self.assertIn(
            'still runs: https://github.com/x/runs/9\nrub failed\n', self.printed.getvalue()
        )
        runs.insert(0, {**its, 'conclusion': 'success', 'databaseId': 10, 'url': 'the idle one'})
        github.main(['night'])
        said = self.printed.getvalue().split('success: the idle one\nNothing had changed')[1]
        self.assertIn('A release is offered.', said, 'the last one that tested something')
        self.programs.does = lambda _: '[]'
        github.main(['night'])
        self.assertIn('no run of the night yet', self.printed.getvalue())

    def test_newer_parts_in_a_commit(self) -> None:
        """Each is named with both versions, and a footer says what counts as security."""
        import offer  # noqa: PLC0415 - as github.py does

        parts = [('Electron', '1', '2'), ('esbuild', '3', '4')]
        why = {'Electron': "it can't be told, so it counts as security", 'esbuild': ''}
        self.instead(github.installed, newer=lambda *_: parts)
        self.instead(offer, corrects=lambda part, *_: why[part])
        body, footers = github.newer()
        self.assertEqual(
            body,
            f'\n\nElectron, from 1 to 2: {why["Electron"]}\nesbuild, from 3 to 4',
        )
        self.assertEqual(footers, [f'Security: Electron, from 1 to 2: {why["Electron"]}'])
        self.instead(github.installed, newer=lambda *_: [])
        self.assertEqual(github.newer(), ('', []))


class Tries(GitHub):
    """What a run kept of the tries of tests that failed."""

    def ends(self) -> list[str]:
        """Return what a final pass that went well says last, of its run."""

        def passes(*_: str) -> int:
            github.LAST[:] = [7]
            return 0

        self.instead(github, final=passes)
        self.stops('0', github.main, ['final', BRANCH, 'the computer syncs'])
        return self.printed.getvalue().splitlines()

    def test_a_second_try_is_listed_last_though_all_passed(self) -> None:
        """A final pass ends with the test, why it failed, and where its files are."""
        entry = {'test': 'rub', 'on': 'tablet', 'try': 1, 'why': 'gone', 'ran_again': 'passed'}
        self.failed = [{'folder': 'rub.try.1', 'entry': entry}]
        its = f'repos/{github.REPO}/actions/artifacts/93/zip'
        self.assertEqual(
            self.ends()[-2:],
            [
                '  rub (tablet), ran again, and passed: gone',
                f'    gh api {its} > failed-tests.x.93.zip, folder rub.try.1',
            ],
        )

    def test_a_list_that_cannot_be_had_leaves_it_as_it_was(self) -> None:
        """It still passes, and one line says so."""
        self.lost = '/artifacts/93/zip'
        last = self.ends()[-1]
        self.assertIn('could not be had', last)
        self.assertIn('github.py tries 7', last)
        self.stops('gh api', github.main, ['tries', '7'])

    def test_a_program_can_read_them(self) -> None:
        """The same, as a list, and nothing is said of a run without any."""
        entry = {'test': 'notes', 'on': 'windows', 'try': 1, 'why': 'w', 'ran_again': None}
        self.failed = [{'folder': 'notes.try.1', 'entry': entry}]
        github.main(['tries', '7', '--json'])
        self.assertEqual(
            json.loads(self.printed.getvalue()),
            [{**entry, 'folder': 'notes.try.1', 'kept': 'failed-tests.x', 'id': 93, 'run': 7}],
        )
        self.failed = []
        github.main(['tries', '7'])
        self.assertTrue(self.printed.getvalue().endswith('No try of a test failed.\n'))

    def test_a_job_that_was_started_again(self) -> None:
        """What each attempt left is seen, though both have one name and the same files in them."""
        entry = {'test': 'panel', 'on': 'tablet', 'try': 1, 'why': 'gone', 'ran_again': 'failed'}
        self.earlier = [{'folder': 'panel.try.1', 'entry': entry}]
        self.failed = [{'folder': 'panel.try.1', 'entry': {**entry, 'ran_again': 'passed'}}]
        its = {(x['id'], x['ran_again']) for x in github.tries(7)}
        self.assertEqual(its, {(21, 'failed'), (93, 'passed')})
        self.failed = []  # it passed at once then
        self.assertEqual([x['ran_again'] for x in github.tries(7)], ['failed'])

    def test_a_run_that_left_a_lot(self) -> None:
        """GitHub lists a hundred at a time. The ones after those count too."""
        entry = {'test': 'panel', 'on': 'tablet', 'try': 1, 'why': 'gone', 'ran_again': 'failed'}
        self.earlier = [{'folder': 'panel.try.1', 'entry': entry}]
        self.more = 120
        self.assertEqual([x['id'] for x in github.tries(7)], [21])


class Waiting(Case):
    """Which jobs of tests.yml wait for which others."""

    flow = (PANE / '.github/workflows/tests.yml').read_text(encoding='utf-8')

    def test_nothing_goes_out_with_a_failed_test(self) -> None:
        """The packages that are kept, and the marks for main and a release, wait for all."""
        self.assertEqual(not_waited_for(self.flow), [])
        its = jobs(self.flow)
        self.assertLessEqual({'own', 'app', 'sync', 'smoke', 'tablet', 'windows'}, set(its))
        tests = set(its) - LAST - BESIDE
        self.assertEqual(its['gate'][0], tests, 'and the marks for what prepares them')
        for after in ('offer', 'tonight'):
            self.assertIn('gate', its[after][0], after)
        self.assertEqual(its['rehearsal'], ({'plan'}, "inputs.kind == 'rehearsal'"))
        self.assertEqual(its['practice'], ({'rehearsal'}, ''), 'it follows that one, and no other')

    def test_only_every_test_gives_the_mark_for_a_release(self) -> None:
        """That mark is given only after all of them, and nothing that was passed over counts."""
        gate = self.flow[self.flow.index('\n  gate:') :]
        its = gate[gate.index('RAN:') :].split('\n', 1)[0]
        named = set(re.findall(r'needs\.([\w-]+)\.result', its))
        self.assertEqual(
            named,
            {'own', 'standards', 'app', 'sync', 'smoke', 'tablet', 'inside'}
            | {'windows', 'installer'},
        )
        # what's measured isn't one of them, and how much is reached is only a report
        self.assertNotIn('coverage', gate.split('\n    if:', 1)[0])
        self.assertNotIn('JUDGED', gate)

    def test_the_tablets_start_beside_the_smoke_test(self) -> None:
        """The virtual tablets start as soon as the app is built, as the smoke test does."""
        its = jobs(self.flow)
        self.assertEqual(its['tablet'][0], {'plan', 'app'})
        self.assertEqual(its['smoke'][0], {'plan', 'app'})

    def test_a_job_that_is_not_waited_for_is_found(self) -> None:
        """One that isn't waited for is found, and so is a last job that goes on regardless."""
        part = self.flow.index('\n  all:')
        before, after = self.flow[:part], self.flow[part:]
        said = not_waited_for(before + after.replace(' smoke,', '', 1))
        self.assertEqual(said, ['all does not wait for smoke'])
        said = not_waited_for(before + after.replace('!failure()', 'true', 1))
        self.assertEqual(said, ['all goes on after failure'])
        new = self.flow.replace('\n  gate:', '\n  new:\n    name: a new test\n\n  gate:')
        self.assertEqual(not_waited_for(new), [f'{n} does not wait for new' for n in sorted(LAST)])
        self.assertEqual(
            not_waited_for(self.flow.replace('*failure*|', '')),
            ['gate does not look at how they ended'],
        )


# what a push has tested
ITS = {'scripts', 'rules', 'windows', 'steps', 'standards', 'build', 'inside'}
UNLESS = "needs.had.outputs.passed != 'true'"  # it has passed already: the job had looks


def not_every_part(flow: str) -> list[str]:
    """Find what would let the check of a push mark a commit that didn't pass all at once."""
    its = jobs(flow)
    wrong: list[str] = []
    mark = flow[flow.index('\n  mark:') :]
    steps = re.split(r'\n {6}- name: ', mark)
    if missing := set(its) - {'mark'} - its['mark'][0]:
        wrong.append(f'the mark does not wait for {", ".join(sorted(missing))}')
    if [n for n, (needs, when) in its.items() if n != 'had' and ('had' not in needs or not when)]:
        wrong.append('a part does not look whether the commit has passed already')
    ifs = {n: when.split(' #', 1)[0] for n, (_, when) in its.items() if when}
    if ifs != {**dict.fromkeys(ITS, UNLESS), 'mark': f'${{{{ !cancelled() && {UNLESS} }}}}'}:
        wrong.append('a part is left out for another reason than a mark that is there')
    said = re.findall(r"""\[ "\$WENT" = '((?:success ?)+)' \]""", mark)
    if [x.split() for x in said] != [['success'] * (len(its) - 1)]:
        wrong.append('the mark does not ask each part how it went')
    order = ['check that every', 'count them', 'see that nothing', 'mark this commit']
    if [n for n, x in enumerate(order) if any(s.startswith(x) for s in steps)] != [0, 1, 2, 3]:
        wrong.append('a step before the mark is gone')
    if not steps[-1].startswith('mark this commit') or re.search(r'\n {8}if:', steps[-1]):
        wrong.append('the mark is not the last step, or it has a condition')
    if flow.count('statuses: write') != 1 or 'statuses: write' not in mark:
        wrong.append('another part can give a mark')
    if 'continue-on-error' in flow or re.search(r'\|\| *true\b', flow):
        wrong.append('a fault is passed over')
    if re.search(r'(?m)^ {4,}paths(-ignore)?:', flow):
        wrong.append('it goes by what changed')
    return wrong


class PassedAlready(Case):
    """The first job of the check of a push, with the real shell."""

    flow = (PANE / '.github/workflows' / github.CHECK).read_text(encoding='utf-8')

    def puts_out(self, answer: str, ends: int = 0) -> str:
        """Run the step that looks for the mark, with a made-up gh. Return what it puts out."""
        step = self.flow.split('- name: look whether', 1)[1].split('\n\n', 1)[0]
        script = step.split('        run: |\n', 1)[1].replace('\n          ', '\n').lstrip()
        made_up = f"timeout() {{ printf '%s\\n' '{answer}'; return {ends}; }}\n"
        out, summary = self.put('out.txt'), self.put('summary.txt')
        env = {
            **os.environ,
            'GITHUB_SERVER_URL': 'https://github.com',
            'GITHUB_REPOSITORY': github.REPO,
            'GITHUB_SHA': 'a' * 40,
            'GITHUB_OUTPUT': out.as_posix(),
            'GITHUB_STEP_SUMMARY': summary.as_posix(),
        }
        subprocess.run(['bash', '-e', '-c', made_up + script], env=env, check=True)
        self.assertEqual(bool(out.read_text()), bool(summary.read_text()), 'it says why')
        return out.read_text()

    @unittest.skipIf(os.name == 'nt', "it is for the shell of GitHub's Linux")
    def test_a_commit_that_has_passed_already(self) -> None:
        """A new branch is a push too. Only the mark ends it, and no answer never does."""
        run = f'https://github.com/{github.REPO}/actions/runs/7'
        self.assertEqual(self.puts_out(run), 'passed=true\n')
        for answer, ends in (
            ('', 0),
            (run, 1),  # it broke off
            ('', 124),
            ('{"message": "Not Found", "status": "404"}', 1),
            ('{"message": "Server Error"}', 0),
            ('https://example.com/actions/runs/7', 0),
        ):
            self.assertEqual(self.puts_out(answer, ends), '', (answer, ends))

    def test_whose_mark_it_looks_for(self) -> None:
        """The newest of that name, when it's good and GitHub's own computers gave it."""
        step = self.flow.split('- name: look whether', 1)[1].split('\n\n', 1)[0]
        bot = github.may_be_released.BOT
        for x in (
            f'[.[] | select(.context == "{github.MARK}")][0]',
            f'select(.state == "success" and .creator.login == "{bot}") | .target_url',
            '/commits/$GITHUB_SHA/statuses?per_page=100',
        ):
            self.assertIn(x, step)
        had = self.flow[self.flow.index('\n  had:') : self.flow.index('\n  scripts:')]
        self.assertEqual(re.findall(r'(?m)^ {6}(\S+: \w+) #', had), ['statuses: read'])


class EachPush(GitHub):
    """The check of each push (github.CHECK)."""

    flow = (PANE / '.github/workflows' / github.CHECK).read_text(encoding='utf-8')

    def test_the_mark_waits_for_every_part(self) -> None:
        """All of it has to pass, and no tablet starts after a unit test that failed."""
        self.assertEqual(not_every_part(self.flow), [])
        its = jobs(self.flow)
        self.assertEqual(set(its), {*ITS, 'had', 'mark'})
        self.assertLessEqual({'scripts', 'rules', 'build'}, its['inside'][0])
        self.assertEqual(self.flow.count(f"-f context='{github.MARK}'"), 1)
        self.assertNotEqual(github.MARK, github.may_be_released.READY, 'they mean something else')

    def test_each_planted_hole_is_found(self) -> None:
        """A check that lets something through looks just like a good one."""
        for was, now in (
            ('needs: [had, scripts, rules, windows,', 'needs: [had, scripts, windows,'),
            (f'    if: {UNLESS}\n', ''),
            (f'    if: {UNLESS}\n', "    if: github.actor != 'reed'\n"),
            (f'!cancelled() && {UNLESS}', '!cancelled()'),
            ('statuses: read', 'statuses: write'),
            ("= 'success success ", "= 'success "),
            ('\n  mark:', '\n  new:\n    runs-on: ubuntu-latest\n\n  mark:'),
            ('- name: count them', '- name: look at them'),
            (
                'mark this commit, so main can have it\n',
                'mark this commit\n        if: always()\n',
            ),
            ('contents: read # to get the code\nenv', 'statuses: write\nenv'),
            ('run: python3 tests/run.py unit pane\n', 'run: python3 tests/run.py unit || true\n'),
            ('[main, release]', "[main, release]\n    paths-ignore: ['**.md']"),
        ):
            with self.subTest(now):
                self.assertIn(was, self.flow)
                self.assertNotEqual(not_every_part(self.flow.replace(was, now, 1)), [])

    def test_what_starts_it(self) -> None:
        """Every push but one to main or release, and a newer one ends it."""
        top = self.flow.split('\njobs:\n', 1)[0]
        self.assertRegex(top, r'\non:\n  push:.*\n    branches-ignore: \[main, release\]')
        self.assertNotIn('workflow_dispatch', top)
        self.assertIn('  group: check-${{ github.ref }}\n  cancel-in-progress: true', top)

    def test_it_tests_the_commit_as_it_is(self) -> None:
        """No job takes a newer version of anything, and none checks out something else."""
        n = self.flow.count('uses: ./.github/actions/latest\n')
        self.assertEqual(self.flow.count("          alone: 'true'\n"), n)
        self.assertNotRegex(self.flow, r'\n +ref: ')

    def test_what_only_windows_can_run_is_run_there(self) -> None:
        """A tools' test that Linux leaves out passes nowhere, unless this job has its file."""
        only = re.compile(r"(?m)^ *@unittest\.skipUnless\([\w.]+ == '(?:win32|nt)'")
        files = (PANE / 'tests/unit/tools').glob('test_*.py')
        its = {f.stem[5:] for f in files if only.search(f.read_text(encoding='utf-8'))}
        job = self.flow[self.flow.index('\n  windows:') : self.flow.index('\n  steps:')]
        named = re.findall(r'(?m)tests/run\.py unit tools (.+)$', job)
        self.assertEqual([set(x.split()) for x in named], [its])

    def test_as_many_tablets_as_there_are_shares(self) -> None:
        """The workflow's list of tablets is the one the tests are divided over."""
        listed = ', '.join(str(n) for n in range(1, github.SHARES + 1))
        self.assertIn(f'        n: [{listed}]', self.flow)
        self.assertIn(f'github.py share "$N/{github.SHARES}"', self.flow)
        self.assertIn(f'}}}} of {github.SHARES}: ', self.flow)

    def test_a_share(self) -> None:
        """With less to do than there are tablets, the last ones have nothing."""
        self.instead(github.tested, code=NOW.__getitem__)
        github.main(['share', f'1/{github.SHARES}'])
        self.assertEqual(self.printed.getvalue(), 'integration android inside_film\n')
        self.assertEqual(github.share(f'2/{github.SHARES}'), '')
        for bad in ('0/9', '10/9', '1/8'):
            self.stops('is none of them', github.share, bad)

    def test_a_run_that_was_started_again(self) -> None:
        """A computer that went away may have another try. A test that failed may not."""
        steps = [('get the code', 'failure'), ('run a test', 'success')]
        asked: list[str] = []

        def api(path: str) -> dict[str, Any]:
            asked.append(path)
            each = [{'name': n, 'conclusion': c} for n, c in steps]
            return {'jobs': [{'name': 'a part', 'steps': each}, {'name': 'none'}]}

        self.instead(github, api=api)
        env = {'GITHUB_RUN_ID': '7', 'GITHUB_RUN_ATTEMPT': '1'}
        self.enterContext(mock.patch.dict(os.environ, env))
        github.main(['at_once'])
        self.assertEqual(asked, [])
        os.environ['GITHUB_RUN_ATTEMPT'] = '3'
        github.main(['at_once'])
        self.assertEqual([x.split('/')[4] for x in asked], ['1', '2'])
        steps[1] = ('run a test', 'failure')
        self.stops('a part: run a test, in attempt 1', github.at_once)

    def test_each_step_that_tests_says_so(self) -> None:
        """What starts a test has a name that at_once knows."""
        tests = r'tests/run\.py|standards\.py (check|test)|github\.py own|find_private|every_test'
        for flow, least in ((self.flow, 8), (Waiting.flow, 12)):  # a push, and every test
            its = [x for x in re.split(r'\n {6}- name: ', flow)[1:] if re.search(tests, x)]
            self.assertGreaterEqual(len(its), least)
            for step in its:
                self.assertTrue(step.startswith(github.TESTING), step.split('\n', 1)[0])


class OnGitHub(Case):
    """What a run there does first."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.instead(github.tested, code=NOW.__getitem__)
        self.enterContext(mock.patch.dict(os.environ, GITHUB_OUTPUT=str(self.folder / 'out')))

    def planned(self, **variables: str) -> dict[str, str]:
        """Plan, with these variables, and return what it gives the other parts."""
        (self.folder / 'out').unlink(missing_ok=True)
        with mock.patch.dict(os.environ, variables):
            github.main(['plan'])
        lines = (self.folder / 'out').read_text().splitlines()
        return {k: v for k, _, v in (x.partition('=') for x in lines)}

    def test_what_is_asked_for(self) -> None:
        """Only that runs."""
        asks = {'windows': ['a'], 'tablet': [], 'inside': [], 'app': True, 'final': True}
        its = self.planned(ASK=json.dumps(asks))
        self.assertEqual((its['windows'], its['app'], its['final']), ('a', 'true', 'true'))

    def test_what_is_measured(self) -> None:
        """All of it at night, and once. Never before a release, nor for what main asks for."""
        its = self.planned(KIND='night')
        self.assertEqual((its['report'], its['measure']), ('true', 'true'))
        names = ' '.join(x['names'] for x in json.loads(its['measured'])).split()
        self.assertLessEqual({'front', 'rub', 'inside_film', 'integration'}, set(names))
        asks = {'windows': [], 'tablet': [], 'inside': [], 'app': False, 'final': True}
        its = self.planned(KIND='night', NEWER='true', MEASURED='true')
        self.assertEqual((its['report'], its['measure'], its['measured']), ('true', 'false', '[]'))
        for how in (
            {'KIND': 'final'},
            {'KIND': 'final', 'MEASURED': 'true'},
            {'KIND': 'asked', 'ASK': json.dumps(asks)},
            {'KIND': 'asked', 'ASK': ''},
            {'KIND': 'night', 'SAME': 'true'},
            {'KIND': 'rehearsal'},
        ):
            its = self.planned(**how)
            none = ('false', 'false', '[]')
            self.assertEqual((its['report'], its['measure'], its['measured']), none, how)
        its = jobs(Waiting.flow)
        self.assertIn("needs.plan.outputs.report == 'true'", its['coverage'][1])
        for name in ('measure-linux', 'measure-windows', 'measure-tablet'):
            self.assertIn("needs.plan.outputs.measure == 'true'", its[name][1], name)

    def test_the_report_of_what_is_reached_fails_nothing(self) -> None:
        """No mark waits for it, it can't fail the run, and it says so when it can't be made."""
        flow = Waiting.flow
        part = flow[flow.index('\n  coverage:') : flow.index('\n  all:')]
        self.assertIn('\n    continue-on-error: true\n', part)
        self.assertIn('standards.py coverage | tee -a "$GITHUB_STEP_SUMMARY"', part)
        self.assertIn('No report could be made', part)
        self.assertEqual([name for name, its in jobs(flow).items() if 'coverage' in its[0]], [])

    def test_the_name_of_what_is_measured(self) -> None:
        """It changes with the code and what tests it, and not with words or a workflow."""
        for name in ('a.py', 'readme.md', '.github/a.yml'):
            self.put(name, 'x')
        self.instead(
            github, PANE=self.folder, files=lambda: ['.github/a.yml', 'a.py', 'readme.md']
        )
        first = github.measured_code()
        self.put('readme.md', 'y')
        self.put('.github/a.yml', 'y')
        self.assertEqual(github.measured_code(), first)
        self.put('a.py', 'y')
        self.assertNotEqual(github.measured_code(), first)

    def test_every_test(self) -> None:
        """A final pass and the night have every test, and mark the commit as ready."""
        for kind in ('final', 'night'):
            its = self.planned(KIND=kind, NEWER='false', SAME='', ASK='')
            named = 'functional windows hotkeys a b'  # that one's key is a real one
            self.assertEqual((its['windows'], its['app'], its['idle']), (named, 'true', 'false'))
            self.assertIn('front', its['tablet'])
            self.assertIn('inside_film', its['inside'])
            self.assertEqual((its['every'], its['ready'], its['final']), ('true',) * 3)

    def in_a_final_pass(self, flow: str) -> dict[str, set[str]]:
        """Return each folder's tests that a final pass starts without measuring anything.

        By what the jobs start: run.py with their words, and what the plan puts in their places.
        """
        its = self.planned(KIND='final', NEWER='false', SAME='', ASK='', MEASURED='true')
        named = {'windows': [its['windows']]} | {
            job: [x['names'] for x in json.loads(its[job])] for job in ('tablet', 'inside')
        }
        ran: dict[str, set[str]] = {}
        self.instead(run, waits=lambda *_: '')
        for part in re.split(r'(?m)^  (?=[\w-]+:)', flow.split('\njobs:\n', 1)[1]):
            job = part.split(':', 1)[0]
            if 'covered.py run' in part:
                continue  # it measures, which a final pass doesn't
            for said in re.findall(r'python3? tests/run\.py ([^\n#|]+)', part):
                for names in named.get(job, ['']):
                    words, options = run.split(self.plain(said.replace('"${names[@]}"', names)))
                    asked = run.folders(run.read(words), options)
                    if any(f.endswith('/windows') and f != 'smoke/windows' for f, _ in asked):
                        asked += [(f, []) for f in self.without_a_window()]
                    for folder, some in asked:
                        its_own = set(some) & github.kinds.names(folder)  # and no number or word
                        ran.setdefault(folder, set()).update(its_own or github.kinds.names(folder))
            scripts = re.findall(r'python3? (\S+\.py) test\b', part)
            if 'github.py own' in part:
                scripts += [a[0] for a in github.own_tests() if a[1:] == ('test',)]
                files = (PANE / 'tests/unit/tools').glob('test_*.py')  # python.py takes them all
                scripts += [f.stem.removeprefix('test_') for f in files]
            ran.setdefault('unit/tools', set()).update(scripts)
        return ran

    def without_a_window(self) -> list[str]:
        """Return the folders whose tests windows.ts always runs before the ones in a window."""
        text = (PANE / 'tests/helpers/windows.ts').read_text(encoding='utf-8')
        self.assertIn("windows.length && !has('--just') ? Object.keys(WITHOUT)", text)
        its = re.search(r"\[('unit/pane'[^\]]*)\]\.flatMap", text)
        return [str(x) for x in re.findall(r"'([^']+)'", its[1])] if its else []

    @staticmethod
    def plain(said: str) -> list[str]:
        """Return the words of a command, without what the workflow puts in one."""
        return [x for x in said.split() if '$' not in x]

    def left_out(self, flow: str) -> dict[str, list[str]]:
        """Return the tests of each folder that a final pass doesn't start."""
        ran = self.in_a_final_pass(flow)
        real = {f: set(its) - ran.get(f, set()) for f, its in github.kinds.there().items()}
        return {f: sorted(its) for f, its in real.items() if its}

    def test_a_final_pass_leaves_no_test_out(self) -> None:
        """Every test there is runs in it, whatever kind is added, and not only measured."""
        self.instead(github.tested, code=functools.cache(CODE))
        self.instead(github.kinds, names=functools.cache(github.kinds.names))
        flow = Waiting.flow
        self.assertEqual(self.left_out(flow), {})
        without = flow.replace('tests/run.py unit android', 'tests/run.py unit pane')
        self.assertEqual(set(self.left_out(without)), {'unit/android'})
        without = flow.replace('python3 tools/code.standards/standards.py test\n', 'true\n', 1)
        self.assertEqual(
            self.left_out(without), {'unit/tools': ['tools/code.standards/standards.py']}
        )
        without = flow.replace('\n  inside: #', '\n  another: #')
        self.assertEqual(set(self.left_out(without)), {'integration/android'})
        there = github.kinds.there()
        self.instead(github.kinds, there=lambda: {**there, 'load/android': {'heavy': 'tablet'}})
        self.assertEqual(self.left_out(flow), {'load/android': ['heavy']})

    def test_what_is_not_that_commit_is_not_marked(self) -> None:
        """With newer parts than it has, every test runs at night, and marks nothing."""
        its = self.planned(KIND='night', NEWER='true')
        self.assertEqual((its['every'], its['ready'], its['final']), ('true', 'false', 'false'))
        self.assertEqual(its['windows'], 'functional windows hotkeys a b')

    def test_a_night_with_nothing_new(self) -> None:
        """Nothing is tested when a night had just that already, nor in a rehearsal."""
        idle = ({'KIND': 'night', 'SAME': 'true'}, {'KIND': 'rehearsal'})
        for how in idle:
            its = self.planned(**how)
            self.assertEqual((its['windows'], its['tablet'], its['app']), ('', '[]', 'false'))
            self.assertEqual(its['inside'], '[]')
            self.assertEqual((its['idle'], its['measure']), ('true', 'false'))
            self.assertEqual((its['every'], its['ready'], its['final']), ('false',) * 3)

    def test_nothing_that_is_asked_marks_nothing(self) -> None:
        """Somebody who starts it by hand gets every test, and no mark."""
        its = self.planned(KIND='', ASK='')
        self.assertEqual((its['windows'], its['app'], its['idle']), ('a b', 'true', 'false'))
        self.assertEqual((its['every'], its['ready'], its['final']), ('false',) * 3)

    def test_its_own_tests(self) -> None:
        """Its own tests."""
        self.stale = ''
        self.instead(github.changelog, wrong=lambda: self.stale)
        self.instead(github.subprocess, run=Programs(lambda a: int('find_private.py' in a[3])).run)
        self.stops('1', github.own)
        self.assertIn(
            'ERROR tools/release/find_private.py\n    it failed', self.printed.getvalue()
        )
        self.instead(github.subprocess, run=Programs(lambda _: 0).run)
        self.stops('0', github.own)
        self.stale = "changelog.md isn't what the commits say"
        self.stops('1', github.own)
        self.assertIn(f'ERROR {self.stale}', self.printed.getvalue())

    def test_none_of_the_tools_own_tests_is_left_out(self) -> None:
        """Every test in this folder, and every script that tests itself, once."""
        its = github.own_tests()
        self.assertEqual(len(its), len(set(its)))
        scripts = [a[0] for a in its if a[1:] == ('test',)]
        named = {n for n in github.kinds.names('unit/tools') if '/' in n}
        # it needs every tool of the checks, so it runs right after them, where those are
        named.remove('tools/code.standards/standards.py')
        self.assertEqual(sorted(scripts), sorted(named))
        rest = [a[1:] for a in its if a[0] == 'tests/helpers/python.py']
        self.assertEqual(len(rest) + len(scripts), len(its))
        parts = [x.id() for a in rest for x in python.each(python.chosen([*a]))]
        self.assertEqual(sorted(parts), sorted(x.id() for x in python.each(python.chosen([]))))
        self.assertGreater(len(parts), 300)
        self.stops('There is no part 9/8', python.chosen, ['--part', '9/8'])
        self.assertEqual({x.id()[:9] for x in python.each(python.chosen(['kit']))}, {'test_kit.'})

    def test_commands(self) -> None:
        """Commands."""
        did: list[object] = []
        self.instead(
            github,
            check=lambda *a: did.append(a) or 3,
            repeat=lambda *a: did.append(a) or False,
            final=lambda *a: did.append(a) or 4,
        )
        self.stops('4', github.main, ['final', BRANCH, 'what'])
        did.clear()
        github.main(['check', BRANCH])
        github.main(['check'])
        self.stops('python tools/release/github.py', github.main, ['check', BRANCH, '--all'])
        self.stops('False', github.main, ['repeat', BRANCH, 'front'])
        self.assertEqual(did, [(BRANCH,), (), (BRANCH, 'front')])
        github.main(['made'])
        github.main(['measured'])
        self.assertRegex(self.printed.getvalue(), r'^([0-9a-f]{32}\n){2}$')
        self.stops('python tools/release/github.py', github.main, [])

    def test_names_of_branches(self) -> None:
        """Names of branches."""
        self.there: list[str] = []
        self.instead(github, git=self.listed)
        for new in (
            'fix/t21-known-bugs',
            'ci/t91-names-by-ticket',
            'feat/t3-kites-b',
            'hotfix/t4-kites-fall',  # which types there are, only the hook knows
        ):
            self.assertEqual(github.named(new), '', new)
        for vague in ('feat/t21-new-changes-test', 'fix/t21-tests-b'):
            self.assertIn("doesn't say what the work is", github.named(vague), vague)
        for other in ('fix/t21', 'fix/21-kites', 'fix/t0-kites', 'fix/T21-kites', 'fix/kites'):
            self.assertIn('such as fix/t21-known-bugs', github.named(other), other)

    def test_a_name_of_the_old_form_is_only_for_a_branch_that_is_there(self) -> None:
        """A name of the old form is only for a branch that GitHub has already."""
        old = 'fix/known-bugs-7k3m9x2p'
        self.there = []
        self.instead(github, git=self.listed)
        said = github.named(old)
        self.assertIn("the ticket's number", said)
        self.assertIn('such as fix/t21-known-bugs', said)
        self.there = [old, f'{old}-b']
        for one in self.there:
            self.assertEqual(github.named(one), '', one)

    def listed(self, *a: str) -> str:
        """Answer as Git does, when asked which branches GitHub has."""
        self.assertEqual(a[:3], ('ls-remote', '--heads', 'origin'))
        name = a[3].removeprefix('refs/heads/')
        return f'{"a" * 40}\trefs/heads/{name}' if name in self.there else ''

    def test_what_is_not_committed(self) -> None:
        """What is not committed."""
        self.instead(github, git=lambda *a: 'a\nb' if a[0] == 'diff' else 'c')
        self.assertEqual(github.changes(), ['a', 'b', 'c'])

    def test_without_times_every_test_counts_the_same(self) -> None:
        """Without times every test counts the same."""
        self.instead(github, PANE=self.folder)
        self.assertEqual(github.times(), {})

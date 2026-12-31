"""Tests of tools/release/github.py: having the tests run on GitHub, and what comes back.

GitHub, Git, and the app are all made up here.
"""

import functools
import io
import json
import os
import re
import zipfile
from pathlib import Path
from types import SimpleNamespace
from typing import Any, override
from unittest import mock

import github
import python
import run
from standins import PANE, Case, Programs

BRANCH = 'feat/t12-computer-syncs'
NOW: dict[str, dict[str, Any]] = {
    'windows': {'app': 'w', 'tests': {'a': '1', 'b': '2'}},
    'tablet': {'app': 't', 'tests': {'front': '3', 'rub': '4'}},
    'inside': {'app': 't', 'tests': {'inside_film': '5'}},
}
DONE = {
    'windows': {'app': 'w', 'passed': {'a': '1', 'b': '2'}},
    'tablet': {'app': 't', 'apk': 'x', 'passed': {'front': '3', 'rub': '4'}},
    'inside': {'app': 't', 'passed': {'inside_film': '5'}},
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
# what comes after the mark, and a rehearsal, which has a run of its own: they hand nothing over
BESIDE = {'offer', 'tonight', 'rehearsal', 'allow'}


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
        its = {'statuses': [{'context': github.TESTED, 'state': 'success'}]}
        self.programs.does = lambda _: json.dumps(its)
        self.assertTrue(github.passed('abc'))
        self.assertFalse(github.passed('abc', github.GATE), 'main waits for a yes')


class Checking(GitHub):
    """A check, from the commits here to the app that comes back."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.record: dict[str, Any] = {}
        self.pushed: list[tuple[str, ...]] = []
        self.open: list[str] = []
        self.behind = False
        self.signed: list[Path] = []
        its = SimpleNamespace(contents=lambda _: 'new', sign=lambda f, _: self.signed.append(f))
        self.put(github.TIMES, '{}')
        self.instead(
            github,
            PANE=self.folder,
            DEV=True,
            git=self.git,
            changes=lambda: self.open,
            passed=lambda *_: True,
        )
        self.instead(github.find_private, stop=lambda: None)
        self.wrote: list[list[str]] = []
        self.touches = {k: list(v['tests']) for k, v in NOW.items()} | {'app': ['all']}
        self.instead(github.changelog, main=self.wrote.append, wrong=lambda: self.stale)
        self.stale = ''
        self.instead(github.touched, tests=lambda _: self.touches)
        self.instead(github, newer=lambda: ('', []))
        self.quick = 0
        self.instead(github, quick=self.passes_here)
        self.instead(
            github.tested,
            code=NOW.__getitem__,
            read=lambda: self.record,
            builder=lambda: its,
            contents=lambda: 'x',
            take=self.take,
            APK=self.folder / 'here/study.pane.apk',
        )

    def git(self, *a: str) -> str:
        """Answer as Git does."""
        if a[0] == 'push':
            self.pushed.append(a)
        return 'behind' if self.behind and a[0] == 'merge-base' else 'abc'

    def passes_here(self) -> None:
        """Take the place of the quick checks: they come before anything is sent."""
        self.assertEqual((self.pushed, self.started), ([], []))
        self.quick += 1

    def take(self, lines: list[str]) -> list[str]:
        """Take up results."""
        self.record = DONE if lines else self.record
        return []

    def asked(self) -> dict[str, Any]:
        """Return what GitHub was asked to test."""
        return json.loads(self.started[-1][-1].removeprefix('ask='))

    def title(self) -> str:
        """Return what the run was called."""
        return next(x for x in self.started[-1] if x.startswith('what=')).removeprefix('what=')

    def check(self, *names: str) -> int:
        """Run it."""
        return github.check(BRANCH, 'the computer syncs', list(names))

    def test_everything_passes_and_the_app_comes_back(self) -> None:
        """Everything passes and the app comes back."""
        self.lines = [{'took': {'a': 12}}]
        self.app = 'study.pane.apk'
        self.assertEqual(self.check(), 0)
        self.assertEqual(self.asked()['windows'], ['a', 'b'])
        self.assertTrue(self.asked()['final'])
        self.assertEqual(json.loads((self.folder / github.TIMES).read_text()), {'a': 12})
        self.assertEqual((self.folder / 'here/study.pane.apk').read_text(), 'the app')
        self.assertEqual(self.pushed[0][-1], f'abc:refs/heads/{BRANCH}')
        self.assertRegex(self.title(), rf'^test what is left: {BRANCH} @\w+, the computer syncs$')
        self.assertIn('Next, unless there is more to do', self.printed.getvalue())
        self.assertEqual(self.quick, 1)

    def test_a_fault_found_here_sends_nothing(self) -> None:
        """Neither the commits nor a run, when the quick checks find something."""

        def stops() -> None:
            raise SystemExit('Nothing was sent')

        self.instead(github, quick=stops)
        self.stops('Nothing was sent', self.check)
        self.stops('Nothing was sent', self.check, '--all')
        self.stops('Nothing was sent', self.check, 'a')
        self.assertEqual((self.pushed, self.started), ([], []))

    def test_an_app_that_is_not_signed_yet_is_signed_here(self) -> None:
        """An app that is not signed yet is signed here."""
        self.lines = [{}]
        self.app = 'unsigned.apk'
        self.assertEqual(self.check('--all'), 0)
        self.assertIn(f'test all: {BRANCH} @', self.title())
        self.assertEqual([f.name for f in self.signed], ['unsigned.apk'])

    def test_some_tests_alone_are_not_enough(self) -> None:
        """Some tests alone are not enough."""
        self.assertEqual(self.check('a'), 1)
        self.assertIn(f'test a: {BRANCH} @', self.title())
        self.assertEqual((self.asked()['windows'], self.asked()['final']), (['a'], False))
        self.stops('No such test: zz', self.check, 'zz')

    def test_nothing_is_left(self) -> None:
        """Nothing is left."""
        self.record = DONE
        self.assertEqual(self.check(), 0)
        self.assertEqual((self.started, self.quick), ([], 0), 'nothing is sent, so it is quick')

    def test_only_what_the_change_touches(self) -> None:
        """Main asks for the tests that the change touches, and for no other."""
        self.touches = {'windows': ['b'], 'tablet': [], 'inside': [], 'app': []}
        self.lines = [{}]
        self.assertEqual(self.check(), 0)
        its = self.asked()
        self.assertEqual((its['windows'], its['tablet'], its['app']), (['b'], [], False))
        self.assertEqual(its['inside'], [])
        self.assertTrue(its['final'], 'and then main can have it')
        self.touches, self.record = {**self.touches, 'inside': ['inside_film']}, {}
        self.started.clear()
        self.pushed.clear()
        self.check()
        self.assertEqual(self.asked()['inside'][0]['names'], 'integration android inside_film')
        self.wrote = [[]]
        self.assertEqual(self.wrote, [[]], 'the changelog is written first')
        self.touches, self.record = {'windows': [], 'tablet': [], 'inside': [], 'app': []}, {}
        self.started.clear()
        self.pushed.clear()
        self.assertEqual(self.check(), 0)
        self.assertEqual(self.started, [], 'a tool, whose own tests this commit has passed')
        self.looks = 0
        self.assertEqual(self.check('--all'), 0)
        self.assertEqual(self.asked()['windows'], ['a', 'b'])

    def test_only_words_changed(self) -> None:
        """Only words changed."""
        self.record = DONE
        self.instead(github, passed=lambda *_: False)
        self.assertEqual(self.check(), 0)
        self.assertFalse(self.asked()['app'])

    def test_the_tablets_can_be_tested_here(self) -> None:
        """The tablets can be tested here."""
        self.instead(github, TABLET=False)
        done = {'windows': DONE['windows']}
        self.instead(github.tested, take=lambda _: self.record.update(done) or ['x'])
        self.assertEqual(self.check(), 0)
        self.assertEqual((self.asked()['tablet'], self.asked()['inside']), ([], []))
        self.assertIn('The virtual tablet is tested here', self.printed.getvalue())
        self.assertIn("so 1 results don't count", self.printed.getvalue())

    def test_what_stops_it(self) -> None:
        """What stops it."""
        for branch, what, why in (
            ('main', 'the computer syncs', 'A branch is named'),
            (BRANCH, 'syncing', 'Say what changed first'),
        ):
            self.stops(why, github.check, branch, what, [])
        self.behind = True
        self.stops("commits that aren't here", self.check)
        self.open = ['a.py']
        self.stops('Commit it first', self.check)
        self.instead(github, DEV=False)
        self.stops('Only from a copy', self.check)
        self.assertEqual(self.pushed, [])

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

    def test_your_own_courses_come_last(self) -> None:
        """Your own courses come last."""
        self.programs.does = lambda _: 1
        self.assertEqual(github.yours(), 1)
        self.assertIn('does not get along', self.printed.getvalue())

    def test_a_risky_change_waits_for_a_yes(self) -> None:
        """It says what's risky, where to see the change, and which one a yes is for."""
        self.instead(github, passed=lambda _, mark='': mark != github.GATE)
        its: list[tuple[str, str, str]] = [('saving', 'a.ts', '')]
        self.instead(github.risky, risks=lambda *_: its, start=lambda _: 'b' * 40)
        self.instead(github.risky, name_of=lambda *_: 'thisverychange')
        self.assertEqual(github.yours(), 0)
        said = self.printed.getvalue()
        self.assertIn("needs the human developer's yes", said)
        self.assertIn(f'/compare/{"b" * 12}...', said)
        self.assertIn('A yes is for the change thisverychange, commit ', said)
        self.assertNotIn('git push origin main', said)
        its.clear()
        self.assertEqual(github.yours(), 0)
        self.assertIn('git push origin main', self.printed.getvalue())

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
            stands=lambda _: 'here',
            forward=lambda *_: self.ahead,
        )
        self.instead(github.installed, last=lambda: 'v1')
        self.unjudged, self.goes = '', False
        self.instead(
            github.judged, wrong=lambda _: self.unjudged, goes_without=lambda _: self.goes
        )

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

    def test_it_says_when_a_release_would_still_wait_for_the_night(self) -> None:
        """It measures nothing, so it says whether a night has judged this very code."""
        self.final()
        self.assertNotIn('A release would still be refused', self.printed.getvalue())
        self.unjudged = 'no night has judged it'
        self.started.clear()
        self.looks = 0
        self.pushed.clear()
        self.assertEqual(self.final(), 0)
        said = self.printed.getvalue()
        self.assertIn('A release would still be refused, since no night has judged it.', said)
        self.goes = True
        self.assertEqual(self.final(), 0)
        self.assertEqual(self.printed.getvalue().count('would still be refused'), 1)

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
        nights: list[list[str]] = []
        self.instead(github.covered, unpack=lambda x: took.append([f.name for f in x]))
        self.enterContext(mock.patch.object(github.covered, 'where', lambda: there))
        runs, listed = [asked, its], ['', 'rub failed']
        self.instead(github.judged, main=nights.append)
        self.instead(github, listing=lambda _: listed.pop(0) if listed else '')
        self.programs.does = does
        github.main(['night'])
        said = self.printed.getvalue()
        self.assertIn(
            'abcdef0 failure: https://github.com/x/runs/9\nNo try of a test failed.\n', said
        )
        self.assertIn('failed.\nA release is offered.', said)
        self.assertNotIn('one asked for', said)
        self.assertEqual((took, there.exists()), ([['what.the.tests.reach.tar.gz']], False))
        self.assertEqual(nights, [['nights', str(there / 'nights.json')]])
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


class Tries(Checking):
    """What a run kept of the tries of tests that failed."""

    def test_a_second_try_is_listed_last_though_all_passed(self) -> None:
        """The check ends with the test, why it failed, and where its files are."""
        entry = {'test': 'rub', 'on': 'tablet', 'try': 1, 'why': 'gone', 'ran_again': 'passed'}
        self.failed = [{'folder': 'rub.try.1', 'entry': entry}]
        self.lines = [{'took': {}}]
        self.app = 'study.pane.apk'
        with self.assertRaises(SystemExit) as why:
            github.main(['check', BRANCH, 'the computer syncs'])
        self.assertEqual(why.exception.code, 0)
        its = f'repos/{github.REPO}/actions/artifacts/93/zip'
        self.assertEqual(
            self.printed.getvalue().splitlines()[-2:],
            [
                '  rub (tablet), ran again, and passed: gone',
                f'    gh api {its} > failed-tests.x.93.zip, folder rub.try.1',
            ],
        )

    def test_a_list_that_cannot_be_had_leaves_the_check_as_it_was(self) -> None:
        """The results and the app come back, the check passes, and one line says so."""
        self.lost = '/artifacts/93/zip'
        self.lines = [{'took': {'a': 12}}]
        self.app = 'study.pane.apk'
        with self.assertRaises(SystemExit) as why:
            github.main(['check', BRANCH, 'the computer syncs'])
        self.assertEqual(why.exception.code, 0)
        self.assertEqual((self.folder / 'here/study.pane.apk').read_text(), 'the app')
        last = self.printed.getvalue().splitlines()[-1]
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
        # what's measured isn't one of them, and a night can't do without it
        self.assertIn(
            "JUDGED: '${{ needs.plan.outputs.judge }} ${{ needs.coverage.result }}'", gate
        )
        self.assertIn(
            'case "$JUDGED" in "true success"|"false skipped") ;; *) exit 1;; esac', gate
        )
        mark = gate[gate.index('- name: mark it as ready for a release') :]
        self.assertIn("if: needs.plan.outputs.ready == 'true'", mark)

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


ITS = {'scripts', 'rules', 'windows', 'standards', 'build', 'inside'}  # what a push has tested


def not_every_part(flow: str) -> list[str]:
    """Find what would let check.yml mark a commit without all of it having passed at once."""
    its = jobs(flow)
    wrong: list[str] = []
    mark = flow[flow.index('\n  mark:') :]
    steps = re.split(r'\n {6}- name: ', mark)
    if missing := set(its) - {'mark'} - its['mark'][0]:
        wrong.append(f'the mark does not wait for {", ".join(sorted(missing))}')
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


class EachPush(GitHub):
    """The check of each push: .github/workflows/check.yml."""

    flow = (PANE / '.github/workflows/check.yml').read_text(encoding='utf-8')

    def test_the_mark_waits_for_every_part(self) -> None:
        """All of it has to pass, and no tablet starts after a unit test that failed."""
        self.assertEqual(not_every_part(self.flow), [])
        its = jobs(self.flow)
        self.assertEqual(set(its), {*ITS, 'mark'})
        self.assertLessEqual({'scripts', 'rules', 'build'}, its['inside'][0])
        self.assertEqual(self.flow.count(f"-f context='{github.MARK}'"), 1)
        self.assertNotIn(github.MARK, (github.GATE, github.TESTED), 'they mean something else')

    def test_each_planted_hole_is_found(self) -> None:
        """A check that lets something through looks just like a good one."""
        for was, now in (
            ('needs: [scripts, rules, windows,', 'needs: [scripts, windows,'),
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
        for bad in ('0/6', '7/6', '1/5'):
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
        for step in re.split(r'\n {6}- name: ', self.flow)[1:]:
            if re.search(r'run\.py|standards\.py|github\.py own|find_private|every_test', step):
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

    def test_what_a_check_asks_for(self) -> None:
        """What a check asks for."""
        asks = {'windows': ['a'], 'tablet': [], 'inside': [], 'app': True, 'final': True}
        its = self.planned(ASK=json.dumps(asks))
        self.assertEqual((its['windows'], its['app'], its['final']), ('a', 'true', 'true'))

    def test_what_is_measured(self) -> None:
        """All of it at night, and once. Never before a release, nor for what main asks for."""
        its = self.planned(KIND='night')
        self.assertEqual((its['judge'], its['measure']), ('true', 'true'))
        names = ' '.join(x['names'] for x in json.loads(its['measured'])).split()
        self.assertLessEqual({'front', 'rub', 'inside_film', 'integration'}, set(names))
        asks = {'windows': [], 'tablet': [], 'inside': [], 'app': False, 'final': True}
        its = self.planned(KIND='night', NEWER='true', MEASURED='true')
        self.assertEqual((its['judge'], its['measure'], its['measured']), ('true', 'false', '[]'))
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
            self.assertEqual((its['judge'], its['measure'], its['measured']), none, how)
        its = jobs(Waiting.flow)
        self.assertIn("needs.plan.outputs.judge == 'true'", its['coverage'][1])
        for name in ('measure-linux', 'measure-windows', 'measure-tablet'):
            self.assertIn("needs.plan.outputs.measure == 'true'", its[name][1], name)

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
        """Return the tests of kinds.json's folders that a final pass doesn't start."""
        ran = self.in_a_final_pass(flow)
        real = {f: its - ran.get(f, set()) for f, its in github.kinds.there().items()}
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
        self.instead(github.kinds, there=lambda: {**there, 'load/android': {'heavy'}})
        self.assertEqual(self.left_out(flow), {'load/android': ['heavy']})

    def test_what_is_not_that_commit_is_not_marked(self) -> None:
        """With newer parts than it has, every test runs at night, and marks nothing."""
        its = self.planned(KIND='night', NEWER='true')
        self.assertEqual((its['every'], its['ready'], its['final']), ('true', 'false', 'false'))
        self.assertEqual(its['windows'], 'functional windows hotkeys a b')

    def test_a_night_with_nothing_new(self) -> None:
        """Nothing is tested when a night had just that already, nor in a rehearsal or a yes."""
        idle = ({'KIND': 'night', 'SAME': 'true'}, {'KIND': 'rehearsal'}, {'KIND': 'approved'})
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
        """Every test in this folder, and every script that kinds.json says tests itself, once."""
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
        self.stops('3', github.main, ['check', BRANCH, 'what', '--all'])
        self.stops('False', github.main, ['repeat', BRANCH, 'front'])
        self.assertEqual(did, [(BRANCH, 'what', ['--all']), (BRANCH, 'front')])
        github.main(['made'])
        github.main(['measured'])
        self.assertRegex(self.printed.getvalue(), r'^([0-9a-f]{32}\n){2}$')
        self.stops('python tools/release/github.py', github.main, [])

    def test_names_of_branches(self) -> None:
        """Names of branches."""
        self.there: list[str] = []
        self.instead(github, git=self.listed)
        for new in ('fix/t21-known-bugs', 'ci/t91-names-by-ticket', 'feat/t3-kites-b'):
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

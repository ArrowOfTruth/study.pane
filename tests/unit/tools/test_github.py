"""Tests of tools/release/github.py: having the tests run on GitHub, and what comes back.

GitHub, Git, and the app are all made up here.
"""

import json
import os
import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any, override
from unittest import mock

import github
from standins import PANE, Case, Programs

BRANCH = 'feat/computer-syncs-without-onedrives-program'
NOW: dict[str, dict[str, Any]] = {
    'windows': {'app': 'w', 'tests': {'a': '1', 'b': '2'}},
    'tablet': {'app': 't', 'tests': {'front': '3', 'rub': '4'}},
}
DONE = {
    'windows': {'app': 'w', 'passed': {'a': '1', 'b': '2'}},
    'tablet': {'app': 't', 'apk': 'x', 'passed': {'front': '3', 'rub': '4'}},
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


LAST = {'all', 'gate', 'package'}  # the jobs of tests.yml that need every test to have passed
PREPARE = {'plan', 'made-up'}  # and the ones that test nothing themselves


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
    tests = set(its) - LAST - PREPARE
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
        self.lost = ''  # an artifact that can't be downloaded
        self.waits: list[float] = []
        self.looks = 0
        self.programs = Programs(self.gh)
        self.instead(github.subprocess, run=self.programs.run)
        self.instead(github.time, sleep=self.waits.append)
        self.enterContext(mock.patch.dict(os.environ))
        os.environ.pop('ASK', None)

    def gh(self, words: list[str]) -> str | int:
        """Answer as GitHub's program does."""
        if self.lost and words[1:3] == ['run', 'download'] and self.lost in words:
            return 1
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
        elif name.startswith('failed-tests.'):
            for x in self.failed:
                (to / x['folder']).mkdir(parents=True)
                (to / x['folder'] / 'failure.json').write_text(json.dumps(x['entry']))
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
            names = ('test-results.windows', github.PASSED, github.REACHED, 'failed-tests.x')
            return json.dumps({'artifacts': [{'name': n} for n in names]})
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
        its = {'statuses': [{'context': github.GATE, 'state': 'success'}]}
        self.programs.does = lambda _: json.dumps(its)
        self.assertTrue(github.passed('abc'))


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
            passed=lambda _: True,
        )
        self.instead(github.find_private, stop=lambda: None)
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

    def take(self, lines: list[str]) -> list[str]:
        """Take up results."""
        self.record = DONE if lines else self.record
        return []

    def asked(self) -> dict[str, Any]:
        """Return what GitHub was asked to test."""
        return json.loads(self.started[-1][-1].removeprefix('ask='))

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
        self.assertEqual(self.pushed[0][-1], f'HEAD:refs/heads/{BRANCH}')
        self.assertIn('Next, unless there is more to do', self.printed.getvalue())

    def test_what_the_tests_reach_comes_back(self) -> None:
        """What the tests reach comes back, in place of the numbers of older code."""
        its: list[list[str]] = []
        there = self.put('covered/python/old').parents[1]
        self.instead(github.covered, unpack=lambda x: its.append([f.name for f in x]))
        self.enterContext(mock.patch.object(github.covered, 'where', lambda: there))
        self.lines = [{}]
        self.check()
        self.assertEqual((its, there.exists()), ([], True), 'nothing was measured')
        self.reached, self.looks, self.record = True, 0, {}
        self.started.clear()
        self.check()
        self.assertEqual((its, there.exists()), ([['what.the.tests.reach.tar.gz']], False))

    def test_an_app_that_is_not_signed_yet_is_signed_here(self) -> None:
        """An app that is not signed yet is signed here."""
        self.lines = [{}]
        self.app = 'unsigned.apk'
        self.assertEqual(self.check('--all'), 0)
        self.assertEqual([f.name for f in self.signed], ['unsigned.apk'])

    def test_some_tests_alone_are_not_enough(self) -> None:
        """Some tests alone are not enough."""
        self.assertEqual(self.check('a'), 1)
        self.assertEqual((self.asked()['windows'], self.asked()['final']), (['a'], False))
        self.stops('No such test: zz', self.check, 'zz')

    def test_nothing_is_left(self) -> None:
        """Nothing is left."""
        self.record = DONE
        self.assertEqual(self.check(), 0)
        self.assertEqual(self.started, [])

    def test_only_words_changed(self) -> None:
        """Only words changed."""
        self.record = DONE
        self.instead(github, passed=lambda _: False)
        self.assertEqual(self.check(), 0)
        self.assertFalse(self.asked()['app'])

    def test_the_tablets_can_be_tested_here(self) -> None:
        """The tablets can be tested here."""
        self.instead(github, TABLET=False)
        done = {'windows': DONE['windows']}
        self.instead(github.tested, take=lambda _: self.record.update(done) or ['x'])
        self.assertEqual(self.check(), 0)
        self.assertEqual(self.asked()['tablet'], [])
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

    def test_your_own_courses_come_last(self) -> None:
        """Your own courses come last."""
        self.programs.does = lambda _: 1
        self.assertEqual(github.yours(), 1)
        self.assertIn('does not get along', self.printed.getvalue())

    def test_one_test_again_and_again(self) -> None:
        """One test again and again."""
        self.assertFalse(github.repeat(BRANCH, 'front', '2'))
        its = self.asked()['tablet']
        self.assertEqual((len(its), its[0]['names']), (github.TABLETS, 'front --times 2'))
        self.assertIn('It never failed', self.printed.getvalue())
        self.went, self.looks = 'failure', 0
        self.started.clear()
        self.assertTrue(github.repeat(BRANCH, 'front'))
        self.assertIn('What it left: gh run download 7', self.printed.getvalue())
        self.stops('No such test', github.repeat, BRANCH, 'zz')
        self.stops('A branch is named', github.repeat, 'main', 'front')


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
        self.assertEqual(
            self.printed.getvalue().splitlines()[-2:],
            [
                '  rub (tablet), ran again, and passed: gone',
                f'    gh run download 7 -R {github.REPO} -n failed-tests.x, folder rub.try.1',
            ],
        )

    def test_a_list_that_cannot_be_had_leaves_the_check_as_it_was(self) -> None:
        """The results and the app come back, the check passes, and one line says so."""
        self.lost = 'failed-tests.x'
        self.lines = [{'took': {'a': 12}}]
        self.app = 'study.pane.apk'
        with self.assertRaises(SystemExit) as why:
            github.main(['check', BRANCH, 'the computer syncs'])
        self.assertEqual(why.exception.code, 0)
        self.assertEqual((self.folder / 'here/study.pane.apk').read_text(), 'the app')
        last = self.printed.getvalue().splitlines()[-1]
        self.assertIn('could not be had', last)
        self.assertIn('github.py tries 7', last)
        self.stops('gh run download', github.main, ['tries', '7'])

    def test_a_program_can_read_them(self) -> None:
        """The same, as a list, and nothing is said of a run without any."""
        entry = {'test': 'notes', 'on': 'windows', 'try': 1, 'why': 'w', 'ran_again': None}
        self.failed = [{'folder': 'notes.try.1', 'entry': entry}]
        github.main(['tries', '7', '--json'])
        self.assertEqual(
            json.loads(self.printed.getvalue()),
            [{**entry, 'folder': 'notes.try.1', 'kept': 'failed-tests.x', 'run': 7}],
        )
        self.failed = []
        github.main(['tries', '7'])
        self.assertTrue(self.printed.getvalue().endswith('No try of a test failed.\n'))


class Waiting(Case):
    """Which jobs of tests.yml wait for which others."""

    flow = (PANE / '.github/workflows/tests.yml').read_text(encoding='utf-8')

    def test_nothing_goes_out_with_a_failed_test(self) -> None:
        """The app that's kept, the mark for main, and the release wait for every test."""
        self.assertEqual(not_waited_for(self.flow), [])
        its = jobs(self.flow)
        self.assertLessEqual({'own', 'app', 'sync', 'smoke', 'tablet', 'windows'}, set(its))
        self.assertEqual(its['gate'][0], set(its) - LAST, 'and the mark for what prepares them')

    def test_the_tablets_start_beside_the_smoke_test(self) -> None:
        """The virtual tablets start as soon as the app is built, as the smoke test does."""
        its = jobs(self.flow)
        self.assertEqual(its['tablet'][0], {'plan', 'app'})
        self.assertEqual(its['smoke'][0], {'plan', 'app'})

    def test_a_job_that_is_not_waited_for_is_found(self) -> None:
        """One that isn't waited for is found, and so is a last job that goes on regardless."""
        for last in ('all', 'package'):
            part = self.flow.index(f'\n  {last}:')
            before, after = self.flow[:part], self.flow[part:]
            said = not_waited_for(before + after.replace(' smoke,', '', 1))
            self.assertEqual(said, [f'{last} does not wait for smoke'])
            said = not_waited_for(before + after.replace('!failure()', 'true', 1))
            self.assertEqual(said, [f'{last} goes on after failure'])
        new = self.flow.replace('\n  gate:', '\n  new:\n    name: a new test\n\n  gate:')
        self.assertEqual(not_waited_for(new), [f'{n} does not wait for new' for n in sorted(LAST)])
        self.assertEqual(
            not_waited_for(self.flow.replace('*failure*|', '')),
            ['gate does not look at how they ended'],
        )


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
        asks = {'windows': ['a'], 'tablet': [], 'app': True, 'final': True}
        its = self.planned(ASK=json.dumps(asks))
        self.assertEqual((its['windows'], its['app'], its['final']), ('a', 'true', 'true'))

    def test_what_is_measured(self) -> None:
        """All of it before main can have it, and once: not for some tests, or on main itself."""
        asks = {'windows': [], 'tablet': [], 'app': False, 'final': True}
        its = self.planned(ASK=json.dumps(asks))
        self.assertEqual((its['measure'], its['tablet']), ('true', '[]'))
        names = ' '.join(x['names'] for x in json.loads(its['measured'])).split()
        self.assertLessEqual({'front', 'rub', 'inside_film', 'integration'}, set(names))
        for how in ({'MEASURED': 'true'}, {'ASK': json.dumps({**asks, 'final': False})}):
            its = self.planned(**{'ASK': json.dumps(asks), **how})
            self.assertEqual((its['measure'], its['measured']), ('false', '[]'))
        self.assertEqual(self.planned(PASSED='')['measure'], 'false')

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

    def test_a_push_to_main(self) -> None:
        """A push to main."""
        its = self.planned(PASSED='true')
        self.assertEqual((its['windows'], its['tablet'], its['app']), ('', '[]', 'false'))
        for asks in ({}, {'ASK': ''}):  # the workflow always sets it, and a push asks for nothing
            its = self.planned(PASSED='', **asks)
            self.assertEqual((its['windows'], its['app']), ('a b', 'true'))
            self.assertIn('front', its['tablet'])

    def test_its_own_tests(self) -> None:
        """Its own tests."""
        self.instead(github.subprocess, run=Programs(lambda a: int('find_private.py' in a[3])).run)
        self.stops('1', github.own)
        self.assertIn(
            'ERROR tools/release/find_private.py\n    it failed', self.printed.getvalue()
        )
        self.instead(github.subprocess, run=Programs(lambda _: 0).run)
        self.stops('0', github.own)

    def test_commands(self) -> None:
        """Commands."""
        did: list[object] = []
        self.instead(
            github, check=lambda *a: did.append(a) or 3, repeat=lambda *a: did.append(a) or False
        )
        self.stops('3', github.main, ['check', BRANCH, 'what', '--all'])
        self.stops('False', github.main, ['repeat', BRANCH, 'front'])
        self.assertEqual(did, [(BRANCH, 'what', ['--all']), (BRANCH, 'front')])
        github.main(['hash'])
        github.main(['measured'])
        self.assertRegex(self.printed.getvalue(), r'[0-9a-f]{32}\n[0-9a-f]{32}\n$')
        self.stops('python tools/release/github.py', github.main, [])

    def test_names_of_branches(self) -> None:
        """Names of branches."""
        self.assertIn("doesn't say what the work is", github.named('feat/new-changes-test'))

    def test_what_is_not_committed(self) -> None:
        """What is not committed."""
        self.instead(github, git=lambda *a: 'a\nb' if a[0] == 'diff' else 'c')
        self.assertEqual(github.changes(), ['a', 'b', 'c'])

    def test_without_times_every_test_counts_the_same(self) -> None:
        """Without times every test counts the same."""
        self.instead(github, PANE=self.folder)
        self.assertEqual(github.times(), {})

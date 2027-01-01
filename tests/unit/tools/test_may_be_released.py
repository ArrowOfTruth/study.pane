"""Tests of tools/release/may_be_released.py: only what passed every test at once may go out."""

import json
import re
from typing import Any, override

import github  # it's read before anything here is made up
import may_be_released as may
from standins import PANE, Case, Programs

RUN = f'https://github.com/{may.REPO}/actions/runs/7'
NEXT = '2026.1203.917'  # as the installer has it, and the tag that comes of it below
VERSION = '2026.12.03.0917'
THIS, OTHER = 'a' * 40, 'b' * 40


class Release(Case):
    """A commit that passed every test in one run, on a made-up GitHub."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.mark: dict[str, Any] = {
            'context': may.READY,
            'state': 'success',
            'creator': {'login': may.BOT},
            'target_url': RUN,
            'description': f'every test has passed on this very commit: version {NEXT}',
        }
        self.run_of: dict[str, Any] = {
            'path': may.FLOW,
            'head_sha': THIS,
            'conclusion': 'success',
            'run_attempt': 1,
            'display_title': 'test all: fix/t7-the-pen @aaaaaaa, the pen',
        }
        self.marked = True
        self.tried: list[str] = []
        self.steps: list[tuple[str, str]] = []  # of the run's first attempt, and how each went
        self.instead(may, git=lambda *_: THIS)
        self.instead(github, tries=lambda run: [{'test': x} for x in self.tried if run == 7])
        self.instead(github, api=self.attempt)
        self.programs = Programs(self.github)
        self.instead(github.subprocess, run=self.programs.run)

    def github(self, words: list[str]) -> str | int:
        """Answer as GitHub does."""
        if words[-1].endswith(f'commits/{THIS}/statuses?per_page=100'):
            other = {**self.mark, 'context': 'another'}
            return json.dumps([other, *([self.mark] if self.marked else [])])
        return json.dumps(self.run_of) if words[-1].endswith('/runs/7') else 1

    def attempt(self, path: str) -> dict[str, Any]:
        """Return the jobs of an earlier attempt of the run."""
        self.assertIn('actions/runs/7/attempts/1/jobs', path)
        steps = [{'name': n, 'conclusion': went} for n, went in self.steps]
        return {'jobs': [{'name': 'Windows', 'steps': steps}]}

    def refused(self, says: str) -> None:
        """Check that this commit may not be released, and that it says why."""
        self.stops(says, may.main, [THIS])
        self.stops(says, may.main, ['run', THIS])
        self.assertEqual(self.printed.getvalue(), '')

    def test_one_that_passed(self) -> None:
        """It can be released, under the version of its packages. Nothing else is asked."""
        may.main([THIS])
        said = self.printed.getvalue()
        self.assertTrue(said.endswith(f'\nversion {VERSION}\n'), 'the hook reads that line')
        self.assertIn('at the first try, in run 7', said)
        self.assertEqual(
            {x[-1].split('/study.pane/')[1] for x in self.programs.ran},
            {f'commits/{THIS}/statuses?per_page=100', 'actions/runs/7'},
        )

    def test_the_run_of_the_night(self) -> None:
        """It counts when it was of this very commit, and not when it was of another."""
        self.run_of['display_title'] = f'test all: main @{THIS}{github.NIGHT}'
        may.main([THIS])
        self.assertIn(f'version {VERSION}', self.printed.getvalue())
        self.printed.truncate(0)
        self.printed.seek(0)
        self.run_of['head_sha'] = OTHER
        self.refused('of another commit')

    def test_a_second_try(self) -> None:
        """A test that passed only when it was tried again holds it back, without exceptions."""
        self.tried = ['rub', 'front', 'rub']
        self.refused('not at the first try: front, rub')

    def test_a_run_that_was_started_again(self) -> None:
        """A computer that went away may have another try. A test that failed may not."""
        self.run_of['run_attempt'] = 2
        self.steps = [('get the code', 'failure'), ('run the unit tests', 'success')]
        may.main([THIS])
        self.assertIn(f'version {VERSION}', self.printed.getvalue())
        self.printed.truncate(0)
        self.printed.seek(0)
        self.steps[1] = ('run the unit tests', 'failure')
        self.refused('not at the first try: Windows: run the unit tests, in attempt 1')

    def test_a_commit_that_has_not_passed(self) -> None:
        """No mark, one that isn't GitHub's, and one that leads to no good run of this commit."""
        self.marked = False
        self.refused('Not every test has passed')
        self.marked = True
        plants: tuple[tuple[dict[str, Any], dict[str, Any], str], ...] = (
            ({'creator': {'login': 'ArrowOfTruth'}}, {}, "isn't GitHub's own: ArrowOfTruth"),
            ({'state': 'failure'}, {}, "isn't GitHub's own"),
            ({'target_url': 'https://example.com/actions/runs/7'}, {}, 'leads to no run'),
            ({'target_url': f'{RUN}0'}, {}, 'leads to no run'),
            ({'description': None}, {}, 'names no version'),
            ({}, {'path': '.github/workflows/other.yml'}, 'leads to no run of the tests'),
            ({}, {'head_sha': OTHER}, 'of another commit'),
            ({}, {'conclusion': 'failure'}, 'something in it failed'),
        )
        mark, run = self.mark, self.run_of
        for in_mark, in_run, says in plants:
            with self.subTest(says):
                self.mark, self.run_of = {**mark, **in_mark}, {**run, **in_run}
                self.refused(says)

    def test_commands(self) -> None:
        """The number of the run, for its packages. And what this is."""
        may.main(['run', 'HEAD'])
        self.assertEqual(self.printed.getvalue(), '7\n')
        for other in ([], ['run'], [THIS, OTHER], ['run', THIS, OTHER], ['--help']):
            self.stops('python tools/release/may_be_released.py', may.main, other)
        self.programs.does = lambda _: 1
        self.stops('Not every test', may.main, ['run', 'HEAD'])

    def test_the_mark_is_the_one_that_is_given(self) -> None:
        """The workflow writes the mark in the very words that this reads."""
        flow = (PANE / may.FLOW).read_text(encoding='utf-8')
        says = re.search(rf"context='{re.escape(may.READY)}' -f description=\"(.*?)\"", flow)
        assert says is not None
        self.mark['description'] = says[1].replace('$VERSION', NEXT)
        self.assertEqual(may.passed(THIS), (7, VERSION, ''))

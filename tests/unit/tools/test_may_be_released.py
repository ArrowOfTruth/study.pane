"""Tests of tools/release/may_be_released.py: every way in that isn't a release is refused."""

import datetime as dt
import json
import re
import subprocess
from typing import Any, override

import github  # it's read before anything here is made up
import may_be_released as may
from standins import PANE, Commits, Programs

RUN = f'https://github.com/{may.REPO}/actions/runs/7'
NEXT = '2026.1203.917'  # as the installer has it, and the tag that comes of it below
VERSION = '2026.12.03.0917'
REAL, NOW = subprocess.run, may.now


class Release(Commits):
    """A repo with one release, and a commit after it that passed on a made-up GitHub."""

    @override
    def setUp(self) -> None:
        super().setUp()
        for where in (may, may.package, may.installed, may.judged, may.judged.repo):
            self.instead(where, PANE=self.at, git=self.git)
        self.write('apps/windows/main.ts', 'one')
        self.old = self.commit('feat: the pane', 'v2026.12.02.1200')
        self.write('apps/windows/main.ts', 'two')
        self.new = self.commit('fix: the pen')
        self.main_is(self.new)
        self.mark: dict[str, Any] = {
            'context': may.READY,
            'state': 'success',
            'creator': {'login': may.BOT},
            'target_url': RUN,
            'description': f'every test has passed on this very commit: version {NEXT}',
        }
        self.run_of: dict[str, Any] = {
            'path': may.FLOW,
            'head_sha': self.new,
            'conclusion': 'success',
        }
        self.marked = True
        self.gate: dict[str, Any] = {**self.mark, 'context': may.GATE}
        self.judged = 'success'  # how the night judged this very code. '': none did
        self.tried: list[str] = []
        self.known: dict[str, Any] = {}
        known = self.folder / 'known.json'
        known.write_text('{"tests": {}}')
        self.time = dt.datetime(2026, 12, 3, 12, tzinfo=dt.UTC)
        self.instead(may, now=lambda: self.time, KNOWN=known)
        self.instead(github, tries=lambda run: [{'test': x} for x in self.tried if run])
        self.programs = Programs(self.github)
        self.instead(may.judged.repo.subprocess, run=self.go)

    def go(self, a: list[str], **how: Any) -> Any:  # noqa: ANN401 - as subprocess.run has it
        """Run Git itself, and GitHub's program as it's made up here."""
        return self.programs.run(a, **how) if a[0] == 'gh' else REAL(a, **how)

    def github(self, words: list[str]) -> str | int:
        """Answer as GitHub does."""
        if words[-1].endswith('/statuses?per_page=100'):
            other = {**self.mark, 'context': 'another'}
            its = [
                other,
                *([self.mark] if self.marked else []),
                *([self.gate] if self.gate else []),
            ]
            return json.dumps(its)
        if '/runs?branch=main&' in words[-1]:
            # the newest night of main's, on whatever is there now
            night = {
                'id': 8,
                'head_sha': self.run_of['head_sha'],
                'head_branch': 'main',
                'path': may.FLOW,
                'status': 'completed',
                'conclusion': 'success',
                'html_url': 'the night',
            }
            return json.dumps({'workflow_runs': [night] if self.judged else []})
        if words[-1].endswith('/runs/8/jobs?per_page=100'):
            job = {'name': may.judged.JOB, 'conclusion': self.judged, 'completed_at': '2026'}
            return json.dumps({'jobs': [job]})
        return json.dumps(self.run_of) if words[-1].endswith('/runs/7') else 1

    def main_is(self, commit: str) -> None:
        """Set where main is on GitHub."""
        self.git('update-ref', 'refs/remotes/origin/main', commit)

    def refused(self, says: str, new: str = '', old: str = '') -> None:
        """Check that a push to release is refused, and that it says why."""
        may.KNOWN.write_text(json.dumps({'tests': self.known}))
        self.stops(says, may.main, [new or self.new, old or self.old])
        self.assertNotIn('version ', self.printed.getvalue())

    def test_one_that_passed(self) -> None:
        """What passed every test can be released, under the version of its packages."""
        self.gate = {}  # it's in main, which had asked for that
        may.main([self.new, self.old])
        said = self.printed.getvalue()
        self.assertTrue(said.endswith(f'version {VERSION}\n'), 'the hook reads that line')
        self.assertIn("needs the human developer's yes to this very release", said)
        self.assertIn('Nobody is asked before main', said)

    def test_release_only_moves_forward(self) -> None:
        """No commit before it, none beside it, and not the same one again."""
        self.refused('only moves forward', self.old, self.new)
        self.git('checkout', '-q', '-b', 'other', self.old)
        beside = self.commit('fix: another')
        self.refused('only moves forward', beside, self.new)
        self.refused('release is there already', self.new, self.new)
        self.refused('only moves forward', self.new, 'f' * 40)

    def test_main_has_all_that_release_has(self) -> None:
        """While an urgent correction isn't in main, nothing else goes out. Once merged, it can."""
        self.git('checkout', '-q', '-b', 'urgent', self.old)
        self.write('apps/windows/urgent.ts', 'x')
        urgent = self.commit('fix: urgent')
        self.git('checkout', '-q', 'main')
        self.refused('main lacks something that release has', self.new, urgent)
        self.git('merge', '-q', '--no-ff', '-m', 'chore: take in what was released', urgent)
        merged = self.git('rev-parse', 'HEAD')
        self.run_of['head_sha'] = merged
        self.main_is(merged)
        may.main([merged, urgent])
        self.assertIn(f'version {VERSION}', self.printed.getvalue())

    def test_an_urgent_correction_itself(self) -> None:
        """It goes out from release, before main has it or a night saw it, and says to merge it."""
        self.main_is(self.old)
        self.refused('no night has judged')
        its = self.commit('fix: more of it\n\nUrgent: what you write')
        self.run_of['head_sha'] = its
        may.main([its, self.old])
        self.assertIn('merge it into main as soon as', self.printed.getvalue())

    def test_one_whose_push_was_not_checked(self) -> None:
        """An urgent correction has passed the same check as main's, before it goes out."""
        self.assertEqual(may.GATE, github.MARK, 'the one that main asks for')
        self.main_is(self.old)
        its = self.gate
        self.judged = ''  # nothing of it was in main at night
        for gate in (
            {},
            {**its, 'state': 'failure'},
            {**its, 'creator': {'login': 'ArrowOfTruth'}},
        ):
            self.gate = gate
            self.refused("it isn't in main, and the check of its push hasn't passed")
        self.git('remote', 'add', 'origin', str(self.at))
        may.main([self.new])
        self.assertIn("would be refused, since it isn't in main", self.printed.getvalue())

    def test_a_second_try(self) -> None:
        """A test that passed only when it was tried again stops it, until it's known why."""
        self.tried = ['rub', 'front', 'rub']
        self.refused('tried a second time, and nobody knows why: front, rub')
        self.known = {'rub': {'why': 'x'}}
        self.refused('nobody knows why: front')
        self.known['front'] = {'why': 'y'}
        may.KNOWN.write_text(json.dumps({'tests': self.known}))
        may.main([self.new, self.old])
        self.assertIn(f'version {VERSION}', self.printed.getvalue())

    def test_what_no_night_has_judged(self) -> None:
        """How much the tests reach is asked of a night, by the code, but for what can't wait."""
        self.judged = ''
        self.refused('no night has judged how much of this very code the tests reach')
        self.judged = 'failure'
        self.refused('reach too little of this very code: the night')
        self.git('remote', 'add', 'origin', str(self.at))
        may.main([self.new])
        said = self.printed.getvalue()
        self.assertIn(
            'refused, since the tests may not reach enough of it: a night',
            said,
            'a rehearsal goes on',
        )
        for footer in ('Urgent: what you write', 'Security: a page could read a file'):
            self.git('checkout', '-q', '--detach', self.new)
            its = self.commit(f'fix: the pen\n\n{footer}')
            self.run_of['head_sha'] = its
            may.main([its, self.old])
        part = 'Security: Electron, from 1 to 2: it'
        self.git('checkout', '-q', '--detach', self.new)
        its = self.commit(f"build: a\n\n{part} can't be told, so it counts as security")
        self.main_is(its)
        self.run_of['head_sha'] = its
        self.stops('reach too little of this very code', may.main, [its, self.old])
        its = self.commit(f'build: a\n\n{part} corrects a security fault: CVE-2026-12345')
        self.run_of['head_sha'] = its
        may.main([its, self.old])
        self.git('tag', 'v2026.12.03.0800')  # it's out, and the night after found too little
        self.git('checkout', '-q', '-B', 'main')
        self.write('apps/windows/main.ts', 'three')
        its = self.commit('fix: another')
        self.main_is(its)
        self.run_of['head_sha'], self.time = its, dt.datetime(2026, 12, 5, tzinfo=dt.UTC)
        self.stops('reach too little of this very code', may.main, [its, f'{its}^'])

    def test_a_mark_by_hand_judges_nothing(self) -> None:
        """Whoever can push here can also set a mark, so no mark says how much is reached."""
        self.judged = ''
        its = {**self.mark, 'context': may.judged.JOB, 'description': 'enough'}
        for self.gate in (its, {**its, 'creator': {'login': 'ArrowOfTruth'}}):
            self.refused('no night has judged')

    def test_one_a_day(self) -> None:
        """Not another one within a day, but for what could be lost until it's out."""
        self.time = dt.datetime(2026, 12, 3, 11, 59, tzinfo=dt.UTC)
        self.refused('one release a day at most, and the last one is 2026.12.02.1200')
        self.git('remote', 'add', 'origin', str(self.at))
        may.main([self.new])
        said = self.printed.getvalue()
        self.assertIn('would be refused, since there is one release a day', said)
        for footer in (
            'Urgent: what you write',
            'Security: a page could read a file',
            'Security: Electron, from 1 to 2: it counts as security',  # once a night judged it
        ):
            self.git('checkout', '-q', '--detach', self.new)
            its = self.commit(f'fix: the pen\n\n{footer}')
            self.main_is(its)
            self.run_of['head_sha'] = its
            may.main([its, self.old])
        self.assertGreaterEqual(NOW(), dt.datetime(2026, 12, 30, tzinfo=dt.UTC))

    def test_each_known_second_try_says_why(self) -> None:
        """The list has the cause of each, the day, and the work that found it."""
        its = json.loads((PANE / 'tests/helpers/known.tries.json').read_text(encoding='utf-8'))
        self.assertEqual(
            [k for k, x in its['tests'].items() if set(x) != {'why', 'since', 'refs'}], []
        )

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
            ({}, {'head_sha': self.old}, 'of another commit'),
            ({}, {'conclusion': 'failure'}, 'something in it failed'),
        )
        mark, run = self.mark, self.run_of
        for in_mark, in_run, says in plants:
            with self.subTest(says):
                self.mark, self.run_of = {**mark, **in_mark}, {**run, **in_run}
                self.refused(says)

    def test_an_older_version_never_goes_out(self) -> None:
        """Packages made before the last release aren't newer than it."""
        self.mark['description'] = 'version 2026.1202.1200'
        self.refused("aren't newer than 2026.12.02.1200")

    def test_nothing_that_is_installed_changed(self) -> None:
        """A change to a test alone is no release. A rehearsal says so, and goes on."""
        self.git('checkout', '-q', '-b', 'tests', self.old)
        self.write('tests/unit/tools/test_a.py', 'x')
        its = self.commit('test: a')
        self.run_of['head_sha'] = its
        self.refused("nothing that's installed changed since 2026.12.02.1200", its)
        self.git('remote', 'add', 'origin', str(self.at))
        may.main([its])
        said = self.printed.getvalue()
        self.assertIn("would be refused, since nothing that's installed changed", said)
        self.assertIn(f'version {VERSION}', said)

    def test_where_release_starts(self) -> None:
        """It isn't made at a new version. A rehearsal goes by where it is, once it's there."""
        self.refused("release isn't there yet", old=may.NONE)
        self.git('remote', 'add', 'origin', str(self.at))
        self.assertEqual(may.stands('v2026.12.02.1200'), self.old)
        self.git('branch', 'release', self.new)
        self.assertEqual(may.stands('v2026.12.02.1200'), self.new)
        self.stops('release is there already', may.main, [self.new])

    def test_commands(self) -> None:
        """The number of the run, for its packages. And what this is."""
        may.main(['run', 'HEAD'])
        self.assertEqual(self.printed.getvalue(), '7\n')
        self.marked = False
        self.stops('Not every test', may.main, ['run', 'HEAD'])
        self.stops('python tools/release/may_be_released.py', may.main, [])
        self.programs.does = lambda _: 1
        self.stops('Not every test', may.main, ['run', 'HEAD'])

    def test_the_mark_is_the_one_that_is_given(self) -> None:
        """The workflow writes the mark in the very words that this reads."""
        flow = (PANE / may.FLOW).read_text(encoding='utf-8')
        says = re.search(rf"context='{re.escape(may.READY)}' -f description=\"(.*?)\"", flow)
        assert says is not None
        self.mark['description'] = says[1].replace('$VERSION', NEXT)
        self.assertEqual(may.passed(self.new), (7, VERSION, ''))

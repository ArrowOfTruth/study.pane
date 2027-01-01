"""Tests of tools/release/judged.py: only what a night on main judged counts, by the code."""

import json
import re
import subprocess
from pathlib import Path
from typing import Any, override

import judged
import standards
from standins import PANE, Commits, Programs

REAL = subprocess.run
AT = f'https://github.com/{judged.REPO}/actions/runs/'
SCRIPT = 'tools/release/judged.py'
KEEPS = '.github/coverage.at.last.release.json'
LISTED = '.github/lines.without.a.test.json'
BUILD = 'tools/build/get_program.py'
CVE, GHSA = 'CVE-2026-12345', 'GHSA-2f3g-4h5j-6m7p'


def run(number: int, sha: str, **other: object) -> dict[str, Any]:
    """Return a run of the night, as GitHub lists it."""
    its = {
        'id': number,
        'head_sha': sha,
        'head_branch': 'main',
        'path': judged.FLOW,
        'status': 'completed',
        'conclusion': 'success',
        'html_url': f'{AT}{number}',
    }
    return {**its, **other}


def job(went: str | None, at: str = '2026-12-31T09:40:00Z', name: str = '') -> dict[str, Any]:
    """Return the part of a run that judges, and how it ended."""
    return {'name': name or judged.JOB, 'conclusion': went, 'completed_at': at}


class Judged(Commits):
    """A repo with a release, a commit after it, and the nights of a made-up GitHub."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.instead(judged, PANE=self.at, git=self.git)
        self.instead(judged.repo, PANE=self.at, git=self.git)
        self.write('apps/windows/main.ts', 'one')
        self.write(BUILD, "VERSION = '45.0.0'\nA = 1\n")
        self.write('package-lock.json', '{"packages": {}}')
        self.old = self.commit('feat: the pane', 'v2026.12.30.0835')
        self.write('apps/windows/main.ts', 'two')
        self.write(SCRIPT, 'it asks for it since')
        self.new = self.commit('fix: the pen')
        self.main_is(self.new)
        self.runs: list[dict[str, Any]] = [run(7, self.new)]
        self.jobs: dict[int, list[dict[str, Any]]] = {7: [job('success')]}
        self.kept: list[dict[str, Any]] = []  # what the nights kept, the newest first
        self.has: dict[int, dict[str, Any]] = {}
        self.programs = Programs(self.github)
        self.instead(judged.repo.subprocess, run=self.go)

    def go(self, a: list[str], **how: Any) -> Any:  # noqa: ANN401 - as subprocess.run has it
        """Run Git itself, and GitHub's program as it's made up here."""
        return self.programs.run(a, **how) if a[0] == 'gh' else REAL(a, **how)

    def github(self, words: list[str]) -> str | int:
        """Answer as GitHub does."""
        if '/actions/workflows/tests.yml/runs?branch=main&' in words[-1]:
            return json.dumps({'workflow_runs': self.runs})
        if words[1:3] == ['run', 'download']:
            to = Path(words[words.index('-D') + 1])
            to.mkdir(parents=True)
            (to / judged.KEPT).write_text(json.dumps(self.has[int(words[3])]), encoding='utf-8')
            return ''
        if words[-1].endswith(f'/actions/artifacts?name={judged.NIGHTS}&per_page=100'):
            return json.dumps({'artifacts': self.kept})
        if one := re.search(r'/actions/runs/(\d+)$', words[-1]):
            return json.dumps(next(x for x in self.runs if x['id'] == int(one[1])))
        its = re.search(r'/actions/runs/(\d+)/jobs\?', words[-1])
        return json.dumps({'jobs': self.jobs[int(its[1])]}) if its else 1

    def main_is(self, commit: str) -> None:
        """Set where main is on GitHub."""
        self.git('update-ref', 'refs/remotes/origin/main', commit)

    def test_code_that_a_night_found_good(self) -> None:
        """Then nothing is wrong, for that commit and for every other one of the same code."""
        self.assertEqual(judged.wrong(self.new), '')
        for name, text in (
            ('readme.md', 'words'),
            ('.github/workflows/tests.yml', 'x'),
            (BUILD, "VERSION = '45.0.2'\nA = 1\n"),  # the night can have had newer parts
            ('package-lock.json', '{"packages": {"node_modules/esbuild": {"version": "2"}}}'),
        ):
            self.write(name, text)
            self.assertEqual(judged.wrong(self.commit('build: x')), '', name)

    def test_other_code(self) -> None:
        """What no night has judged is refused, whatever in our own code is another."""
        for name, text in (
            ('apps/windows/main.ts', 'three'),
            ('tests/unit/pane/a.ts', 'a test that is gone, or does less'),
            (BUILD, "VERSION = '45.0.0'\nA = 2\n"),
            (KEEPS, '{"Kotlin": 10}'),  # what it's judged by
            (LISTED, '{"files": {}}'),
            ('apps/windows/icon.png', '\0'),
        ):
            self.git('checkout', '-q', '--detach', self.new)
            self.write(name, text)
            its = self.commit('fix: x')
            self.assertIn('no night has judged', judged.wrong(its), name)
            self.assertIn('--ref main -f kind=night', judged.wrong(its), name)

    def test_only_versions_differ(self) -> None:
        """A night can have newer ones than the commit it's on, and it's the same code then."""
        names = ('libs.txt', 'standards.txt', 'requirements.txt', 'package-lock.json')
        for name in (*names, 'standards.lock.json', 'set.up.json'):
            self.assertEqual(judged.bare(f'a/{name}', b'{"a": "1"}'), b'', name)
        for now, same in (
            ({'type': 'module', 'devDependencies': {'a': '2'}}, True),
            ({'type': 'x', 'devDependencies': {'a': '1'}}, False),
        ):
            was = json.dumps({'type': 'module', 'devDependencies': {'a': '1'}}).encode()
            its = judged.bare('package.json', json.dumps(now).encode())
            self.assertEqual(its == judged.bare('package.json', was), same, now)
        name = 'tools/build/get_program.py'
        was = judged.bare(name, b"VERSION = '1.0'\nx = 1\n")
        self.assertEqual(judged.bare(name, b"VERSION = '1.1'\nx = 1\n"), was)
        self.assertNotEqual(judged.bare(name, b"VERSION = '1.1'\nx = 2\n"), was)

    def test_a_picture(self) -> None:
        """It has no text to look for versions in, and another one is other code."""
        for says, wrong in ((b'\x89PNG\xff', ''), (b'\x89PNG\xfe', 'no night has judged')):
            (self.at / 'apps/windows/icon.png').write_bytes(says)
            its = self.commit('feat: a picture')
            if not wrong:
                self.main_is(its)
                self.runs[0]['head_sha'] = its
            self.assertEqual(judged.wrong(its)[: len(wrong) or None], wrong)

    def test_a_night_that_found_too_little(self) -> None:
        """It's refused, and the newest judgment of the same code counts."""
        self.jobs[7] = [job('failure')]
        self.assertIn(f'too little of this very code: {AT}7', judged.wrong(self.new))
        self.runs.insert(0, run(8, self.new))
        self.jobs[8] = [job('success', '2027-01-01T09:40:00Z')]
        self.assertEqual(judged.wrong(self.new), '')
        self.jobs[7] = [job('failure', '2027-01-02T09:40:00Z')]  # it was started once more
        self.assertIn('too little', judged.wrong(self.new))

    def test_a_night_that_judged_nothing(self) -> None:
        """One where something failed before, one that still runs, and one with nothing new."""
        self.runs[0]['conclusion'], self.jobs[7] = 'failure', [job('skipped')]
        self.assertIn('gh run rerun 7 --failed', judged.wrong(self.new))
        self.runs[0].update(status='in_progress', conclusion=None)
        for its in ([], [job(None)]):
            self.jobs[7] = its
            self.assertIn(f'still runs: {AT}7', judged.wrong(self.new))
        self.runs[0].update(status='completed', conclusion='success')
        self.jobs[7] = [job('skipped')]
        self.assertIn('--ref main -f kind=night', judged.wrong(self.new))
        self.jobs[7] = [job('success', name='another part')]
        self.assertIn('no night has judged', judged.wrong(self.new))
        self.runs.append(run(6, self.new))
        self.jobs[6] = [job('success')]
        self.assertEqual(judged.wrong(self.new), '', 'the night before judged it')

    def test_what_is_no_night_on_main(self) -> None:
        """A run on a branch, where the workflow can be another, and one of another workflow."""
        for other in (
            {'head_branch': BUILD},
            {'path': '.github/workflows/other.yml'},
            {'head_sha': 'f' * 40},
        ):
            self.runs = [run(7, self.new, **other)]
            self.assertIn('no night has judged', judged.wrong(self.new), other)
        self.runs = [run(7, self.new, path=f'{judged.FLOW}@main')]
        self.assertEqual(judged.wrong(self.new), '')
        self.main_is(self.old)  # then it ran on a tag that's called main
        self.assertIn('no night has judged', judged.wrong(self.new))

    def test_a_mark_by_hand_is_nothing(self) -> None:
        """No mark on a commit is asked for at all, so nobody can set one."""
        self.runs = []
        self.assertIn('no night has judged', judged.wrong(self.new))
        judged.wrong(self.old)
        self.assertEqual(self.programs.with_('statuses'), [])
        self.assertEqual({x[1] for x in self.programs.ran}, {'api'})

    def test_a_github_that_does_not_answer(self) -> None:
        """Then it isn't known, so it's refused."""
        self.programs.does = lambda _: 1
        self.assertIn('no night has judged', judged.wrong(self.new))

    def test_since_which_release(self) -> None:
        """Since the last one that was judged, so what went out without it is judged later."""
        self.assertEqual(judged.since('HEAD'), 'v2026.12.30.0835', 'its final pass measured it')
        self.git('tag', 'v2026.12.31.1000')
        self.assertEqual(judged.since('HEAD'), 'v2026.12.31.1000')
        self.write('apps/windows/main.ts', 'three')
        self.commit('fix: a\n\nUrgent: a stroke', 'v2026.12.31.1200')
        self.assertEqual(judged.since('HEAD'), 'v2026.12.31.1000', 'nobody judged the urgent one')
        self.jobs[7] = [job('failure')]
        self.assertEqual(judged.since('HEAD'), 'v2026.12.30.0835')
        self.git('tag', '-d', 'v2026.12.30.0835')
        self.stops('No release before', judged.since, 'HEAD')

    def nights(self, *numbers: int, **other: object) -> None:
        """Make up nights with these numbers, each with what it kept, the newest first."""
        self.runs = [run(n, self.new, event='workflow_dispatch', **other) for n in numbers]
        self.kept = [{'expired': False, 'workflow_run': {'id': n}} for n in numbers]
        self.has = {n: {'commit': self.new, 'missed': {'a.ts': [[n, 'x']]}} for n in numbers}

    def earlier(self, before: str = '') -> list[str]:
        """Return the addresses of the nights that count before this run."""
        file = self.folder / 'its/nights.json'
        judged.main(['nights', str(file), *([before] if before else [])])
        its = json.loads(file.read_text(encoding='utf-8'))
        for x in its:
            self.assertEqual(x['missed'], {'a.ts': [[int(x['url'].rsplit('/')[-1]), 'x']]})
        return [x['url'].removeprefix(AT) for x in its]

    def test_what_the_last_nights_missed(self) -> None:
        """The last three before this one, the newest first, wherever the list has them."""
        self.nights(9, 8, 5, 7, 6)
        self.assertEqual(self.earlier(), ['9', '8', '7'])
        self.assertEqual(self.earlier('9'), ['8', '7', '6'], 'not its own first try')
        self.assertEqual(self.earlier('6'), ['5'], 'nor a later one')
        self.kept[1]['expired'] = True
        self.assertEqual(self.earlier('9'), ['7', '6', '5'])

    def test_a_made_up_night(self) -> None:
        """What a run on a branch kept, on a tag, or of another workflow or start, is nothing."""
        for other in (
            {'head_branch': BUILD},
            {'path': '.github/workflows/other.yml'},
            {'head_sha': 'f' * 40},
            {'event': 'push'},
        ):
            self.nights(7)
            self.runs[0].update(other)
            self.assertEqual(self.earlier(), [], other)
        self.nights(7)
        self.has[7]['commit'] = self.old
        self.assertEqual(self.earlier(), [], 'it says another commit than it ran on')
        self.nights(7)
        self.assertEqual(self.earlier(), ['7'])
        self.main_is(self.old)
        self.assertEqual(self.earlier(), [], 'it ran on a tag called main')

    def test_nights_that_cannot_be_asked_for(self) -> None:
        """Then none is known, which counts no line as covered. Nor is any before a gap."""
        self.nights(8, 7, 6)
        its = self.github
        for one in ('download 7', 'runs/7'):
            self.programs.does = lambda words, one=one: 1 if one in ' '.join(words) else its(words)
            self.assertEqual(self.earlier(), ['8'], 'the one before could have missed it')
        self.programs.does = lambda _: 1
        self.assertEqual(self.earlier(), [])

    def test_what_cannot_wait(self) -> None:
        """A footer since the last release says so, and one from before it doesn't."""
        self.assertFalse(judged.cannot_wait(self.new))
        for footer in ('Urgent: what you write', 'Security: a page could read a file'):
            self.git('checkout', '-q', '--detach', self.new)
            self.assertTrue(judged.cannot_wait(self.commit(f'fix: a\n\n{footer}')))
        self.git('tag', 'v2026.12.31.1200')
        self.assertFalse(judged.cannot_wait(self.commit('fix: b')))
        self.git('tag', '-d', 'v2026.12.31.1200', 'v2026.12.30.0835')
        self.assertFalse(judged.cannot_wait('HEAD'), 'the very first')

    def goes(self, message: str) -> bool:
        """Say whether a release with this commit goes out without a night."""
        self.git('checkout', '-q', '--detach', self.new)
        return judged.goes_without(self.commit(message))

    def test_what_goes_without_a_night(self) -> None:
        """What's urgent, a fault of our own, and a newer part that corrects a known flaw."""
        self.assertFalse(self.goes('fix: a'))
        for footer in (
            'Urgent: what you write',
            'Security: a page could read a file',
            f'Security: Electron, from 1 to 2: it corrects a security fault: {CVE}, {GHSA}',
            f'Security: a:b, from 1 to 2: it corrects a security fault: {GHSA}',
            f'Security: E, from 1 to 2: its notes say "Fix for {CVE}.", which counts as security',
        ):
            self.assertTrue(self.goes(f'fix: a\n\n{footer}'), footer)
        self.git('tag', 'v2026.12.31.1200')
        self.assertFalse(judged.goes_without(self.commit('fix: b')), 'it went out')
        self.git('tag', '-d', 'v2026.12.31.1200', 'v2026.12.30.0835')
        self.assertFalse(judged.goes_without('HEAD'), 'the very first')

    def test_a_newer_part_without_a_known_flaw_waits(self) -> None:
        """Also with a number anywhere but where GitHub's list or the notes have it."""
        part = 'Security: Electron, from 1 to 2: '
        for says in (
            f"{part}it can't be told what it corrects, so it counts as security",
            f'{part}its notes say "Updated Chromium to 1.", which counts as security',
            f'{part}it comes after 1.5, which was left out: no security, as {CVE} is in it',
            f"{part}it can't be told what it corrects ({CVE}), so it counts as security",
            f'{part}it corrects a security fault: CVE-2026-1',  # too short to be one
            f'{part}it corrects a security fault: the one of CVE',
            f'{part}its notes say "X{CVE}", which counts as security',
            f'{part}its notes say "A menu.", which counts as security, unlike {CVE}',
            f'{part}{CVE}',
            f"{part}it can't be told what it corrects,\n so it counts as security",
        ):
            self.assertFalse(self.goes(f'build: the newest versions, for {CVE}\n\n{says}'), says)
            self.assertFalse(self.goes(f'build: a\n\nIt has {CVE}.\n\n{says}\nRefs: {CVE}'), says)
            self.assertTrue(judged.cannot_wait('HEAD'), 'the day between two is another matter')
            self.assertTrue(self.goes(f'build: a\n\n{says}\nSecurity: a page could read a file'))

    def test_commands(self) -> None:
        """It says it, and what the judge goes by. An error when no night found it good."""
        judged.main(['since'])
        judged.main(['HEAD'])
        said = self.printed.getvalue()
        self.assertTrue(said.startswith('v2026.12.30.0835\n'), said)
        self.assertIn('A night found that the tests reach enough of this very code.', said)
        self.runs = []
        self.stops('no night has judged', judged.main, ['HEAD'])
        self.stops('python tools/release/judged.py', judged.main, [])

    def test_the_workflow_has_that_part(self) -> None:
        """The night's workflow names it so, and judges since what this says."""
        flow = (PANE / judged.FLOW).read_text(encoding='utf-8')
        part = flow[flow.index('\n  coverage:') : flow.index('\n  all:')]
        self.assertIn(f"    name: '{judged.JOB}'\n", part)
        self.assertEqual(flow.count(judged.JOB), 1)
        self.assertIn('since=$(python3 tools/release/judged.py since)', part)
        self.assertEqual(judged.JUDGES, (standards.RECORD, standards.LISTED), 'what it goes by')
        # and it looks at the nights before, and keeps its own also when it finds a fault
        self.assertIn(f'judged.py nights "$PANE_AWAY/covered/{standards.NIGHTS}"', part)
        self.assertIn(f'tonight=(--tonight {judged.KEPT})', part)
        self.assertIn(f'          name: {judged.NIGHTS}\n          path: {judged.KEPT}\n', part)
        self.assertIn(f"if: ${{{{ !cancelled() && hashFiles('{judged.KEPT}') != '' }}}}", part)
        self.assertEqual(flow.count(judged.NIGHTS), 1, 'no other part keeps one')
        self.assertEqual(judged.LAST, standards.LAST)

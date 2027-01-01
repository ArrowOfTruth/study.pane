"""Tests of the release's workflow: nothing but a push to release can release anything.

This looks at every workflow as text, the way test_github.py does. What the scripts themselves
refuse is in test_package.py and test_may_be_released.py.
"""

import os
import re
import subprocess
import sys
import unittest
from typing import ClassVar

import github
from standins import PANE, Case

FLOWS = PANE / '.github/workflows'
STARTS = '\non:\n  push:\n    branches: [release]\npermissions:'
GUARD = "    if: github.event_name == 'push' && github.ref == 'refs/heads/release'\n"
TESTS, STARTER, RELEASE = github.FULL, github.STARTER, github.RELEASES[0]
NIGHT = 'agents.main.nightly.start.all.tests.yml'
# a practice release waits for Approve as well, in an environment of its own, which has no key
PRACTICE = '    environment: practice-release\n'
# what only the one job that releases may have or do
ALONE = (
    'contents: write',
    'secrets.',
    'environment:',
    'package.py release',
    'pictures.py send',
    'gh release',
)


def parts(flow: str) -> dict[str, str]:
    """Return the text of each job, by its name, and what comes before them as ''."""
    top, inside = flow.split('\njobs:\n', 1)
    its = re.split(r'(?m)^  (?=[\w-]+:)', inside)[1:]
    return {'': top, **{x.split(':', 1)[0]: x for x in its}}


def ways_in(flows: dict[str, str]) -> list[str]:
    """Return every way in which these workflows could release something without a push to release.

    flows: each one's text, by its name. A comment counts as well, so none can hide anything.
    """
    out: list[str] = []
    if STARTS not in flows[RELEASE]:
        out.append(f'{RELEASE} starts at something else than a push to release')
    for name, flow in flows.items():
        out += [
            f'{name} has "{x}" in {job or "its top"}'
            for job, text in parts(flow).items()
            for x in ALONE
            if x in (text.replace(PRACTICE, '') if (name, job) == (TESTS, 'practice') else text)
            and (name, job) != (RELEASE, 'release')
        ]
        top = parts(flow)['']
        if re.search(r'(?m)^  (pull_request_target|workflow_run|repository_dispatch):', top):
            out.append(f'{name} starts at what others can do')
    if re.search(r'(?m)^  push:', parts(flows[TESTS])['']):
        out.append(f'{TESTS} starts at a push')
    release = parts(flows[RELEASE])['release']
    for x in (GUARD, '    needs: ready\n', '    environment: packages\n'):
        if x not in release:
            out.append(f'the job that releases lacks "{x.strip()}"')
    if re.search(r'always\(\)|cancelled\(\)|failure\(\)|continue-on-error', flows[RELEASE]):
        out.append('it goes on after something failed')
    return out


def misread(flow: str) -> list[str]:
    """Return the names and values in a workflow that YAML takes for true or false.

    GitHub then knows no input that's called so, and refuses a run that gives it. true and false
    themselves are meant as a value, but never as a name or a choice. The on at the top is
    GitHub's own.
    """
    word = 'yes|no|on|off|true|false'
    names = re.findall(rf'(?im)^(?: +(?:- )?({word})|(yes|no|off|true|false)) *:', flow)
    values = re.findall(r'(?im)^ *(?:- )?[\w-]+: +(yes|no|on|off|y|n) *(?:#.*)?$', flow)
    ones = re.findall(rf'(?im)^ +- +({word}|y|n) *(?:#.*)?$', flow)
    lists = re.findall(r'(?m)^ *(?:- )?[\w-]+: +\[(.*)\]', flow)
    inside = [x.strip() for one in lists for x in one.split(',')]
    inside = [x for x in inside if re.fullmatch(f'{word}|y|n', x, re.IGNORECASE)]
    return [*(x or y for x, y in names), *values, *ones, *inside]


def takes_the_default(code: dict[str, str]) -> list[str]:
    """Return the files that go by the default branch of the repo, whatever it's called.

    A run that's started without the name of a branch is one on the default branch.
    """
    out = []
    for name, text in code.items():
        starts = re.findall(r"""workflow',? '?run(?:.*\n){0,2}|gh workflow run.*""", text)
        if re.search(r'origin/HEAD|default_branch|defaultBranch', text) or any(
            '--ref' not in x and not x.endswith(NIGHT) for x in starts
        ):
            out.append(name)
    return out


class Scripts(Case):
    """The scripts that a release goes through."""

    def test_each_starts_and_says_what_it_does(self) -> None:
        """Each is started as a program, in a way that does nothing but say what it's for."""
        for name in (
            'tools/build/installed.py',
            'tools/release/changelog.py',
            'tools/release/may_be_released.py',
            'tools/release/offer.py',
        ):
            p = subprocess.run(
                [sys.executable, str(PANE / name), '--help'],
                capture_output=True,
                encoding='utf-8',
                check=False,
            )
            self.assertEqual((p.returncode, p.stdout), (1, ''), name)
            self.assertIn(f'python {name}', p.stderr)


class Flow(Case):
    """The workflows as they are, and with one fault planted after another."""

    flows: ClassVar = {f.name: f.read_text(encoding='utf-8') for f in FLOWS.glob('*.yml')}

    def test_there_is_no_other_way_in(self) -> None:
        """Nobody releases by hand, by a push to main or another branch, a tag, or a schedule."""
        self.assertLessEqual({TESTS, RELEASE}, set(self.flows))
        self.assertEqual(ways_in(self.flows), [])

    def test_no_name_is_read_as_true_or_false(self) -> None:
        """An input called yes was one GitHub didn't know, so no run could be given it."""
        files = [*(PANE / '.github').rglob('*.yml')]
        self.assertGreater(len(files), len([*FLOWS.glob('*.yml')]), 'the actions too')
        for file in files:
            self.assertEqual(misread(file.read_text(encoding='utf-8')), [], file)
        flow = (FLOWS / TESTS).read_text(encoding='utf-8')
        for was, now, word in (
            ('      ask:', '      yes:', 'yes'),
            ('      ask:', '      Off :', 'Off'),
            (', rehearsal]', ', yes]', 'yes'),
            ('        default: asked', '        default: no # why', 'no'),
            ('        type: choice\n', '        type: choice\n        - on\n', 'on'),
        ):
            self.assertIn(was, flow)
            self.assertEqual(misread(flow.replace(was, now, 1)), [word], now)

    def test_what_checks_the_changelog_has_the_history(self) -> None:
        """It's written from the commits and tags, which GitHub leaves out unless it's asked."""
        its = {
            k: x for k, x in parts(self.flows[TESTS]).items() if k and 'fetch-depth: 0' not in x
        }
        for what in ('github.py own', 'run.py local linux', 'offer.py'):
            self.assertIn(what, self.flows[TESTS])
            self.assertEqual([k for k, x in its.items() if what in x], [], what)

    def test_a_commit_to_be_released_keeps_its_versions(self) -> None:
        """Whatever takes newer versions first asks whether this run may."""
        action = (PANE / '.github/actions/latest/action.yml').read_text(encoding='utf-8')
        takes = [x for x in action.splitlines() if re.search(r'updates\.py (latest|set-up)', x)]
        self.assertEqual(len(takes), 2)
        for x in takes:
            self.assertIn('[ "$TAKE" != true ] || ', x)
        self.assertEqual(action.count("TAKE: '${{ inputs.take }}'"), 2)

    def test_two_installers_are_made_side_by_side_only_with_the_parts_there(self) -> None:
        """Two that get the installer maker's parts at once take them away from each other."""
        steps = re.split(r'\n {6}- name: ', self.flows[TESTS])
        its = next(x for x in steps if 'package.py windows packages' in x)
        self.assertIn("KEPT: '${{ steps.maker.outputs.cache-hit }}'", its)
        self.assertRegex(its, r'\[ "\$KEPT" = true \] \|\| older')
        self.assertRegex(its, r'\[ "\$KEPT" != true \] \|\| \{ older & ')
        kept = [x for x in steps if '\n        id: maker\n' in x]
        self.assertEqual(['installer-maker-' in x for x in kept], [True])

    def test_every_planted_way_in_is_found(self) -> None:
        """Each of these would let something out that nobody said yes to."""
        plants = (
            (RELEASE, 'branches: [release]', 'branches: [release, main]'),
            (RELEASE, 'branches: [release]', "branches: ['release/**']"),
            (RELEASE, 'branches: [release]', 'branches: [release]\n    tags: [v*]'),
            (RELEASE, '\non:\n', '\non:\n  workflow_dispatch:\n'),
            (RELEASE, '\non:\n', "\non:\n  schedule:\n    - cron: '1 1 * * *'\n"),
            (RELEASE, GUARD, ''),
            (RELEASE, GUARD, GUARD.replace('if: ', 'if: always() || ')),
            (RELEASE, '    needs: ready\n', ''),
            (RELEASE, '    environment: packages\n', ''),
            (RELEASE, '  contents: read #', '  contents: write #'),
            (TESTS, '\non:\n', '\non:\n  push:\n    branches: [main]\n'),
            (TESTS, '\non:\n', '\non:\n  pull_request_target:\n'),
            (TESTS, '\n  gate:', '\n  out:\n    environment: packages\n\n  gate:'),
            (TESTS, '\n  gate:', f'\n  out:\n{PRACTICE}\n  gate:'),
            (TESTS, PRACTICE, '    environment: packages\n'),
            (TESTS, '\n  gate:', '\n  out:\n    permissions:\n      contents: write\n\n  gate:'),
            (TESTS, '\n  gate:', '\n  out:\n    run: gh release create v1\n\n  gate:'),
        )
        for name, was, now in plants:
            with self.subTest(now):
                self.assertIn(was, self.flows[name])
                other = {**self.flows, name: self.flows[name].replace(was, now, 1)}
                self.assertNotEqual(ways_in(other), [])

    def test_the_night_is_mains_own(self) -> None:
        """The timer is the default branch's, and all that a night is comes from main."""
        its = parts(self.flows[NIGHT])
        self.assertIn('permissions: {}', its[''])
        starts = f'gh workflow run {STARTER} -R "$GITHUB_REPOSITORY" --ref main -f kind=night\n'
        self.assertIn(starts, its['start'])
        self.assertIn('    if: ${{ !cancelled() }}\n', its['start'])
        self.assertEqual(re.findall(r'(?m)^ +([a-z-]+): write', self.flows[NIGHT]), ['actions'])
        self.assertIn('actions: write', its['start'])
        self.assertIn('          ref: main\n', its['keep'])
        for name, flow in self.flows.items():
            if name != NIGHT:
                self.assertNotIn('schedule', parts(flow)[''], name)
        said = parts(self.flows[TESTS])['']
        self.assertIn(github.NIGHT, said)

    def test_the_starter_passes_on_what_it_was_given(self) -> None:
        """It takes the same as the workflow with the tests, and has no right but to start it."""
        its, tests = self.flows[STARTER], self.flows[TESTS]
        given = [re.findall(r'\n    inputs:\n(?: {6}.*\n)+', x) for x in (its, tests)]
        self.assertEqual(given[0], given[1])
        self.assertEqual(len(given[0]), 1)
        self.assertIn('permissions: {}', parts(its)[''])
        self.assertEqual(re.findall(r'(?m)^ {6}([a-z-]+): (?:write|read)\b', its), ['actions'])
        self.assertNotIn(github.NIGHT, its, 'its own run is none of the night')
        # so the run that it starts is of tests.yml, which is what the mark has to lead to
        self.assertEqual(github.may_be_released.FLOW, f'.github/workflows/{TESTS}')

    def starts(self, kind: str, *, at: str) -> tuple[int, list[str]]:
        """Run the starter's own step with a made-up git and gh. Return its end, and gh's words."""
        script = self.flows[STARTER].split('        run: |\n', 1)[1].replace('\n          ', '\n')
        asked = self.put(f'{kind}.{at}.txt')
        made_up = (
            f'git() {{ echo "{at}	refs/heads/fix/t7-the-pen"; }}\n'
            f"gh() {{ printf '%s\\n' \"$@\" > '{asked.as_posix()}'; }}\n"
        )
        env = {
            **os.environ,
            'GITHUB_SERVER_URL': 'https://github.com',
            'GITHUB_REPOSITORY': github.REPO,
            'GITHUB_REF': 'refs/heads/fix/t7-the-pen',
            'GITHUB_REF_NAME': 'fix/t7-the-pen',
            'GITHUB_SHA': 'a' * 40,
            'KIND': kind,
            'WHAT': 'test all: "the pen" & $HOME',
            'ASK': '{"app": true}',
        }
        words = ['bash', '-e', '-c', made_up + script.lstrip()]
        p = subprocess.run(words, env=env, capture_output=True, check=False)
        return p.returncode, asked.read_text(encoding='utf-8').splitlines()

    @unittest.skipIf(os.name == 'nt', "it is for the shell of GitHub's Linux")
    def test_each_kind_gets_through_the_starter(self) -> None:
        """Every word is the same, on the same branch, while that is at the same commit."""
        kinds = re.findall(r'options: \[(.*)\]', self.flows[TESTS])[0].split(', ')
        self.assertEqual(kinds, ['asked', 'final', 'night', 'rehearsal'])
        for kind in kinds:
            wants = [
                *('workflow', 'run', TESTS, '-R', github.REPO, '--ref', 'fix/t7-the-pen'),
                *('-f', f'kind={kind}', '-f', 'what=test all: "the pen" & $HOME'),
                *('-f', 'ask={"app": true}'),
            ]
            self.assertEqual(self.starts(kind, at='a' * 40), (0, wants))
            moved = (0, wants) if kind == 'night' else (1, [])
            self.assertEqual(self.starts(kind, at='b' * 40), moved, 'the night is of any main')
            self.assertEqual(self.starts(kind, at=''), moved, 'GitHub gave no answer')

    def test_what_a_new_branch_begins_with(self) -> None:
        """The night keeps it by the same names as the tests look for it."""
        its, tests = parts(self.flows[NIGHT])['keep'], parts(self.flows[TESTS])['made-up']
        for x in (
            '          path: made.up\n',
            '          enableCrossOsArchive: true\n',
            '      PANE_MADE_UP: made.up\n',
        ):
            self.assertIn(x, its)
            self.assertIn(x, tests)
        self.assertIn("key: 'made-up-${{ steps.made.outputs.made }}'", its)
        self.assertIn("key: 'made-up-${{ needs.plan.outputs.made }}'", tests)
        self.assertEqual(its.count("keep: 'true'"), 2)

    def test_nothing_takes_the_default_branch_for_main(self) -> None:
        """GitHub's default branch is release or main, so each branch is called by its name."""
        code = [*FLOWS.glob('*.yml'), *(PANE / '.github/actions').rglob('*.yml')]
        for at in ('build', 'common', 'release', 'environments'):
            code += (PANE / 'tools' / at).rglob('*.py')
        self.assertGreater(len(code), 20)
        self.assertEqual(takes_the_default({f.name: f.read_text('utf-8') for f in code}), [])
        for bad in (
            "git('merge-base', 'HEAD', 'origin/HEAD')",
            "api('')['default_branch']",
            'run: gh workflow run tests.yml -f kind=night',
            "gh('workflow', 'run', 'tests.yml')",
        ):
            self.assertEqual(takes_the_default({'a': bad}), ['a'], bad)

    def test_what_goes_out_is_what_was_tested(self) -> None:
        """Both the release and its rehearsal go through the same steps, and build nothing."""
        ready = (PANE / '.github/actions/ready/action.yml').read_text(encoding='utf-8')
        its = '        uses: ./.github/actions/ready\n'
        self.assertIn(its, parts(self.flows[RELEASE])['ready'])
        self.assertIn(its, parts(self.flows[TESTS])['rehearsal'])
        self.assertLess(ready.index('may_be_released.py "$GITHUB_SHA"'), ready.index('download'))
        self.assertIn("take: 'false'", ready)
        for text in (ready, self.flows[RELEASE]):
            self.assertNotRegex(text, r'package\.py windows|build_app\.py --out|updates\.py')
        for x in ALONE:
            self.assertNotIn(x, ready)

    def test_a_job_that_was_started_again(self) -> None:
        """One name is one file, the last attempt's. Only failed tries are kept from every one.

        gh and actions/download-artifact take one of two with the same name, and not always the
        newer. It would be a package that nothing was tested on, or a failed try that nobody sees.
        """
        texts = [x.read_text(encoding='utf-8') for x in sorted(PANE.glob('.github/**/*.yml'))]
        steps = [x for t in texts for x in re.split(r'\n +- name: ', t) if 'upload-artifact@' in x]
        self.assertGreater(len(steps), 15)
        for step in steps:
            name = re.findall(r'\n +name: (.*)', step)[0].strip("'")
            wants = not name.startswith('failed-tests.')
            self.assertEqual(bool(re.search(r'\n +overwrite: true\b', step)), wants, name)

    def test_both_wait_for_approve_the_same_way(self) -> None:
        """The job that waits says so by its name, and that somebody approved is looked at first.

        What it's for and what's in it is in the run's summary before that, since a job that waits
        has none yet.
        """
        ready = (PANE / '.github/actions/ready/action.yml').read_text(encoding='utf-8')
        self.assertIn('echo "$APPROVE"; echo; cat ready.md; } >> "$GITHUB_STEP_SUMMARY"', ready)
        for flow, before, waits, where in (
            (RELEASE, 'ready', 'release', 'packages'),
            (TESTS, 'rehearsal', 'practice', 'practice-release'),
        ):
            its = parts(self.flows[flow])
            self.assertRegex(its[before], r'\n {10}approve: .*Approve.*Reject')
            self.assertIn("version: '${{ steps.ready.outputs.version }}'", its[before])
            name = re.findall(r'\n    name: ["\'](.*)["\']\n', its[waits])[0]
            self.assertTrue(name.startswith(github.WAITS), name)
            self.assertTrue(name.endswith(f'${{{{ needs.{before}.outputs.version }}}}'), name)
            self.assertIn(f'\n    needs: {before}\n', its[waits])
            steps = re.split(r'\n {6}- name: ', its[waits])
            looks = f'github.py approved {where}'
            first = next(i for i, x in enumerate(steps) if x.endswith(looks))
            self.assertNotRegex(''.join(steps[:first]), r'secrets\.|--sign|sign: |gh release')

    def test_an_older_release_that_waits_is_ended(self) -> None:
        """Before anything else, and never one that goes out already: only that job is alone."""
        its = parts(self.flows[RELEASE])
        self.assertIn('run: python tools/release/github.py older\n', its['older'])
        self.assertIn('      actions: write #', its['older'])
        self.assertIn('\n    needs: older\n', its['ready'])
        alone = '    concurrency:\n      group: release\n      cancel-in-progress: false'
        self.assertIn(alone, its['release'])
        self.assertNotIn('\nconcurrency:', self.flows[RELEASE], 'a newer one could not begin')
        self.assertEqual(self.flows[RELEASE].count('actions: write'), 1)

    def test_an_approval_after_days(self) -> None:
        """All that the last job needs is there for 14 days, and later it says what to do."""
        ready = (PANE / '.github/actions/ready/action.yml').read_text(encoding='utf-8')
        kept = r'name: {}\n +path: \w+\n(?: +overwrite: .*\n)? +retention-days: 14\b'
        self.assertRegex(ready, kept.format('ready-to-go-out'))
        self.assertRegex(self.flows[TESTS], kept.format('what-a-release-puts-out'))
        for text in (ready, parts(self.flows[RELEASE])['release']):
            self.assertRegex(text, r'gh run download .* \|\| \{ echo "::error::.*14 days.* final')
        self.assertNotIn('actions/download-artifact', self.flows[RELEASE])

    def test_a_missing_key_stops_it(self) -> None:
        """Without the key nothing is signed, and nothing is passed over in silence."""
        its = parts(self.flows[RELEASE])['release']
        self.assertRegex(its, r'\[ -n "\$KEY" \] \|\| \{ echo "[^"]+"; exit 1; \}')
        self.assertLess(its.index('rm -rf "$PANE_KEYS"'), its.index('package.py release'))

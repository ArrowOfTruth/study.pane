"""Tests of the job on GitHub that signs the app: it installs only what signing needs."""

import re
from typing import override

from repo import PANE
from standins import Case

GITHUB = PANE / '.github'


def steps(text: str) -> list[str]:
    """Return the steps of a job, or of an action."""
    return re.sub(r'(?m)^ +- (?=name: )', '\f', text.split('steps:\n', 1)[1]).split('\f')[1:]


class Signing(Case):
    """The only job that is given the key."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.jobs = [
            job
            for flow in sorted((GITHUB / 'workflows').glob('*.yml'))
            for job in re.split(
                r'(?m)^  (?=[\w-]+:)', flow.read_text(encoding='utf-8').split('\njobs:\n', 1)[1]
            )[1:]
        ]
        self.job = steps(next(j for j in self.jobs if 'secrets.PANE_KEY' in j))
        self.android = steps(
            (GITHUB / 'actions/android/action.yml').read_text(encoding='utf-8'),
        )

    def step(self, what: str) -> str:
        """Return the one step of the job with this in it."""
        (its,) = [s for s in self.job if what in s]
        return its

    def test_only_one_job_has_the_key(self) -> None:
        """Only one job has the key, and only in the step that signs."""
        self.assertEqual(sum('secrets.' in j for j in self.jobs), 1)
        self.assertIn('--sign', self.step('secrets.PANE_KEY'))

    def test_no_checkout_keeps_the_token(self) -> None:
        """No checkout keeps the token, and what pushes is given it for that step."""
        for job in self.jobs:
            for s in steps(job):
                if 'actions/checkout@' in s:
                    self.assertIn('persist-credentials: false', s)
        self.assertIn('GH_TOKEN: ${{ github.token }}', self.step('pictures.py send'))

    def test_only_what_signing_needs_is_installed(self) -> None:
        """Only Python, Java, and Android's build tools: nothing that others made for the tests."""
        self.assertIn("node: 'false'", self.step('./.github/actions/latest'))
        self.assertIn("sign: 'true'", self.step('./.github/actions/android'))
        for s in self.job:
            self.assertNotRegex(s, r'\b(pip|npm|npx)\b|actions/cache/restore@')
        self.assertNotIn('lint:', self.step('./.github/actions/android'))  # it's off by itself
        skipped = ("inputs.sign != 'true'", "if: inputs.lint == 'true'")
        left = [s for s in self.android if not any(x in s for x in skipped)]
        for s in left:
            self.assertNotRegex(s, r'\bpip\b|actions/cache/')
        (tools,) = [s for s in left if 'sdkmanager' in s]
        self.assertRegex(tools, r'"\$SIGN" = true \] \|\|[^\n]* --libs')
        (parts,) = [s for s in left if 'parts=' in s]
        self.assertRegex(parts, r'"\$SIGN" != true \] \|\| parts="\$\{tools/\\//;\}"\n')

    def test_what_was_kept_can_be_unpacked(self) -> None:
        """Android's folders are made the user's before what an earlier run kept goes in them."""
        whose = next(i for i, s in enumerate(self.android) if 'sudo chown -R' in s)
        (kept,) = [i for i, s in enumerate(self.android) if 'actions/cache/restore@' in s]
        self.assertLess(whose, kept)
        (paths,) = [s for s in self.android if 'paths=' in s]
        for part in set(re.findall(r'\$ANDROID_HOME/([a-z-]+)"', paths)):
            self.assertIn(f' {part}', self.android[whose])

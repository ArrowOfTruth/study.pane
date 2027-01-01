"""Tests of tools/release/offer.py: when a release is offered, and what can be told of a part."""

import datetime as dt
import json
from typing import override
from urllib.parse import quote

import offer
from standins import Commits, Site

API = 'https://api.github.com/'
NOTES = f'{API}repos/electron/electron/releases?per_page=100'
ELECTRON = ('Electron', '45.0.0', '45.0.2')
CORE = ('androidx.core:core', '1.0.0', '1.1.0')
ESBUILD = ('esbuild', '0.25.0', '0.26.0')
CVE, GHSA = 'CVE-2026-12345', 'GHSA-2f3g-4h5j-6m7p'
# the day of the last release, and 6 and 7 days after it
SAME_DAY, SIXTH, SEVENTH = (dt.date(2026, 12, 2 + n) for n in (0, 6, 7))


def listed(kind: str, name: str) -> str:
    """Return where GitHub's list of faults has a version of a part."""
    return f'{API}advisories?per_page=100&ecosystem={kind}&affects={quote(name, safe="")}'


def fault(cve: str | None, ghsa: str = 'GHSA-1') -> dict[str, str | None]:
    """Return a fault, as that list has it."""
    return {'cve_id': cve, 'ghsa_id': ghsa}


def notes(**its: str | None) -> str:
    """Return Electron's versions, with what's new in each: v45_0_1='* a line'."""
    return json.dumps([{'tag_name': k.replace('_', '.'), 'body': v} for k, v in its.items()])


class Corrects(Commits):
    """What can be told of a newer part, from a made-up GitHub."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.site = Site(
            {
                listed('npm', 'electron@45.0.0'): '[]',
                listed('npm', 'electron@45.0.2'): '[]',
                listed('maven', 'androidx.core:core@1.0.0'): '[]',
                listed('maven', 'androidx.core:core@1.1.0'): '[]',
                NOTES: notes(v45_0_0='', v45_0_1='* Fixed a menu.', v45_0_2='* A faster start.'),
            }
        )
        self.instead(offer.updates.urllib.request, urlopen=self.site.urlopen)
        self.instead(offer.updates, HELD=self.folder / 'held.json')

    def test_a_fault_that_the_list_knows(self) -> None:
        """One the old version has and the new one hasn't. One that both have isn't corrected."""
        its = [fault('CVE-2026-2'), fault(None, 'GHSA-9'), fault('CVE-2026-1')]
        self.site.has[listed('npm', 'electron@45.0.0')] = json.dumps(its)
        self.site.has[listed('npm', 'electron@45.0.2')] = json.dumps(its[:1])
        self.assertEqual(
            offer.corrects(*ELECTRON), 'it corrects a security fault: CVE-2026-1, GHSA-9'
        )
        self.site.has[listed('maven', 'androidx.core:core@1.0.0')] = json.dumps(its[:1])
        self.assertIn('CVE-2026-2', offer.corrects(*CORE))

    def test_what_electrons_notes_say(self) -> None:
        """Newer Chromium, or a correction from it, in any version between. The rest can wait."""
        self.assertEqual(offer.corrects(*ELECTRON), '')
        line = 'Backported fixes from upstream Chromium.'
        self.site.has[NOTES] = notes(
            v45_0_0='* Updated Chromium to 1.', v45_0_1=f'* {line} [#1](x)', v45_0_2='* A menu.'
        )
        self.assertEqual(
            offer.corrects(*ELECTRON), f'its notes say "{line}", which counts as security'
        )
        self.site.has[NOTES] = notes(
            v45_0_0='', v45_0_2='* A menu.', v45_0_1_beta_1='* Updated Node.js.'
        )
        self.assertEqual(offer.corrects(*ELECTRON), '', "a beta isn't one we'd have taken")

    def test_a_line_that_names_a_flaw_comes_first(self) -> None:
        """That one is what a release can go by, so it's the one that's said."""
        self.site.has[NOTES] = notes(
            v45_0_0='', v45_0_1='* Updated Chromium to 1.', v45_0_2=f'* Fix for {CVE}. [#1](x)'
        )
        self.assertIn(f'say "Fix for {CVE}."', offer.corrects(*ELECTRON))

    def test_what_cannot_be_told_counts_as_security(self) -> None:
        """No notes, notes with nothing in them, a library, and a GitHub that doesn't answer."""
        self.assertIn('counts as security', offer.corrects(*CORE))
        for its in (
            notes(v45_0_1='', v45_0_2='* A menu.'),  # the older one is off the page
            notes(v45_0_0='', v45_0_1='* A menu.'),
            notes(v45_0_0='', v45_0_2=None),
            '{}',
            'nothing',
        ):
            with self.subTest(its):
                self.site.has[NOTES] = its
                self.assertIn('counts as security', offer.corrects(*ELECTRON))
        self.site.has[listed('npm', 'electron@45.0.0')] = OSError('no internet')
        self.assertIn('OSError', offer.corrects(*ELECTRON))

    def test_a_version_we_left_out(self) -> None:
        """One that comes after a version that was left out corrects what we met in it."""
        self.put('held.json', json.dumps({'Electron': {'45.0.1': 'the pen stopped'}}))
        self.assertEqual(
            offer.corrects(*ELECTRON),
            'it comes after 45.0.1, which was left out: the pen stopped',
        )
        self.put('held.json', json.dumps({'Electron': {'44.0.1': 'before what we have'}}))
        self.assertEqual(offer.corrects(*ELECTRON), '')

    def test_what_only_makes_the_packages(self) -> None:
        """It isn't on a device, so it's never a reason, and nothing is asked."""
        self.assertEqual(offer.corrects(*ESBUILD), '')
        self.assertEqual(self.site.asked, [])


class Offers(Commits):
    """Each row of the table, planted in a small repo with one release."""

    @override
    def setUp(self) -> None:
        super().setUp()
        self.instead(offer, git=self.git)
        self.instead(offer.package, git=self.git)
        self.instead(offer.installed, PANE=self.at, git=self.git)
        self.instead(offer.installed.repo, PANE=self.at, git=self.git)
        self.write('tools/build/get_program.py', "VERSION = '45.0.0'\n")
        self.write('apps/android/libs.txt', 'androidx.core:core:1.0.0 a\n')
        self.write('apps/windows/main.ts', 'one')
        self.commit('feat: the pane', 'v2026.12.02.1200')

    def when(self, day: dt.date = SEVENTH, why: str = '') -> str:
        """Return the first line of what's said on a day. why: what a newer part corrects."""
        return offer.says(offer.offers('HEAD', day, lambda *_: why)).splitlines()[0]

    def newer(self) -> None:
        """Take a newer Electron."""
        self.write('tools/build/get_program.py', "VERSION = '45.0.2'\n")
        self.commit('build: the newest versions')

    def test_our_own_code(self) -> None:
        """It's offered, and at most once in 7 days: on the seventh, and not on the sixth."""
        self.write('apps/windows/main.ts', 'two')
        self.commit('fix: a')
        yes = 'once the human developer presses Approve on GitHub'
        self.assertEqual(self.when(SEVENTH), 'A release is offered.')
        self.assertIn(yes, offer.says(offer.offers('HEAD', SEVENTH)))
        for day in (SAME_DAY, SIXTH):
            self.assertEqual(self.when(day), 'No release is offered.')
            said = offer.says(offer.offers('HEAD', day))
            self.assertNotIn(yes, said, 'nothing to say yes to')
            self.assertIn('the last release was on 2026.12.02: from 2026.12.09 on', said)

    def test_what_cannot_wait(self) -> None:
        """It's offered at once, also on a day that had a release, and says what it is."""
        for footer, says in (
            ('Urgent: a stroke near the edge', 'what could be lost: a stroke near the edge'),
            ('Security: a page could read a file', 'a security fault: a page could read a file'),
        ):
            with self.subTest(footer):
                self.write('apps/windows/main.ts', footer)
                self.commit(f'fix: a\n\n{footer}')
                for day in (SAME_DAY, SIXTH, SEVENTH):
                    self.assertEqual(self.when(day), 'A release is offered at once.')
                self.assertIn(f'- {says}', offer.says(offer.offers('HEAD', SAME_DAY)))
                self.git('reset', '-q', '--hard', 'HEAD~1')

    def test_what_could_not_wait_is_out(self) -> None:
        """Once it's released, what comes after it waits its 7 days from then."""
        self.write('apps/windows/main.ts', 'two')
        self.commit('fix: a\n\nUrgent: a stroke', 'v2026.12.05.0900')
        self.write('apps/windows/main.ts', 'three')
        self.commit('fix: b')
        self.assertEqual(self.when(SEVENTH), 'No release is offered.')
        self.assertEqual(self.when(dt.date(2026, 12, 12)), 'A release is offered.')

    def test_a_newer_part_that_corrects_something(self) -> None:
        """A security fault, what we left a version out for, or what can't be told: at once."""
        self.newer()
        for why in ('it corrects a security fault: CVE-2026-1', 'it comes after 45.0.1', 'maybe'):
            self.assertEqual(self.when(SAME_DAY, why), 'A release is offered at once.')

    def test_another_newer_part(self) -> None:
        """None of its own: it comes along with the next one."""
        self.newer()
        self.assertEqual(self.when(), 'No release is offered.')
        said = offer.says(offer.offers('HEAD', SEVENTH, lambda *_: ''))
        self.assertIn('- Electron, from 45.0.0 to 45.0.2: comes along', said)

    def test_only_a_test_changed(self) -> None:
        """Tests, tools, and guides alone are no reason."""
        for name in ('tests/unit/tools/test_a.py', 'tools/release/github.py', 'readme.md'):
            self.write(name, 'new')
        self.commit('test: a')
        said = offer.says(offer.offers('HEAD', SEVENTH))
        self.assertIn('No release is offered.', said)
        self.assertIn('nothing changed in what is installed', said)

    def test_before_the_first_release(self) -> None:
        """With none yet, it's offered."""
        self.git('tag', '-d', 'v2026.12.02.1200')
        self.assertEqual(self.when(), 'A release is offered.')

    def test_commands(self) -> None:
        """It says what isn't in a commit yet, and what the next version has so far."""
        self.instead(offer, corrects=lambda *_: '', waiting=list)
        self.instead(offer.package, history=lambda _: '## [Unreleased]\n\n- a\n\n## [1]')
        self.write('tools/build/get_program.py', "VERSION = '45.0.2'\n")
        offer.main([])
        said = self.printed.getvalue()
        self.assertIn('Not in the code yet', said)
        self.assertIn('- Electron, from 45.0.0 to 45.0.2\n', said)
        self.assertTrue(said.endswith('## [Unreleased]\n\n- a\n'), said)
        offer.main(['HEAD'])
        self.assertEqual(self.printed.getvalue().count('Not in the code yet'), 1)
        self.stops('python tools/release/offer.py', offer.main, ['a', 'b'])

    def test_a_correction_that_waits(self) -> None:
        """It's said, with until when and how it goes in now, and it's no reason for a release."""
        day = dt.datetime(2026, 12, 2, 9, tzinfo=dt.UTC)
        found = {
            'electron': offer.updates.Found(
                [('electron', 'Electron', '45.0.0', '45.0.0')],
                [('Electron', '45.0.3', day), ('Electron', '45.0.2', None)],
                [],
                [],
            ),
            'libraries': offer.updates.Found([], [], [], ['a:b: OSError: no internet']),
        }
        why = {'45.0.3': 'it corrects a security fault: CVE-2026-1', '45.0.2': 'its notes say so'}
        self.instead(offer.updates, versions=lambda kind: found[kind])
        self.instead(offer, corrects=lambda _part, _was, now: why[now])
        self.instead(offer.package, history=lambda _: '## [Unreleased]')
        offer.main([])
        said = self.printed.getvalue()
        self.assertIn('No release is offered.', said)
        self.assertIn('45.0.3, until 2026.12.05 09:00 UTC: it corrects a security fault', said)
        self.assertIn('45.0.2, until it is let in: its notes say so', said)
        self.assertIn("it can't be told what waits: a:b: OSError", said)
        self.assertIn('updates.py let-in', said)
        why = dict.fromkeys(why, '')
        found['libraries'].wrong.clear()
        self.assertEqual(offer.waiting(), [], 'one that can wait is not worth a word')

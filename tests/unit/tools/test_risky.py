"""Tests of tools/release/risky.py: what's risky never gets into main without a yes.

Each kind of it is planted here in a made-up change, and so is what only looks like it.
"""

import json
import re
from typing import override

import github
import may_be_released
import risky
from standins import PANE, Commits

SAVES = 'apps/windows/progress.ts'
SHOWS = 'apps/shared/page/map.ts'
TEST = 'tests/unit/tools/test_a.py'
FLOW = PANE / '.github/workflows/tests.yml'
NO, TYPE = 'noqa', 'type'  # apart, so nothing takes a made-up exception for a real one
CHECKED = """class A:
    def test_one(self):
        self.assertEqual(add(1, 2), 3)

    def test_two(self):
        wait(5)
        assert 'half a (bracket' in says(), (
            'why'
        )
"""


class Lists(Commits):
    """The list itself, as it is."""

    def test_every_file_has_a_line(self) -> None:
        """None is unknown now, so only a new one is. And no line is of a file that's gone."""
        names = risky.repo.files()
        self.assertEqual([n for n in names if risky.fits(n) == risky.UNKNOWN], [])
        every = [*risky.SAYS['known'], *risky.TESTS['files']]
        every += [x for its in risky.RULES.values() for x in its.get('files', [])]
        self.assertEqual(len(every), len(set(every)))
        for x in every:
            self.assertTrue(any(n == x or n.startswith(x) for n in names if x), x)

    def test_which_rule_a_file_falls_under(self) -> None:
        """The longest line that fits it counts, and words are never risky."""
        for name, rule in (
            (SAVES, 'saving'),
            ('apps/windows/syncing/cloud.ts', 'saving'),
            ('apps/windows/syncing/onedrive.ts', 'access'),
            ('apps/android/kotlin/study/pane/app/Rub.kt', 'saving'),
            ('apps/android/kotlin/study/pane/app/History.kt', 'saving'),
            ('apps/shared/page/study.ts', 'saving'),
            ('apps/android/AndroidManifest.xml', 'access'),
            ('.github/workflows/tests.yml', 'updating'),
            ('.github/seconds.per.test.json', ''),
            ('tools/release/risky.py', 'updating'),
            ('tools/release/risk.json', 'updating'),
            ('tools/release/readme.md', ''),
            ('tools/code.standards/settings/ruff.toml', 'checks'),
            ('tests/unit/pane/cards.ts', 'tests'),
            (SHOWS, ''),
            ('apps/shared/page/brand.new.ts', risky.UNKNOWN),
        ):
            self.assertEqual(risky.fits(name), rule, name)

    def test_the_rules_have_words(self) -> None:
        """Each says what it is, for whoever is asked."""
        self.assertEqual(list(risky.RULES), ['saving', 'access', 'updating', 'checks', 'parts'])
        self.assertTrue(all(x['is'] for x in risky.RULES.values()))


class Change(Commits):
    """A made-up repo with a main, and one change after another on it."""

    @override
    def setUp(self) -> None:
        super().setUp()
        for where in (risky, risky.repo):
            self.instead(where, PANE=self.at, git=self.git)
        self.write(SAVES, 'export const keep = 1;\n')
        self.write(SHOWS, "import {one} from './el.ts';\nexport const wide = 3;\n")
        self.write(TEST, CHECKED)
        self.write('package.json', json.dumps({'type': 'module', 'devDependencies': {'a': '1'}}))
        self.write('apps/android/libs.txt', '# parts\nx.y:one:1.0 aar abc\n')
        self.main = self.commit('feat: the pane')
        self.git('update-ref', 'refs/remotes/origin/main', self.main)

    def finds(self, *says: str, **its: str) -> list[risky.Risk]:
        """Commit these files on main, and check that each of these words is said of them."""
        self.git('checkout', '-q', '-f', self.main)
        its_commit = self.commit('feat: x', **{k.replace('__', '/'): v for k, v in its.items()})
        found = risky.risks(its_commit, risky.start(its_commit))
        said = risky.told(found)
        for x in says:
            self.assertIn(x, said)
        if not says:
            self.assertEqual(found, [])
        return found

    def one(self, name: str, text: str, *says: str) -> list[risky.Risk]:
        """Return the same, of one file."""
        return self.finds(*says, **{name: text})

    def test_what_is_not_risky(self) -> None:
        """How something looks, words, a new test, and one that only moved go in without a yes."""
        self.one(SHOWS, "import {one} from './el.ts';\nexport const wide = 4;\n")
        self.one('apps/shared/page/readme.md', 'words')
        self.one('tests/unit/tools/test_b.py', CHECKED.replace('test_', 'test_b_'))
        self.one(TEST, CHECKED.replace('add(1, 2), 3', 'add(\n            1, 2\n        ), 3'))
        self.one(TEST, CHECKED + '\n    def test_three(self):\n        self.assertTrue(it())\n')
        self.git('checkout', '-q', '-f', self.main)
        self.git('mv', TEST, 'tests/unit/tools/test_moved.py')
        moved = risky.risks(self.commit('test: move it'), self.main)
        self.assertEqual({x[2] for x in moved}, {'the file is gone'}, 'that much is said')

    def test_a_risky_file(self) -> None:
        """One that saves, signs in, or releases is, whatever changed in it."""
        self.one(SAVES, 'export const keep = 2;\n', 'saved, synced, deleted', SAVES)
        self.one('apps/windows/syncing/onedrive.ts', 'x', 'signing in, keys')
        self.one('.github/workflows/tests.yml', 'x', 'updating, releasing, the workflows')

    def test_a_changed_gate_list(self) -> None:
        """The gate's own list and code need a yes too, so nobody loosens them unseen."""
        for name in ('tools/release/risk.json', 'tools/release/risky.py'):
            self.one(name, '{}', 'this gate itself', name)

    def test_a_line_that_saves_or_signs_in(self) -> None:
        """Also in a file that otherwise only shows something, and also when it's taken out."""
        saves = "import {one} from './el.ts';\nlocalStorage.setItem('wide', '3');\n"
        self.one(SHOWS, saves, 'saved, synced, deleted', "localStorage.setItem('wide', '3')")
        self.one(SHOWS, 'webPreferences: {sandbox: false},\n', 'signing in, keys')
        self.git('checkout', '-q', '-f', self.main)
        before = self.commit('feat: x', **{SHOWS: saves})
        after = self.commit('feat: y', **{SHOWS: 'export const wide = 3;\n'})
        self.assertEqual([x[0] for x in risky.risks(after, before)], ['saving'])
        words = '// localStorage was here\nexport const wide = 3;\n' + saves[:29] + '\n'
        self.one(SHOWS, words)

    def test_a_file_it_does_not_know(self) -> None:
        """A new file of the pane has no line yet, and neither has anything at a new place."""
        self.one('apps/shared/page/brand.new.ts', 'x', 'does not know', risky.UNKNOWN)
        self.one('elsewhere/a.txt', 'x', risky.UNKNOWN)

    def test_what_is_no_text(self) -> None:
        """Of a picture or a program in the tests, nothing can be told. One in the app shows."""
        self.git('checkout', '-q', '-f', self.main)
        for name in ('tests/helpers/movie.mkv', SHOWS):
            (self.at / name).parent.mkdir(parents=True, exist_ok=True)
            (self.at / name).write_bytes(b'\0\1')
        (self.at / 'notices').mkdir()
        (self.at / 'notices/a.txt').write_bytes(b'\xff\xfe')
        found = risky.risks(self.commit('feat: x'), self.main)
        self.assertEqual(
            {x[:2] for x in found}, {('checks', 'tests/helpers/movie.mkv'), ('unknown', SHOWS)}
        )

    def test_a_test_that_is_taken_out(self) -> None:
        """A whole file of them, one of them, or only its line in the list of tests."""
        self.git('checkout', '-q', '-f', self.main)
        self.git('rm', '-q', TEST)
        gone = risky.told(risky.risks(self.commit('test: less'), self.main))
        self.assertIn('the file is gone', gone)
        self.assertIn('the test test_two is gone', gone)
        self.one(
            TEST, CHECKED.split('    def test_two', maxsplit=1)[0], 'the test test_two is gone'
        )
        listed = {'tests': {'unit/pane': {'cards': ['linux'], 'keys': ['linux']}}}
        self.git('checkout', '-q', '-f', self.main)
        name = 'tests/helpers/kinds.json'
        was = self.commit('test: list', **{name: json.dumps(listed)})
        listed['tests']['unit/pane'].pop('keys')
        now = self.commit('test: list', **{name: json.dumps(listed)})
        self.assertIn('unit/pane has no keys anymore', risky.told(risky.risks(now, was)))

    def test_a_loosened_check(self) -> None:
        """Another check in its place, one that's gone, or another number to wait or to reach."""
        for was, now in (
            ('assertEqual(add(1, 2), 3)', 'assertTrue(add(1, 2))'),
            ('assertEqual(add(1, 2), 3)', 'assertEqual(add(1, 2), 4)'),
            ('        self.assertEqual(add(1, 2), 3)\n', '        add(1, 2)\n'),
        ):
            self.one(
                TEST, CHECKED.replace(was, now), 'a check is gone or another one: assertEqual'
            )
        self.one(TEST, CHECKED.replace('wait(5)', 'wait(50)'), 'wait(5) -> wait(50)')
        self.git('checkout', '-q', '-f', self.main)
        endless = f'{CHECKED}assert (\n' + 'x,\n' * 9000
        was = self.commit('test: x', **{TEST: endless})
        now = self.commit('test: y', **{TEST: f'{endless}y\n'})
        self.assertIn('a check is gone or another one', risky.told(risky.risks(now, was)))
        its = CHECKED.replace("'why'", "'another reason'")
        self.one(TEST, its, "assert 'half a(bracket' in says(),('why')")

    def test_an_exception(self) -> None:
        """A check that's passed over somewhere, in any file. One that only moved isn't new."""
        for x in (f'import a  # {NO}: E402 - why', f'# {TYPE}: ignore', '@unittest.skip("x")'):
            self.one(TEST, f'{CHECKED}\n{x}\n', 'an exception: ')
        its = "import {one} from './el.ts';\nexport const wide = 3;\n"
        self.one(SHOWS, f'{its}// oxlint-disable-next-line no-x -- why\n', 'an exception: oxlint-')
        self.git('checkout', '-q', '-f', self.main)
        was = self.commit('test: x', **{TEST: f'{CHECKED}a = 1  # {NO}: X1 - why\n'})
        now = self.commit('test: y', **{TEST: CHECKED, SHOWS: f'{its}a = 1  # {NO}: X1 - why\n'})
        self.assertEqual(risky.risks(now, was), [])

    def test_which_tests_run(self) -> None:
        """A file that fewer tests run for, or that had every test, is a weaker check."""

        def table(**files: list[str]) -> str:
            its = {'always': ['long'], 'groups': {'main': ['front']}, 'files': files}
            return json.dumps({'about': 'x', 'tablet': its})

        self.git('checkout', '-q', '-f', self.main)
        name = 'tests/helpers/covers.json'
        was = self.commit('test: a', **{name: table(a=['+main', 'rub'])})
        now = self.commit('test: b', **{name: table(a=['+main'], b=['rub'])})
        said = risky.told(risky.risks(now, was))
        self.assertIn('for a, on tablet, no longer runs rub', said)
        self.assertIn('for b, on tablet, no longer every test runs', said)
        more = self.commit('test: c', **{name: table(a=['+main', 'rub', 'flick'])})
        self.assertEqual(risky.risks(more, was), [])

    def test_parts(self) -> None:
        """A newer version isn't risky, and a part that wasn't used before is."""
        its = {'type': 'module', 'devDependencies': {'a': '2'}}
        self.one('package.json', json.dumps(its))
        self.one('apps/android/libs.txt', '# parts\nx.y:one:2.0 aar def\n')
        more = '# parts\nx.y:one:1.0 aar abc\nx.y:two:1.0 aar abc\n'
        self.one('apps/android/libs.txt', more, "wasn't used before", 'x.y:two is new')
        its['devDependencies']['b'] = '1'
        self.one('package.json', json.dumps(its), 'b is new')
        self.one('package.json', json.dumps({**its, 'type': 'x'}), 'more than the parts')
        lock = {'packages': {'': {}, 'node_modules/c': {'version': '1'}}}
        self.one('package-lock.json', json.dumps(lock), 'node_modules/c is new')
        self.one('tools/code.standards/standards.lock.json', '{"d": {}}', 'd is new')
        self.one('tools/code.standards/standards.txt', '# x\nruff==1\n', 'ruff is new')
        self.git('checkout', '-q', '-f', self.main)
        name = 'tools/build/set.up.json'
        was = self.commit('build: a', **{name: '{"Node": "26.1.0"}'})
        now = self.commit('build: b', **{name: '{"Node": "26.2.0"}'})
        self.assertEqual(risky.risks(now, was), [], 'a newer Node')
        now = self.commit('build: c', **{name: '{"Node": "26.2.0", "Go": "1"}'})
        self.assertIn(('parts', name, 'Go is new'), risky.risks(now, was))
        name = 'tools/build/get_program.py'
        was = self.commit('build: a', **{name: "VERSION = '1.0'\nx = 1\n"})
        now = self.commit('build: b', **{name: "VERSION = '1.1'\nx = 1\n"})
        self.assertEqual(risky.risks(now, was), [])
        now = self.commit('build: c', **{name: "VERSION = '1.1'\nx = 2\n"})
        self.assertEqual([x[0] for x in risky.risks(now, was)], ['updating'])

    def test_a_yes_is_for_one_change(self) -> None:
        """Its name stays when it's moved onto a newer main, and is another one once it differs."""
        self.git('checkout', '-q', '-f', self.main)
        text = ''.join(f'const line{n} = {n};\n' for n in range(30))
        self.write(SAVES, text)
        base = self.commit('feat: long')
        self.git('update-ref', 'refs/remotes/origin/main', base)
        change = self.commit('fix: x', **{SAVES: text.replace('= 20;', '= 21;')})
        name = risky.name_of(change, risky.start(change))
        self.git('checkout', '-q', '-f', base)
        newer = self.commit('fix: y', **{SAVES: '// first\n' + text})
        self.git('update-ref', 'refs/remotes/origin/main', newer)
        self.git('cherry-pick', change)
        moved = self.git('rev-parse', 'HEAD')
        self.assertNotEqual(moved, change)
        self.assertEqual(risky.name_of(moved, risky.start(moved)), name)
        other = self.commit('fix: z', **{SAVES: '// first\n' + text.replace('= 20;', '= 22;')})
        self.assertNotEqual(risky.name_of(other, risky.start(other)), name, 'an old yes')
        spaces = self.commit('fix: z', **{SAVES: '// first\n' + text.replace('= 20;', '=  21;')})
        self.assertNotEqual(risky.name_of(spaces, risky.start(spaces)), name, 'also by a space')

    def test_a_yes_stays_when_the_changelog_is_written(self) -> None:
        """A check writes changelog.md after the yes. Only that file is left out of the name."""

        def name(**its: str) -> str:
            self.git('checkout', '-q', '-f', self.main)
            change = self.commit('fix: x', **{SAVES: 'export const keep = 2;\n', **its})
            return risky.name_of(change, self.main)

        was = name()
        self.assertEqual(name(**{'changelog.md': '# Changelog\n\n- x\n'}), was)
        others = ('a/changelog.md', 'changelog.md.txt', 'changelog.mdx', 'my.changelog.md')
        names = {name(**{'changelog.md': '- x\n', f: '- x\n'}) for f in (*others, 'readme.md')}
        self.assertEqual(len(names - {was}), len(others) + 1, 'each is another change')
        other = name(**{'changelog.md': '- x\n', SAVES: 'export const keep = 3;\n'})
        self.assertNotEqual(other, was, 'one more character anywhere else')
        self.git('checkout', '-q', '-f', self.main)
        only = self.commit('docs: x', **{'changelog.md': '- x\n'})
        self.assertRegex(risky.name_of(only, self.main), r'^[0-9a-f]{20}$')
        self.assertEqual(risky.risks(only, self.main), [])

    def test_commands(self) -> None:
        """What each says, and that something risky ends it with an error."""
        self.git('checkout', '-q', '-f', self.main)
        risky.main([])
        self.assertIn('Nothing in it is risky.', self.printed.getvalue())
        change = self.commit('fix: x', **{SAVES: 'export const keep = 2;\n'})
        self.stops('1', risky.main, [change])
        self.stops('1', risky.main, [change, self.main])
        risky.main(['name'])
        self.assertRegex(self.printed.getvalue(), r'\n[0-9a-f]{20}\n$')
        self.git('update-ref', 'refs/remotes/origin/main', change)
        self.git('checkout', '-q', '-f', self.main)
        self.write('b', 'x')
        self.git('checkout', '-q', '-f', change)
        self.git('commit', '-q', '--allow-empty', '-m', 'docs: y')
        self.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
        risky.main(['past', '2'])
        said = self.printed.getvalue()
        self.assertIn('1 of 2 would wait for a yes\n  saving: 1\n', said)
        self.stops('python tools/release/risky.py', risky.main, ['--help'])


def open_gate(flow: str) -> list[str]:
    """Return how tests.yml would let main have a risky change that nobody said yes to."""
    risk, allow = (
        flow[flow.index(f'\n  {x}:') : flow.index(f'\n  {y}:')]
        for x, y in (('risk', 'allow'), ('allow', 'own'))
    )
    mark = f"context='{may_be_released.GATE}'"
    steps = [x for x in re.split(r'\n +- (?=name:)', flow.replace(allow, '')) if mark in x]
    asks = 'exit 1; }'
    out = {
        "main's list decides": 'git worktree add -q --detach "$at" origin/main' in risk
        and not re.search(r'python3 (?!"\$at/)', risk),
        'what cannot be told is risky': 'else echo "risky=true"' in risk
        and risk.count('risky=false') == 1,
        'the mark is only for what is not risky': len(steps) == 1
        and " && needs.risk.outputs.risky == 'false'\n" in steps[0],
        'a yes is for this very change': '[ "$SAID" = "$CHANGE" ] || {' in allow
        and '[ -n "$CHANGE" ] &&' in allow,
        'its tests have passed': "'success github-actions\\[bot\\]'" in allow
        and f'"{github.TESTED}"' in allow,
        'a no ends it before the mark': allow.count(asks) == 2
        and allow.count(mark) == 1
        and allow.rindex(asks) < allow.index(mark),
        'only a run of a yes gives it': "\n    if: inputs.kind == 'approved'\n" in allow,
    }
    return [what for what, holds in out.items() if not holds]


class Mark(Commits):
    """How tests.yml gives the mark that main asks for."""

    def test_every_planted_hole_is_found(self) -> None:
        """As it is, it has none. Each of these would make one."""
        flow = FLOW.read_text(encoding='utf-8')
        self.assertEqual(open_gate(flow), [])
        for was, now in (
            ('--detach "$at" origin/main', '--detach "$at" HEAD'),
            (
                'python3 "$at/tools/release/risky.py" "$GITHUB_SHA"',
                'python3 tools/release/risky.py',
            ),
            ('else echo "risky=true"', 'else echo "risky=false"'),
            (" && needs.risk.outputs.risky == 'false'", ''),
            ('[ "$SAID" = "$CHANGE" ] ||', 'true ||'),
            ('[ -n "$CHANGE" ] && ', ''),
            ("'success github-actions\\[bot\\]'", "'success .*'"),
            ("if: inputs.kind == 'approved'", 'if: always()'),
            ('exit 1; }', 'true; }'),
        ):
            self.assertIn(was, flow)
            self.assertNotEqual(open_gate(flow.replace(was, now)), [], was)

"""Tests of tests/helpers/every_test.py: a test that didn't run, or not well at once, is found."""

import json
import os
from pathlib import Path
from unittest import mock

import every_test as it
import github
import python
from standins import Case

TYPESCRIPT = """
void test('it\\'s one', () => {
  if (/a/.test(b)) test2('no');
});
void test(
  "two, over lines",
  {skip: true},
  () => {},
);
for (const x of y) {
  void test(`three${x ? '' : ', with more'} of these`, () => {});
}
"""
KOTLIN = """
  @Test
  fun `the first is here`() {
    helps()
  }

  @ParameterizedTest
  @ValueSource(strings = ["a", "b"])
  fun `a second (with more)`(text: String) {}

  @Test fun third() = nothing()

  fun helps() {}
"""
PYTHON = """
class Some(Case):
    def test_one(self): pass
    def helps(self): pass
    def test_two(self): pass
"""
INSIDE = """
        "alone" to { on -> Alone(on).run() },
        "film" to { on -> Film(on).run() },
"""
NODE = """<testsuites>
<testcase name="it's one" file="C:\\at\\tests\\unit\\pane\\a.ts"/>
<testcase name="two, over lines" file="/at/tests/unit/pane/a.ts"><skipped/></testcase>
<testcase name="three, with more of these" file="/at/tests/unit/pane/a.ts"/>
</testsuites>"""
JUNIT = """<testsuite>
<testcase name="the first is here()" classname="study.pane.app.OneTest"/>
<testcase name="a second (with more)(String)[1]" classname="study.pane.app.OneTest"/>
<testcase name="a second (with more)(String)[2]" classname="study.pane.app.OneTest"/>
<testcase name="third()" classname="study.pane.app.OneTest"/>
</testsuite>"""
FIRST = 'a try of it failed'


class Counting(Case):
    """Made-up tests, and what their runners wrote about them."""

    def ran(self, how: list[dict[str, bool]]) -> None:
        """Write what a tablet does, for each try."""
        lines = [json.dumps({'kind': 'inside', 'how': x}) for x in how]
        self.put('ran/ran.inside.1/results.jsonl', '\n'.join(lines) + '\n')

    def judged(self) -> list[str]:
        """Return what's wrong."""
        return it.judge(it.there(self.folder), *it.ran(self.folder / 'ran'))[1]

    def everything(self) -> None:
        """Make four kinds of tests, and have all of them pass."""
        self.put('unit/pane/a.ts', TYPESCRIPT)
        self.put('unit/android/study/OneTest.kt', KOTLIN)
        self.put('unit/tools/test_one.py', PYTHON)
        self.put('integration/android/study/Inside.kt', INSIDE)
        self.put('ran/ran.scripts/pane.1.xml', NODE)
        skipped = '<skipped/></testcase>'
        self.put('ran/ran.windows/pane.2.xml', NODE.replace(skipped, '</testcase>'))
        self.put('ran/ran.rules/TEST-junit-jupiter.xml', JUNIT)
        names = ['test_one.Some.test_one', 'test_one.Some.test_two']
        self.put('ran/ran.scripts/tools.part-1.of.8.json', json.dumps(names[:1]))
        self.put('ran/ran.scripts/tools.part-2.of.8.json', json.dumps(names[1:]))
        self.ran([{'inside_alone': True}, {'inside_film': True}])

    def test_all_of_them(self) -> None:
        """Every test passed, one of them only on Windows."""
        self.everything()
        there = it.there(self.folder)
        self.assertEqual([len(there[k]) for k in it.KINDS], [3, 3, 2, 2])
        self.assertEqual(self.judged(), [])

    def test_one_that_did_not_run(self) -> None:
        """Whatever the runner left out is named, of each kind."""
        for name, was, now, left in (
            ('ran.windows/pane.2.xml', NODE, '<testsuites/>', 'two, over lines'),
            ('ran.rules/TEST-junit-jupiter.xml', JUNIT, JUNIT.replace('third', 'x'), 'third'),
            ('ran.scripts/tools.part-2.of.8.json', '', '[]', 'Some.test_two'),
            ('ran.inside.1/results.jsonl', '', '{"how": {"inside_alone": true}}', 'inside_film'),
        ):
            with self.subTest(left):
                self.everything()
                self.assertNotEqual(was, now)
                self.put(f'ran/{name}', now)
                wrong = self.judged()
                self.assertEqual(len(wrong), 1, wrong)
                self.assertRegex(wrong[0], f'passed nowhere: .*{left}$')

    def test_a_new_test_that_no_runner_knows(self) -> None:
        """It's found by its own file alone."""
        self.everything()
        self.put('integration/android/study/Inside.kt', INSIDE + '"new" to { on -> New(on) },\n')
        self.assertRegex(' '.join(self.judged()), 'passed nowhere: inside_new$')

    def test_a_second_try(self) -> None:
        """A test that failed and then passed is no pass, nor one whose tablet was lost."""
        self.everything()
        self.ran([{'inside_alone': False}, {'inside_film': True}, {'inside_alone': True}])
        self.assertRegex(' '.join(self.judged()), f'{FIRST}: inside_alone$')
        self.ran([{'inside_alone': True}, {'inside_film': True}])
        entry = {'test': 'inside_film', 'on': 'tablet', 'try': 1, 'why': 'it froze'}
        self.put('ran/ran.inside.1/failed/inside_film.try.1/failure.json', json.dumps(entry))
        self.assertRegex(' '.join(self.judged()), f'{FIRST}: inside_film$')

    def test_one_that_failed(self) -> None:
        """A test that failed on one computer and passed on another has failed."""
        self.everything()
        bad = NODE.replace('<skipped/>', '<failure/>')
        self.put('ran/ran.scripts/pane.1.xml', bad)
        self.assertRegex(' '.join(self.judged()), f'{FIRST}: a: two, over lines$')

    def test_nothing_there_is_a_fault(self) -> None:
        """Without a single test, nothing was looked at."""
        self.assertEqual(len(self.judged()), len(it.KINDS))

    def test_two_of_one_name(self) -> None:
        """They'd count as one, so one of them could be left out."""
        with self.assertRaisesRegex(ValueError, '2 tests, and 1 name'):
            it.in_typescript("test('a', x);\ntest('a', y);\n")
        with self.assertRaisesRegex(ValueError, '2 tests, and 1 name'):
            it.in_kotlin('  @Test\n  fun a() {}\n  @Test\n  fun a() {}\n')

    def test_the_real_ones(self) -> None:
        """Each kind has as many as there are, and the tablets get all those inside the app."""
        there = it.there()
        self.assertTrue(all(there.values()))
        parts = [github.share(f'{n}/{github.SHARES}') for n in range(1, github.SHARES + 1)]
        given = [x for part in parts for x in part.removeprefix('integration android ').split()]
        self.assertEqual(sorted(given), sorted(there[it.INSIDE]))

    def test_commands(self) -> None:
        """How many there are, or what's wrong in a folder."""
        self.assertEqual(it.main([]), 0)
        self.assertIn(it.INSIDE, self.printed.getvalue())
        self.assertEqual(it.main([str(self.folder)]), 1)
        self.assertIn('ERROR ', self.printed.getvalue())
        with self.assertRaises(SystemExit):
            it.main(['--help'])


class Writing(Case):
    """What the runner of the tools' tests writes down."""

    def test_only_what_passed(self) -> None:
        """One that failed, or was left out, isn't in it."""
        self.enterContext(mock.patch.object(python, 'RAN', str(self.folder)))
        self.enterContext(mock.patch.dict(os.environ))

        class Some(python.unittest.TestCase):
            def test_good(self) -> None:
                pass

            def test_bad(self) -> None:
                with self.subTest('one of them'):
                    self.fail('on purpose')

            def test_left_out(self) -> None:
                self.skipTest('on purpose')

        names = ['test_good', 'test_bad', 'test_left_out']
        its = python.unittest.TestSuite(Some(n) for n in names)
        self.enterContext(mock.patch.object(python, 'chosen', lambda _: its))
        self.assertFalse(python.main(['--part', '2/8']))
        [wrote] = Path(self.folder).glob('*.json')
        self.assertEqual(wrote.name, 'tools.part-2.of.8.json')
        said = json.loads(wrote.read_text(encoding='utf-8'))
        self.assertEqual([x.rsplit('.', 1)[-1] for x in said], ['test_good'])

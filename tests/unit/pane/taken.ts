// What's kept of the pictures that a window's test took, and what they say in
// place of what's another each time (tests/helpers/taken.ts)
import test from 'node:test';
import {
  WORDS,
  keepScreens,
  passed,
  ofThisComputer,
  wordsOf,
} from '../../helpers/taken.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';

/** What a picture says in place of these words, in an element of this kind. */
const says = (text: string, where = '') => {
  let its = text;
  for (const [of, from, by] of WORDS) {
    if (!of || of === where) its = its.replaceAll(new RegExp(from, 'g'), by);
  }
  return its;
};

void test('what is another each time says the same', () => {
  for (const [one, other] of [
    ['Last made 5:04 PM today. All', 'Last made Jan 1, 11:59 AM. All'],
    ['None since Dec 28, 2:03 AM. All', 'None since Jan 30, 2:03 AM. All'],
    ['Saved 5:04 PM', 'Saved 10:15 AM'],
    ['101, LEC, Jan 19', '101, LEC, Feb 2'],
    ['Ch 18, stopped at 12:39', 'Ch 18, stopped at 12:40'],
    ['Ch 18, at 12:39', 'Ch 18, at 9:40'],
    ['Resume at 0:06', 'Resume at 0:09'],
  ] as const) {
    assert.notEqual(one, other);
    assert.equal(says(one), says(other));
  }
  assert.equal(says('21%', '.big2'), says('26%', '.big2'));
});

void test('nothing else is touched', () => {
  for (const text of [
    'Exam 1 in 9 days',
    'Start notes KITE 101 LEC, at 10:00 AM',
    '36%',
    '1 h 6 min, 36% watched',
    'Tue, Feb 2',
  ]) {
    assert.equal(says(text), text);
  }
});

void test('the folder with the made-up courses is the same one everywhere', () => {
  const [, from, by] = wordsOf(String.raw`C:\my.work\made.up`, 'there');
  const its = String.raw`In C:\my.work\made.up\kite.101, not C:\myxwork`;
  assert.equal(
    its.replaceAll(new RegExp(from, 'g'), by),
    String.raw`In there\kite.101, not C:\myxwork`,
  );
});

void test('a picture that says something of this computer is found', () => {
  const its = {
    home: String.raw`D:\people\robin`,
    user: 'robin',
    computer: 'ROBIN-PC',
  };
  assert.deepEqual(ofThisComputer('The robins fly, and a kite too', its), []);
  assert.deepEqual(ofThisComputer('on robin-pc', its), ['robin', 'ROBIN-PC']);
  assert.deepEqual(ofThisComputer(String.raw`in D:\people\Robin\x`, its), [
    its.home,
    'robin',
  ]);
});

void test('only the pictures of its screens are kept, and only when asked', t => {
  const from = folder(t);
  const to = folder(t);
  for (const f of ['menu.png', 'at.the.end.main.png', 'log.txt']) {
    fs.writeFileSync(path.join(from, f), f);
  }
  delete process.env['PANE_SCREENS'];
  keepScreens('home', from);
  process.env['PANE_SCREENS'] = to;
  keepScreens('home', from);
  delete process.env['PANE_SCREENS'];
  assert.deepEqual(
    fs
      .readdirSync(to, {recursive: true, encoding: 'utf8'})
      .map(f => f.replaceAll('\\', '/'))
      .toSorted(),
    ['windows', 'windows/home', 'windows/home/menu.png'],
  );
});

void test('a test that passed is cleared, and only once its pictures are kept', t => {
  const from = folder(t);
  const to = folder(t);
  const at = path.join(from, 'home');
  fs.mkdirSync(at);
  fs.writeFileSync(path.join(at, 'menu.png'), 'x');
  process.env['PANE_SCREENS'] = to;
  passed('home', at, x => {
    fs.rmSync(x, {recursive: true});
  });
  delete process.env['PANE_SCREENS'];
  assert.ok(!fs.existsSync(at));
  assert.ok(fs.existsSync(path.join(to, 'windows/home/menu.png')));
});

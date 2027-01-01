// The typed notes (apps/shared/rules/notebook.ts).
import test from 'node:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {Course, Dates} from '../../../apps/shared/rules/list.ts';
import type {Version} from '../../../apps/shared/rules/notebook.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import * as pages from '../../../apps/windows/pages.ts';
import {assert, notes, standIn} from '../../helpers/unit.kit.ts';

void test('a note typed on two devices: the one that has seen the other wins, else both stay, in every order', () => {
  const v = (
    device: string,
    html: string,
    at: number,
    saw: Readonly<Record<string, number>> = {},
  ) => ({device, html, at, saw});
  const A = v('a', '<div>one</div>', 10);
  const B = v('b', '<div>two</div>', 20, {a: 10});
  const C = v('c', '<div>three</div>', 15, {a: 10});
  const orders = (all: Version[]): Version[][] =>
    all.length < 2
      ? [all]
      : all.flatMap((x, n) =>
          orders(all.filter((_, k) => k !== n)).map(r => [x, ...r]),
        );
  for (const o of orders([A, B])) {
    assert.equal(sure(notes.best(o)).html, '<div>two</div>');
  }
  for (const o of orders([A, B, C])) {
    const b = sure(notes.best(o));
    assert.ok(
      b.both &&
        b.html.startsWith('<div>two</div>') &&
        b.html.includes('Also typed on c') &&
        b.html.includes('three') &&
        !b.html.includes('one'),
      b.html,
    );
    assert.deepEqual(b.saw, {a: 10, b: 20, c: 15});
  }
  const D = v('a', '<div>all</div>', 30, sure(notes.best([A, B, C])).saw);
  for (const o of orders([D, B, C])) {
    assert.deepEqual(
      [sure(notes.best(o)).html, sure(notes.best(o)).both],
      ['<div>all</div>', false],
    );
  }
  assert.equal(
    sure(
      notes.best([
        v('a', '<div>x</div>', 9, {a: 5, b: 3}),
        v('b', '<div>x</div>', 8, {}),
      ]),
    ).both,
    false,
    'the same text twice is one',
  );
  assert.equal(
    sure(
      notes.best([v('a', '<div>x</div>', 9), v('b', '<div><br></div>', 12)]),
    ).html.includes('x'),
    true,
    'an empty one never hides what was typed',
  );
  const {notes: got, problems} = notes.gather([
    {device: 'a', text: '{broken'},
    {
      device: 'b',
      text: JSON.stringify({
        version: 1,
        notes: {
          'lec/2027-01-19': {html: 'k', at: 1, saw: {}},
          '../x': {html: 'k', at: 1, saw: {}},
        },
      }),
    },
  ]);
  assert.deepEqual(
    [Object.keys(got), problems.length],
    [['lec/2027-01-19'], 1],
  );
  assert.throws(() => notes.parse('{"version":2,"notes":{}}'), /newer/);
});

void test('a note as Markdown, and where its files are', () => {
  assert.deepEqual(notes.LEVELS.ol.slice(0, 5), [
    'upper-roman',
    'decimal',
    'upper-alpha',
    'lower-alpha',
    '\u2022',
  ]);
  const css = notes.levels();
  assert.match(css, /^\.typed ol \{ list-style-type: upper-roman; \}$/m);
  assert.match(
    css,
    /^\.typed ol ol ol ol \{ list-style-type: lower-alpha; \}$/m,
  );
  assert.match(
    css,
    /^\.typed ol ol ol ol ol ol \{ list-style-type: "\u25E6\\00a0\\00a0"; \}$/m,
  );
  assert.equal(
    notes.markdown(
      '<h2>Kites</h2><div>a <b>b</b> &amp; Ca<sup>2+</sup></div><ul><li>one<ul><li>in</li></ul></li><li>two</li></ul><ol><li>x</li><li>y</li></ol><div><br></div><div>end</div>',
    ),
    '## Kites\na **b** & Ca<sup>2+</sup>\n- one\n  - in\n- two\n\n<ol type="I">\n  <li>x</li>\n  <li>y</li>\n</ol>\n\nend',
  );
  assert.equal(
    notes.place('kite.101', 'lab/2027-01-19'),
    'product/notes/lab/2027.01.19/kite.101.lab.2027.01.19.notes',
  );
});

void test('its numbered lists count the same way in Markdown as on the page: I, 1, A, a, and then bullets', () => {
  const deep = (n: number): string =>
    n ? `<ol><li>${n} &amp; <b>b</b></li>${deep(n - 1)}</ol>` : '';
  const md = notes.markdown(deep(6));
  assert.deepEqual(
    [...md.matchAll(/<(?:ol type="(.)"|(ul))>/g)].map(m => m[1] || m[2]),
    ['I', '1', 'A', 'a', 'ul', 'ul'],
  );
  assert.match(
    md,
    /^<ol type="I">\n {2}<li>6 &amp; <b>b<\/b><\/li>\n {2}<ol type="1">\n {4}<li>5 /,
    'marks and signs a page can read, each level further in',
  );
  assert.doesNotMatch(md, /\n\n/, 'an empty line would end the list on GitHub');
  assert.match(
    notes.markdown(
      '<div>a</div><ul><li>one<ol><li>two<br>more</li></ol></li></ul><div>b</div>',
    ),
    /^a\n\n<ul>\n {2}<li>one\n {2}<ol type="I">\n {4}<li>two<br>more<\/li>\n {2}<\/ol><\/li>\n<\/ul>\n\nb$/,
    'inside one with bullets too',
  );
});

void test("the pages for each class's notes: the same as the Android app makes, never over yours, and gone again when the class is", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pages.'));
  const c = standIn<Course>({
    code: 'test.999',
    name: 'TEST 999',
    dates: {
      days: [
        {day: '2027-01-19', lec: {units: []}, lab: {units: []}},
        {day: '2027-01-21', lec: {test: 'Exam 1'}},
        {day: '2027-01-25', to: '2027-01-29', off: 'Break'},
      ],
    },
  });
  const at = (key: string) => path.join(dir, `${notes.place(c.code, key)}.pdf`);
  const one = 'lec/2027-01-19';
  const two = 'lab/2027-01-19';
  const head = notes.head(c, one);
  const b = pages.blank(head);
  try {
    assert.equal(head, 'Tue, January 19, 2027      TEST 999 LEC');
    // integration/syncing/ (Basics.kt) has OneDrive's check value of the same pages:
    // change both
    assert.equal(
      crypto.createHash('sha256').update(b).digest('hex'),
      '3d5dbf6d9bf1bb70e6e8d42b393ef4a693b847be4e0d5e0cb1150ecd7415c322',
    );
    assert.ok(
      pages.empty(b) &&
        pages.empty(pages.blank(String.raw`a (b) \ c`)) &&
        !pages.empty(Buffer.concat([b, Buffer.from('\n/Ink')])) &&
        !pages.empty(Buffer.from('%PDF-1.4 other')),
    );
    await pages.ready(dir, c, () => false);
    assert.deepEqual(
      pages.all(dir).length,
      2,
      'one for each class, and none for an exam or a day off',
    );
    assert.ok(fs.readFileSync(at(one)).equals(b));
    assert.deepEqual(pages.written(dir), [], 'empty pages are no notes');
    const mine = Buffer.concat([b, Buffer.from('\nmore')]);
    fs.writeFileSync(at(one), mine);
    await pages.ready(dir, c, () => false);
    assert.ok(
      fs.readFileSync(at(one)).equals(mine),
      'never over what is there',
    );
    assert.deepEqual(pages.written(dir), [`${notes.place(c.code, one)}.pdf`]);
    for (const none of [
      null,
      standIn<Dates>({days: []}),
      standIn<Dates>({
        days: [{day: '2027-01-25', to: '2027-01-29', off: 'Break'}],
      }),
    ]) {
      await pages.ready(dir, {...c, dates: none}, () => false);
    }
    assert.equal(
      pages.all(dir).length,
      2,
      "a calendar that can't be read changes nothing",
    );
    const moved = {
      ...c,
      dates: standIn<Dates>({days: [{day: '2027-01-20', lec: {units: []}}]}),
    };
    await pages.ready(dir, moved, key => key === two);
    assert.ok(fs.existsSync(at(two)), 'something is typed in that class');
    await pages.ready(dir, moved, () => false);
    assert.deepEqual(
      [
        fs.existsSync(at(two)),
        fs.existsSync(path.dirname(at(two))),
        fs.existsSync(at(one)),
        fs.existsSync(at('lec/2027-01-20')),
      ],
      [false, false, true, true],
      'the empty ones go, and yours stay',
    );
  } finally {
    fs.rmSync(dir, {recursive: true});
  }
});

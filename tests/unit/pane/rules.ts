// The rules of vids, books, and wkshts (apps/shared/rules/rules.ts): what
// counts, where you go on, and which page goes with what.
import test from 'node:test';
import type {AnswerPage} from '../../../apps/shared/page/pane.ts';
import type {
  ShownItem,
  ShownReading,
  ShownVid,
} from '../../../apps/shared/rules/list.ts';
import type {SheetPage} from '../../../apps/shared/rules/rules.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {C, V, assert, rules, standIn} from '../../helpers/unit.kit.ts';

void test('watched parts join, and share counts only what was played', () => {
  assert.deepEqual(
    rules.join([
      [50, 60],
      [0, 10],
      [10.5, 20],
      [5, 5],
    ]),
    [
      [0, 20],
      [50, 60],
    ],
  );
  assert.equal(
    rules.share({
      length: 100,
      watched: [
        [0, 25],
        [50, 75],
      ],
    }),
    0.5,
  );
  assert.equal(rules.share({}), 0);
});

void test('resuming, YouTube links, and times', () => {
  assert.equal(rules.resumeAt({at: 4}), 0);
  assert.equal(rules.resumeAt({at: 90, done: 'x'}), 0);
  assert.equal(
    rules.watchUrl({id: V, at: 90.7}),
    'https://www.youtube.com/watch?v=madeup01801&t=90s',
  );
  assert.equal(
    rules.watchUrl({id: 'vid:https://x.org/a', url: 'https://x.org/a', at: 90}),
    'https://x.org/a',
  );
  assert.deepEqual(
    [rules.clock(65), rules.clock(3661), rules.clock(65, true)],
    ['1:05', '1:01:01', '0:01:05'],
  );
});

void test('a wksht turns when the vid gets to another of its pages', () => {
  const pages: SheetPage[] = [
    {page: 2, at: [60, 120]},
    {page: 3, at: [120, 200]},
    {page: 4, at: [120, 200]},
  ];
  const t = rules.turns(pages);
  assert.ok(
    t.length >= 2 &&
      t.every(
        ([at, page], i) =>
          page > 0 &&
          (!i || (at > sure(t[i - 1])[0] && page !== sure(t[i - 1])[1])),
      ),
    JSON.stringify(t),
  );
  for (const [at, page] of t) {
    assert.equal(sure(rules.pageAt(pages, at).due).page, page);
  }
  assert.deepEqual(rules.turns([]), []);
});

void test('optional books and wkshts are never counted: a section or a vid covers its own', () => {
  const items = standIn<ShownItem[]>([
    {type: 'vid', done: 'x'},
    {type: 'reading'},
    {type: 'wksht'},
    {type: 'reading', optional: true},
    {type: 'vidwksht'},
  ]);
  assert.deepEqual(rules.counts({items}), [1, 2]);
});

void test('the page of a wksht for a time in the vid: the one for that moment, or the last before it', () => {
  const pages: Array<SheetPage & Pick<AnswerPage, 'after'>> = [
    {page: 4, at: [100, 200]},
    {page: 2, at: [10, 100]},
    {page: 3, after: true},
    {page: 5, at: [250, 300]},
  ];
  const due = (t: number) => {
    const {here, due: next} = rules.pageAt(pages, t);
    return [here?.page, sure(next).page];
  };
  assert.deepEqual(
    [0, 10, 99, 100, 220, 260, 999].map(x => due(x)),
    [
      [undefined, 2],
      [2, 2],
      [2, 2],
      [4, 4],
      [undefined, 4],
      [5, 5],
      [undefined, 5],
    ],
  );
  assert.deepEqual(rules.pageAt([], 5), {here: undefined, due: undefined});
});

void test("a book's wksht turns by the book's pages, starts a section where it starts, and stays put where it has nothing", () => {
  const pages: SheetPage[] = [
    {page: 2, section: '18-1', at: [1, 2.5]},
    {page: 3, section: '18-1', at: [2.5, 5]},
    {page: 4, section: '18-2', at: [5, 7]},
    {page: 5, section: '18-3', at: [7, 9]},
    {page: 6, section: 'Dissection', at: [13, 15]},
  ];
  assert.deepStrictEqual(
    [1, 2, 3, 5, 8, 9, 12, 13, 20].map(t => rules.turnTo(pages, t, true)),
    [2, 2, 3, 4, 5, 0, 0, 6, 0],
  );
  // a vid's stays on the last one
  assert.strictEqual(rules.turnTo(pages, 20), 6);
  assert.deepStrictEqual(rules.turns(pages, true), [
    [0, 0],
    [1, 2],
    [2.5, 3],
    [5, 4],
    [7, 5],
    [9, 0],
    [13, 6],
    [15, 0],
  ]);
  // it begins on the page the one before ends on
  assert.strictEqual(rules.startOf(pages, '18-2', 4), 5);
  assert.strictEqual(rules.startOf(pages, 'Extra 11', 21), 21);
  assert.deepStrictEqual(rules.turns([], true), []);
});

void test('a book keeps your place in a section, and the one to go on with is the last one you were in', () => {
  const a: Pick<ShownReading, 'type' | 'first' | 'last' | 'printed'> = {
    type: 'reading',
    first: 10,
    last: 13,
    printed: '612-615',
  };
  const vid: Pick<ShownVid, 'type' | 'at' | 'atSet'> = {
    type: 'vid',
    at: 40,
    atSet: 5,
  };
  // its first page is where it starts anyway
  assert.deepEqual(
    [0, 10, 11, 13, 14].map(at => rules.pageOf({...a, at})),
    [0, 0, 11, 13, 0],
  );
  assert.equal(rules.pageOf({...a, at: 12, done: 'x'}), 0);
  assert.deepEqual(
    [
      rules.readShare(a),
      rules.readShare({...a, at: 12}),
      rules.readShare({...a, done: 'x'}),
    ],
    [0, 0.5, 1],
  );
  assert.deepEqual(
    [
      rules.begun({...a, at: 11}),
      rules.begun(a),
      rules.begun(vid),
      rules.begun({...vid, done: 'x'}),
    ],
    [true, false, true, false],
  );
  const on = {...a, at: 12, atSet: 9};
  assert.equal(rules.current([{...a, done: 'x'}, a, on]), on);
  assert.equal(rules.current([{...a, done: 'x'}, a]), a);
  assert.equal(rules.current([{...a, done: 'x'}]), null);
  assert.deepEqual(
    [rules.printedAt(a, 12), rules.pdfPage(a, 614), rules.pdfPage(a, 700)],
    ['614', 12, 0],
  );
  assert.equal(
    rules.printedAt({first: 21, last: 31, printed: 'PEx-161-PEx-171'}, 22),
    'PEx-162',
  );
  assert.deepEqual(
    ['18-2', '18-9'].map(x =>
      rules.partOf(
        [
          {page: 2, section: '18-1'},
          {page: 4, section: '18-2'},
          {page: 5, section: '18-2'},
        ],
        x,
      ),
    ),
    [4, 0],
  );
});

void test('sittings that are put in a file twice are there once', () => {
  const its = (n: number) => ({id: 'vid:1', start: String(n), seconds: 9});
  for (const put of ['join', 'both'] as const) {
    const d = {...rules.KIND.blank(C), log: [its(1)]};
    const more = {...rules.KIND.blank(C), log: [its(1), its(2)]};
    for (let n = 0; n < 2; n++) {
      if (put === 'join') rules.KIND.join(d, more, 'pc');
      else rules.KIND.both(d, more, 'pc');
    }
    assert.deepEqual(d.log, [its(1), its(2)], put);
  }
});

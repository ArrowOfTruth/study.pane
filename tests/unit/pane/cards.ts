// The flashcards' rules (apps/shared/rules/cards.ts).
import test from 'node:test';
import type {Answer, Grade} from '../../../apps/shared/rules/cards.ts';
import type {Card, Dealt, Known} from '../../../apps/shared/rules/deck.ts';
import type {ShownReading} from '../../../apps/shared/rules/list.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  DAY,
  NOON,
  assert,
  cards,
  every,
  key,
  standIn,
} from '../../helpers/unit.kit.ts';

const GRADES: Grade[] = [1, 2, 3, 4];

void test('a card comes back later each time you recall it, and soon when you miss it', () => {
  let s: Known | null = null;
  let was = 0;
  let t = NOON;
  s = cards.answer(s, 3, t);
  assert.ok(s.soon, 'the first time, once more the same day');
  s = cards.answer(s, 3, (t += 6e5));
  for (let n = 0; n < 6; n++) {
    const next = cards.back(s);
    const days = (next - t) / DAY;
    assert.ok(!s.soon && days > was, `${days} after ${was}`);
    assert.equal(new Date(next).getHours(), 0, 'at the start of a day');
    was = days;
    s = cards.answer(s, 3, (t = next + 36e5));
  }
  assert.ok(was > 100);
  const known = {
    S: 20,
    D: 5,
    last: NOON - 20 * DAY,
    first: 1,
    soon: false,
    misses: 0,
    times: 5,
  };
  const days = ([2, 3, 4] satisfies Grade[]).map(g =>
    cards.back(cards.answer(known, g, NOON)),
  );
  assert.ok(
    sure(days[0]) < sure(days[1]) && sure(days[1]) < sure(days[2]),
    'Hard, Good, Easy',
  );
  assert.ok(
    Math.abs(cards.recall(20, 20) - 0.9) < 1e-9 &&
      Math.abs(cards.lasts(20, 0.9) - 20) < 1e-9,
    'strength is the days until 90%',
  );
  const missed = cards.answer(known, 1, NOON);
  assert.ok(
    missed.soon && missed.S < 20 && missed.D > 5 && missed.misses === 1,
  );
  assert.equal(
    cards.answer(missed, 1, NOON + 6e5).misses,
    1,
    'missing it again right away is the same miss',
  );
  assert.deepEqual(
    GRADES.map(g => cards.wait(null, g, NOON)),
    ['<1 min', '<5 min', '<10 min', '<3 days'],
  );
  assert.ok(
    cards.back(cards.answer(known, 3, NOON), 0.8) > sure(days[1]),
    'less often after the exam',
  );
});

void test('a new or just missed card comes back in under 1, 5, or 10 minutes or 3 days, and Good after the 10 lets it go on to days', () => {
  const known = {
    S: 20,
    D: 5,
    last: NOON - 20 * DAY,
    first: 1,
    step: 0,
    soon: false,
    most: 0,
    misses: 0,
    times: 5,
  };
  const MIN = 6e4;
  const go = (path: string, s: Known | null = null) => {
    let t = NOON;
    const waits: string[] = [];
    for (const digit of path) {
      const g = sure(
        GRADES.find(n => String(n) === digit),
        digit,
      );
      waits.push(cards.wait(s, g, t));
      s = cards.answer(s, g, t);
      t = Math.max(t, cards.back(s)) + 1000;
    }
    const end = sure(s);
    return {s: end, waits, in: cards.back(end) - end.last};
  };
  const sits: Array<[path: string, is: string]> = [
    ['1', '<1 min'],
    ['13', '<10 min'],
    ['2', '<5 min'],
    ['23', '<10 min'],
    ['33', '2 days'],
    ['4', '<3 days'],
    ['14', '<3 days'],
    ['34', '<3 days'],
    ['313', '<10 min'],
    ['31', '<1 min'],
    ['32', '<5 min'],
  ];
  for (const [path, is] of sits) {
    assert.equal(go(path).waits.at(-1), is, path);
  }
  assert.equal(go('1').in, MIN);
  assert.equal(go('2').in, 5 * MIN);
  assert.equal(go('3').in, 10 * MIN);
  assert.ok(
    !go('133').s.soon &&
      !go('3133').s.soon &&
      sure(go('133').waits.at(-1)).includes('day'),
    'Good twice always goes on to days',
  );
  assert.ok(
    go('333').in > 2 * DAY &&
      go('44').in > 10 * DAY &&
      go('444').in > go('44').in,
    'and the waits still grow',
  );
  assert.equal(go('1', known).waits[0], '<1 min');
  assert.ok(
    go('2', known).in > DAY &&
      go('4', known).in > go('3', known).in &&
      !go('4', known).s.most,
    'one you know keeps its longer and longer waits',
  );
  assert.equal(
    go('1111', known).s.misses,
    1,
    'one miss, however often you miss it right after',
  );
});

void test('the same answers give the same cards, in whatever order the devices are read, and one can be taken back', () => {
  const a: Answer[] = [
    [key(1), 3, NOON, 9],
    [key(2), 1, NOON + 1000, 9],
  ];
  const b: Answer[] = [
    [key(1), 3, NOON + 6e5, 5],
    [key(2), 0, NOON + 2000, NOON + 1000],
    [key(1), 4, NOON + 9 * DAY, 5],
  ];
  const one = cards.replay([...a, ...b]);
  const two = cards.replay([...b, ...a, ...a]);
  assert.deepEqual([...one.at], [...two.at]);
  assert.equal(one.at.size, 1, 'the one taken back was never answered');
  assert.equal(sure(one.at.get(key(1))).times, 3);
  assert.deepEqual(
    [
      cards.replay([['', 'rest', 5]]).rests,
      cards.replay([
        ['', 'go', 9],
        ['', 'rest', 5],
      ]).rests,
    ],
    [true, false],
  );
});

void test('new cards wait for their section, and are spread so that all have started 5 days before the exam', () => {
  const n = (...a: Parameters<typeof every>) =>
    cards.ready(every(...a), NOON).fresh.length;
  assert.equal(
    n(100, '2027-02-17'),
    10,
    '100 over the 10 days before the last 5',
  );
  assert.equal(
    n(100, '2027-02-17', [], NOON, [0, 0]),
    0,
    'none before you read',
  );
  assert.deepEqual(
    new Set(
      cards
        .ready(every(100, '2027-02-17', [], NOON, [0, 1]), NOON)
        .fresh.map(o => o.topic),
    ),
    new Set(['02 Two']),
  );
  assert.equal(
    n(
      100,
      '2027-02-17',
      [0, 1, 2].map(k => [key(k), 3, NOON - 6e4 * k - 1, 5]),
    ),
    7,
    'the ones begun today count',
  );
  assert.equal(n(10, '2027-06-01'), 5, 'never fewer than 5');
  assert.equal(n(100, null), 20, 'without a date');
  assert.equal(n(100, '2027-01-02'), 0, 'none by themselves after it');
  const like = every(10, null);
  for (const o of like) {
    Object.assign(o.card, {like: 1} satisfies Partial<Card>);
  }
  assert.equal(
    cards.ready(like, NOON).fresh.length,
    1,
    'look-alikes start on different days',
  );
});

void test('the last days before an exam go to the weakest cards, and after it they come less often', () => {
  const lines = Array.from({length: 20}, (_, k) =>
    ((k % 2 ? [3, 3] : [4, 3]) satisfies Grade[]).map((g, n): Answer => [
      key(k),
      g,
      NOON - DAY + n * 6e5,
      5,
    ]),
  ).flat();
  const its = every(20, '2027-02-05', lines);
  const r = cards.ready(its, NOON);
  const weak = its.filter(o => cards.strength(o, NOON) < 0.95).length;
  assert.ok(
    weak > 6 && r.due.length === Math.ceil(weak / 3),
    `${r.due.length} of ${weak}`,
  );
  const low = Math.max(...r.due.map(o => cards.strength(o, NOON)));
  assert.ok(
    its
      .filter(o => !r.due.includes(o))
      .every(o => cards.strength(o, NOON) >= low - 1e-9),
    'the weakest first',
  );
  assert.ok(
    cards.ready(every(20, '2027-04-05', lines), NOON).due.length < r.due.length,
  );
  assert.equal(sure(every(1, '2027-01-05')[0]).chance, 0.8);
});

void test("one missed 4 times is set aside until it's put back, and a course can rest", () => {
  const lines = [0, 1, 2, 3].flatMap((n): Answer[] => [
    [key(0), 1, NOON - (20 - 3 * n) * DAY, 5],
    [key(0), 3, NOON - (20 - 3 * n) * DAY + 6e4, 5],
    [key(0), 3, NOON - (20 - 3 * n) * DAY + 7e5, 5],
  ]);
  const now = (more: Answer[]) => {
    const its = every(2, null, [...lines, ...more]);
    const r = cards.ready(its, NOON);
    return [sure(its[0]).aside, r.due.includes(sure(its[0])), r.fresh.length];
  };
  assert.deepEqual(now([]), [true, false, 1]);
  assert.deepEqual(now([[key(0), 'back', NOON - DAY]]), [false, true, 1]);
  assert.deepEqual(now([['', 'rest', NOON - DAY]]), [true, false, 0]);
});

void test('studying: missed ones come back in the same sitting, new ones are mixed in, and it ends', () => {
  const lines: Answer[] = [];
  const done: string[] = [];
  let t = NOON;
  let last: string | null = null;
  let o: Dealt | null = null;
  let left: number;
  for (let n = 0; n < 60; n++) {
    ({o, left} = cards.next(every(8, null, lines, t), 'ready', t, last, n));
    if (!o) break;
    assert.ok(
      left > 0 && (o.id !== last || left === 1),
      'never the same one twice in a row while there are others',
    );
    lines.push([o.key, n === 10 ? 1 : 3, t, 5]);
    done.push(o.key);
    last = o.id;
    t += 9000;
  }
  assert.equal(o, null);
  assert.equal(
    done.length,
    18,
    'each twice, and the one missed the second time four times',
  );
  assert.equal(
    cards.next(every(8, null, lines, t), 'weak', t).o,
    null,
    'nothing more today',
  );
  assert.equal(
    cards.next(every(8, null, lines, t + DAY), 'weak', t + DAY).left,
    8,
    'but tomorrow you can, whether or not they are due',
  );
  const all = every(8, null, [], NOON);
  const first = sure(cards.next(all, 'ready', NOON).o);
  const by = new Set([first.id]);
  assert.ok(
    sure(cards.next(all, 'ready', NOON, null, 0, by).o).id !== first.id &&
      cards.next(all, 'ready', NOON, null, 0, by).left ===
        cards.next(all, 'ready', NOON).left,
    'one you went by is left out, and still counts',
  );
  assert.equal(
    cards.next(all, 'ready', NOON, null, 0, new Set(all.map(x => x.id))).o,
    null,
    'until you have gone by them all',
  );
  const s = cards.stand(every(8, '2027-02-20', lines, t), t);
  assert.ok(s.started === 8 && s.recall > 0.5 && s.recall < 1);
});

void test("a topic's sections are found the way each book names them, for every chapter that has cards", () => {
  const items = (
    ...s: Array<[section: string, printed: string, last?: number]>
  ) =>
    standIn<ShownReading[]>(
      s.map(([section, printed, last]) => ({
        section,
        printed,
        first: 1,
        last,
      })),
    );
  const is = (where: string, all: ShownReading[]) =>
    cards
      .sections(where, all)
      .map(i => i.section)
      .join(',');
  const lab = items(
    ['Activity 1', '1'],
    ['Activity 2', '2'],
    ['Activity 3A', '3'],
    ['Activity 8', '4'],
    ['Pig dissection 3', '5'],
  );
  const micro = items(
    ['01', '124-133', 10],
    ['02', '133-142', 10],
    ['03', '142-144', 3],
  );
  assert.equal(
    is('Activities 1-3, 8', lab),
    'Activity 1,Activity 2,Activity 3A,Activity 8',
  );
  assert.equal(
    is('Activity 1; Pig dissection 3', lab),
    'Activity 1,Pig dissection 3',
  );
  assert.equal(
    is('Something else (Table 27.5)', lab),
    'Activity 1,Activity 2,Activity 3A,Activity 8,Pig dissection 3',
    'all of them',
  );
  assert.equal(is('pp. 125-133', micro), '01');
  assert.equal(is('pp. 133-144', micro), '02,03');
  assert.deepEqual(
    cards.pages(
      standIn<Card>({s: 'Hale 3e, Checkpoint 1, p. 641, answer p. 1202'}),
    ),
    [1202, 641],
  );
  assert.deepEqual(
    cards.pages(
      standIn<Card>({s: 'Brine 5e, Multiple choice 1, p. 156, answer p. A-1'}),
    ),
    [156],
  );
});

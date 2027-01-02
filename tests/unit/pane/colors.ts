// The calendar's colors, chosen in Settings (apps/shared/rules/palette.ts).
import test from 'node:test';
import type {Course} from '../../../apps/shared/rules/list.ts';
import type {ColorsChange} from '../../../apps/shared/rules/palette.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  C,
  Progress,
  YOURS,
  assert,
  colors,
  dates,
  folder,
  path,
  put,
  standIn,
} from '../../helpers/unit.kit.ts';

const {trade, gather, parse, ALL} = colors;
const kind = sure(YOURS['colors']);
const c = (code: string, color: number) => standIn<Course>({code, color});

void test('each color is used once: one that is taken trades places, and nothing else changes', () => {
  assert.deepEqual(trade([1, 2, 3, 4, 5, 6], 1, 3), {
    is: [1, 3, 2, 4, 5, 6],
    with: '2',
  });
  assert.deepEqual(trade({a: 1, b: 2}, 'a', 2), {is: {a: 2, b: 1}, with: 'b'});
  assert.deepEqual(
    trade({a: 1, b: 2}, 'a', 5),
    {is: {a: 5, b: 2}, with: undefined},
    'a free one is only taken',
  );
  assert.deepEqual(
    trade({a: 1, b: 2}, 'a', 1),
    {is: {a: 1, b: 2}, with: undefined},
    'its own changes nothing',
  );
  const was = [1, 2, 3, 4, 5, 6];
  trade(was, 0, 6);
  assert.deepEqual(was, [1, 2, 3, 4, 5, 6], 'the list it was asked with stays');
  let is = [1, 2, 3, 4, 5, 6];
  for (let n = 0; n < 200; n++) {
    ({is} = trade(is, (n * 7) % 6, ((n * 5) % 6) + 1));
    assert.deepEqual(
      [...is].toSorted((x, y) => x - y),
      [1, 2, 3, 4, 5, 6],
    );
  }
});

void test("what's chosen wins over course.json, a new course takes none that is chosen, and putting it back brings the first ones", () => {
  assert.deepEqual(dates.colors([c('a', 1), c('b', 2)], {a: 2, b: 1}), {
    a: 2,
    b: 1,
  });
  assert.deepEqual(
    dates.colors([c('new', 3), c('a', 1), c('b', 2)], {a: 3, b: 2}),
    {a: 3, b: 2, new: 1},
  );
  assert.deepEqual(
    dates.colors([c('a', 1), c('b', 2)], {gone: 1}),
    {a: 1, b: 2},
    'a finished one holds no color',
  );
  assert.deepEqual(dates.colors([c('a', 1)], {a: 9}), {a: 1});
  assert.deepEqual(dates.colors([c('a', 1)], null), {a: 1});
});

void test('the newest choice of each list counts on every device, whatever order they are read in', async t => {
  const d = folder(t);
  const a = new Progress(d, 'pc');
  const b = new Progress(d, 'laptop');
  const now = (p: Progress) => gather(p.kept.colors.all(ALL).files);
  const choose = async (
    p: Progress,
    list: ColorsChange['list'],
    is: ColorsChange['is'],
    at: number,
  ) => {
    assert.equal(await p.kept.colors.keep(ALL, {list, is, at}), '');
    assert.deepEqual(await p.save(), []);
  };
  await choose(a, 'courses', {[C]: 4}, 1000);
  await choose(b, 'items', [2, 1, 3, 4, 5, 6], 2000);
  for (const p of [a, b]) {
    const g = now(p);
    assert.deepEqual(
      [sure(g.courses).is, sure(g.items).is, g.problems],
      [{[C]: 4}, [2, 1, 3, 4, 5, 6], []],
      'each list by itself',
    );
  }
  await choose(b, 'courses', {[C]: 5}, 3000);
  assert.equal(sure(sure(now(a).courses).is)[C], 5);
  await choose(a, 'courses', {[C]: 6}, 2500);
  assert.equal(
    sure(sure(now(a).courses).is)[C],
    5,
    'an older one changes nothing',
  );
  await choose(a, 'courses', null, 4000);
  assert.equal(sure(now(b).courses).is, null, 'put back');
  const [x, y] = [
    [1, 2],
    [2, 1],
  ].map(([p, q], n) => ({
    device: `${n}`,
    text: JSON.stringify({version: 1, courses: {is: {a: p, b: q}, at: 9}}),
  }));
  assert.deepEqual(
    gather([sure(x), sure(y)]).courses,
    gather([sure(y), sure(x)]).courses,
    'at the very same moment, every device picks the same one',
  );
  assert.deepEqual(a.conflicts([C]), []);
  put(path.join(d, 'devices/pc/all.colors-LAPTOP.json'), '{}');
  assert.equal(a.conflicts([C]).length, 1);
});

void test('only the approved colors: what makes no sense is left out, and what cannot be read is told', () => {
  const ok = {list: 'items', at: 5};
  assert.ok(
    kind.fits({...ok, is: [6, 5, 4, 3, 2, 1]}) &&
      kind.fits({...ok, is: null}) &&
      kind.fits({list: 'courses', at: 5, is: {a: 1}}),
  );
  for (const x of [
    {...ok, is: [1, 1, 3, 4, 5, 6]},
    {...ok, is: [1, 2, 3]},
    {...ok, is: ['#ff0000', 2, 3, 4, 5, 6]},
    {...ok, is: {a: 1}},
    {list: 'courses', at: 5, is: {a: 7}},
    {list: 'courses', at: 5, is: {a: '#fff'}},
    {list: 'courses', at: 5, is: [1]},
    {list: 'x', at: 5, is: null},
    {...ok, at: 'now', is: null},
  ]) {
    assert.ok(!kind.fits(x), JSON.stringify(x));
  }
  assert.deepEqual(
    parse(
      JSON.stringify({
        version: 1,
        items: {is: [9], at: 1},
        courses: {is: {a: 2}, at: 1},
      }),
    ),
    {version: 1, courses: {is: {a: 2}, at: 1}},
  );
  for (const text of ['', '{half', '{}', '[]', '{"version":2}']) {
    assert.throws(() => parse(text));
    assert.equal(gather([{device: 'tab', text}]).problems.length, 1);
  }
});

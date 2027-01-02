// One table says what syncing does with a file in every case, for the computer's
// decide() (apps/windows/syncing/cloud.ts) and for the tablet's Rules.decide
// (SyncCasesTest.kt): integration/syncing/shared/decide.cases.json. Here the
// computer's side, and that the table has every case of both.
import test from 'node:test';
import {readOwn} from '../../../apps/shared/rules/sure.ts';
import {decide} from '../../../apps/windows/syncing/cloud.ts';
import {PANE, assert, fs, path} from '../../helpers/unit.kit.ts';

const SIDES = ['computer', 'tablet'] as const;
type Side = (typeof SIDES)[number];
interface Row {
  readonly files: string;
  readonly yours: boolean;
  readonly own: boolean;
  readonly do: string;
  readonly only?: Side;
  readonly why?: string;
}
const {why, rows} = readOwn<{why: Record<string, string>; rows: Row[]}>(
  fs.readFileSync(
    path.join(PANE, 'tests/integration/syncing/shared/decide.cases.json'),
    'utf8',
  ),
);

/**
 * Every way the three can be there or not, and be the same or not: the check
 * values are named in the order they come, a, then b, then c.
 */
const one = ['-', 'a', 'b', 'c'];
const FILES = one
  .flatMap(here =>
    one.flatMap(base => one.map(there => [here, base, there] as const)),
  )
  .filter(three => {
    const named = [...new Set(three.filter(x => x !== '-'))].join('');
    return 'abc'.startsWith(named);
  })
  .map(three => three.join(' '));

/** Whose a file can be: yours and own, as Rules.kt has them. */
const WHOSE: Record<Side, ReadonlyArray<readonly [boolean, boolean]>> = {
  // every file on the computer is yours, and some are its own
  computer: [
    [true, false],
    [true, true],
  ],
  // its own isn't yours until the device has synced once (Pass.look)
  tablet: [
    [true, false],
    [true, true],
    [false, false],
    [false, true],
  ],
};

const named = (r: Pick<Row, 'files' | 'own' | 'yours'>) =>
  `${r.files}, yours ${r.yours}, own ${r.own}`;

void test('the table has every case of each side once, and says why where the two differ', () => {
  assert.equal(FILES.length, 15);
  for (const side of SIDES) {
    const its = rows.filter(r => (r.only ?? side) === side).map(r => named(r));
    const wanted = FILES.flatMap(files =>
      WHOSE[side].map(([yours, own]) => named({files, yours, own})),
    );
    const wrong = [
      ...wanted
        .map(w => [w, its.filter(x => x === w).length] as const)
        .filter(([, n]) => n !== 1)
        .map(([w, n]) => `${w}: ${n} rows`),
      ...its.filter(x => !wanted.includes(x)).map(x => `${x}: no such case`),
    ];
    assert.deepEqual(wrong, [], `the ${side}'s rows`);
  }
  for (const r of rows) {
    assert.ok(!r.only || SIDES.includes(r.only), `${named(r)}: ${r.only}`);
    assert.equal(
      !!r.why && Object.hasOwn(why, r.why),
      !!r.only,
      `${named(r)}: a row for one side says why, and no other does`,
    );
    // a mark that isn't needed goes
    const other = rows.find(
      x => x !== r && x.only && r.only && named(x) === named(r),
    );
    assert.notEqual(other?.do, r.do, `${named(r)}: both sides do the same`);
  }
  assert.deepEqual(
    Object.keys(why).filter(k => !rows.some(r => r.why === k)),
    [],
    'no row gives these reasons',
  );
});

void test('the computer decides every case as the table says', () => {
  const wrong = rows
    .filter(r => r.only !== 'tablet')
    .flatMap(r => {
      const [here = null, base = null, there = null] = r.files
        .split(' ')
        .map(x => (x === '-' ? null : x));
      const does = decide(here, base, there, r.own);
      return does === r.do
        ? []
        : [`${named(r)}: ${does}, and the table says ${r.do}`];
    });
  assert.deepEqual(wrong, []);
});

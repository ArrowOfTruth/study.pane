// The same day everywhere: the calendar and the flashcards in other time zones,
// and over the nights when the clock changes. Each zone is a Node of its own,
// since the clock is set as one starts.
import test from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {PANE, assert, path} from '../../helpers/unit.kit.ts';

/** What a zone's Node says. */
interface Said {
  days: string[];
  weeks: string[][];
  months: string[];
  cards: string[];
  /** How far from UTC it ran, in minutes. */
  here?: number;
}

const ASKS = `import * as dates from '${pathToFileURL(path.join(PANE, 'apps/shared/rules/dates.ts')).href}'; import * as cards from '${pathToFileURL(path.join(PANE, 'apps/shared/rules/cards.ts')).href}';
const DAY = 864e5, out = { days: [], weeks: [], months: [], cards: [], here: new Date(2027, 0, 1).getTimezoneOffset() };
for (let d = '2026-12-20', n = 0; n < 400; n++, d = dates.plus(d, 1)) { out.days.push(d); if (dates.between('2026-12-20', d) !== n) throw new Error(d + ' is not ' + n + ' days on'); if (dates.plus(dates.plus(d, 45), -45) !== d) throw new Error(d); }
for (const d of ['2027-03-14', '2027-03-28', '2027-10-31', '2027-11-07', '2027-04-04']) { out.weeks.push(dates.week(d)); out.months.push(dates.month(d).flat().join()); }
for (const d of ['2027-03-13', '2027-03-27', '2027-10-30', '2027-11-06']) { const at = +dates.at(d) + 9 * 36e5, s = { S: 20, D: 5, last: at - 20 * DAY, first: 1, soon: false, misses: 0, times: 5 }, b = new Date(cards.back(cards.answer(s, 3, at)));
  if (b.getHours() || b.getMinutes()) throw new Error('a flashcard comes back at ' + b); out.cards.push(dates.iso ? dates.iso(b) : [b.getFullYear(), b.getMonth() + 1, b.getDate()].join('-')); }
console.log(JSON.stringify(out));`;

void test('every time zone has the same days, weeks, and months, also when the clock changes', async () => {
  const zones = {
    'America/New_York': 300,
    'America/Los_Angeles': 480,
    'Europe/Berlin': -60,
    'Asia/Kolkata': -330,
    'Pacific/Auckland': -780,
    UTC: 0,
  };
  const all = await Promise.all(
    Object.keys(zones).map(
      async TZ =>
        new Promise<Said>((resolve, reject) => {
          cp.execFile(
            process.execPath,
            ['--input-type=module', '-e', ASKS],
            {env: {...process.env, TZ}},
            (e, o, err) =>
              e
                ? reject(new Error(`${TZ}: ${err.slice(0, 600)}`))
                : resolve(readOwn<Said>(o)),
          );
        }),
    ),
  );
  for (const [n, min] of Object.values(zones).entries()) {
    assert.equal(
      sure(all[n]).here,
      min,
      `${Object.keys(zones)[n]} is not the zone it ran in`,
    );
  }
  const {here, ...first} = sure(all[0]);
  assert.equal(new Set(first.days).size, 400);
  assert.ok(first.weeks.every(w => w.length === 7 && new Set(w).size === 7));
  for (const [n, a] of all.entries()) {
    delete a.here;
    assert.deepEqual(a, first, Object.keys(zones)[n]);
  }
});

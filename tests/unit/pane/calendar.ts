// The calendar (apps/shared/rules/dates.ts), from each schedule.md.
import test from 'node:test';
import type {Left} from '../../../apps/shared/rules/dates.ts';
import type {Course, ShownItem, Unit} from '../../../apps/shared/rules/list.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {dates as days} from '../../../apps/windows/courses.ts';
import {assert, dates, standIn} from '../../helpers/unit.kit.ts';
import type {Part} from '../../helpers/unit.kit.ts';

const SCHEDULE = `## Exam 1

| Folder | Title | Tested |
|---|---|---|
| \`lec/ch.18\` | A | yes |

## Dates

**Tentative** (2026.12.24): worked out early.

Dr. Someone. Lecture: Tuesday and Thursday, 10:30-11:45 AM, Gull Hall 210 (X 1-1). Lab: Tuesday and Thursday, 1:00-2:50 PM, Gull Hall 104 (X 1-1L).

| Day | Lecture | Lab |
|---|---|---|
| Tue 2027.02.02 | \`lec/ch.18\`, \`lec/ch.28\`: Orientation; Long tails. Quiz 1, bells | \`lab/ex.42\`: Spars |
| Thu 2027.02.04 | **Exam 1 and the final** | Ex 5-6: *Paper* weights. Quiz 12, Ex 1-2; lab report due |
| Mon-Sun 2027.03.15-21 | Spring break | Spring break |
| Thu 2027.05.13 | **Exam 2 (final)** | No class |

## Changes
- one
`;
void test('the calendar reads each class day from schedule.md', () => {
  const d = sure(days(SCHEDULE));
  assert.deepEqual(
    [d.by, d.tentative, d.lec, d.lab],
    [
      'Dr. Someone',
      true,
      {time: '10:30-11:45 AM', room: 'Gull Hall 210'},
      {time: '1:00-2:50 PM', room: 'Gull Hall 104'},
    ],
  );
  assert.deepEqual(d.days, [
    {
      day: '2027-02-02',
      lec: {
        units: ['lec/ch.18', 'lec/ch.28'],
        title: 'Orientation; Long tails',
        quiz: 'Quiz 1, bells',
      },
      lab: {units: ['lab/ex.42'], title: 'Spars'},
    },
    {
      day: '2027-02-04',
      lec: {
        test: 'Exam 1',
        id: 'lec/exam.01',
        title: 'Exam 1 and the final',
        units: [],
      },
      lab: {
        units: [],
        title: 'Ex 5-6: Paper weights',
        quiz: 'Quiz 12, Ex 1-2; lab report due',
      },
    },
    {day: '2027-03-15', to: '2027-03-21', off: 'Spring break'},
    {
      day: '2027-05-13',
      lec: {
        test: 'Exam 2',
        id: 'lec/exam.02',
        title: 'Exam 2 (final)',
        units: [],
      },
    },
  ]);
  assert.equal(days('## Exam 1\n'), null, 'a course without dates has none');
});

void test('each course has a color of its own, and keeps it', () => {
  const c = (code: string, color?: number) => standIn<Course>({code, color});
  assert.deepEqual(dates.colors([c('a'), c('b'), c('c')]), {a: 1, b: 2, c: 3});
  assert.deepEqual(
    dates.colors([c('new'), c('a', 1), c('b', 2)]),
    {a: 1, b: 2, new: 3},
    'a new one takes none that is given',
  );
  assert.deepEqual(
    dates.colors([c('b', 2)]),
    {b: 2},
    'and a finished one changes nothing',
  );
  assert.deepEqual(
    dates.colors([c('a', 9), c('b', 1), c('c', 1)]),
    {b: 1, a: 2, c: 3},
    'one that is wrong, or given twice, is left out',
  );
  assert.deepEqual(
    Object.values(dates.colors('abcdefg'.split('').map(x => c(x)))),
    [1, 2, 3, 4, 5, 6, 1],
    'a seventh shares one',
  );
});

void test('days, weeks, and months', () => {
  assert.deepEqual(dates.week('2027-02-02'), [
    '2027-01-31',
    '2027-02-01',
    '2027-02-02',
    '2027-02-03',
    '2027-02-04',
    '2027-02-05',
    '2027-02-06',
  ]);
  assert.equal(dates.month('2027-02-15').length, 5);
  assert.equal(
    dates.month('2026-02-01').length,
    4,
    'one that is exactly four weeks',
  );
  assert.equal(
    dates.plus('2027-03-13', 1),
    '2027-03-14',
    'over the clock change',
  );
  assert.equal(dates.between('2027-03-13', '2027-03-15'), 2);
  assert.equal(
    dates.nextMonth('2027-01-31', 1),
    '2027-02-01',
    'never skips a short month',
  );
  assert.equal(dates.nextMonth('2027-01-31', -1), '2026-12-01');
  assert.deepEqual(
    ['8:30-10:20 AM', '11:30 AM-12:45 PM', '1:00-2:50 PM', '12:15-1:00 PM'].map(
      x => dates.starts(x),
    ),
    [510, 690, 780, 735],
  );
  const c = standIn<Course>({name: 'X 1', dates: days(SCHEDULE)});
  assert.deepEqual(
    dates.on([c], '2027-02-04').classes.map(x => [x.side, x.test || x.title]),
    [
      ['lec', 'Exam 1'],
      ['lab', 'Ex 5-6: Paper weights'],
    ],
  );
  assert.equal(dates.on([c, c], '2027-03-18').off, 'Spring break');
});

void test("what's left before an exam, and how much that is a day", () => {
  const read = (done: string | null, more?: Part<ShownItem>) => ({
    type: 'reading' as const,
    first: 1,
    last: 4,
    done,
    ...more,
  });
  const units = standIn<Unit[]>([
    {
      items: [
        read(null),
        read('x'),
        read(null, {optional: true}),
        read(null, {at: 3}),
        {type: 'vid', minutes: 60, share: 0.5},
        {type: 'wksht'},
      ],
    },
    {notTested: 'only the lab', items: [read(null)]},
  ]);
  const l = dates.left(units);
  assert.deepEqual(
    l,
    {sections: 2, vids: 1, minutes: 4 * 2.5 + 2 * 2.5 + 30, film: 30},
    'only what counts, and the pages and minutes that are left',
  );
  assert.equal(dates.aDay(l, '2027-02-02', '2027-02-05'), 'about 15 min a day');
  assert.equal(
    dates.aDay(l, '2027-02-05', '2027-02-05'),
    '',
    'nothing on the day itself',
  );
  assert.equal(
    dates.aDay(standIn<Left>({minutes: 0}), '2027-02-02', '2027-02-05'),
    '',
  );
  assert.deepEqual(
    [2, 42, 58, 70, 118, 135].map(x => dates.about(x)),
    [
      'about 5 min',
      'about 40 min',
      'about 1 h',
      'about 1 h 15 min',
      'about 2 h',
      'about 2 h 15 min',
    ],
  );
  assert.deepEqual(
    [0, 1, 9].map(x => dates.days(x)),
    ['today', 'tomorrow', 'in 9 days'],
  );
});

void test('the class N opens: the one that is on, about to begin, or was last', () => {
  const courses = standIn<Course[]>([
    {
      name: 'A',
      dates: {
        lec: {time: '10:30-11:45 AM'},
        lab: {time: '1:00-3:45 PM'},
        days: [
          {
            day: '2027-01-19',
            lec: {title: 'x', units: []},
            lab: {title: 'y', units: []},
          },
          {day: '2027-01-21', off: 'Snow'},
          {day: '2027-02-11', lec: {title: 'Exam', test: 'Exam 1', units: []}},
        ],
      },
    },
  ]);
  const at = (d: string, h: number, m: number) => {
    const x = dates.classAt(
      courses,
      new Date(2027, Number(d.slice(0, 2)) - 1, Number(d.slice(3)), h, m),
    );
    return x && `${x.side} ${x.day}`;
  };
  assert.equal(at('01.18', 12, 0), null);
  assert.equal(at('01.19', 10, 19), null);
  for (const [h, m] of [
    [10, 20],
    [10, 30],
    [11, 45],
    [12, 49],
  ] satisfies Array<[number, number]>) {
    assert.equal(at('01.19', h, m), 'lec 2027-01-19', `${h}:${m}`);
  }
  for (const [h, m] of [
    [12, 50],
    [13, 0],
    [23, 0],
  ] satisfies Array<[number, number]>) {
    assert.equal(at('01.19', h, m), 'lab 2027-01-19', `${h}:${m}`);
  }
  assert.equal(at('01.21', 11, 0), 'lab 2027-01-19', 'a day off');
  assert.equal(at('02.11', 11, 0), 'lab 2027-01-19', 'an exam has no notes');
  // the button at the top: only around the class itself
  const now = (d: string, h: number, m: number) => {
    const x = dates.classNow(
      courses,
      new Date(2027, Number(d.slice(0, 2)) - 1, Number(d.slice(3)), h, m),
    );
    return x && `${x.side} ${x.says}`;
  };
  assert.deepEqual(
    (
      [
        [10, 19],
        [10, 20],
        [10, 30],
        [11, 45],
        [12, 0],
        [12, 1],
        [12, 50],
        [13, 0],
        [15, 45],
        [16, 1],
      ] satisfies Array<[number, number]>
    ).map(([h, m]) => now('01.19', h, m)),
    [
      null,
      'lec at 10:30 AM',
      'lec until 11:45 AM',
      'lec until 11:45 AM',
      'lec ended at 11:45 AM',
      null,
      'lab at 1:00 PM',
      'lab until 3:45 PM',
      'lab until 3:45 PM',
      null,
    ],
  );
  assert.deepEqual(
    [now('01.20', 11, 0), now('01.21', 11, 0), now('02.11', 11, 0)],
    [null, null, null],
    'on another day, a day off, or an exam',
  );
});

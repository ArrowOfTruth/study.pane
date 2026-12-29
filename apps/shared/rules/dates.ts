// The calendar's days and sums, for the page (calendar.ts) and the tests. It
// counts what's left and how long that takes, and never says when to do it. A
// day is written "2027-02-04" everywhere.
import * as rules from './rules.ts';
import {sure} from './sure.ts';
import type {Course, Covered, Meets, Side, Unit} from './list.ts';

/** A class on a day, or a test: whose, when and where, and what it covers. */
export type Class = Covered &
  Partial<Meets> & {readonly c: Course; readonly side: Side};
/** One class: whose, lecture or lab, and its day. */
export interface ClassAt {
  readonly c: Course;
  readonly side: Side;
  readonly day: string;
}
/** An exam or a practical, and its day. */
export interface Test {
  readonly c: Course;
  readonly id: string;
  readonly test: string;
  readonly day: string;
}
/** What's left to read and watch. */
export interface Left {
  sections: number;
  vids: number;
  minutes: number;
  film: number;
}

const SIDES: readonly Side[] = ['lec', 'lab'];

const A_PAGE = 2.5; // minutes to read one: a guess
const two = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
// noon, so a clock change never moves it to another day
const at = (day: string) =>
  new Date(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8)),
    12,
  );
const plus = (day: string, n: number) => {
  const d = at(day);
  d.setDate(d.getDate() + n);
  return iso(d);
};
const between = (a: string, b: string) =>
  Math.round((Number(at(b)) - Number(at(a))) / 864e5);
const say = (day: string, how: Intl.DateTimeFormatOptions) =>
  at(day).toLocaleDateString('en-US', how);
const long = (day: string) =>
  say(day, {weekday: 'long', month: 'long', day: 'numeric'});
const short = (day: string) =>
  say(day, {weekday: 'short', month: 'short', day: 'numeric'});
// Sunday first
const week = (day: string) => {
  const first = plus(day, -at(day).getDay());
  return Array.from({length: 7}, (_, n) => plus(first, n));
};
/**
 * A month's weeks, with the days around it that fill the first and the last
 * one.
 */
function month(day: string) {
  const out: string[][] = [];
  for (
    let d = `${day.slice(0, 8)}01`;
    d.slice(0, 7) <= day.slice(0, 7);
    d = plus(sure(out.at(-1)?.[6]), 1)
  ) {
    out.push(week(d));
  }
  return out;
}
const nextMonth = (day: string, n: number) => {
  const d = at(`${day.slice(0, 8)}01`);
  d.setMonth(d.getMonth() + n);
  return iso(d);
};

/**
 * When a class starts, in minutes, to put a day's classes in order:
 * "10:30-11:45 AM" says AM or PM only once.
 */
const starts = (time?: string) => span(time)[0];
/** And when it ends too. */
function span(time = ''): [from: number, to: number] {
  const m = /^(\d+):(\d+)(?: ([AP])M)?-(\d+):(\d+) ([AP])M/.exec(time);
  const minute = (h?: string, min?: string, half?: string) =>
    (Number(h) % 12) * 60 + Number(min) + (half === 'P' ? 720 : 0);
  return m
    ? [minute(m[1], m[2], m[3] || m[6]), minute(m[4], m[5], m[6])]
    : [0, 0];
}

/**
 * What every course has on a day: { classes: [{ c, side, time, room, ...what's
 * covered }], off: "Spring break" }.
 */
function on(courses: readonly Course[], day: string) {
  const classes: Class[] = [];
  const off = new Set<string>();
  for (const c of courses) {
    for (const d of (c.dates ?? {days: []}).days) {
      if (d.to ? day < d.day || day > d.to : d.day !== day) continue;
      if (d.off) off.add(d.off);
      for (const side of SIDES) {
        const its = d[side];
        if (its) classes.push({c, side, ...c.dates?.[side], ...its});
      }
    }
  }
  return {
    classes: classes.toSorted((a, b) => starts(a.time) - starts(b.time)),
    off: [...off].join(', '),
  };
}

/**
 * The class that's on, or else the one that's about to begin, or else the last
 * there was: { c, side, day }. Nothing before the first one.
 */
function classAt(courses: readonly Course[], now: Date): ClassAt | null {
  const today = iso(now);
  const min = now.getHours() * 60 + now.getMinutes();
  const SOON = 10;
  const all = courses
    .flatMap(c =>
      (c.dates ?? {days: []}).days
        .filter(d => !d.off && d.day <= today)
        .map(d => d.day),
    )
    .filter((d, n, a) => a.indexOf(d) === n)
    .toSorted()
    .toReversed();
  for (const day of all) {
    // the last one first
    const its = on(courses, day)
      .classes.filter(x => !x.test)
      .map(x => ({x, at: day === today ? span(x.time) : ([-1, -1] as const)}))
      .toReversed();
    const hit =
      its.find(({at: when}) => when[0] <= min && min <= when[1]) ??
      its.find(({at: when}) => when[0] - SOON <= min);
    if (hit) return {c: hit.x.c, side: hit.x.side, day};
  }
  return null;
}

const hour = (m: number) =>
  `${((Math.floor(m / 60) + 11) % 12) + 1}:${two(m % 60)} ${m < 720 ? 'AM' : 'PM'}`;
const AFTER = 15;
/**
 * The class to offer notes for now, from 10 minutes before it begins until 15
 * after it ends: { c, side, day, says: "until 11:45 AM" }. Nothing at any other
 * time.
 */
function classNow(courses: readonly Course[], now: Date) {
  const x = classAt(courses, now);
  const min = now.getHours() * 60 + now.getMinutes();
  if (!x || x.day !== iso(now)) return null;
  const [from, to] = span(
    on(courses, x.day).classes.find(y => y.c === x.c && y.side === x.side)
      ?.time,
  );
  return !to || min > to + AFTER
    ? null
    : {
        ...x,
        says:
          min < from
            ? `at ${hour(from)}`
            : min <= to
              ? `until ${hour(to)}`
              : `ended at ${hour(to)}`,
      };
}

/** Every exam and practical, by date: { c, id, test, day }. */
const tests = (courses: readonly Course[]): Test[] =>
  courses
    .flatMap(c =>
      (c.dates ?? {days: []}).days.flatMap(d =>
        SIDES.flatMap(s => {
          const {id, test} = d[s] ?? {};
          return id && test ? [{c, id, test, day: d.day}] : [];
        }),
      ),
    )
    .toSorted((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

/**
 * What's left to read and watch in some chapters: { sections, vids, minutes:
 * with both, film: of the vids alone }.
 */
function left(units: readonly Unit[]) {
  const out: Left = {sections: 0, vids: 0, minutes: 0, film: 0};
  for (const i of units.filter(u => !u.notTested).flatMap(u => u.items)) {
    if (i.done) continue;
    if (i.type === 'reading' && !i.optional) {
      out.sections++;
      out.minutes += (i.last - (rules.pageOf(i) || i.first) + 1) * A_PAGE;
    }
    if (i.type === 'vid') {
      out.vids++;
      out.film += (i.minutes || 0) * (1 - (i.share || 0));
    }
  }
  out.minutes += out.film;
  return out;
}

/** "about 50 min": to 5 minutes, and from an hour on to a quarter of one. */
function about(minutes: number) {
  const by = minutes < 57.5 ? 5 : 15;
  const m = Math.max(5, Math.round(minutes / by) * by);
  return `about ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}`;
}
const days = (n: number) =>
  n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
/**
 * What's left before a test, spread evenly over the days until it: "about 1 h a
 * day". Nothing on the day itself, or when nothing's left.
 */
const aDay = (its: Left, today: string, day: string) => {
  const n = between(today, day);
  return n > 0 && its.minutes ? `${about(its.minutes / n)} a day` : '';
};

/**
 * Which of the six colors (--course-1 to 6 in style.css) each course has: {
 * "kite.101": 1 }. It's the one chosen in Settings (palette.ts), or else the
 * one its course.json gives it as "color",
 *  so it keeps it when another course begins or ends, and else the first that's
 *  free. A seventh course has to share.
 */
function colors(
  courses: readonly Course[],
  chosen?: Record<string, number> | null,
) {
  const out: Record<string, number> = {};
  const all = [1, 2, 3, 4, 5, 6];
  const free = (n: number) => !Object.values(out).includes(n);
  for (const c of courses) {
    const its = chosen?.[c.code];
    if (its && all.includes(its)) out[c.code] = its;
  }
  for (const c of courses) {
    if (!out[c.code] && c.color && all.includes(c.color) && free(c.color)) {
      out[c.code] = c.color;
    }
  }
  for (const [n, c] of courses.entries()) {
    out[c.code] ||= all.find(x => free(x)) ?? (n % 6) + 1;
  }
  return out;
}

export {
  iso,
  at,
  plus,
  between,
  say,
  long,
  short,
  week,
  month,
  nextMonth,
  starts,
  span,
  on,
  classAt,
  classNow,
  tests,
  left,
  about,
  days,
  aDay,
  colors,
};

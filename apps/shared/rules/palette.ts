// The calendar's colors, chosen in Settings: one for each course, and one for
// each kind of item. Only from the two lists approved by the user (2026.12.26),
// so none is ever too close to another. Each color is used once in its list:
// picking one that's taken makes the two trade places. The colors themselves
// are in style.css. Everywhere but in the calendar, what they mean stays as it
// is.
//   Each device keeps its own choice in devices/<device>/all.colors.json, one
//   file for all the courses, and the newest choice of each list counts on
//   every device:
//     { version, courses: { is: { "kite.101": 1 }, at },
//       items: { is: [1, 2, 3, 4, 5, 6], at } }
//     is: null once it was put back
//     at: when, in ms
import type {DeviceFile} from './list.ts';
import {hasFields, isNumber, sure, wordsOf} from './sure.ts';
import type {Kind} from './yours.ts';
import {addKind} from './yours.ts';

/** Which color each course has, or each kind of item, in their order. */
export interface Colors {
  readonly courses: Record<string, number>;
  readonly items: number[];
}
type ListName = keyof Colors;
/** What was chosen, or null once it was put back, and when, in ms. */
export interface Choice<Is = Colors[ListName]> {
  readonly is: Is | null;
  readonly at: number;
}
type Chosen = {[L in ListName]?: Choice<Colors[L]>};
/** A device's file. */
export interface ColorsFile extends Chosen {
  readonly version: number;
}
/** One list, chosen again. */
export type ColorsChange =
  | (Choice<Colors['courses']> & {readonly list: 'courses'})
  | (Choice<Colors['items']> & {readonly list: 'items'});

const FORMAT = 1;
const ALL = 'all';
const LISTS = ['courses', 'items'] as const;
// --course-1 to 6
const LIGHT = ['Lime', 'Pink', 'Sky', 'Lavender', 'Aqua', 'Green'];
// and each one's name in style.css
const DEEP: ReadonlyArray<[name: string, style: string]> = [
  ['Blue', 'read'],
  ['Purple', 'lab'],
  ['Red', 'quiz'],
  ['Slate', 'accent'],
  ['Brown', 'vid'],
  ['Green', 'done'],
];
/**
 * The kinds of items, in the order of their first colors: its name in the
 * calendar's styles (--is-read), what it's called, and an example.
 */
const ITEMS: ReadonlyArray<
  [
    id: 'done' | 'exam' | 'lab' | 'quiz' | 'read' | 'vid',
    name: string,
    example: string,
  ]
> = [
  ['read', 'Lecture and reading', 'Ch 18'],
  ['lab', 'Lab', 'Ex 32'],
  ['quiz', 'Quiz', 'Quiz 1'],
  ['exam', 'Exam or practical', 'Exam 1'],
  ['vid', 'Vid', 'Vid 2'],
  ['done', 'Completed', '18-2'],
];
const FIRST = ITEMS.map((_, n) => n + 1);

const one = (n: unknown) => typeof n === 'number' && FIRST.includes(n);
const isItems = (x: unknown): x is number[] =>
  Array.isArray(x) && x.length === 6 && FIRST.every(n => x.includes(n));
const isCourses = (x: unknown): x is Record<string, number> =>
  hasFields(x) && Object.values(x).every(n => one(n));
const fits = (x: unknown): x is ColorsChange =>
  hasFields(x) &&
  isNumber(x['at']) &&
  (x['list'] === 'items'
    ? x['is'] === null || isItems(x['is'])
    : x['list'] === 'courses' && (x['is'] === null || isCourses(x['is'])));
/**
 * A device's file. It throws when it can't be read, or a newer version wrote
 * it, so it's never written over. A list that makes no sense is left out.
 */
function parse(text: string): ColorsFile {
  const d: unknown = JSON.parse(text);
  if (!hasFields(d) || !(Number(d['version']) > 0)) {
    throw new Error('not a file of colors');
  }
  if (Number(d['version']) > FORMAT) {
    throw new Error('a newer version of the pane wrote it');
  }
  const out: ColorsFile = {version: FORMAT};
  for (const list of LISTS) {
    const its = d[list];
    const change = {...(hasFields(its) ? its : {}), list};
    if (fits(change)) put(out, change);
  }
  return out;
}
// at the very same moment, every device still has to pick the same one
const newer = <Is>(a: Choice<Is> | undefined, b: Choice<Is>) =>
  !a ||
  b.at > a.at ||
  (b.at === a.at && JSON.stringify(b.is) > JSON.stringify(a.is))
    ? {is: b.is, at: b.at}
    : a;
/** Put one choice in, if it's the newest. */
function put(d: Chosen, x: ColorsChange) {
  if (x.list === 'items') {
    d.items = newer(d.items, x);
  } else {
    d.courses = newer(d.courses, x);
  }
}
const join = <T extends Chosen>(d: T, {courses, items}: Chosen): T => {
  if (courses) put(d, {list: 'courses', ...courses});
  if (items) put(d, {list: 'items', ...items});
  return d;
};
// A change is { list, is, at }
export const KIND: Kind<ColorsFile, ColorsChange, Chosen> = {
  what: 'colors',
  ext: '.colors',
  safe: 'colors.json',
  whole: ALL,
  blank: () => ({version: FORMAT}),
  parse,
  fits,
  join: (d, waits) => {
    join(d, waits);
  },
  both: (d, other) => {
    join(d, other);
  },
  text: ({courses, items}) =>
    `${JSON.stringify({version: FORMAT, courses, items}, null, 1)}\n`,
  add: (waits, change) => {
    const all = waits ?? {};
    put(all, change);
    return all;
  },
  mark: d => LISTS.map(l => d[l]?.at),
};
addKind('colors', KIND);
/**
 * What counts, from every device's file, [{ device, text }]: { courses, items,
 * problems }.
 */
function gather(files: readonly DeviceFile[]) {
  const out: Chosen & {problems: string[]} = {problems: []};
  for (const {device, text} of files) {
    try {
      join(out, parse(text));
    } catch (e) {
      out.problems.push(
        `The calendar's colors from ${device} can't be read (${wordsOf(e)}).`,
      );
    }
  }
  return out;
}
/**
 * Give one of a list color n: { is: the whole list as it is then, with: the one
 * it traded places with, if any }. now: { name: color } or [color, ...].
 */
function trade(
  now: readonly number[],
  who: number,
  n: number,
): {is: number[]; with: string | undefined};
function trade(
  now: Readonly<Record<string, number>>,
  who: string,
  n: number,
): {is: Record<string, number>; with: string | undefined};
function trade(
  now: readonly number[] | Readonly<Record<string, number>>,
  who: string | number,
  n: number,
) {
  const is: Record<string, number> = Object.fromEntries(Object.entries(now));
  const other = Object.keys(is).find(k => is[k] === n && k !== String(who));
  if (other !== undefined) is[other] = sure(is[who]);
  is[who] = n;
  return {is: Array.isArray(now) ? Object.values(is) : is, with: other};
}

export {FORMAT, ALL, LIGHT, DEEP, ITEMS, FIRST, fits, parse, gather, trade};

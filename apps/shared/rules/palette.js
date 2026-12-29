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
import {YOURS} from './yours.js';

const FORMAT = 1;
const ALL = 'all';
const LISTS = ['courses', 'items'];
// --course-1 to 6
const LIGHT = ['Lime', 'Pink', 'Sky', 'Lavender', 'Aqua', 'Green'];
// and each one's name in style.css
const DEEP = [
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
const ITEMS = [
  ['read', 'Lecture and reading', 'Ch 18'],
  ['lab', 'Lab', 'Ex 32'],
  ['quiz', 'Quiz', 'Quiz 1'],
  ['exam', 'Exam or practical', 'Exam 1'],
  ['vid', 'Vid', 'Vid 2'],
  ['done', 'Completed', '18-2'],
];
const FIRST = ITEMS.map((_, n) => n + 1);

const one = n => FIRST.includes(n);
const fits = x =>
  !!x &&
  LISTS.includes(x.list) &&
  Number.isFinite(x.at) &&
  (x.is === null ||
    (x.list === 'items'
      ? Array.isArray(x.is) &&
        x.is.length === 6 &&
        FIRST.every(n => x.is.includes(n))
      : !!x.is &&
        typeof x.is === 'object' &&
        !Array.isArray(x.is) &&
        Object.values(x.is).every(n => one(n))));
/**
 * A device's file. It throws when it can't be read, or a newer version wrote
 * it, so it's never written over. A list that makes no sense is left out.
 */
function parse(text) {
  const d = JSON.parse(text);
  if (!d || !(d.version > 0)) throw new Error('not a file of colors');
  if (d.version > FORMAT) {
    throw new Error('a newer version of the pane wrote it');
  }
  return {
    version: FORMAT,
    ...Object.fromEntries(
      LISTS.filter(l => d[l] && fits({list: l, ...d[l]})).map(l => [
        l,
        {is: d[l].is, at: d[l].at},
      ]),
    ),
  };
}
// at the very same moment, every device still has to pick the same one
const newer = (a, b) =>
  !a ||
  b.at > a.at ||
  (b.at === a.at && JSON.stringify(b.is) > JSON.stringify(a.is))
    ? b
    : a;
const join = (d, more) => {
  for (const l of LISTS) {
    if (more[l]) d[l] = newer(d[l], more[l]);
  }
  return d;
};
// A change is { list, is, at }
YOURS.colors = {
  what: 'colors',
  ext: '.colors',
  safe: 'colors.json',
  whole: ALL,
  blank: () => ({version: FORMAT}),
  parse,
  fits,
  join,
  both: join,
  text: ({courses, items}) =>
    `${JSON.stringify({version: FORMAT, courses, items}, null, 1)}\n`,
  add: (waits, {list, is, at}) => join(waits || {}, {[list]: {is, at}}),
  mark: d => LISTS.map(l => d[l] && d[l].at),
};
/**
 * What counts, from every device's file, [{ device, text }]: { courses, items,
 * problems }.
 */
function gather(files) {
  const out = {problems: []};
  for (const {device, text} of files) {
    try {
      join(out, parse(text));
    } catch (e) {
      out.problems.push(
        `The calendar's colors from ${device} can't be read (${e.message}).`,
      );
    }
  }
  return out;
}
/**
 * Give one of a list color n: { is: the whole list as it is then, with: the one
 * it traded places with, if any }. now: { name: color } or [color, ...].
 */
function trade(now, who, n) {
  const is = Array.isArray(now) ? [...now] : {...now};
  const other = Object.keys(is).find(k => is[k] === n && k !== String(who));
  if (other !== undefined) is[other] = is[who];
  is[who] = n;
  return {is, with: other};
}

export {FORMAT, ALL, LIGHT, DEEP, ITEMS, FIRST, fits, parse, gather, trade};

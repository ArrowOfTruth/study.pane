// What every part of the main screen reads the list by, and says the same way:
// a course's lab and lecture, a chapter's sections, and how much of something
// is left.
import {state} from './app.ts';
import {el} from './el.ts';
import * as rules from '../rules/rules.ts';
import type {
  Course,
  ShownReading,
  ShownVid,
  Side,
  Unit,
} from '../rules/list.ts';

export const hours = (minutes: number) => {
  const m = Math.round(minutes);
  return m >= 60
    ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim()
    : `${m} min`;
};
export const plural = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? '' : 's'}`;
export const tag = (by?: string | null) =>
  by ? el('span.tag', `Extracurricular: ${by}`) : null;
export const bar = (share: number, says: string) =>
  el(
    'div.bar',
    {role: 'img', 'aria-label': says},
    el('i', {style: `width:${100 * share}%`}),
  );
// The Android app shows this page too. Ask what the app can do (pane.can),
// never which one it is.
export const plays = (i: ShownVid) => i.file && pane.can.vids; // else it opens on YouTube
// whether your place in it is known: not for a vid the computer has no copy of
export const kept = (i: ShownVid) => i.file || !pane.can.vids;
// the lab and the lecture of a course are two separate views, always in this
// order
export const SIDES = {lab: 'LAB', lec: 'LEC'} as const;
export const WHOLE = {lab: 'Lab', lec: 'Lecture'} as const;
const ORDER: readonly Side[] = ['lab', 'lec'];
export const sidesOf = (c: Course) =>
  ORDER.filter(s => c.groups.some(g => g.side === s));
/**
 * The view a side has: only its exams or practicals. A course with nothing yet
 * has one view, with no side.
 */
export const groupsOf = (c: Course, s?: Side | '' | null) =>
  c.groups.filter(g => !s || g.side === s);
export const minutesLeft = (i: ShownVid) => (i.minutes ?? 0) * (1 - i.share);
export const sectionsOf = (u: Unit) =>
  u.items.filter(i => i.type === 'reading').filter(i => !i.optional);
export const pagesOf = (i: ShownReading) =>
  /^[^\d]*\d+$/.test(i.printed) ? `p. ${i.printed}` : `pp. ${i.printed}`;

/**
 * The vid to go on with: the one played last here, or else one of this
 * course's.
 */
export function unfinished() {
  const all = state.data.courses.flatMap(c =>
    c.groups.flatMap(g =>
      g.units.flatMap(x =>
        x.items
          .filter(i => i.type === 'vid')
          .filter(i => kept(i) && rules.resumeAt(i))
          .map(i => ({c, x, i})),
      ),
    ),
  );
  const last = localStorage.getItem('lastvid') ?? '';
  return (
    all.find(o => [o.i.id, `${o.c.code}|${o.i.id}`].includes(last)) ??
    all.find(o => o.c.code === state.at.course) ??
    all[0]
  );
}

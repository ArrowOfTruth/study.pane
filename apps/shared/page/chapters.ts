// What every part of the main screen reads the list by, and says the same way:
// a course's lab and lecture, a chapter's sections, and how much of something
// is left.
import {state} from './app.ts';
import {el} from './el.ts';
import * as rules from '../rules/rules.ts';

export const hours = minutes => {
  const m = Math.round(minutes);
  return m >= 60
    ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim()
    : `${m} min`;
};
export const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const tag = by => (by ? el('span.tag', `Extracurricular: ${by}`) : null);
export const bar = (share, says) =>
  el(
    'div.bar',
    {role: 'img', 'aria-label': says},
    el('i', {style: `width:${100 * share}%`}),
  );
// The Android app shows this page too. Ask what the app can do (pane.can),
// never which one it is.
export const plays = i => i.file && pane.can.vids; // else it opens on YouTube
// whether your place in it is known: not for a vid the computer has no copy of
export const kept = i => i.file || !pane.can.vids;
// the lab and the lecture of a course are two separate views, always in this
// order
export const SIDES = {lab: 'LAB', lec: 'LEC'};
export const WHOLE = {lab: 'Lab', lec: 'Lecture'};
export const sidesOf = c =>
  Object.keys(SIDES).filter(s => c.groups.some(g => g.side === s));
/**
 * The view a side has: only its exams or practicals. A course with nothing yet
 * has one view, with no side.
 */
export const groupsOf = (c, s) => c.groups.filter(g => !s || g.side === s);
export const minutesLeft = i => (i.minutes || 0) * (1 - i.share);
export const sectionsOf = u =>
  u.items.filter(i => i.type === 'reading' && !i.optional);
export const pagesOf = i =>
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
          .filter(i => i.type === 'vid' && kept(i) && rules.resumeAt(i))
          .map(i => ({c, x, i})),
      ),
    ),
  );
  const last = localStorage.getItem('lastvid') || '';
  return (
    all.find(o => [o.i.id, `${o.c.code}|${o.i.id}`].includes(last)) ||
    all.find(o => o.c.code === state.at.course) ||
    all[0]
  );
}

// Class notes: one note for each class, which is a course, LEC or LAB, and a
// day. It has a typed part, on a lined page that the letters stay on, and a
// written part for the pen: a PDF of its own, on the devices with a pen
// (apps/android/). Both go by the same name, "lec/2027-01-19".
//   Each device keeps what's typed on it in a file of its own,
//   devices/<device>/<course>.notes.json, so two devices never write the same
//   one:
//     { version, course,
//       notes: { "lec/2027-01-19": { html, at, saw: { <device>: <at> } } } }
//     at: when, in ms
//     saw: the version of each device's that this one was made from
//   A version that another one has seen has given way to it. When two haven't
//   seen each other, both texts show, one under the other, so nothing is ever
//   thrown away. html has only the tags in BLOCKS and MARKS. Everything else is
//   taken out when it's read or pasted, since a note can come from another
//   device, and a page from anywhere.
import * as dates from './dates.ts';
import {YOURS} from './yours.ts';

const FORMAT = 1;
const KEY = /^(lec|lab)\/\d{4}-\d\d-\d\d$/;

const blank = course => ({version: FORMAT, course, notes: {}});
const fits = n =>
  !!n &&
  typeof n.html === 'string' &&
  Number.isFinite(n.at) &&
  !!n.saw &&
  typeof n.saw === 'object';
/**
 * A device's file. It throws when it can't be read, or a newer version wrote
 * it, so it's never written over.
 */
function parse(text) {
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object' || !d.notes || typeof d.notes !== 'object') {
    throw new Error('not a file of notes');
  }
  if (d.version > FORMAT) {
    throw new Error('a newer version of the pane wrote it');
  }
  return {
    ...d,
    notes: Object.fromEntries(
      Object.entries(d.notes).filter(([k, n]) => KEY.test(k) && fits(n)),
    ),
  };
}
/**
 * Put a version in this device's own file. `last`: the one this page put there
 * before. If another page here put one there meanwhile, that text stays too,
 * under it.
 */
function put(d, key, note, device, last = 0) {
  const was = d.notes[key];
  const lost =
    was &&
    was.at !== last &&
    was.at > (note.saw[device] || 0) &&
    was.html !== note.html &&
    !empty(was.html);
  d.notes[key] = lost
    ? {...note, html: `${note.html}<div><br></div>${was.html}`}
    : note;
  return d;
}
// A change is { key, note, last }, as for put(). Only the newest version waits,
// over the one that's in the file.
YOURS.notes = {
  what: 'notes',
  ext: '.notes',
  safe: 'notes.json',
  blank,
  parse,
  fits: x => !!x && KEY.test(x.key) && fits(x.note),
  add: (waits, {key, note, last}) => ({
    ...waits,
    [key]: [note, waits?.[key] ? waits[key][1] : last || 0],
  }),
  join: (d, waits, me) => {
    for (const [key, [note, last]] of Object.entries(waits)) {
      put(d, key, note, me, last);
    }
  },
  both: (d, other, me) => {
    for (const [key, note] of Object.entries(other.notes)) {
      d.notes[key] = d.notes[key] ? twice(d.notes[key], note, me) : note;
    }
  },
  mark: d => Object.values(d.notes).map(x => x.at),
};
// How each level of a list looks, from the first one in. This is the only place
// that says so: a note keeps just how far in each line is, so a change here
// changes every note there is, at once. A name is one of CSS's own ways to
// count; a sign is a bullet. Further in than these, the bullets start over.
const BULLETS = ['\u2022', '\u25E6', '\u25AA', '\u2013', '\u203A'];
const LEVELS = {
  ol: ['upper-roman', 'decimal', 'upper-alpha', 'lower-alpha', ...BULLETS],
  ul: BULLETS,
};
const levels = () =>
  Object.entries(LEVELS)
    .flatMap(([t, all]) =>
      Array.from({length: 15}, (_, n) => {
        const look = all[n] || BULLETS[(n - all.length) % BULLETS.length];
        return `.typed ${Array.from({length: n + 1}, () => t).join(' ')} { list-style-type: ${/^[a-z-]{2,}$/.test(look) ? look : `"${look}\\00a0\\00a0"`}; }`;
      }),
    )
    .join('\n');
const empty = html => !html.replaceAll(/<[^>]*>|&nbsp;|\s/g, '');
/**
 * One note from every device's version of it, [{ device, ...note }]: { html,
 * at, saw: all of them, for the version made from this one }.
 */
function best(all) {
  const saw = {};
  for (const v of all) {
    for (const [d, at] of [...Object.entries(v.saw), [v.device, v.at]]) {
      saw[d] = Math.max(saw[d] || 0, at);
    }
  }
  const live = all
    .filter(v => !all.some(w => w !== v && (w.saw[v.device] || 0) >= v.at))
    .toSorted((a, b) => b.at - a.at);
  const [first, ...rest] = live;
  if (!first) return null;
  const more = rest.filter(
    (v, n) =>
      !empty(v.html) &&
      v.html !== first.html &&
      rest.findIndex(w => w.html === v.html) === n,
  );
  return {
    html:
      first.html +
      more
        .map(v => `<div><br></div><h3>Also typed on ${v.device}</h3>${v.html}`)
        .join(''),
    at: first.at,
    saw,
    both: more.length > 0,
  };
}
/**
 * One note from two versions of it by this same device. The newer one counts if
 * it was made from the other. If not, both texts are there, as in put(), and
 * this version has seen them both.
 */
function twice(a, b, me) {
  const [older, newer] = a.at > b.at ? [b, a] : [a, b];
  if ((newer.saw[me] || 0) >= older.at) return newer;
  if ((older.saw[me] || 0) >= newer.at) return older;
  if (older.html === newer.html || empty(older.html)) return newer;
  const saw = {...older.saw};
  for (const [device, at] of Object.entries(newer.saw)) {
    saw[device] = Math.max(saw[device] || 0, at);
  }
  return {
    ...newer,
    html: `${newer.html}<div><br></div>${older.html}`,
    at: newer.at + 1,
    saw: {...saw, [me]: newer.at},
  };
}
/**
 * Every note of a course, from [{ device, text }]: { notes: { key: best },
 * problems }.
 */
function gather(files) {
  const by = {};
  const problems = [];
  for (const {device, text} of files) {
    try {
      for (const [k, n] of Object.entries(parse(text).notes)) {
        (by[k] ||= []).push({device, ...n});
      }
    } catch (e) {
      problems.push(`${device} (${e.message})`);
    }
  }
  return {
    notes: Object.fromEntries(
      Object.entries(by).map(([k, all]) => [k, best(all)]),
    ),
    problems,
  };
}
// LEVELS' names, as a page's own list says them
const COUNT = {
  'upper-roman': 'I',
  decimal: '1',
  'upper-alpha': 'A',
  'lower-alpha': 'a',
  'lower-roman': 'i',
};
/**
 * A note as Markdown, so it can be read without the pane, on GitHub too.
 * Markdown can only count 1, 2, 3, so a list with numbers in it is written as a
 * page's own list, which counts by LEVELS at every level, the way it does here.
 */
function markdown(html) {
  const spaces = s => s.replaceAll(/&nbsp;|\u00A0/g, ' ');
  const plain = s =>
    spaces(s)
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  const lists = [];
  const marks = {b: '**', i: '*', s: '~~'};
  // page: how many lists in, in one that's written as a page's own
  let out = '';
  let page = 0;
  // whether there's one with numbers in this one
  const deep = (from, n = 1) => {
    for (const m of html.slice(from).matchAll(/<(\/?)([uo])l\b[^>]*>/g)) {
      n += m[1] ? -1 : 1;
      if (n < 1) return false;
      if (!m[1] && m[2] === 'o') return true;
    }
    return false;
  };
  const line = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  for (const {0: all, 1: close, 2: tag, 3: text, index} of html.matchAll(
    /<(\/?)([a-z0-9]+)[^>]*>|([^<]+)/g,
  )) {
    if (
      page ||
      ((tag === 'ol' ||
        (tag === 'ul' && !lists.length && deep(index + all.length))) &&
        !close)
    ) {
      const list = tag === 'ul' || tag === 'ol';
      const pad = () => '  '.repeat(page);
      if (text !== undefined) {
        out += spaces(text);
      } else if (list && close) {
        page--;
        line();
        out += `${pad()}</${lists.pop().as}>\n${page ? '' : '\n'}`;
      } else if (list) {
        line();
        if (!page && out && !out.endsWith('\n\n')) out += '\n';
        const look = LEVELS[tag][lists.filter(x => x.tag === tag).length];
        const as = COUNT[look] ? 'ol' : 'ul';
        lists.push({tag, as});
        out += `${pad()}<${as}${as === 'ol' ? ` type="${COUNT[look]}"` : ''}>\n`;
        page++;
      } else if (tag === 'li') {
        if (close) {
          out = `${out.trimEnd()}</li>\n`;
        } else {
          line();
          out += `${pad()}<li>`;
        }
      } else if (tag === 'br') {
        out += '<br>';
      } else if (marks[tag] || ['u', 'mark', 'sub', 'sup'].includes(tag)) {
        out += `<${close}${tag}>`;
      }
    } else if (text !== undefined) {
      out += plain(text);
    } else if (marks[tag]) {
      out += marks[tag];
    } else if (['u', 'mark', 'sub', 'sup'].includes(tag)) {
      out += `<${close}${tag}>`;
    } else if (tag === 'ul' || tag === 'ol') {
      line();
      if (close) {
        lists.pop();
      } else {
        lists.push(tag === 'ol' ? 1 : 0);
      }
    } else if (tag === 'li') {
      line();
      if (!close) {
        const n = lists.length - 1;
        out += `${'  '.repeat(Math.max(0, n))}${lists[n] ? `${lists[n]++}.` : '-'} `;
      }
    } else if (tag === 'br') {
      out += '\n';
    } else if (tag !== 'span') {
      line();
      if (!close && /^h[23]$/.test(tag)) {
        out += `\n${tag === 'h2' ? '##' : '###'} `;
      }
    }
  }
  return out
    .replaceAll(/[ \t]+$/gm, '')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
}
/**
 * Where a note's files are, from the course's folder:
 * "product/notes/lec/2027.01.19/kite.101.lec.2027.01.19.notes" and .pdf or .md.
 */
function place(course, key) {
  const [side, day] = key.split('/');
  const d = day.replaceAll('-', '.');
  return `product/notes/${side}/${d}/${course}.${side}.${d}.notes`;
}

const NAMES = {lec: 'LEC', lab: 'LAB'};
const title = (c, side) => `${c.name} ${NAMES[side]}`;
/** What's at the top of a class's pages for writing on. */
const head = (c, key) =>
  `${dates.say(key.slice(4), {weekday: 'short', month: 'long', day: 'numeric', year: 'numeric'})}      ${title(c, key.slice(0, 3))}`;

export {
  FORMAT,
  KEY,
  blank,
  parse,
  fits,
  put,
  best,
  gather,
  markdown,
  place,
  title,
  head,
  empty,
  LEVELS,
  levels,
};

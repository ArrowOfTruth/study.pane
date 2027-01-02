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
//     parts: only when it has texts of several pages of this device's, one under
//     the other, or is kept later than it was typed: [when it was typed, how
//     long it is, when it got here] for each. A page's next text takes the place
//     of its own, and of what it had seen, and of nothing else. An older version
//     of the pane leaves it alone, or out
//   A version that another one has seen has given way to it. When two haven't
//   seen each other, both texts show, one under the other, so nothing is ever
//   thrown away. html has only the tags in BLOCKS and MARKS. Everything else is
//   taken out when it's read or pasted, since a note can come from another
//   device, and a page from anywhere.
import * as dates from './dates.ts';
import type {Course, DeviceFile, Side} from './list.ts';
import {hasFields, isNumber, sure, wordsOf} from './sure.ts';
import type {Kind} from './yours.ts';
import {addKind} from './yours.ts';

const FORMAT = 1;
const KEY = /^(lec|lab)\/\d{4}-\d\d-\d\d$/;

/** A text in a note, in short: when it was typed, its length, when it got here. */
type Part = readonly [at: number, size: number, since: number];
/** A version of a note. saw: the versions it was made from, by device. */
export interface Note {
  readonly html: string;
  readonly at: number;
  readonly saw: Readonly<Record<string, number>>;
  readonly parts?: readonly Part[];
}
/** A text that a page put in a note: when it was typed, and what sum() gives. */
export type Had = readonly [at: number, sum?: number | null | undefined];
/** The same, with the device it's from. */
export interface Version extends Note {
  readonly device: string;
}
/** A note as it's shown. both: two devices typed in it at the same time. */
export interface ShownNote extends Note {
  readonly both: boolean;
}
/** A class with notes, as the main screen lists it. */
export interface ClassNote {
  readonly c: Course;
  readonly side: Side;
  readonly day: string;
  /** The typed note, or null. */
  readonly typed: Note | null;
  /** The written part's files. */
  readonly written: string[];
}
/** A device's file. */
export interface NotesFile {
  readonly version?: number;
  readonly course?: string | undefined;
  readonly notes: Record<string, Note>;
}
/**
 * One note, as it's saved. last: the version this page put there before, or had
 * from there. sum: of its text, for two that were typed at the very same time.
 * given: its page was given only what waited, since the file couldn't be read
 * (progress.ts): these texts. note.saw then says what it had seen of the file.
 */
export interface NotesChange {
  readonly key: string;
  readonly note: Note;
  readonly last?: number;
  readonly sum?: number | undefined;
  readonly given?: readonly Had[];
}
/**
 * What waits to be saved: only the newest version of each note. given: as in the
 * change, for all that were typed on from there. Without it there's no fourth. A
 * version of the pane before 2027.01.03 passes over it, and then a text that was
 * typed over can come back, but none is lost.
 */
export type NotesWaiting = Record<
  string,
  [note: Note, last: number, sum?: number | null, given?: readonly Had[]]
>;

const blank = (course?: string): NotesFile => ({
  version: FORMAT,
  course,
  notes: {},
});
const fits = (n: unknown): n is Note =>
  hasFields(n) &&
  typeof n['html'] === 'string' &&
  isNumber(n['at']) &&
  hasFields(n['saw']);
/**
 * A device's file. It throws when it can't be read, or a newer version wrote
 * it, so it's never written over.
 */
function parse(text: string): NotesFile {
  const d: unknown = JSON.parse(text);
  if (!hasFields(d) || !hasFields(d['notes'])) {
    throw new Error('not a file of notes');
  }
  if (Number(d['version']) > FORMAT) {
    throw new Error('a newer version of the pane wrote it');
  }
  const notes: Record<string, Note> = {};
  for (const [k, n] of Object.entries(d['notes'])) {
    if (KEY.test(k) && fits(n)) notes[k] = n;
  }
  return {...d, notes};
}
// What's between two texts in one note
const GAP = '<div><br></div>';
/** A text in a note. since: when it got here, as the note's own time says it. */
interface Piece {
  readonly html: string;
  readonly at: number;
  readonly since: number;
}
const isPart = (x: unknown): x is Part =>
  Array.isArray(x) && x.length === 3 && x.every(n => isNumber(n));
/**
 * The texts in a note, from the top. It's one when it doesn't say, or when what
 * it says isn't so: an older version of the pane can have put more in it.
 */
function pieces({html, at, parts}: Note): Piece[] {
  let from = 0;
  const all: Piece[] = [];
  for (const p of Array.isArray(parts) ? parts : []) {
    if (!isPart(p)) break;
    const [typed, size, since] = p;
    all.push({html: html.slice(from, from + size), at: typed, since});
    from += size + GAP.length;
  }
  return all.length && all.map(x => x.html).join(GAP) === html
    ? all
    : [{html, at, since: at}];
}
/** A note of these texts, from the top. */
function noteOf(all: readonly Piece[], at: number, saw: Note['saw']): Note {
  const html = all.map(x => x.html).join(GAP);
  const parts = all.map((x): Part => [x.at, x.html.length, x.since]);
  const isPlain = all.length === 1 && parts[0]?.[0] === at;
  return {html, at, saw, ...(!isPlain && {parts})};
}
/** A number that's another one for another text. */
function sum(text: string) {
  let out = 0;
  for (const x of text) {
    out = (Math.imul(out, 31) + (x.codePointAt(0) ?? 0)) >>> 0;
  }
  return out;
}
/** What either has seen. */
function seen(a: Note['saw'], b: Note['saw']) {
  const out: Record<string, number> = {...a};
  for (const [device, at] of Object.entries(b)) {
    out[device] = Math.max(out[device] ?? 0, at);
  }
  return out;
}
/** Whether all of this version is in the file, also with other texts around it. */
const isIn = (n: Note | undefined, note: Note) =>
  !!n &&
  (pieces(note).every(x =>
    pieces(n).some(y => y.at === x.at && y.html === x.html),
  ) ||
    // an older version of the pane doesn't say which texts are in it
    (n.at === note.at && n.html.startsWith(`${note.html}${GAP}`)));
/**
 * Put a version in this device's own file. `had`: the ones this page put there
 * before, or had from there. It takes the place of those, and of what was there
 * when the page last read it (saw). What else is there by now, from another page
 * here, stays too, under it. Doing it twice is the same as once. `since`: it's
 * there no earlier than this.
 */
function put(
  d: NotesFile,
  key: string,
  note: Note,
  device: string,
  had: readonly Had[] = [],
  since = 0,
) {
  const was = d.notes[key];
  // always later than what was there, whatever the clock says: that's how the
  // others know there's something new
  const at = Math.max(note.at, since, (was?.at ?? 0) + 1);
  // With nothing of another page's left, it was made from all that was there.
  // Those before it may never have been written: they waited, and it took their
  // place
  const last = Math.max(0, ...had.map(([typed]) => typed));
  const allSeen = (there = 0) =>
    last || there
      ? seen(note.saw, {[device]: Math.max(last, there)})
      : note.saw;
  if (!was) {
    const saw = allSeen();
    d.notes[key] =
      at > note.at ? noteOf([{...note, since: at}], at, saw) : {...note, saw};
    return d;
  }
  const mine = pieces(note);
  const there = pieces(was);
  const isSame = (a: Piece) => (b: Piece) => a.at === b.at && a.html === b.html;
  const isHad = (x: Piece) =>
    had.some(
      ([typed, its]) =>
        typed === x.at && (!isNumber(its) || its === sum(x.html)),
    );
  if (mine.every(x => there.some(isSame(x)))) {
    // it's there already, and what it was typed on from can have come back
    const stay = there.filter(x => mine.some(isSame(x)) || !isHad(x));
    if (stay.length < there.length) d.notes[key] = noteOf(stay, at, was.saw);
    return d;
  }
  const rest = there.filter(
    x =>
      x.since > (note.saw[device] ?? 0) &&
      !isHad(x) &&
      !empty(x.html) &&
      !mine.some(y => y.html === x.html),
  );
  // what either page had seen of other devices' is in one of the texts. Of this
  // device's own, only what this page had
  const {[device]: _, ...others} = was.saw;
  d.notes[key] = noteOf(
    [...(note.parts ? mine : mine.map(x => ({...x, since: at}))), ...rest],
    at,
    rest.length ? seen(others, note.saw) : allSeen(was.at),
  );
  return d;
}
// A change is { key, note, last, sum }, as for put(). Only the newest version
// waits, over the one that's in the file: with what another page put there.
export const KIND: Kind<NotesFile, NotesChange, NotesWaiting> = {
  what: 'notes',
  ext: '.notes',
  safe: 'notes.json',
  blank,
  parse,
  fits: (x): x is NotesChange =>
    hasFields(x) &&
    typeof x['key'] === 'string' &&
    KEY.test(x['key']) &&
    fits(x['note']),
  add: (waits, {key, note, last = 0, sum: its, given = []}, me = '') => {
    const was = waits?.[key];
    const first = (
      x: Note,
      [at, y]: Had,
      all: readonly Had[],
    ): NotesWaiting[string] => {
      if (all.length) return [x, at, y ?? null, all];
      return isNumber(y) ? [x, at, y] : [x, at];
    };
    if (!was) return {...waits, [key]: first(note, [last, its], given)};
    const d = put({notes: {[key]: was[0]}}, key, note, me, [
      [last, its],
      ...given,
    ]);
    const all = d.notes[key] ?? note;
    // it took the place of what waited, which says nothing of what's in the
    // file: of that, it has only seen what the page had
    const {[me]: _, ...others} = all.saw;
    const mine = note.saw[me];
    const saw = mine === undefined ? others : {...others, [me]: mine};
    const before = was[3] ?? [];
    const more = given.filter(
      ([x, y]) => !before.some(([at, z]) => at === x && z === y),
    );
    return {
      ...waits,
      [key]: first({...all, saw}, [was[1], was[2]], [...before, ...more]),
    };
  },
  join: (d, waits, me) => {
    for (const [key, [note, last, its, given = []]] of Object.entries(waits)) {
      put(d, key, note, me, [[last, its], ...given]);
    }
  },
  // With a later one of a note in the file, the ones before it were there too:
  // put there again, they'd give it another time
  left: (d, parts) =>
    parts.map((w, n) =>
      Object.fromEntries(
        Object.entries(w).filter(
          ([key]) =>
            !parts
              .slice(n + 1)
              .some(x => x[key] && isIn(d.notes[key], x[key][0])),
        ),
      ),
    ),
  has: (d, key) => {
    const note = d.notes[key];
    return note ? pieces(note).map(x => [x.at, sum(x.html)] as const) : [];
  },
  // It's later than all that a page was given up to now. From here on it shows,
  // so a page that has that time was given this too
  late: (parts, d, {was, since: typed, me}) => {
    const first = {...d.notes};
    const isSeen = (key: string, x: Piece) => {
      const its = first[key];
      return (
        !!was[key]?.some(([at, y]) => at === x.at && y === sum(x.html)) ||
        (!!its && pieces(its).some(y => y.at === x.at && y.html === x.html))
      );
    };
    // with a later one of it seen, this one was too
    const isOld = (key: string, n: number) =>
      parts.slice(n + 1).some(w => {
        const note = w[key]?.[0];
        return !!note && pieces(note).every(x => isSeen(key, x));
      });
    return parts.map((w, n) => {
      const out: NotesWaiting = {};
      for (const [key, [note, ...its]] of Object.entries(w)) {
        const [last, sum1, given = []] = its;
        const had: Had[] = [[last, sum1], ...given];
        const since = Math.max(note.at, first[key]?.at ?? 0) + 1;
        const left = pieces(note).filter(x => !isSeen(key, x));
        // one that was made empty takes nothing away that was typed since
        const there = d.notes[key];
        const isEmpty =
          !!there &&
          empty(note.html) &&
          pieces(there).some(
            x => !had.some(([at]) => at === x.at) && !empty(x.html),
          );
        if (!left.length || isEmpty || isOld(key, n)) continue;
        const late = left.map(x => ({...x, since}));
        // what it can't have seen stays, also when its clock was ahead
        const stay = first[key] ? pieces(first[key]) : [];
        const until = stay
          .filter(x =>
            typed[key]?.some(([at, y]) => at === x.at && y === sum(x.html)),
          )
          .map(x => x.since - 1);
        const saw = {
          ...note.saw,
          [me]: Math.min(note.saw[me] ?? 0, ...until),
        };
        out[key] = [noteOf(late, since, saw), ...its];
        put(d, key, out[key][0], '', had);
      }
      return out;
    });
  },
  times: (d, alone) => {
    for (const [key, note] of Object.entries(d.notes)) {
      const its = alone.notes[key];
      if (!its) continue;
      const was = pieces(its);
      const all = pieces(note).map(x => ({
        ...x,
        since:
          was.find(y => y.at === x.at && y.html === x.html)?.since ?? x.since,
      }));
      d.notes[key] = noteOf(all, note.at, note.saw);
    }
  },
  part: (d, waits, me, others) =>
    Object.fromEntries(
      Object.entries(d.notes).map(([key, note]) => [
        key,
        [
          {
            at: note.at,
            saw: Math.max(
              0,
              ...waits.map(w => w[key]?.[0].saw[me] ?? 0),
              // what it was typed on from there is in its text
              ...others.map(x => x.notes[key]?.saw[me] ?? 0),
            ),
            its: pieces(note).map(x => [x.at, sum(x.html)] as const),
          },
        ],
      ]),
    ),
  low: (change, part, me) => {
    const {key, note} = change;
    const all = (part[key] ?? []).filter(x => x.at === note.saw[me]);
    if (!all.length) return change;
    // what something else took the place of meanwhile is gone for this page too
    const saw = {...note.saw, [me]: Math.max(...all.map(x => x.saw))};
    // another page can have got a part with the very same time: only what both had
    const given = (all[0]?.its ?? []).filter(([at, y]) =>
      all.every(x => x.its.some(([a, z]) => a === at && z === y)),
    );
    return {...change, note: {...note, saw}, given};
  },
  apart: (d, part) => {
    for (const [key, its] of Object.entries(part)) {
      const note = d.notes[key];
      const all = note ? pieces(note) : [];
      const isPartly = its.some(
        ({at, its: given}) =>
          at === note?.at &&
          !all.every(x =>
            given.some(([a, y]) => a === x.at && y === sum(x.html)),
          ),
      );
      if (note && isPartly) d.notes[key] = noteOf(all, note.at + 1, note.saw);
    }
  },
  given: (late, {key, note}, me) => {
    const its = late[key];
    const has = its ? pieces(its[0]) : [];
    return {
      [key]: has
        .filter(x => x.since <= (note.saw[me] ?? 0))
        .map(x => [x.at, sum(x.html)] as const),
    };
  },
  both: (d, other, me) => {
    for (const [key, note] of Object.entries(other.notes)) {
      const mine = d.notes[key];
      d.notes[key] = mine ? twice(mine, note, me) : note;
    }
  },
  mark: d => Object.values(d.notes).map(x => x.at),
};
addKind('notes', KIND);
// How each level of a list looks, from the first one in. This is the only place
// that says so: a note keeps just how far in each line is, so a change here
// changes every note there is, at once. A name is one of CSS's own ways to
// count; a sign is a bullet. Further in than these, the bullets start over.
const BULLETS = ['\u2022', '\u25E6', '\u25AA', '\u2013', '\u203A'];
const LEVELS = {
  ol: ['upper-roman', 'decimal', 'upper-alpha', 'lower-alpha', ...BULLETS],
  ul: BULLETS,
};
/** How level n of a list looks, from 0. */
const lookOf = (all: readonly string[], n: number) =>
  all[n] ?? sure(BULLETS[(n - all.length) % BULLETS.length]);
const levels = () =>
  Object.entries(LEVELS)
    .flatMap(([t, all]) =>
      Array.from({length: 15}, (_, n) => {
        const look = lookOf(all, n);
        return `.typed ${Array.from({length: n + 1}, () => t).join(' ')} { list-style-type: ${/^[a-z-]{2,}$/.test(look) ? look : `"${look}\\00a0\\00a0"`}; }`;
      }),
    )
    .join('\n');
const empty = (html: string) => !html.replaceAll(/<[^>]*>|&nbsp;|\s/g, '');
/**
 * One note from every device's version of it, [{ device, ...note }]: { html,
 * at, saw: all of them, for the version made from this one }.
 */
function best(all: readonly Version[]): ShownNote | null {
  const saw: Record<string, number> = {};
  for (const v of all) {
    for (const [d, at] of Object.entries(v.saw)) {
      saw[d] = Math.max(saw[d] ?? 0, at);
    }
    saw[v.device] = Math.max(saw[v.device] ?? 0, v.at);
  }
  const live = all
    .filter(v => !all.some(w => w !== v && (w.saw[v.device] ?? 0) >= v.at))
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
function twice(a: Note, b: Note, me: string): Note {
  const [older, newer] = a.at > b.at ? [b, a] : [a, b];
  if ((newer.saw[me] ?? 0) >= older.at) return newer;
  if ((older.saw[me] ?? 0) >= newer.at) return older;
  if (older.html === newer.html || empty(older.html)) return newer;
  const at = newer.at + 1;
  const all = pieces(newer);
  const more = pieces(older).filter(
    x => !empty(x.html) && !all.some(y => y.html === x.html),
  );
  // all of it got here only now: a page that had one of the two hasn't seen
  // what's in the other
  return noteOf(
    [...all, ...more].map(x => ({...x, since: at})),
    at,
    {...seen(older.saw, newer.saw), [me]: newer.at},
  );
}
/**
 * What a page has of a note: as it last read it or put it there. kept: when it
 * last put it there, or 0.
 */
export interface Known extends Pick<Note, 'html' | 'at' | 'saw'> {
  readonly kept: number;
}
/**
 * What another page of this device's made of a note meanwhile, from the note as
 * the device has it now. Null when it's what this page has. knew: it was typed
 * on from all that this page has, so what isn't in it was taken out. now: what
 * this page has once it took that in.
 */
function news({html, at, saw, kept}: Known, n: Version) {
  const last = saw[n.device] ?? 0;
  if (n.at <= last || (n.at === at && n.html === html)) return null;
  return {
    knew:
      (n.saw[n.device] ?? 0) >= Math.max(last, kept) &&
      Object.entries(saw).every(
        ([d, x]) => d === n.device || (n.saw[d] ?? 0) >= x,
      ),
    now: {
      html: n.html,
      at: n.at,
      saw: {...seen(saw, n.saw), [n.device]: n.at},
    },
  };
}
/**
 * Every note of a course, from [{ device, text }]: { notes: { key: best },
 * problems }.
 */
function gather(files: readonly DeviceFile[]) {
  const by: Record<string, Version[]> = {};
  const problems: string[] = [];
  for (const {device, text} of files) {
    try {
      for (const [k, n] of Object.entries(parse(text).notes)) {
        const its = by[k] ?? [];
        its.push({device, ...n});
        by[k] = its;
      }
    } catch (e) {
      problems.push(`${device} (${wordsOf(e)})`);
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
const COUNT: Readonly<Record<string, string>> = {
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
function markdown(html: string) {
  const spaces = (s: string) => s.replaceAll(/&nbsp;|\u00A0/g, ' ');
  const plain = (s: string) =>
    spaces(s)
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
  // the lists it's in now. n: the next line's number
  const lists: Array<{tag: 'ul' | 'ol'; as: 'ul' | 'ol'; n: number}> = [];
  const marks: Readonly<Record<string, string>> = {b: '**', i: '*', s: '~~'};
  const ends = new Set(['u', 'mark', 'sub', 'sup']);
  // page: how many lists in, in one that's written as a page's own
  let out = '';
  let page = 0;
  // whether there's one with numbers in this one
  const deep = (from: number, n = 1) => {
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
  for (const {
    0: all,
    1: close = '',
    2: tag = '',
    3: text,
    index,
  } of html.matchAll(/<(\/?)([a-z0-9]+)[^>]*>|([^<]+)/g)) {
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
        out += `${pad()}</${lists.pop()?.as}>\n${page ? '' : '\n'}`;
      } else if (list) {
        line();
        if (!page && out && !out.endsWith('\n\n')) out += '\n';
        const its = LEVELS[tag];
        const look = COUNT[its[lists.filter(x => x.tag === tag).length] ?? ''];
        const as = look ? 'ol' : 'ul';
        lists.push({tag, as, n: 1});
        out += `${pad()}<${as}${look ? ` type="${look}"` : ''}>\n`;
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
      } else if (marks[tag] || ends.has(tag)) {
        out += `<${close}${tag}>`;
      }
    } else if (text !== undefined) {
      out += plain(text);
    } else if (marks[tag]) {
      out += marks[tag];
    } else if (ends.has(tag)) {
      out += `<${close}${tag}>`;
    } else if (tag === 'ul' || tag === 'ol') {
      line();
      if (close) {
        lists.pop();
      } else {
        lists.push({tag, as: tag, n: 1});
      }
    } else if (tag === 'li') {
      line();
      if (!close) {
        const on = lists.at(-1);
        const mark = on?.tag === 'ol' ? `${on.n++}.` : '-';
        out += `${'  '.repeat(Math.max(0, lists.length - 1))}${mark} `;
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
function place(course: string, key: string) {
  const [side, day = ''] = key.split('/');
  const d = day.replaceAll('-', '.');
  return `product/notes/${side}/${d}/${course}.${side}.${d}.notes`;
}

const NAMES = {lec: 'LEC', lab: 'LAB'};
const title = (c: {readonly name: string}, side: Side) =>
  `${c.name} ${NAMES[side]}`;
/** What's at the top of a class's pages for writing on. */
const head = (c: {readonly name: string}, key: string) =>
  `${dates.say(key.slice(4), {weekday: 'short', month: 'long', day: 'numeric', year: 'numeric'})}      ${title(c, key.startsWith('lec') ? 'lec' : 'lab')}`;

export {
  FORMAT,
  KEY,
  blank,
  parse,
  fits,
  put,
  isIn,
  pieces,
  sum,
  news,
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

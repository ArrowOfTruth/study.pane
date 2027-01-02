// The rules the pane and the Android app share: what counts as done, where a
// vid resumes, and how progress from several devices is put together. Nothing
// here knows which one it runs on: no files, no windows. main.ts and
// progress.ts load it, and the pages.
import type {Piece, Turn, Unit} from './list.ts';
import type {Fields} from './sure.ts';
import {hasFields, isNumber} from './sure.ts';
import type {Kind} from './yours.ts';
import {addKind} from './yours.ts';

/** What you did with an item, or what changed in it. */
export interface Progress {
  done?: string | null;
  at?: number;
  length?: number;
  planned?: string | null;
  watched?: Piece[];
}
type Field = Exclude<keyof Progress, 'watched'>;
/** An item in a device's file: with when each part last changed, in ms. */
export interface Entry extends Progress {
  set?: Partial<Record<Field, number>>;
}
/** An item's progress from every device. */
export type Merged = Entry & Required<Pick<Entry, 'set'>>;
/** A sitting with a vid, and how much of it was played. */
export interface Sitting {
  readonly id: string;
  readonly start: string;
  readonly seconds: number;
}
/** A device's progress file. */
export interface ProgressFile {
  readonly version: number;
  readonly course: string | undefined;
  readonly items: Record<string, Entry>;
  readonly log: Sitting[];
}
/** A change of an item, or a sitting with a vid. */
export type ProgressChange =
  | {
      readonly id: string;
      readonly patch: Progress;
      readonly now: number;
      readonly newest?: number;
      readonly sitting?: undefined;
    }
  | {readonly sitting: Sitting};

/** A page of a wksht, and where it goes with the vid or the book. */
export interface SheetPage {
  readonly page: number;
  readonly section?: string;
  readonly at?: Piece;
}
type Timed<P extends SheetPage = SheetPage> = P &
  Required<Pick<SheetPage, 'at'>>;
const isTimed = <P extends SheetPage>(p: P): p is Timed<P> => !!p.at;

/** Where you stopped in something, unless it's done. */
interface Stopped {
  readonly at?: number | undefined;
  readonly done?: string | null | undefined;
}
/** The same in a section: its pages, as its PDF counts them. */
interface Pages extends Stopped {
  readonly first: number;
  readonly last: number;
}
/** A section's pages, as the book calls them. */
interface Printed {
  readonly first: number;
  readonly last: number;
  readonly printed?: string;
}

// the shape of cloud.sync/tablet/snapshot.json. Add one when an older Android
// app couldn't show it: that app then asks for an update.
const SNAPSHOT = 1;
const PROGRESS = 2; // the shape of a device's progress file
// what the newest change decides. "planned" is the day you put it on. "watched"
// adds together instead.
const FIELDS = ['done', 'at', 'length', 'planned'] as const;

/** Join [from, to] pieces that touch or overlap (within a second), in order. */
function join(pieces: readonly Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const [a, b] of pieces
    .filter(p => p[1] > p[0])
    .toSorted((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1] + 1) {
      last[1] = Math.max(last[1], b);
    } else {
      out.push([a, b]);
    }
  }
  return out.map(([a, b]) => [
    Math.round(a * 10) / 10,
    Math.round(b * 10) / 10,
  ]);
}

/** A moment, for a sentence: "9:41 PM today", or "Dec 22, 9:41 PM". */
function when(s: string | number) {
  const d = new Date(s);
  const t = d.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  return d.toDateString() === new Date().toDateString()
    ? `${t} today`
    : `${d.toLocaleDateString([], {month: 'short', day: 'numeric'})}, ${t}`;
}

/**
 * Share of a vid that has really been played, 0 to 1 (skipped parts don't
 * count).
 */
const share = (i: Progress | null | undefined) =>
  i && i.length
    ? Math.min(
        1,
        (i.watched ?? []).reduce((n, [a, b]) => n + b - a, 0) / i.length,
      )
    : 0;

/**
 * When a field was last changed, in ms. A file from before 2026.12.22 doesn't
 * say, but there the time something was done is its own.
 */
const setAt = (e: Entry, k: Field) =>
  (e.set && e.set[k]) || (k === 'done' && Date.parse(e.done ?? '')) || 0;

/**
 * One item's progress from every device's entry for it: the newest change to
 * each part wins, and what was watched adds up.
 */
function merge(
  entries: ReadonlyArray<Entry | null | undefined | false | ''>,
): Merged {
  const out: Merged = {set: {}};
  const watched: Piece[] = [];
  for (const e of entries) {
    if (!e) continue;
    for (const k of FIELDS) {
      if (e[k] === undefined) continue;
      const t = setAt(e, k);
      if (out[k] === undefined || t > (out.set[k] ?? 0)) {
        Object.assign(out, {[k]: e[k]});
        out.set[k] = t;
      }
    }
    if (e.watched) watched.push(...e.watched);
  }
  if (watched.length) out.watched = join(watched);
  return out;
}

/**
 * Change an item in a device's own progress. `newest` is when it last changed
 * anywhere: a change you make now always
 *  comes after it, even if this device's clock is behind.
 */
function change(
  items: Record<string, Entry>,
  id: string,
  {watched, ...patch}: Progress,
  now: number,
  newest = 0,
) {
  const e = items[id] ?? {};
  items[id] = e;
  const set = e.set ?? {};
  e.set = set;
  if (watched?.length) e.watched = join([...(e.watched ?? []), ...watched]);
  Object.assign(e, patch);
  for (const k of FIELDS) {
    if (k in patch) set[k] = Math.max(now, newest + 1);
  }
}

/**
 * Add an older file's progress to a newer one: for each item the newest change
 * wins. Doing it again changes nothing. True if anything changed.
 */
function absorb(d: ProgressFile, old: ProgressFile) {
  let changed = false;
  for (const [id, e] of Object.entries(old.items)) {
    const both = merge([d.items[id], e]);
    if (JSON.stringify(both) === JSON.stringify(merge([d.items[id]]))) continue;
    d.items[id] = both;
    changed = true;
  }
  return changed;
}

const blank = (course?: string): ProgressFile => ({
  version: PROGRESS,
  course,
  items: {},
  log: [],
});

const isSitting = (x: unknown): x is Sitting => hasFields(x);

/** An item of a file, with only what makes sense in it. */
function entry(e: Fields): Entry {
  const number = (v: unknown) => isNumber(v) && v >= 0;
  const x = {...e};
  const {done, planned, watched, set} = x;
  if (done != null && !(typeof done === 'string' && Date.parse(done))) {
    delete x['done'];
  }
  for (const k of ['at', 'length']) {
    if (x[k] !== undefined && !number(x[k])) delete x[k];
  }
  if (
    planned != null &&
    !(typeof planned === 'string' && /^\d{4}-\d\d-\d\d$/.test(planned))
  ) {
    delete x['planned'];
  }
  if (watched !== undefined) {
    x['watched'] = Array.isArray(watched)
      ? watched.filter(p => Array.isArray(p) && number(p[0]) && number(p[1]))
      : [];
  }
  if (set !== undefined) {
    x['set'] = Object.fromEntries(
      Object.entries(hasFields(set) ? set : {}).filter(([, t]) => number(t)),
    );
  }
  return x;
}

/**
 * A device's progress file, from its text. Throws if it isn't one, or is newer
 * than this. A value that makes no sense is left out.
 */
function parse(text: string): ProgressFile {
  const d: unknown = JSON.parse(text);
  if (!hasFields(d) || !hasFields(d['items']) || !Array.isArray(d['log'])) {
    throw new Error('not a progress file');
  }
  if (Number(d['version']) > PROGRESS) {
    throw new Error('made by a newer version');
  }
  const items: Record<string, Entry> = {};
  for (const [id, e] of Object.entries(d['items'])) {
    if (hasFields(e)) items[id] = entry(e);
  }
  return {...blank(), ...d, items, log: d['log'].filter(isSitting)};
}

// A change is { id, patch, now, newest }, as for change(), or { sitting }: one
// with a vid.
const joinAll = (
  items: Record<string, Entry>,
  more: Readonly<Record<string, Entry>>,
) => {
  for (const [id, e] of Object.entries(more)) items[id] = merge([items[id], e]);
};
/** Each sitting once, also when it's there already. */
const joinLog = (d: ProgressFile, more: readonly Sitting[]) => {
  if (!more.length) return;
  const had = new Set(d.log.map(x => JSON.stringify(x)));
  d.log.push(...more.filter(x => !had.has(JSON.stringify(x))));
};
export const KIND: Kind<ProgressFile, ProgressChange, ProgressFile> = {
  what: 'progress',
  ext: '',
  blank,
  parse,
  text: d => `${JSON.stringify({...d, version: PROGRESS}, null, 1)}\n`,
  fits: (x): x is ProgressChange =>
    hasFields(x) &&
    (!!x['sitting'] || (typeof x['id'] === 'string' && !!x['patch'])),
  add: (before, x) => {
    const waits = before ?? blank();
    if (x.sitting) {
      waits.log.push(x.sitting);
    } else {
      change(waits.items, x.id, x.patch, x.now, x.newest);
    }
    return waits;
  },
  join: (d, waits) => {
    joinAll(d.items, waits.items);
    joinLog(d, waits.log);
  },
  both: (d, other) => {
    joinAll(d.items, other.items);
    joinLog(d, other.log);
  },
  mark: d => Object.values(d.items).map(e => Object.values(e.set ?? {})),
};
addKind('progress', KIND);

/**
 * How many of a chapter's items are done, and how many count. An optional book
 * never does. Neither does a wksht: it's done while
 *  watching or reading, so the vid, or the book's section, covers both.
 */
function counts(unit: Pick<Unit, 'items'>): [done: number, all: number] {
  const c = unit.items.filter(
    i => i.type === 'vid' || (i.type === 'reading' && !i.optional),
  );
  return [c.filter(i => i.done).length, c.length];
}

/** Where a vid picks up, in seconds, or 0 if it starts over. */
const resumeAt = ({at = 0, done}: Stopped) => (at > 5 && !done ? at : 0);

/**
 * The page of a book's PDF you stopped at in a section, or 0 if it starts over:
 * you're still on its first page, or it's done.
 */
const pageOf = ({at = 0, first, last, done}: Pages) =>
  at > first && at <= last && !done ? at : 0;

/** How far that is, 0 to 1: the pages before the one you're on. */
const readShare = (i: Pages) =>
  i.done ? 1 : pageOf(i) ? (pageOf(i) - i.first) / (i.last - i.first + 1) : 0;

/** A section, or something else you can stop in the middle of. */
type Going =
  | (Pages & {readonly type: 'reading'; readonly atSet?: number})
  | (Stopped & {
      readonly type: 'vid' | 'wksht' | 'vidwksht' | 'vidfile';
      readonly atSet?: number;
    });

/** Whether you've begun something and not finished it. */
const begun = (i: Going) =>
  !i.done && (i.type === 'reading' ? pageOf(i) > 0 : resumeAt(i) > 0);

/**
 * The one to go on with in a list of sections or vids: the last one you were
 * in, or else the first that isn't done.
 */
function current<T extends Going>(items: readonly T[]): T | null {
  const left = items.filter(i => !i.done);
  const on = left
    .filter(x => begun(x))
    .toSorted((a, b) => (b.atSet || 0) - (a.atSet || 0));
  return on[0] ?? left[0] ?? null;
}

/**
 * What the book calls a page of a section's PDF, and the other way around (0 if
 * the section doesn't have it): "PEx-161-PEx-171" starts at PEx-161.
 */
const label = (i: Printed) => {
  const m = /^(.*?)(\d+)(?=\D*-|$)/.exec(i.printed || '');
  return {before: m?.[1] ?? '', number: Number(m?.[2] ?? i.first)};
};
const printedAt = (i: Printed, page: number) =>
  label(i).before + (label(i).number + page - i.first);
const pdfPage = (i: Printed, printed: number) => {
  const p = i.first + printed - label(i).number;
  return !label(i).before && p >= i.first && p <= i.last ? p : 0;
};

/**
 * The page of a book's wksht where a section starts, or 0 if it has none there.
 */
const partOf = (pages: readonly SheetPage[], section: string) =>
  pages.find(p => p.section === section)?.page || 0;

/**
 * The page of a wksht that goes with a time in its vid, or a page of its book
 * (5 to 6 is the chapter's page 5): `here` if one is for that moment, and
 * `due`, that one or the last before it.
 */
function pageAt<P extends SheetPage>(pages: readonly P[], t: number) {
  const timed = pages
    .filter(p => isTimed(p))
    .toSorted((a, b) => a.at[0] - b.at[0]);
  const here = timed.find(p => t >= p.at[0] && t < p.at[1]);
  return {here, due: here ?? timed.findLast(p => p.at[0] <= t) ?? timed[0]};
}

/**
 * The page to turn to, or 0 to stay: a vid's wksht stays on the last one, and a
 * book's has none for pages it leaves out (review questions, a PhysioEx).
 */
const turnTo = (pages: readonly SheetPage[], t: number, ofBook = false) => {
  const {here, due} = pageAt(pages, t);
  return (ofBook ? here : due)?.page || 0;
};

/**
 * The same as steps, for the Android app: [[from this second or book page, this
 * page], ...].
 */
function turns(pages: readonly SheetPage[], ofBook = false): Turn[] {
  const out: Turn[] = [];
  for (const t of pages.length
    ? [...new Set([0, ...pages.flatMap(p => p.at ?? [])])].toSorted(
        (a, b) => a - b,
      )
    : []) {
    const p = turnTo(pages, t, ofBook);
    if ((p || ofBook) && out.at(-1)?.[1] !== p) {
      out.push([t, p]);
    }
  }
  return out;
}

/**
 * Where one of a book's sections starts: the place of its first wksht page, or
 * else its first page in the book. Two sections often share a page.
 */
const startOf = (
  pages: readonly SheetPage[],
  section: string,
  first: number,
) => {
  const own = pages
    .filter(p => isTimed(p))
    .filter(p => p.section === section)
    .map(p => p.at[0]);
  return own.length ? Math.max(first, Math.min(...own)) : first;
};

/** A vid's page on YouTube, at the place you stopped. */
function watchUrl(
  i: Stopped & {readonly id: string; readonly url?: string},
  to?: number,
) {
  // to: this second, wherever you were
  const yt = /^vid:([\w-]{11})$/.exec(i.id);
  const at = Math.floor(to ?? resumeAt(i));
  return yt
    ? `https://www.youtube.com/watch?v=${yt[1]}${at ? `&t=${at}s` : ''}`
    : i.url;
}

/**
 * How large a vid's captions can be: [its id, its name, how much of the usual
 * size]. The Android app has the same (Said.kt).
 */
const CAPTIONS: ReadonlyArray<[id: string, name: string, size: number]> = [
  ['', 'Captions off', 0],
  ['small', 'Small', 0.75],
  ['medium', 'Medium', 1],
  ['large', 'Large', 1.35],
  ['largest', 'Largest', 1.75],
];

/** 75 -> "1:15". With hours when it's that long, or when `long` says so. */
function clock(seconds: number | undefined, long = Number(seconds) >= 3600) {
  const s = Math.floor(seconds || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return long ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

export {
  SNAPSHOT,
  PROGRESS,
  CAPTIONS,
  when,
  join,
  share,
  merge,
  change,
  absorb,
  blank,
  parse,
  counts,
  resumeAt,
  pageOf,
  readShare,
  begun,
  current,
  printedAt,
  pdfPage,
  partOf,
  pageAt,
  turnTo,
  turns,
  startOf,
  watchUrl,
  clock,
};

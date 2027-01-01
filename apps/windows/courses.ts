// What there is to do, read from every course folder: its schedule, its
// readmes, and which files exist. It never opens a PDF or a vid to find
// anything out. What it reads:
//   apps/shared/kinds.json here
//     every kind of file a course keeps: its folder, name, label, and how it's
//     marked done
//   <course>/agent/course/course.json
//     the course's books and extracurricular speakers
//   <course>/agent/course/schedule.md
//     what each exam and practical covers, in study order, and the day of each
//     class
//   <course>/source/reading/<book>/readme.md
//     a section for each unit ("## ch.18: …"): its PDF and its Reading table
//   <course>/agent/<unit>/readme.md
//     its Topics table, for which part of its concept map goes with a section
//     (apps/shared/rules/maps.ts)
//   <course>/source/vids/<unit>/<speaker>/readme.md
//     one checkbox line per vid (title, link, length), then its files
// A unit is a chapter or an exercise, by its name: lec/ch.18, lab/ex.27. Its
// files are in source/<folder>/<unit>/<from>/ and product/<folder>/<unit>/,
// where the file's name says who it's from; it is there when it has a folder in
// agent/.
import fs from 'node:fs';
import path from 'node:path';
import * as maps from '../shared/rules/maps.ts';
import {load as mapOf} from './maps.ts';
import * as where from './where.ts';
import type {
  Course,
  Covered,
  Dates,
  Day,
  FoundCourse,
  FoundItem,
  Link,
  List,
  Meets,
  Side,
  Unit,
} from '../shared/rules/list.ts';
import type {AnswerPage, SlidePage} from '../shared/page/pane.ts';
import {readOwn, sure} from '../shared/rules/sure.ts';

/** A kind of file, as apps/shared/kinds.json has it. */
export interface KindOf {
  readonly untracked?: boolean;
  readonly id: string;
  readonly label: string;
  readonly level: 'source' | 'product' | 'agent' | 'record';
  readonly units: string[];
  readonly folder?: string;
  readonly from?: string | null;
  readonly in?: string;
  readonly titled?: boolean;
  readonly part?: boolean;
  readonly topic?: boolean;
  readonly file: string;
  readonly ext: string[];
  readonly need: string;
  readonly tick?: 'sections' | 'once' | 'vid';
  /** It has what you wrote: the nightly backup has it too (backup.ts). */
  readonly yours?: boolean;
}
/** What sets a file apart from others of its kind. */
interface Apart {
  readonly part: string;
  readonly topic: string;
  readonly ext: string;
}
/** A file of a kind. */
interface Found extends Apart {
  readonly file: string;
  readonly from: string;
}
/** A book, as course.json has it. */
interface Book {
  readonly id: string;
  readonly short?: string;
}
/** What a course.json says that the pane shows. */
interface About {
  readonly code?: string;
  readonly name?: string;
  readonly title?: string;
  readonly color?: number;
  readonly professor?: string;
  readonly other_books?: Record<string, Partial<Book>>;
  readonly extracurricular_sources?: FoundCourse['speakers'];
  readonly lecture_book?: Book;
  readonly lab_book?: Book;
}
/** A section's row in a Reading table. */
interface Row {
  readonly section: string;
  readonly title: string;
  readonly printed: string;
  readonly first: number;
  readonly last: number;
}
/** A unit's part of a book's readme. */
interface Part {
  readonly scope: string;
  readonly pdf: string | null;
  readonly rows: Row[];
}
/** A chapter or an exercise, as schedule.md lists it. */
interface Listed {
  readonly unit: string;
  readonly title: string;
  readonly not: string;
}
/** An exam or a practical, as schedule.md has it. */
interface Tested {
  readonly id: string;
  readonly label: string;
  readonly side: Side;
  readonly units: Listed[];
}
/** A course, while it's read. */
interface Reads {
  readonly folder: string;
  readonly repo: string;
  readonly code: string;
  readonly kinds: KindOf[];
  readonly others: string[];
  readonly books: string[];
  readonly known: string[];
  readonly readings: ReadonlyMap<string, Part[]>;
  readonly main: (side: Side) => string | null;
  readonly who: (from: string) => string;
  readonly speakers: (all: readonly string[]) => string[];
}
type Button = Link<string>;

const read = (p: string | null) => {
  if (p === null) return '';
  try {
    return fs.readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
  } catch {
    return '';
  }
};
const list = (p: string, want: (d: fs.Dirent) => boolean) => {
  try {
    return fs
      .readdirSync(p, {withFileTypes: true})
      .filter(x => want(x))
      .map(d => d.name)
      .toSorted();
  } catch {
    return [];
  }
};
const dirs = (p: string) => list(p, d => d.isDirectory());
const files = (p: string) => list(p, d => d.isFile());
// the endings of all the kinds there are
const ENDINGS = new Set(
  readOwn<{kinds: Array<{ext: string[]}>}>(read(where.KINDS)).kinds.flatMap(
    k => k.ext,
  ),
);
/** Whether the pane opens a file, by its ending: only one that kinds.json has. */
const opens = (file: string) =>
  ENDINGS.has(path.extname(file).slice(1).toLowerCase());
const plain = (s: string) =>
  s
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/[*`]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
const cells = (line: string) =>
  line
    .trim()
    .replaceAll(/^\||\|$/g, '')
    .split('|')
    .map(x => plain(x));
const literal = (s: string) =>
  s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const two = (n: number | string) => String(n).padStart(2, '0');
// a folder that starts with this holds what you found yourself, or files made
// from it
const X = 'extracurricular.';
const BOTH = ['lec', 'lab'] as const;
const SIDES = {
  lec: {
    unit: 'chapter',
    label: 'Ch',
    test: 'Exam',
    book: 'lecture_book',
    words: 'Txtbk',
  },
  lab: {
    unit: 'exercise',
    label: 'Ex',
    test: 'Practical',
    book: 'lab_book',
    words: 'Lab manual',
  },
} as const;

// ---- the readmes and the schedule

let away: ReadonlySet<string> = new Set();
const there = (f: string) => fs.existsSync(f) || away.has(f);
/**
 * Each unit's sections of a book's readme ("## ch.18: Long tails"): the unit's
 * scope, the PDF it names, by its place
 *  in the book's folder, and its rows (section, title, printed and PDF pages).
 */
function readings(text: string) {
  const out: Part[] = [];
  for (const part of text.split(/^## /m).slice(1)) {
    const scope = /^((?:ch|ex)\.\d\d): /.exec(part)?.[1];
    if (!scope) continue;
    const rows: Row[] = [];
    for (const line of part.split('\n')) {
      if (!line.startsWith('|')) continue;
      const [section = '', title = '', printed = '', pages = '', ...more] =
        cells(line);
      const n = /^(\d+)(?:[-–](\d+))?$/.exec(pages);
      if (more.length || !n) continue; // the heading and the line under it
      rows.push({
        section,
        title,
        printed,
        first: Number(n[1]),
        last: Number(n[2] || n[1]),
      });
    }
    const pdf = /`([^`\n]+\.pdf)`/i.exec(part)?.[1] ?? null;
    out.push({scope, pdf, rows});
  }
  return out;
}

/**
 * The vids a speaker's readme lists: title, link, minutes, and the names of its
 * link and saved copy.
 */
function vids(text: string) {
  interface Vid {
    readonly title: string;
    readonly url: string;
    readonly minutes: number | null;
    readonly key: string;
    stem: string | null;
    saved: string | null;
  }
  const out: Vid[] = [];
  let v: Vid | null = null;
  for (const line of text.split('\n')) {
    const m =
      /^- \[[ xX]\] \[([^\]]+)\]\((https?:[^)\s]+)\)\s*(?:\(([^)]*)\))?/.exec(
        line,
      );
    if (m) {
      const [, title = '', url = '', length = ''] = m;
      const yt = /(?:[?&]v=|youtu\.be\/)([\w-]{11})/.exec(url)?.[1];
      const [, h, min] =
        /(?:(\d+)\s*h\w*\s*)?(?:(\d+)\s*min)?/.exec(length) ?? [];
      v = {
        title: plain(title),
        url,
        minutes: Number(h || 0) * 60 + Number(min || 0) || null,
        key: yt ?? url,
        stem: null,
        saved: null,
      };
      out.push(v);
      continue;
    }
    if (!v) continue;
    if (!/^\s+- /.test(line)) {
      if (line.trim()) v = null;
      continue;
    }
    const name = path.posix.basename(/`([^`]+)`/.exec(line)?.[1] ?? '');
    if (/\.url$/i.test(name)) {
      v.stem = name.slice(0, -4);
    } else if (/\.(mkv|mp4|webm|mov|m4v|avi)$/i.test(name)) {
      v.saved = name;
    }
  }
  return out;
}

/**
 * A schedule.md's Dates: when and where each class is, and what each day has.
 * Null if it has none.
 *  { by: the professor, tentative, lec: { time, room }, lab: { ... }, days: [{
 *  day, lec, lab }, or { day, to, off } for a holiday] }
 */
function dates(text: string): Dates | null {
  const [part = ''] = (text.split(/^## Dates$/m)[1] ?? '').split(/^## /m);
  const out: Dates & Partial<Record<Side, Meets>> = {
    by: /^(.+?)\. Lecture: /m.exec(part)?.[1] ?? '',
    tentative: part.includes('**Tentative**'),
    days: [],
  };
  for (const [side, word] of [
    ['lec', 'Lecture'],
    ['lab', 'Lab'],
  ] as const) {
    const m = new RegExp(
      `\\b${word}: [^\\d\\n]*, (\\d+:\\d+[^,\\n]*M), ([^(\\n]+?) \\(`,
    ).exec(part);
    const [, time, room] = m ?? [];
    if (time && room) out[side] = {time, room};
  }
  for (const line of part.split('\n')) {
    const [when = '', lec = '', lab] = line
      .trim()
      .replaceAll(/^\||\|$/g, '')
      .split('|');
    const d =
      /^\s*\w{3}(?:-\w{3})? (\d{4})\.(\d\d)\.(\d\d)(?:-(\d\d))?\s*$/.exec(when);
    if (!d || lab === undefined) continue;
    const [, y, month, on, end] = d;
    const first = `${y}-${month}-${on}`;
    if (end) {
      out.days.push({
        day: first,
        to: `${y}-${month}-${end}`,
        off: plain(lec),
      });
      continue;
    }
    const day: Day = {day: first};
    const its = {lec: covered(lec, 'lec'), lab: covered(lab, 'lab')};
    if (its.lec) day.lec = its.lec;
    if (its.lab) day.lab = its.lab;
    out.days.push(day);
  }
  return out.days.length ? out : null;
}

/**
 * What a class covers: { units: its chapters or exercises, title, quiz: "Quiz
 * 1, long tails" }, or { test: "Exam 1", id: "lec/exam.01", title }. Null if
 * there's no class.
 */
function covered(cell: string, side: Side): Covered | null {
  const test = /^\*\*((Exam|Practical) (\d+)[^*]*)\*\*$/.exec(cell.trim());
  if (test) {
    const [, title = '', what = '', n = ''] = test;
    return {
      test: `${what} ${n}`,
      id: `${side}/${what.toLowerCase()}.${two(n)}`,
      title,
      units: [],
    };
  }
  const words = plain(cell.replaceAll(/`[^`]*`(?:, |: )?/g, ''));
  const quiz = /(?:^|\. )(Quiz \d+.*)$/.exec(words);
  if (/^No class$/i.test(words)) return null;
  return {
    units: [...cell.matchAll(/`(l(?:ec|ab)\/(?:ch|ex)\.\d\d)`/g)].flatMap(
      m => m[1] ?? [],
    ),
    title: quiz ? words.slice(0, quiz.index) : words,
    ...(quiz && {quiz: quiz[1] ?? ''}),
  };
}

/**
 * The exams and practicals of a schedule.md, in order, each with its units: {
 * unit, title, not: why it isn't tested }.
 */
function schedule(text: string) {
  const out: Tested[] = [];
  for (const part of text.split(/^## /m).slice(1)) {
    const [, what, n] = /^(Exam|Practical) (\d+)\b/.exec(part) ?? [];
    if (!what || !n) continue;
    const side = what === 'Exam' ? 'lec' : 'lab';
    const units: Listed[] = [];
    for (const line of part.split('\n')) {
      const m = /^\|\s*\[?`((?:lec\/ch|lab\/ex)\.\d\d)\/`/.exec(line)?.[1];
      if (!m) continue;
      const [, title = '', tested = ''] = cells(line);
      units.push({
        unit: m,
        title,
        not: /^yes/i.test(tested)
          ? ''
          : tested.replace(/^no\b[:,]?\s*/i, '') || 'no reason given',
      });
    }
    out.push({
      id: `${side}/${what.toLowerCase()}.${two(n)}`,
      label: `${what} ${Number(n)}`,
      side,
      units,
    });
  }
  return out;
}

// ---- the kinds of files

// a vid's own words, or the words that tell two files of a kind apart
const dotted = String.raw`(?:\.([\w-]+(?:\.[\w-]+)*?))?`;

/**
 * Whether a file has a kind's name: { part, topic, ext }, or null. `start` is
 * what its name begins with.
 */
function named(k: KindOf, start: string, name: string): Apart | null {
  const m = new RegExp(
    `^${literal(start)}${k.part ? dotted : '()'}${literal(k.file)}${k.topic ? dotted : '()'}\\.(${k.ext.map(x => literal(x)).join('|')})$`,
    'i',
  ).exec(name);
  const [, part = '', topic = '', ext = ''] = m ?? [];
  return m && {part, topic, ext};
}

/**
 * Who a product is from, which only its name says: a book,
 * extracurricular.<speaker>, professor, publisher, or course.
 */
function whose(c: Reads, start: string, name: string) {
  const rest = name.slice(start.length + 1);
  return (
    c.known.find(
      w => name.startsWith(`${start}.`) && rest.startsWith(`${w}.`),
    ) ?? 'course'
  );
}

/**
 * The files of a kind for a unit, or for a whole exam: [{ file, from, part,
 * topic, ext }]. `at` is its name (lec/ch.18).
 */
function found(c: Reads, k: KindOf, at: string) {
  const top = path.join(c.repo, k.level, k.folder ?? '');
  const scope = path.posix.basename(at);
  const start = `${c.code}.${scope}`;
  const out: Found[] = [];
  const right = (f: string) =>
    !k.from
      ? true
      : k.from === 'book'
        ? !!f && c.books.includes(f)
        : k.from === 'extracurricular'
          ? f.startsWith(X)
          : f === k.from;
  const add = (dir: string, name: string, from: string, titled = false) => {
    const s = start + (from && from !== 'course' ? `.${from}` : '');
    const isTitled = name.startsWith(`${scope}.`) && /\.pdf$/i.test(name);
    const m = !titled
      ? named(k, s, name)
      : isTitled
        ? {part: '', topic: '', ext: 'pdf'}
        : null;
    if (!m) return;
    // a longer name wins: "….review.sheet.pdf" isn't a "….pdf" with words of
    // its own
    if (
      !titled &&
      c.kinds.some(
        o =>
          o.level === k.level &&
          o.folder === k.folder &&
          o.from === k.from &&
          o.file.length > k.file.length &&
          named(o, s, name),
      )
    ) {
      return;
    }
    out.push({file: path.join(dir, name), from, ...m});
  };
  const within = k.in;
  if (within) {
    // a book's own files: source/reading/<book>/<in>/
    for (const from of dirs(top).filter(x => right(x))) {
      for (const name of files(path.join(top, from, within))) {
        add(path.join(top, from, within), name, from, k.titled);
      }
    }
  } else if (k.level === 'product') {
    for (const name of files(path.join(top, at))) {
      const from = whose(c, start, name);
      if (right(from)) add(path.join(top, at), name, from);
    }
  } else {
    for (const from of k.from
      ? dirs(path.join(top, at)).filter(x => right(x))
      : ['']) {
      for (const name of files(path.join(top, at, from))) {
        add(path.join(top, at, from), name, from);
      }
    }
  }
  return out;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const spoken = (s: string) => s.replaceAll('.', ' ').trim();

/**
 * Buttons for a kind's files. When there are several, each says what sets it
 * apart: its own words, or who it's from.
 */
function buttons(c: Reads, k: KindOf, all: readonly Found[]): Button[] {
  const label = (f: Found) => {
    if (all.length < 2) return k.label;
    const known = k.label.toLowerCase().split(' ');
    const own = [f.part, f.topic]
      .map(x => spoken(x))
      .join(' ')
      .split(' ')
      .filter(w => w && !known.includes(w.toLowerCase()))
      .join(' ');
    const who = new Set(all.map(x => x.from)).size > 1 ? c.who(f.from) : '';
    const kind = all.some(
      x =>
        x !== f &&
        x.from === f.from &&
        x.part === f.part &&
        x.topic === f.topic,
    )
      ? f.ext.toUpperCase()
      : '';
    const more = [own, who, kind].filter(Boolean).join(', ');
    return more ? `${k.label}: ${more}` : k.label;
  };
  return all.map(f => ({
    kind: k.id,
    label: label(f),
    file: f.file,
    by: f.from.startsWith(X) ? c.who(f.from) : '',
  }));
}

// ---- a course

function unit(c: Reads, side: Side, row: Listed) {
  const S = SIDES[side];
  const scope = path.posix.basename(row.unit);
  const u: Unit<FoundItem, Button> = {
    path: `${c.folder}/${row.unit}`,
    scope,
    kind: side,
    label: `${S.label} ${scope.slice(3)}`,
    title: row.title,
    notTested: row.not,
    items: [],
    links: [],
    notMade: [],
    waiting: [],
  };
  const kinds = c.kinds.filter(k => k.units.includes(S.unit));
  const main = c.main(side);
  const books = [...(main ? [main] : []), ...c.others];
  const made = (k: KindOf) => found(c, k, row.unit);
  const missing = (k: KindOf, what: string) => {
    if (k.need === 'always') {
      (k.level === 'source' ? u.waiting : u.notMade).push(what);
    }
  };

  // the books: the course's own first, then the optional ones, which are never
  // counted
  const once = kinds
    .filter(k => k.tick === 'once')
    .map((k): [KindOf, Found[]] => [k, made(k)]);
  for (const book of books) {
    const own = {book, bookName: c.who(book), optional: book !== main};
    for (const [n, {pdf, rows}] of (c.readings.get(book) ?? [])
      .filter(r => r.scope === scope)
      .entries()) {
      const file = pdf && path.join(c.repo, 'source', 'reading', book, pdf);
      const here = file && there(file) ? file : null;
      for (const r of rows) {
        u.items.push({
          type: 'reading',
          id: `read:${scope}:${book}:${r.section}`,
          was: own.optional ? null : `read:${scope}:${r.section}`,
          ...r,
          ...own,
          doc: `${book}:${n}`,
          file: here,
        });
      }
    }
    for (const [k, all] of once) {
      const its = all.filter(f => f.from === book);
      for (const f of its) {
        u.items.push({
          type: 'wksht',
          id: [k.id, scope, book, f.part, f.topic].filter(Boolean).join(':'),
          was: own.optional || f.part || f.topic ? null : `${k.id}:${scope}`,
          ...own,
          file: f.file,
          answers: fs.existsSync(answersPdf(f.file))
            ? answersPdf(f.file)
            : null,
          title: `${own.optional ? own.bookName : S.words} ${k.label.toLowerCase()}${f.part || f.topic ? `: ${spoken(`${f.part} ${f.topic}`)}` : ''}`,
        });
      }
      if (!its.length && book === main) {
        missing(k, `${S.words} ${k.label.toLowerCase()}`);
      }
    }
  }
  if (main && !u.items.some(i => i.type === 'reading' && !i.optional)) {
    u.note = `No Reading table for ${c.who(main)} here yet.`;
  }

  // the vids, by speaker, and what is made from each
  const ofVid = c.kinds.filter(
    k => k.units.includes('vid') && k.level === 'product',
  );
  const words = c.kinds.find(k => k.id === 'vid.words');
  const without = new Map<KindOf, number>();
  for (const from of c.speakers(
    dirs(path.join(c.repo, 'source', 'vids', row.unit)),
  )) {
    const by = from.startsWith(X) ? c.who(from) : '';
    for (const v of vids(
      read(path.join(c.repo, 'source', 'vids', row.unit, from, 'readme.md')),
    )) {
      const saved =
        v.saved &&
        path.join(
          c.repo,
          '_untracked',
          'source',
          'vids',
          row.unit,
          from,
          v.saved,
        );
      // each word's time
      const said =
        words &&
        v.stem &&
        path.join(
          c.repo,
          words.level,
          row.unit,
          words.folder ?? '',
          from,
          `${v.stem}${words.file}.${sure(words.ext[0])}`,
        );
      u.items.push({
        type: 'vid',
        id: `vid:${v.key}`,
        title: v.title,
        url: v.url,
        minutes: v.minutes,
        by,
        from: from.startsWith(X) ? from.slice(X.length) : from,
        stem: v.stem,
        file: saved && there(saved) ? saved : null,
        words: said && fs.existsSync(said) ? said : null,
      });
      for (const k of ofVid) {
        const file =
          v.stem &&
          k.ext
            .map(e =>
              path.join(
                c.repo,
                k.level,
                k.folder ?? '',
                row.unit,
                `${v.stem}${k.file}.${e}`,
              ),
            )
            .find(f => fs.existsSync(f));
        const what = k.label.replace(/^vid /i, '');
        if (file || k.id === 'vid.wksht') {
          u.items.push({
            type: k.id === 'vid.wksht' ? 'vidwksht' : 'vidfile',
            id: `${k.id.replace(/^vid\./, '')}:vid:${v.key}`,
            of: `vid:${v.key}`,
            label: capital(what),
            title: `${capital(what)}: ${v.title}`,
            by,
            file: file || null,
          });
        }
        if (!file && k.need === 'vid') {
          without.set(k, (without.get(k) ?? 0) + 1);
        }
      }
    }
  }

  // everything else is a button
  for (const level of ['product', 'source'] as const) {
    for (const k of kinds.filter(x => x.level === level)) {
      if (k.tick === 'once') continue;
      const all = made(k);
      if (!k.tick) u.links.push(...buttons(c, k, all));
      if (
        k.from === 'book'
          ? main && !all.some(f => f.from === main)
          : !all.length
      ) {
        missing(k, k.label);
      }
    }
  }
  const map = u.links.find(l => l.kind === 'concept.map');
  if (map) {
    u.fits = maps.fits(
      mapOf(map.file),
      maps.topics(read(path.join(c.repo, 'agent', row.unit, 'readme.md'))),
      u.items.filter(i => i.type === 'reading').filter(i => !i.optional),
    );
  }
  for (const [k, n] of without) {
    u.notMade.push(
      n === 1 ? `1 ${k.label.toLowerCase()}` : `${n} ${k.label.toLowerCase()}s`,
    );
  }
  return u;
}

/**
 * The files for a whole exam or practical (source/<kind>/lec/exam.01/…). Any
 * file there that the pane opens shows: one that fits no kind goes by its name.
 */
function wholeTest(c: Reads, g: Tested) {
  const start = `${c.code}.${path.posix.basename(g.id)}`;
  const out: Button[] = [];
  const seen = new Set<string>();
  for (const k of c.kinds.filter(
    x =>
      x.units.includes(SIDES[g.side].unit) &&
      ['source', 'product'].includes(x.level),
  )) {
    const all = found(c, k, g.id);
    for (const f of all) seen.add(f.file);
    out.push(...buttons(c, k, all));
  }
  const other = (dir: string, from: string) => {
    for (const name of files(dir)) {
      const file = path.join(dir, name);
      const who = from || whose(c, start, name);
      if (seen.has(file) || !opens(name) || /^readme\.md$/i.test(name)) {
        continue;
      }
      const words = spoken(
        name
          .replace(/\.\w+$/, '')
          .replace(`${start}.`, '')
          .replace(`${who}.`, ''),
      );
      out.push({
        label: capital(words),
        file,
        by: who.startsWith(X) ? c.who(who) : '',
      });
    }
  };
  for (const folder of dirs(path.join(c.repo, 'product'))) {
    other(path.join(c.repo, 'product', folder, g.id), '');
  }
  for (const folder of dirs(path.join(c.repo, 'source'))) {
    const at = path.join(c.repo, 'source', folder, g.id);
    for (const from of dirs(at)) {
      other(path.join(at, from), from);
    }
  }
  return out;
}

/** The buttons for the course as a whole: its syllabi and course map. */
function general(c: Reads) {
  const out: Button[] = [];
  for (const k of c.kinds.filter(
    x => x.units.includes('general') && ['source', 'product'].includes(x.level),
  )) {
    // product/maps/, or source/syllabus/lec/ and lab/
    const top = path.join(c.repo, k.level, k.folder ?? '');
    for (const side of k.level === 'product' ? [null] : BOTH) {
      const dir = path.join(top, side ?? '');
      const all = files(dir).flatMap(name => {
        const m = named(k, c.code, name);
        return m ? [{file: path.join(dir, name), from: '', ...m}] : [];
      });
      const its = buttons(c, k, all);
      // the lecture's syllabus, or the lab's
      const short = (l: Button) => (its.length === 1 ? k.label : l.label);
      out.push(...its.map(l => (side ? {...l, side, short: short(l)} : l)));
    }
  }
  return out;
}

/**
 * Every course folder (one with a course.json), its exams and practicals, and
 * their units. Also what's wrong, in plain words.
 */
// elsewhere: files that are only in OneDrive (syncing.ts). They count as there,
// and are fetched when they're opened
function scan(
  root: string,
  elsewhere: ReadonlySet<string> = new Set(),
): List<FoundCourse> {
  away = elsewhere;
  const courses: FoundCourse[] = [];
  const problems: string[] = [];
  const {kinds} = readOwn<{kinds: KindOf[]}>(read(where.KINDS));
  for (const folder of dirs(root)) {
    const repo = path.join(root, folder);
    let about: About;
    try {
      about = readOwn(read(where.its(repo, 'course.json')));
    } catch {
      continue;
    }
    const others = Object.keys(about.other_books ?? {}).filter(
      b => !b.startsWith('_'),
    );
    const books: Record<string, Partial<Book>> = {...about.other_books};
    const speakers = about.extracurricular_sources ?? {};
    for (const {book} of Object.values(SIDES)) {
      const its = about[book];
      if (its) books[its.id] = its;
    }
    const order = Object.keys(speakers).map(s => X + s);
    const c: Reads = {
      folder,
      repo,
      code: about.code || folder,
      kinds,
      others,
      books: Object.keys(books),
      known: [
        ...order,
        ...Object.keys(books),
        'professor',
        'publisher',
      ].toSorted((a, b) => b.length - a.length),
      readings: new Map(
        Object.keys(books).map(b => [
          b,
          readings(read(path.join(repo, 'source', 'reading', b, 'readme.md'))),
        ]),
      ),
      main: side => about[SIDES[side].book]?.id ?? null,
      who: from =>
        from.startsWith(X)
          ? speakers[from.slice(X.length)]?.name || spoken(from.slice(X.length))
          : books[from]?.short || spoken(from),
      speakers: all => [
        ...order.filter(s => all.includes(s)),
        ...all.filter(s => !order.includes(s)),
      ],
    };
    const text = read(where.its(repo, 'schedule.md'));
    const name = about.name || folder;
    if (!text) {
      problems.push(
        `${name} has no schedule.md, so the pane can't tell what its exams cover.`,
      );
    }
    const listed = new Set<string>();
    const groups: Course<FoundItem, Button>['groups'] = [];
    for (const g of schedule(text)) {
      const units: Array<Unit<FoundItem, Button>> = [];
      for (const row of g.units) {
        listed.add(row.unit);
        if (fs.existsSync(path.join(repo, 'agent', row.unit))) {
          units.push(unit(c, g.side, row));
        } else {
          problems.push(
            `${name}'s schedule.md lists ${row.unit}, but it has no folder in agent/.`,
          );
        }
      }
      const links = wholeTest(c, g);
      if (units.length || links.length) {
        groups.push({id: g.id, label: g.label, side: g.side, units, links});
      }
    }
    for (const [side, one] of [
      ['lec', /^ch\.\d\d$/],
      ['lab', /^ex\.\d\d$/],
    ] as const) {
      for (const d of dirs(path.join(repo, 'agent', side)).filter(
        x => text && one.test(x) && !listed.has(`${side}/${x}`),
      )) {
        problems.push(
          `${name}'s schedule.md doesn't list ${side}/${d}, so it isn't shown.`,
        );
      }
    }
    courses.push({
      code: c.code,
      folder,
      name,
      title: about.title || '',
      ...(about.color !== undefined && {color: about.color}),
      by: about.professor || '',
      speakers,
      groups,
      links: general(c),
      dates: dates(text),
    });
  }
  return {courses, problems};
}

/**
 * A wksht's other PDFs: product/wkshts/lec/ch.18/….wksht.pdf ->
 * product/wksht.answers/lec/ch.18/….wksht.answers.pdf
 */
const beside = (wksht: string, what: string) =>
  path.join(
    path.dirname(wksht),
    '..',
    '..',
    '..',
    `wksht.${what}`,
    ...path.dirname(wksht).split(path.sep).slice(-2),
    path.basename(wksht).replace(/\.pdf$/i, `.${what}.pdf`),
  );
const answersPdf = (wksht: string) => beside(wksht, 'answers');
const slidesPdf = (wksht: string) => beside(wksht, 'slides'); // a vid's only

/** What answer_times.py makes. built: which PDF it's for, by its SHA-256. */
interface Made {
  readonly built?: string;
  readonly slides_built?: string;
  readonly pages: AnswerPage[];
  readonly slides: SlidePage[];
}
/** A wksht's pages, and what each goes with. */
export interface Answers {
  readonly pages: AnswerPage[];
  readonly slides: SlidePage[];
  readonly old?: boolean;
}

/**
 * Which answer page, and which slide's page, goes with which seconds of the
 * vid, from the file beside its draft (answer_times.py
 *  makes them). None if there are none, and "old" if either PDF was built again
 *  since: its pages may have moved.
 */
function answers(root: string, wksht: string): Answers {
  // <course>/product/<kind>/lec/ch.18/<name>.pdf, whose records are beside its
  // draft: <course>/agent/lec/ch.18/wkshts/<from>/<name>.pdf.<what>
  const record = (pdf: string, what: string) => {
    const [course = '', , , side = '', unitOf = '', name = ''] = path
      .relative(root, pdf)
      .split(path.sep);
    const at = path.join(root, course, 'agent', side, unitOf, 'wkshts');
    return dirs(at)
      .map(from => read(path.join(at, from, `${name}.${what}`)))
      .join('');
  };
  let t: Made;
  try {
    t = readOwn(record(wksht, 'times.json'));
  } catch {
    return {pages: [], slides: []};
  }
  const built = (pdf: string) => record(pdf, 'sha256').split(/\s/)[0];
  const same = built(answersPdf(wksht)) === t.built;
  const slides = t.slides_built && built(slidesPdf(wksht)) === t.slides_built;
  return {
    pages: same ? t.pages : [],
    slides: slides ? t.slides : [],
    old: !same || (!!t.slides_built && !slides),
  };
}

export {
  scan,
  readings,
  vids,
  schedule,
  dates,
  answers,
  answersPdf,
  slidesPdf,
  named,
  opens,
};

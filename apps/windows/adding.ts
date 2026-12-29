// Files you add to your courses: what each one looks like, where it goes and
// under what name, and what gets made from it. It goes by a file's name, its
// kind, and the words in it, all on this computer: nothing is sent anywhere.
// Every kind of file, with its place and name, is in apps/shared/kinds.json. It
// only ever adds. Your own file stays where it is, a copy goes to the course,
// and one that's there already is never written over. What gets made from a
// file waits in a list, study.pane/cloud.sync/added/<when>.<computer>.json, one
// for each time you press Add: whoever makes it reads that, and takes it off
// once it's made. What waits there itself is in added/files/: what the tablet
// or phone was given by another app (Android's Share), and what nobody could
// tell.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {named} from './courses.ts';
import type {KindOf} from './courses.ts';
import {KINDS as FILE_OF_KINDS} from './where.ts';
import type {
  Added,
  ChoiceOfKind,
  Guess,
  PlaceList,
} from '../shared/page/pane.ts';
import type {FoundCourse, FoundItem, Side} from '../shared/rules/list.ts';
import {codeOf, readOwn, sure, wordsOf} from '../shared/rules/sure.ts';

/** What a file can be. What each part means is said at WHAT. */
interface What {
  readonly id: string;
  readonly kinds: string[];
  readonly ext?: string[];
  readonly label: string;
  readonly by?: boolean;
  readonly own?: boolean;
  readonly at: 'unit' | 'side' | 'class' | '';
  readonly makes: string;
  readonly says?: string;
}
/** A chapter or an exercise, by its own name: "lec/ch.03". */
interface Place {
  readonly unit: string;
  readonly label: string;
  readonly title: string;
  readonly items: FoundItem[];
}
interface Speaker {
  readonly id: string;
  readonly name: string;
}
/** Where a file goes. */
export type Target =
  | {readonly wrong: string}
  | {readonly there: string}
  | {readonly to: string; readonly beside?: string};
/** A file to be put in its place. */
export interface ToAdd {
  readonly id: number;
  readonly file: string;
  readonly what: string;
  readonly where: string;
  readonly stem?: string | null;
}
/** What waits to be made from a file. */
interface ToMake {
  readonly course?: string;
  readonly file: string;
  readonly was: string;
  readonly what: string;
  readonly make: string;
  readonly beside?: string;
}
const {kinds: KINDS} = readOwn<{kinds: KindOf[]}>(
  fs.readFileSync(FILE_OF_KINDS, 'utf8'),
);
const X = 'extracurricular.';
const SIDES: readonly Side[] = ['lec', 'lab'];
const extsOf = (id: string) =>
  sure(
    KINDS.find(k => k.id === id),
    id,
  ).ext;
const VIDS = extsOf('vid.saved');

/**
 * What a file can be. id; the kinds in kinds.json it can become (the first that
 * has its unit and its type); label; whose; what gets made; and what it belongs
 * to: a unit, a side of a course, or a class.
 */
const WHAT: What[] = [
  {
    id: 'slides',
    kinds: ['lecture'],
    label: "The professor's slides",
    at: 'unit',
    makes: "Slide index, then the wksht and concept map get what's new",
  },
  {
    id: 'handout',
    kinds: ['handout'],
    label: 'Handout',
    at: 'unit',
    makes: 'A look at the topics, and the wksht',
  },
  {
    id: 'guide',
    kinds: ['study.guide.professor'],
    label: "The professor's study guide",
    at: 'unit',
    makes: 'A look at the topics, then the wksht and concept map',
  },
  {
    id: 'publisher',
    kinds: ['publisher.wksht'],
    label: "The publisher's wksht",
    at: 'unit',
    makes: 'A look at the topics, and the wksht',
  },
  {
    id: 'syllabus',
    kinds: ['syllabus'],
    label: 'Syllabus',
    at: 'side',
    makes: "The calendar's days, after your yes",
  },
  {
    id: 'vid',
    kinds: ['vid.saved', 'vid.link'],
    label: 'Extracurricular: ',
    by: true,
    at: 'unit',
    makes: 'Transcript, slides, and its wksht and answers',
  },
  {
    id: 'their.slides',
    kinds: ['slides.extracurricular'],
    label: 'Extracurricular slides: ',
    by: true,
    at: 'unit',
    makes: "A look at the topics, and that speaker's wksht",
  },
  {
    id: 'their.guide',
    kinds: ['study.guide.extracurricular'],
    label: 'Extracurricular study guide: ',
    by: true,
    at: 'unit',
    makes: "A look at the topics, and that speaker's wksht",
  },
  {
    id: 'their.handout',
    kinds: ['wksht.extracurricular'],
    label: 'Extracurricular handout: ',
    by: true,
    at: 'unit',
    makes: "A look at the topics, and that speaker's wksht",
  },
  {
    id: 'notes',
    kinds: ['notes'],
    ext: ['pdf'],
    label: 'Your own notes',
    own: true,
    at: 'class',
    makes: '',
    says: "Nothing: it's yours, and stays as it is",
  },
  {
    id: 'claude',
    kinds: [],
    label: 'Leave it for Claude',
    at: '',
    makes: 'Claude looks at what it is, and asks you',
  },
];
const extOf = (f: string) => path.extname(f).slice(1).toLowerCase();
const plain = (s: string) =>
  s
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .trim();
const two = (n: number | string) => String(n).padStart(2, '0');
const sideOf = (unit: string) => unit.slice(0, 3);
/**
 * The kind in kinds.json that a file becomes, or undefined if it can't be that
 * there.
 */
const kindOf = (w: What, unit: string, ext: string) =>
  KINDS.find(
    k =>
      w.kinds.includes(k.id) &&
      (w.ext ?? k.ext).includes(ext) &&
      (w.at !== 'unit' ||
        k.units.includes('vid') ||
        k.units.includes(sideOf(unit) === 'lec' ? 'chapter' : 'exercise')),
  );

// ---- the words in a file

/**
 * Some files of a zip (Word's and PowerPoint's are zips), as text: { name: text
 * }.
 */
function unzip(file: string, want: readonly string[]) {
  const b = fs.readFileSync(file);
  const out: Record<string, string> = {};
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) {
    end--;
  }
  if (end < 0) return out;
  for (
    let n = b.readUInt16LE(end + 10), at = b.readUInt32LE(end + 16);
    n > 0 && b.readUInt32LE(at) === 0x02014b50;
    n--
  ) {
    const how = b.readUInt16LE(at + 10);
    const size = b.readUInt32LE(at + 20);
    const name = b.toString('utf8', at + 46, at + 46 + b.readUInt16LE(at + 28));
    const from = b.readUInt32LE(at + 42);
    if (want.includes(name)) {
      const data =
        from + 30 + b.readUInt16LE(from + 26) + b.readUInt16LE(from + 28);
      const raw = b.subarray(data, data + size);
      out[name] = (
        how ? zlib.inflateRawSync(raw, {maxOutputLength: 20e6}) : raw
      ).toString('utf8');
    }
    at +=
      46 +
      b.readUInt16LE(at + 28) +
      b.readUInt16LE(at + 30) +
      b.readUInt16LE(at + 32);
  }
  return out;
}
/**
 * The start of what a file says, or '' when there's nothing to read, or it
 * can't be. pdf: what reads one of those (main.ts).
 */
async function words(
  file: string,
  pdf: (file: string) => Promise<string> | string = () => '',
) {
  const ext = extOf(file);
  try {
    if (fs.statSync(file).size > 80e6) return '';
    if (ext === 'pdf') return (await pdf(file)).slice(0, 20_000);
    if (ext === 'docx' || ext === 'pptx') {
      const want =
        ext === 'docx'
          ? ['word/document.xml']
          : [1, 2, 3, 4].map(n => `ppt/slides/slide${n}.xml`);
      const got = unzip(file, want);
      return want
        .map(n => got[n] || '')
        .join(' ')
        .replaceAll(/<\/(w|a):p>/g, ' ')
        .replaceAll(/<[^>]+>/g, '')
        .slice(0, 20_000);
    }
    if (['txt', 'md', 'url', 'csv'].includes(ext)) {
      return fs.readFileSync(file, 'utf8').slice(0, 20_000);
    }
  } catch {
    /* damaged, or locked with a password: then it goes by its name */
  }
  return '';
}

// ---- what it looks like

const unitsOf = (c: FoundCourse): Place[] =>
  c.groups
    .flatMap(g => g.units)
    .map(u => ({
      unit: u.path.slice(c.folder.length + 1),
      label: u.label,
      title: u.title,
      items: u.items,
    }));
const yt = (s: string) => /(?:[?&]v=|youtu\.be\/)([\w-]{11})/.exec(s)?.[1];
const SMALL = /^(the|an?) /;
/** How well some words fit a chapter or exercise: its number, or its title. */
function fits(u: Place, name: string, text: string) {
  const n = Number(u.unit.slice(-2));
  const num = new RegExp(
    sideOf(u.unit) === 'lec'
      ? ` (?:ch|chp|chap|chapter) ?0?${n} `
      : ` (?:ex|exercise) ?0?${n} `,
  );
  const title = plain(u.title).replace(SMALL, '');
  let score = 0;
  for (const [s, much] of [
    [name, 5],
    [text, 3],
  ] as const) {
    if (num.test(s)) score += much;
    if (title.length >= 5 && s.includes(` ${title} `)) {
      score += much - (title.includes(' ') ? 1 : 2);
    }
  }
  return score;
}
/** How well they fit a course: its code, or its professor. */
function names(c: FoundCourse, name: string, text: string) {
  let score = 0;
  const said = [c.code, c.name].map(x => plain(x));
  const who = plain(c.by).split(' ').pop();
  for (const [s, much] of [
    [name, 4],
    [text, 3],
  ] as const) {
    if (
      said.some(
        x => s.includes(` ${x} `) || s.includes(` ${x.replaceAll(' ', '')} `),
      )
    ) {
      score += much;
    }
    if (who && s.includes(` ${who} `)) score += much - 1;
  }
  return score;
}
/** The one with the most, only if no other has as much. */
function best<T extends {readonly score: number}>(some: readonly T[]) {
  const [one, next] = some
    .filter(x => x.score > 0)
    .toSorted((a, b) => b.score - a.score);
  return one && (!next || one.score > next.score) ? one : null;
}
const speakersOf = (c: FoundCourse): Speaker[] =>
  Object.entries(c.speakers)
    .filter(([k]) => !k.startsWith('_'))
    .map(([id, s]) => ({id, name: s.name ?? id}));

/**
 * What a file seems to be, and where it would go: { what: 'slides', where:
 * 'kite.101|lec/ch.28', sure }. Each is '' when it can't be told. `today` as
 * 2027-01-28.
 */
function guess(
  file: string,
  text: string,
  courses: readonly FoundCourse[],
  today: string,
): Guess {
  const ext = extOf(file);
  const name = ` ${plain(path.basename(file, path.extname(file)))} `;
  const said = ` ${plain(text.slice(0, 6000))} `;
  const start = said.slice(0, 1500);
  const vid = VIDS.includes(ext) || ext === 'url';
  const id =
    ext === 'url'
      ? yt(text)
      : /[[(]?([\w-]{11})[\])]?\.\w+$/.exec(path.basename(file))?.[1];
  // one that's on the list already
  if (vid && id) {
    for (const c of courses) {
      for (const u of unitsOf(c)) {
        for (const i of u.items) {
          if (i.type === 'vid' && i.id === `vid:${id}`) {
            return {
              what: `vid|${i.from}`,
              where: `${c.code}|${u.unit}`,
              stem: i.stem,
              sure: true,
            };
          }
        }
      }
    }
  }

  // whose, and which chapter or exercise of which course
  const spoke = courses
    .flatMap(c =>
      speakersOf(c).map(s => ({
        c,
        s,
        score: plain(s.name)
          .split(' ')
          .filter(w => w.length > 2 && name.includes(` ${w} `)).length,
      })),
    )
    .filter(x => x.score)
    .toSorted((a, b) => b.score - a.score);
  const [first] = spoke;
  const who = first?.s.id ?? '';
  const of = courses.map(c => ({
    c,
    score:
      names(c, name, said) +
      (spoke.some(x => x.c === c && x.score === first?.score) ? 2 : 0),
  }));
  const unit = best(
    of.flatMap(({c, score}) =>
      unitsOf(c)
        .map(u => ({c, u, own: fits(u, name, said), score: 0}))
        .filter(x => x.own)
        .map(x => ({...x, score: x.own + score})),
    ),
  );
  const course = unit ? unit.c : best(of)?.c;

  let what = '';
  const says = (re: RegExp, s = name) => re.test(s);
  if (vid) {
    what = who ? `vid|${who}` : '';
  } else if (says(/ syllabus /) || says(/ syllabus /, start)) {
    what = 'syllabus';
  } else if (says(/ (my|mine|outline) /) && ext === 'pdf') {
    what = 'notes';
  } else if (who) {
    what = `${says(/ study guide /) ? 'their.guide' : says(/ (slides?|lecture) /) || ext === 'pptx' ? 'their.slides' : 'their.handout'}|${who}`;
  } else {
    for (const s of [name, start]) {
      what = says(/ (study guide|review sheet|exam review) /, s)
        ? 'guide'
        : says(/ (work ?sheet|guided notes) /, s)
          ? 'publisher'
          : says(/ hand ?outs? /, s)
            ? 'handout'
            : says(/ (slides?|lecture|class notes) /, s)
              ? 'slides'
              : '';
      if (what) break;
    }
  }
  if (!what && /^pptx?$/.test(ext)) what = 'slides';
  if (!what && unit && sideOf(unit.u.unit) === 'lab') what = 'handout';
  const w = WHAT.find(x => x.id === what.split('|')[0]);
  if (!w || !w.kinds.some(k => (w.ext ?? extsOf(k)).includes(ext))) {
    return {what: '', where: '', sure: false};
  }

  let where = '';
  if (w.at === 'unit' && unit) where = `${unit.c.code}|${unit.u.unit}`;
  if (w.at === 'side' && course) {
    where = `${course.code}|${says(/ lab(oratory)? /) || (!says(/ lec(ture)? /) && says(/ lab(oratory)? (syllabus|section|manual) /, start)) ? 'lab' : 'lec'}`;
  }
  if (w.at === 'class' && course) {
    const day = dayIn(path.basename(file), today);
    const its = classes(course);
    const hit = day
      ? its.filter(x => x.day === day)
      : unit
        ? its.filter(x => x.units.includes(unit.u.unit))
        : [];
    const one = hit.findLast(x => x.day <= today) ?? hit[0];
    if (one) where = `${course.code}|${one.side}/${one.day}`;
  }
  return {what, where, sure: !!where};
}
/** Every class of a course: { side, day, units }. */
const classes = (c: FoundCourse) =>
  (c.dates?.days ?? [])
    .filter(d => !d.off)
    .flatMap(d =>
      SIDES.flatMap(side => {
        const its = d[side];
        return its && !its.test ? [{side, day: d.day, units: its.units}] : [];
      }),
    );
/**
 * The day in a file's name, "2027-01-28", "1.28", or "Jan 28", or ''. Without a
 * year, it's this one's.
 */
function dayIn(name: string, today: string) {
  const full = /(20\d\d)[-._ ]?(\d\d)[-._ ]?(\d\d)(?!\d)/.exec(name);
  if (full) return full.slice(1).join('-');
  const [, month, day] =
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-._ ]+(\d{1,2})\b/i.exec(
      name,
    ) ?? [];
  if (month && day) {
    return `${today.slice(0, 4)}-${two('janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(month.toLowerCase()) / 3 + 1)}-${two(day)}`;
  }
  const [, m, d] =
    /(?:^|[^\d.])(\d{1,2})[-.](\d{1,2})(?![\d.]*\d)/.exec(name) ?? [];
  return m && d && Number(m) <= 12 && Number(d) <= 31
    ? `${today.slice(0, 4)}-${two(m)}-${two(d)}`
    : '';
}

/**
 * What a file of this type can be, as the screen lists it: [{ id, label, tag,
 * at, says }]. The speakers are those of every course.
 */
function choices(
  file: string,
  courses: readonly FoundCourse[],
): ChoiceOfKind[] {
  const ext = extOf(file);
  const who = [
    ...new Map(
      courses
        .flatMap(x => speakersOf(x))
        .map((s): [string, Speaker] => [s.id, s]),
    ).values(),
  ];
  return WHAT.filter(
    w =>
      w.id === 'claude' ||
      w.kinds.some(k => (w.ext ?? extsOf(k)).includes(ext)),
  ).flatMap(w => {
    const one: Pick<ChoiceOfKind, 'at' | 'says' | 'tag'> = {
      tag: w.own ? 'own' : w.kinds.length ? 'source' : '',
      at: w.at,
      says: w.says || w.makes,
    };
    return w.by
      ? who.map(s => ({id: `${w.id}|${s.id}`, label: w.label + s.name, ...one}))
      : [{id: w.id, label: w.label, ...one}];
  });
}
/**
 * Every place a file can go: { unit: [{ course, by, all: [[value, label], ...]
 * }], side, class }.
 */
function places(courses: readonly FoundCourse[]) {
  const say = (d: string) =>
    new Date(`${d}T12:00`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  const list = (f: (c: FoundCourse) => Array<[string, string]>) =>
    courses
      .map((c): PlaceList => ({
        course: c.name,
        by: c.by,
        all: f(c).map(([v, l]) => [`${c.code}|${v}`, `${c.name}, ${l}`]),
      }))
      .filter(x => x.all.length);
  return {
    unit: list(c => unitsOf(c).map(u => [u.unit, u.label])),
    side: list(c =>
      SIDES.filter(s => c.groups.some(g => g.side === s)).map(s => [
        s,
        s.toUpperCase(),
      ]),
    ),
    class: list(c =>
      classes(c).map(x => [
        `${x.side}/${x.day}`,
        `${x.side.toUpperCase()}, ${say(x.day)}`,
      ]),
    ),
  };
}

// ---- putting it there

/**
 * What sets a file apart from others of its kind, from its own name: "Lark
 * kites 3 (720p)" -> "kites.3".
 */
function own(file: string, c: FoundCourse, unit: string, who: string) {
  const drop = new Set([
    ...plain(c.code).split(' '),
    ...plain(c.name).split(' '),
    ...plain(who).split(' '),
    'extracurricular',
    'the',
    'and',
    'my',
    'final',
    'copy',
    'notes',
    'professor',
  ]);
  let s = path
    .basename(file, path.extname(file))
    .replaceAll(/[[(][^\])]*[\])]/g, ' ')
    .replaceAll(/\b\d{3,4}p\b/gi, ' ')
    .replaceAll(/20\d\d[-._ ]?\d\d[-._ ]?\d\d/g, ' ');
  if (unit) {
    s = s.replace(
      sideOf(unit) === 'lec'
        ? /\b(ch|chp|chap|chapter)[ ._-]?\d+\b/gi
        : /\b(ex|exercise)[ ._-]?\d+\b/gi,
      ' ',
    );
  }
  return plain(s)
    .split(' ')
    .filter(w => w && !drop.has(w))
    .slice(0, 6)
    .join('.');
}
const sha = async (f: string) =>
  new Promise<string>((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(f)
      .on('data', b => {
        h.update(b);
      })
      .on('end', () => {
        resolve(h.digest('hex'));
      })
      .on('error', reject);
  });
const same = async (a: string, b: string) =>
  fs.statSync(a).size === fs.statSync(b).size &&
  (await sha(a)) === (await sha(b));

/**
 * Where a file goes: { to, beside }, or { wrong }, or { there } when the same
 * file is there already. to: a path nothing has yet. beside: one of the same
 * kind that's there, which this may be a newer version of.
 */
async function target(
  root: string,
  file: string,
  what: string,
  where: string,
  courses: readonly FoundCourse[],
  stem?: string | null,
): Promise<Target> {
  const [id, who = ''] = what.split('|');
  const w = WHAT.find(x => x.id === id);
  const [code, at = ''] = where.split('|');
  const c = courses.find(x => x.code === code);
  const ext = extOf(file);
  if (!w?.kinds.length) return {wrong: 'Pick what it is.'};
  if (!c) return {wrong: 'Pick where it goes.'};
  const known =
    w.at === 'unit'
      ? unitsOf(c).some(u => u.unit === at)
      : w.at === 'side'
        ? /^(lec|lab)$/.test(at)
        : classes(c).some(x => `${x.side}/${x.day}` === at);
  if (!known) return {wrong: 'Pick where it goes.'};
  const k = kindOf(w, at, ext);
  if (!k) return {wrong: `A .${ext} file can't be that.`};
  if (w.by && !speakersOf(c).some(s => s.id === who)) {
    return {
      wrong: `${c.name} has nothing from ${who.replaceAll('.', ' ')} yet. Leave it for Claude, who can add them.`,
    };
  }
  const repo = path.join(root, c.folder);

  let dir = '';
  let start = '';
  let tail = k.file;
  let first = '';
  const folder = k.folder ?? '';
  if (w.at === 'side') {
    dir = path.join(repo, k.level, folder, at);
    start = `${c.code}.${at === 'lab' ? 'lab' : 'lecture'}.syllabus`;
    tail = '';
    first = own(file, c, '', '')
      .split('.')
      .filter(x => !/^(syllabus|lab|lecture|lec)$/.test(x))
      .join('.');
  }
  // the day has pages of its own to write on, by the plain name
  else if (w.at === 'class') {
    const day = at.slice(4).replaceAll('-', '.');
    dir = path.join(repo, k.level, folder, at.slice(0, 3), day);
    start = `${c.code}.${at.slice(0, 3)}.${day}`;
    first = ['added', own(file, c, '', '')].filter(Boolean).join('.');
  } else {
    const from = w.by ? X + who : (k.from ?? '');
    dir = path.join(
      repo,
      ...(k.untracked ? ['_untracked'] : []),
      k.level,
      folder,
      at,
      from,
    );
    start = `${c.code}.${at.slice(4)}.${from}`;
    first = w.id === 'vid' ? own(file, c, at, who) : '';
  }
  // the words that tell two of a kind apart go before the kind's own word for a
  // vid or notes, and after it for the rest
  const name = (n: number) => {
    const more = [first, n > 1 ? String(n) : ''].filter(Boolean).join('.');
    const mid = more && `.${more}`;
    return `${start}${k.topic ? `${tail}${mid}` : `${mid}${tail}`}.${ext}`;
  };
  if (stem && w.id === 'vid') {
    const to = path.join(dir, `${stem}.${ext}`);
    return !fs.existsSync(to)
      ? {to}
      : (await same(file, to))
        ? {there: to}
        : {wrong: "There's another saved copy of this vid already."};
  }
  let beside = '';
  // the same one, under any name
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const x = path.join(dir, f);
    if (extOf(f) === ext && (await same(file, x))) return {there: x};
    if (w.at === 'unit' && k.topic && named(k, start, f)) beside ||= x;
  }
  for (let n = 1; ; n++) {
    const to = path.join(dir, name(n));
    if (!fs.existsSync(to)) return {to, beside};
  }
}

/** A copy, or nothing: what couldn't be finished doesn't stay behind. */
async function copy(from: string, to: string) {
  fs.mkdirSync(path.dirname(to), {recursive: true});
  try {
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
  } catch (e) {
    if (codeOf(e) !== 'EEXIST') fs.rmSync(to, {force: true});
    throw e;
  }
}
const stamp = () =>
  new Date()
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\..*/, '')
    .replace('T', '.');
const slashes = (root: string, f: string) =>
  path.relative(root, f).split(path.sep).join('/');

/** A path nothing has yet, from a name that says when and which device. */
function free(device: string, pathOf: (name: string) => string) {
  const at = `${stamp()}.${device}`;
  for (let n = 1; ; n++) {
    const to = pathOf(n > 1 ? `${at}.${n}` : at);
    if (!fs.existsSync(to)) return to;
  }
}

/**
 * Put files in their places: [{ id, file, what, where, stem }]. Gives for each
 * { id, ok, at } or { id, wrong }. `list`: the folder with the lists of what
 * gets made (added/).
 */
async function put(
  root: string,
  list: string,
  rows: readonly ToAdd[],
  courses: readonly FoundCourse[],
  device: string,
) {
  const out: Added[] = [];
  const made: ToMake[] = [];
  const waits = path.join(list, 'files');
  for (const r of rows) {
    try {
      const w = WHAT.find(x => x.id === r.what.split('|')[0]);
      const name = path.basename(r.file);
      const shared = !path.relative(waits, r.file).startsWith('..');
      if (w?.id === 'claude') {
        let to = r.file;
        if (!shared) {
          to = free(device, at => path.join(waits, at, name));
          await copy(r.file, to);
        }
        made.push({
          file: slashes(list, to),
          was: name,
          what: '',
          make: w.makes,
        });
        out.push({id: r.id, ok: true, at: ''});
        continue;
      }
      const t = await target(root, r.file, r.what, r.where, courses, r.stem);
      if ('wrong' in t) {
        out.push({id: r.id, ...t});
        continue;
      }
      if ('to' in t) {
        await copy(r.file, t.to);
        const [course = '', ...rest] = slashes(root, t.to).split('/');
        if (w?.makes) {
          made.push({
            course,
            file: rest.join('/'),
            was: name,
            what: w.label.replace(/: $/, ''),
            make: w.makes,
            ...(t.beside && {
              beside: slashes(path.join(root, course), t.beside),
            }),
          });
        }
      }
      // it was only kept there until now
      if (shared) {
        fs.rmSync(r.file, {force: true});
        try {
          fs.rmdirSync(path.dirname(r.file));
        } catch {
          /* there's more in it */
        }
      }
      out.push({
        id: r.id,
        ok: true,
        at: slashes(root, 'to' in t ? t.to : t.there),
        there: !('to' in t),
      });
    } catch (e) {
      out.push({id: r.id, wrong: `It couldn't be copied: ${wordsOf(e)}.`});
    }
  }
  if (made.length) {
    fs.mkdirSync(list, {recursive: true});
    fs.writeFileSync(
      free(device, at => path.join(list, `${at}.json`)),
      `${JSON.stringify({format: 1, when: new Date().toISOString(), files: made}, null, 1)}\n`,
      {flag: 'wx'},
    );
  }
  return out;
}

/** What another device put in added/files/ and nobody has looked at yet. */
function waiting(list: string) {
  const waits = path.join(list, 'files');
  const files = (d: string) => {
    try {
      return fs.readdirSync(d, {withFileTypes: true});
    } catch {
      return [];
    }
  };
  const known = new Set<string>();
  for (const f of files(list)) {
    if (f.name.endsWith('.json')) {
      try {
        for (const x of readOwn<{files: ToMake[]}>(
          fs.readFileSync(path.join(list, f.name), 'utf8'),
        ).files) {
          known.add(x.file);
        }
      } catch {
        /* it isn't all here yet */
      }
    }
  }
  return files(waits)
    .filter(d => d.isDirectory())
    .flatMap(d =>
      files(path.join(waits, d.name))
        .filter(f => f.isFile())
        .map(f => path.join(waits, d.name, f.name)),
    )
    .filter(f => !known.has(slashes(list, f)));
}

/**
 * Every file in these files and folders, but none of the ones a computer makes
 * for itself.
 */
function all(paths: readonly string[], most = 500) {
  const out: string[] = [];
  const add = (p: string) => {
    if (out.length >= most) return;
    const name = path.basename(p);
    if (/^[.~]|^(desktop\.ini|thumbs\.db)$/i.test(name)) return;
    try {
      if (fs.statSync(p).isDirectory()) {
        for (const f of fs.readdirSync(p).toSorted()) {
          add(path.join(p, f));
        }
      } else {
        out.push(p);
      }
    } catch {
      /* it went away */
    }
  };
  for (const p of paths) add(p);
  return out;
}

/** The types of file that this kind can be, in a chapter or an exercise. */
const extsFor = (id: string, unit: string) => {
  const w = sure(
    WHAT.find(x => x.id === id),
    id,
  );
  return [
    ...new Set(
      KINDS.filter(
        k =>
          w.kinds.includes(k.id) &&
          k.units.includes(sideOf(unit) === 'lec' ? 'chapter' : 'exercise'),
      ).flatMap(k => k.ext),
    ),
  ];
};
export {
  WHAT,
  words,
  guess,
  choices,
  places,
  target,
  put,
  waiting,
  all,
  dayIn,
  extsFor,
};

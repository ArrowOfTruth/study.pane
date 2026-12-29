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

const read = p => {
  try {
    return fs.readFileSync(p, 'utf8').replaceAll('\r\n', '\n');
  } catch {
    return '';
  }
};
const list = (p, want) => {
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
const dirs = p => list(p, d => d.isDirectory());
const files = p => list(p, d => d.isFile());
// the endings of all the kinds there are
const ENDINGS = new Set(
  JSON.parse(read(where.KINDS)).kinds.flatMap(k => k.ext),
);
/** Whether the pane opens a file, by its ending: only one that kinds.json has. */
const opens = file => ENDINGS.has(path.extname(file).slice(1).toLowerCase());
const plain = s =>
  s
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/[*`]/g, '')
    .replaceAll(/\s+/g, ' ')
    .trim();
const cells = line =>
  line
    .trim()
    .replaceAll(/^\||\|$/g, '')
    .split('|')
    .map(x => plain(x));
const literal = s => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const two = n => String(n).padStart(2, '0');
// a folder that starts with this holds what you found yourself, or files made
// from it
const X = 'extracurricular.';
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
};

// ---- the readmes and the schedule

let away = new Set();
const there = f => fs.existsSync(f) || away.has(f);
/**
 * Each unit's sections of a book's readme ("## ch.18: Long tails"): the unit's
 * scope, the PDF it names, by its place
 *  in the book's folder, and its rows (section, title, printed and PDF pages).
 */
function readings(text) {
  const out = [];
  for (const part of text.split(/^## /m).slice(1)) {
    const of = /^((?:ch|ex)\.\d\d): /.exec(part);
    if (!of) continue;
    const rows = [];
    for (const line of part.split('\n')) {
      if (!line.startsWith('|')) continue;
      const c = cells(line);
      const n = /^(\d+)(?:[-–](\d+))?$/.exec(c[3] || '');
      if (c.length !== 4 || !n) continue; // the heading and the line under it
      rows.push({
        section: c[0],
        title: c[1],
        printed: c[2],
        first: Number(n[1]),
        last: Number(n[2] || n[1]),
      });
    }
    const pdf = /`([^`\n]+\.pdf)`/i.exec(part);
    out.push({scope: of[1], pdf: pdf ? pdf[1] : null, rows});
  }
  return out;
}

/**
 * The vids a speaker's readme lists: title, link, minutes, and the names of its
 * link and saved copy.
 */
function vids(text) {
  const out = [];
  let v = null;
  for (const line of text.split('\n')) {
    const m =
      /^- \[[ xX]\] \[([^\]]+)\]\((https?:[^)\s]+)\)\s*(?:\(([^)]*)\))?/.exec(
        line,
      );
    if (m) {
      const yt = /(?:[?&]v=|youtu\.be\/)([\w-]{11})/.exec(m[2]);
      const t = /(?:(\d+)\s*h\w*\s*)?(?:(\d+)\s*min)?/.exec(m[3] || '');
      v = {
        title: plain(m[1]),
        url: m[2],
        minutes: Number(t[1] || 0) * 60 + Number(t[2] || 0) || null,
        key: yt ? yt[1] : m[2],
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
    const name = path.posix.basename((/`([^`]+)`/.exec(line) || [])[1] || '');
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
function dates(text) {
  const part = (text.split(/^## Dates$/m)[1] || '').split(/^## /m)[0];
  const iso = (y, m, d) => `${y}-${m}-${d}`;
  const out = {
    by: (/^(.+?)\. Lecture: /m.exec(part) || [])[1] || '',
    tentative: /\*\*Tentative\*\*/.test(part),
    days: [],
  };
  for (const [side, word] of [
    ['lec', 'Lecture'],
    ['lab', 'Lab'],
  ]) {
    const m = new RegExp(
      `\\b${word}: [^\\d\\n]*, (\\d+:\\d+[^,\\n]*M), ([^(\\n]+?) \\(`,
    ).exec(part);
    if (m) out[side] = {time: m[1], room: m[2]};
  }
  for (const line of part.split('\n')) {
    const [when, lec, lab] = line
      .trim()
      .replaceAll(/^\||\|$/g, '')
      .split('|');
    const d =
      /^\s*\w{3}(?:-\w{3})? (\d{4})\.(\d\d)\.(\d\d)(?:-(\d\d))?\s*$/.exec(
        when || '',
      );
    if (!d || lab === undefined) continue;
    if (d[4]) {
      out.days.push({
        day: iso(d[1], d[2], d[3]),
        to: iso(d[1], d[2], d[4]),
        off: plain(lec),
      });
      continue;
    }
    const day = {day: iso(d[1], d[2], d[3])};
    const its = {lec: covered(lec, 'lec'), lab: covered(lab, 'lab')};
    for (const side of ['lec', 'lab']) {
      if (its[side]) day[side] = its[side];
    }
    out.days.push(day);
  }
  return out.days.length ? out : null;
}

/**
 * What a class covers: { units: its chapters or exercises, title, quiz: "Quiz
 * 1, long tails" }, or { test: "Exam 1", id: "lec/exam.01", title }. Null if
 * there's no class.
 */
function covered(cell, side) {
  const test = /^\*\*((Exam|Practical) (\d+)[^*]*)\*\*$/.exec(cell.trim());
  if (test) {
    return {
      test: `${test[2]} ${test[3]}`,
      id: `${side}/${test[2].toLowerCase()}.${two(test[3])}`,
      title: test[1],
      units: [],
    };
  }
  const words = plain(cell.replaceAll(/`[^`]*`(?:, |: )?/g, ''));
  const quiz = /(?:^|\. )(Quiz \d+.*)$/.exec(words);
  if (/^No class$/i.test(words)) return null;
  return {
    units: [...cell.matchAll(/`(l(?:ec|ab)\/(?:ch|ex)\.\d\d)`/g)].map(
      m => m[1],
    ),
    title: quiz ? words.slice(0, quiz.index) : words,
    ...(quiz && {quiz: quiz[1]}),
  };
}

/**
 * The exams and practicals of a schedule.md, in order, each with its units: {
 * unit, title, not: why it isn't tested }.
 */
function schedule(text) {
  const out = [];
  for (const part of text.split(/^## /m).slice(1)) {
    const h = /^(Exam|Practical) (\d+)\b/.exec(part);
    if (!h) continue;
    const side = h[1] === 'Exam' ? 'lec' : 'lab';
    const units = [];
    for (const line of part.split('\n')) {
      const m = /^\|\s*\[?`((?:lec\/ch|lab\/ex)\.\d\d)\/`/.exec(line);
      if (!m) continue;
      const [, title, tested = ''] = cells(line);
      units.push({
        unit: m[1],
        title,
        not: /^yes/i.test(tested)
          ? ''
          : tested.replace(/^no\b[:,]?\s*/i, '') || 'no reason given',
      });
    }
    out.push({
      id: `${side}/${h[1].toLowerCase()}.${two(h[2])}`,
      label: `${h[1]} ${Number(h[2])}`,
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
function named(k, start, name) {
  const m = new RegExp(
    `^${literal(start)}${k.part ? dotted : '()'}${literal(k.file)}${k.topic ? dotted : '()'}\\.(${k.ext.map(x => literal(x)).join('|')})$`,
    'i',
  ).exec(name);
  return m && {part: m[1] || '', topic: m[2] || '', ext: m[3]};
}

/**
 * Who a product is from, which only its name says: a book,
 * extracurricular.<speaker>, professor, publisher, or course.
 */
function whose(c, start, name) {
  const rest = name.slice(start.length + 1);
  return (
    c.known.find(
      w => name.startsWith(`${start}.`) && rest.startsWith(`${w}.`),
    ) || 'course'
  );
}

/**
 * The files of a kind for a unit, or for a whole exam: [{ file, from, part,
 * topic, ext }]. `at` is its name (lec/ch.18).
 */
function found(c, k, at) {
  const top = path.join(c.repo, k.level, k.folder || '');
  const scope = path.posix.basename(at);
  const start = `${c.code}.${scope}`;
  const out = [];
  const right = f =>
    !k.from
      ? true
      : k.from === 'book'
        ? !!f && c.books.includes(f)
        : k.from === 'extracurricular'
          ? f.startsWith(X)
          : f === k.from;
  const add = (dir, name, from, titled) => {
    const s = start + (from && from !== 'course' ? `.${from}` : '');
    const m = titled
      ? name.startsWith(`${scope}.`) &&
        /\.pdf$/i.test(name) && {part: '', topic: '', ext: 'pdf'}
      : named(k, s, name);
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
  if (k.in) {
    // a book's own files: source/reading/<book>/<in>/
    for (const from of dirs(top).filter(x => right(x))) {
      for (const name of files(path.join(top, from, k.in))) {
        add(path.join(top, from, k.in), name, from, k.titled);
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

const spoken = s => s.replaceAll('.', ' ').trim();

/**
 * Buttons for a kind's files. When there are several, each says what sets it
 * apart: its own words, or who it's from.
 */
function buttons(c, k, all) {
  const label = f => {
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

function unit(c, side, row) {
  const S = SIDES[side];
  const scope = path.posix.basename(row.unit);
  const u = {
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
  const books = [main, ...c.others].filter(Boolean);
  const made = k => found(c, k, row.unit);
  const missing = (k, what) => {
    if (k.need === 'always') {
      (k.level === 'source' ? u.waiting : u.notMade).push(what);
    }
  };

  // the books: the course's own first, then the optional ones, which are never
  // counted
  const once = kinds.filter(k => k.tick === 'once').map(k => [k, made(k)]);
  for (const book of books) {
    const own = {book, bookName: c.who(book), optional: book !== main};
    for (const [n, {pdf, rows}] of (c.readings.get(book) || [])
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
  const without = new Map();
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
          words.folder,
          from,
          `${v.stem}${words.file}.${words.ext[0]}`,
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
                k.folder,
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
            label: what[0].toUpperCase() + what.slice(1),
            title: `${what[0].toUpperCase()}${what.slice(1)}: ${v.title}`,
            by,
            file: file || null,
          });
        }
        if (!file && k.need === 'vid') {
          without.set(k, (without.get(k) || 0) + 1);
        }
      }
    }
  }

  // everything else is a button
  for (const level of ['product', 'source']) {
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
      u.items.filter(i => i.type === 'reading' && !i.optional),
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
function wholeTest(c, g) {
  const start = `${c.code}.${path.posix.basename(g.id)}`;
  const out = [];
  const seen = new Set();
  for (const k of c.kinds.filter(
    x =>
      x.units.includes(SIDES[g.side].unit) &&
      ['source', 'product'].includes(x.level),
  )) {
    const all = found(c, k, g.id);
    for (const f of all) seen.add(f.file);
    out.push(...buttons(c, k, all));
  }
  const other = (dir, from) => {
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
        label: words[0].toUpperCase() + words.slice(1),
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
function general(c) {
  const out = [];
  for (const k of c.kinds.filter(
    x => x.units.includes('general') && ['source', 'product'].includes(x.level),
  )) {
    // product/maps/, or source/syllabus/lec/ and lab/
    const top = path.join(c.repo, k.level, k.folder);
    for (const side of k.level === 'product' ? [''] : ['lec', 'lab']) {
      const dir = path.join(top, side);
      const all = files(dir)
        .map(name => ({name, m: named(k, c.code, name)}))
        .filter(x => x.m)
        .map(x => ({file: path.join(dir, x.name), from: '', ...x.m}));
      const its = buttons(c, k, all);
      // the lecture's syllabus, or the lab's
      if (side) {
        for (const l of its) {
          Object.assign(l, {side, short: its.length === 1 ? k.label : l.label});
        }
      }
      out.push(...its);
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
function scan(root, elsewhere = new Set()) {
  away = elsewhere;
  const courses = [];
  const problems = [];
  const {kinds} = JSON.parse(read(where.KINDS));
  for (const folder of dirs(root)) {
    const repo = path.join(root, folder);
    let about;
    try {
      about = JSON.parse(read(where.its(repo, 'course.json')));
    } catch {
      continue;
    }
    const others = Object.keys(about.other_books || {}).filter(
      b => !b.startsWith('_'),
    );
    const books = {...about.other_books};
    const speakers = about.extracurricular_sources || {};
    for (const {book} of Object.values(SIDES)) {
      if (about[book]) books[about[book].id] = about[book];
    }
    const order = Object.keys(speakers).map(s => X + s);
    const c = {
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
      main: side => (about[SIDES[side].book] || {}).id || null,
      who: from =>
        from.startsWith(X)
          ? (speakers[from.slice(X.length)] || {}).name ||
            spoken(from.slice(X.length))
          : (books[from] || {}).short || spoken(from),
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
    const listed = new Set();
    const groups = [];
    for (const g of schedule(text)) {
      const units = [];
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
    ]) {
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
      color: about.color,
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
const beside = (wksht, what) =>
  path.join(
    path.dirname(wksht),
    '..',
    '..',
    '..',
    `wksht.${what}`,
    ...path.dirname(wksht).split(path.sep).slice(-2),
    path.basename(wksht).replace(/\.pdf$/i, `.${what}.pdf`),
  );
const answersPdf = wksht => beside(wksht, 'answers');
const slidesPdf = wksht => beside(wksht, 'slides'); // a vid's only

/**
 * Which answer page, and which slide's page, goes with which seconds of the
 * vid, from the file beside its draft (answer_times.py
 *  makes them). None if there are none, and "old" if either PDF was built again
 *  since: its pages may have moved.
 */
function answers(root, wksht) {
  // <course>/product/<kind>/lec/ch.18/<name>.pdf, whose records are beside its
  // draft: <course>/agent/lec/ch.18/wkshts/<from>/<name>.pdf.<what>
  const record = (pdf, what) => {
    const [course, , , side, unitOf, name] = path
      .relative(root, pdf)
      .split(path.sep);
    const at = path.join(root, course, 'agent', side, unitOf, 'wkshts');
    return dirs(at)
      .map(from => read(path.join(at, from, `${name}.${what}`)))
      .join('');
  };
  let t;
  try {
    t = JSON.parse(record(wksht, 'times.json'));
  } catch {
    return {pages: [], slides: []};
  }
  const built = pdf => record(pdf, 'sha256').split(/\s/)[0];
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

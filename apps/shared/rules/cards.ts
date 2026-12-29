// The flashcards' rules, for the page (study.ts) and the tests: when a card
// comes back, which ones are ready, and what you'd recall on an exam's day.
// Only your answers are kept, never the schedule: it's worked out from them,
// the same on every device. The memory model is FSRS-6, with its standard
// settings.
//   An answer is one line:
//     ["ch.18:CP-01", 3, <when, in ms>, <seconds it took>]
//     1 Again, 2 Hard, 3 Good, 4 Easy
//   One taken back:
//     ["ch.18:CP-01", 0, <when>, <when that answer was>]
//   Off the list to fix:
//     ["ch.18:CP-01", "back", <when>]
//   A course's cards rested, or not any more:
//     ["", "rest" or "go", <when>]
import * as dates from './dates.ts';
import {YOURS} from './yours.ts';

// MINUTES: when a card you just missed or saw for the first time comes back
// after Again, Hard, or Good, and EASY: the days after Easy. LAST: the days
// before an exam that go to the weakest cards
const FORMAT = 1;
const MINUTES = [0, 1, 5, 10];
const EASY = 2;
const MISSES = 4;
const LAST = 5;
// the chance of recalling a card when it comes back: before its exam, and after
// it. SURE: strong enough for the exam's day
const USUAL = 0.9;
const AFTER = 0.8;
const SURE = 0.95;
const NAMES = ['', 'Again', 'Hard', 'Good', 'Easy'];
const day = t => dates.iso(new Date(t));
const apart = (a, b) => Math.max(0, dates.between(day(a), day(b)));

// ---- memory: how hard a card is for you (D, 1 to 10), and how many days until
// your chance of recalling it is down to 90% (S)

const w = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666,
  0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
  0.1542,
];
const FADE = -w[20];
const F = 0.9 ** (1 / FADE) - 1;
const within = d => Math.min(10, Math.max(1, d));
/** The chance you recall it after this many days. */
const recall = (S, days) => (1 + (F * days) / S) ** FADE;
/** How many days until the chance is down to `chance`. */
const lasts = (S, chance) => (S / F) * (chance ** (1 / FADE) - 1);
const firstD = g => w[4] - Math.exp(w[5] * (g - 1)) + 1;
const nextD = (D, g) =>
  within(w[7] * firstD(4) + (1 - w[7]) * (D - (w[6] * (g - 3) * (10 - D)) / 9));
function nextS(D, S, days, g) {
  // again on the same day
  if (!days) {
    const by = Math.exp(w[17] * (g - 3 + w[18])) * S ** -w[19];
    return S * (g >= 3 ? Math.max(1, by) : by);
  }
  const r = recall(S, days);
  if (g === 1) {
    return Math.min(
      S / Math.exp(w[17] * w[18]),
      w[11] * D ** -w[12] * ((S + 1) ** w[13] - 1) * Math.exp(w[14] * (1 - r)),
    );
  }
  return (
    S *
    (1 +
      Math.exp(w[8]) *
        (11 - D) *
        S ** -w[9] *
        (Math.exp(w[10] * (1 - r)) - 1) *
        (g === 2 ? w[15] : g === 4 ? w[16] : 1))
  );
}

/**
 * A card after an answer. `was` is null the first time. Nothing is changed in
 * it. A new or just missed one stays with you for some minutes first (`step`:
 * how many),
 *  until Good after its 10 minutes, or Easy, which is never more than EASY days
 *  (`most`). One you know comes back in days.
 */
function answer(was, g, when) {
  const early = !was || was.step > 0;
  const step = early
    ? g === 3 && was && was.step === 10
      ? 0
      : MINUTES[g] || 0
    : g === 1
      ? 1
      : 0;
  const now = {
    last: when,
    step,
    soon: step > 0,
    most: early && g === 4 ? EASY : 0,
  };
  if (!was) {
    return {
      S: w[g - 1],
      D: within(firstD(g)),
      first: when,
      misses: g === 1 ? 1 : 0,
      times: 1,
      ...now,
    };
  }
  const S = Math.min(
    36_500,
    Math.max(0.001, nextS(was.D, was.S, apart(was.last, when), g)),
  );
  return {
    ...was,
    S,
    D: nextD(was.D, g),
    misses: was.misses + (g === 1 && !early ? 1 : 0),
    times: was.times + 1,
    ...now,
  };
}
/** When it comes back, in ms: in minutes, or at the start of a day. */
function back(s, chance = USUAL) {
  if (s.step) return s.last + s.step * 60e3;
  return dates
    .at(
      dates.plus(
        day(s.last),
        Math.min(s.most || 3650, Math.max(1, Math.round(lasts(s.S, chance)))),
      ),
    )
    .setHours(0, 0, 0, 0);
}
/**
 * "<10 min", "8 days", "3 months": when it would come back, for each button.
 */
function wait(s, g, now, chance) {
  const to = answer(s, g, now);
  if (to.step) return `<${to.step} min`;
  if (to.most) return `<${to.most + 1} days`;
  const n = dates.between(day(now), day(back(to, chance)));
  return n < 2
    ? '1 day'
    : n < 61
      ? `${n} days`
      : n < 730
        ? `${Math.round(n / 30.4)} months`
        : `${Math.round(n / 365)} years`;
}

// ---- your answers

/**
 * The lines of a device's file, from its text. Throws if it isn't one, or is
 * newer than this. A line that makes no sense is left out.
 */
function parse(text) {
  const d = JSON.parse(text);
  if (!d || !Array.isArray(d.answers)) throw new Error('not a file of answers');
  if (d.version > FORMAT) throw new Error('made by a newer version');
  return {...d, answers: d.answers.filter(x => fits(x))};
}
const fits = l =>
  Array.isArray(l) &&
  typeof l[0] === 'string' &&
  Number.isFinite(l[2]) &&
  l[2] > 0 &&
  ([1, 2, 3, 4].includes(l[1]) ||
    (l[1] === 0 && Number.isFinite(l[3])) ||
    l[1] === 'back' ||
    (!l[0] && ['rest', 'go'].includes(l[1]))) &&
  (l[0] !== '' || typeof l[1] === 'string');
const blank = course => ({version: FORMAT, course, answers: []});
// a line for each, so a file is only ever added to
const text = d =>
  `{"version":${FORMAT},"course":${JSON.stringify(d.course)},"answers":[\n${d.answers.map(l => JSON.stringify(l)).join(',\n')}\n]}\n`;
const joinLines = (d, lines) => {
  const had = new Set(d.answers.map(l => l.join('|')));
  for (const l of lines) {
    if (!had.has(l.join('|'))) {
      had.add(l.join('|'));
      d.answers.push(l);
    }
  }
};
// A change is one line.
YOURS.cards = {
  what: 'answers',
  ext: '.cards',
  safe: 'answers.jsonl',
  blank,
  parse,
  text,
  fits,
  add: (waits, line) => [...(waits || []), line],
  join: joinLines,
  both: (d, other) => joinLines(d, other.answers),
  mark: d => d.answers.length,
};
/** Every line of a course, from [{ device, text }]: { lines, problems }. */
function gather(files) {
  const lines = [];
  const problems = [];
  for (const {device, text: said} of files) {
    try {
      lines.push(...parse(said).answers);
    } catch (e) {
      problems.push(`${device} (${e.message})`);
    }
  }
  return {lines, problems};
}

/**
 * Every card as it is after the answers of every device: { at: Map of card ->
 * state, rests, took: seconds for one }. The order they come in doesn't matter.
 */
function replay(lines) {
  const seen = new Set();
  const undone = new Set();
  const found = [];
  for (const l of lines) {
    const k = l.slice(0, 3).join('|');
    if (!seen.has(k)) {
      seen.add(k);
      found.push(l);
    }
    if (l[1] === 0) undone.add(`${l[0]}|${l[3]}`);
  }
  found.sort(
    (a, b) =>
      a[2] - b[2] ||
      (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) ||
      (`${a[1]}` < `${b[1]}` ? -1 : 1),
  );
  const at = new Map();
  const took = [];
  let rests = false;
  for (const [k, g, when, s] of found) {
    if (!k) {
      rests = g === 'rest';
    } else if (g === 'back') {
      if (at.has(k)) at.set(k, {...at.get(k), misses: 0});
    } else if (g && !undone.has(`${k}|${when}`)) {
      at.set(k, answer(at.get(k) || null, g, when));
      if (s > 0) took.push(Math.min(60, s));
    }
  }
  const last = took.slice(-200).toSorted((a, b) => a - b);
  return {at, rests, took: last.length >= 20 ? last[last.length >> 1] : 12};
}

// ---- which cards

const nameOf = (path, id) => `${path.split('/').pop()}:${id}`;

/**
 * The sections a topic is about, from what its row says: "18-1, 18-2", "pp.
 * 125-133", or "Activities 1-3, 8; Pig dissection 4". None found: all of them.
 */
function sections(where, items) {
  const out = new Set();
  const pages = /^pp?\. (\d+)(?:-(\d+))?$/.exec(where);
  const from = i => Number(/\d+/.exec(i.printed || '')) || 0;
  if (pages) {
    const [a, b] = [Number(pages[1]), Number(pages[2] || pages[1])];
    const its = items.filter(
      i => (from(i) >= a && from(i) < b) || from(i) === a,
    );
    // it starts inside this one
    const before = items.findLast(i => from(i) <= a);
    if (
      before &&
      !its.some(i => from(i) === a) &&
      from(before) + before.last - before.first > a
    ) {
      its.push(before);
    }
    for (const i of its) out.add(i);
  } else {
    let word = '';
    for (const part of where.split(/[;,] */)) {
      const m = /^(?:(.*?) )?(\d+)([A-Z]?)(?:-(\d+)([A-Z]?))?$/.exec(part);
      const same = items.find(i => i.section === part);
      if (same) {
        out.add(same);
        continue;
      }
      if (!m) continue;
      if (m[1]) word = m[1].replace(/^Activities$/, 'Activity');
      for (
        let n = Number(m[2]);
        n <= Number(m[4] || m[2]) && n < Number(m[2]) + 40;
        n++
      ) {
        for (const i of items) {
          if (new RegExp(`^${word} ${n}[A-Z]?$`).test(i.section)) out.add(i);
        }
      }
    }
  }
  return out.size ? items.filter(i => out.has(i)) : items;
}

/**
 * Every card there is, with its chapter, its exam, what you know of it, and
 * whether its section is completed: until then a new one waits.
 *  list: cards.json. answers: { "<course>": replay(...) }.
 */
function all(list, courses, answers, now) {
  const today = day(now);
  const out = [];
  for (const c of courses) {
    const its = list.courses[c.code];
    const had = answers[c.code] || {at: new Map(), rests: false};
    const tests = new Map(dates.tests([c]).map(t => [t.id, t.day]));
    for (const g of its ? c.groups : []) {
      for (const u of g.units) {
        const x = its[u.path];
        if (!x) continue;
        const main = u.items.filter(i => i.type === 'reading' && !i.optional);
        const about = x.topics.map(([, where]) => sections(where, main));
        const read = about.map(a => a.length > 0 && a.every(i => i.done));
        const exam = u.notTested ? null : tests.get(g.id) || null;
        const n = exam ? dates.between(today, exam) : null;
        const chance = n !== null && n < 0 ? AFTER : USUAL;
        for (const card of x.cards) {
          const key = nameOf(u.path, card.id);
          const s = had.at.get(key) || null;
          out.push({
            key,
            id: `${c.code}|${key}`,
            c,
            g,
            u,
            card,
            s,
            topic: x.topics[card.t][0],
            about: about[card.t],
            read: read[card.t],
            exam,
            n,
            chance,
            rests: had.rests,
            aside: !!s && s.misses >= MISSES,
          });
        }
      }
    }
  }
  return out;
}

// on its exam's day, or else today
const strength = (o, now) =>
  o.s ? recall(o.s.S, apart(o.s.last, now) + (o.n > 0 ? o.n : 0)) : 0;
const chanceNow = (o, now) => recall(o.s.S, apart(o.s.last, now));

/**
 * What's ready: { due: to go over again, the weakest first, fresh: new ones,
 * soon: back in minutes }. New ones are spread so that all of an
 *  exam's have started LAST days before it, and in those days the weakest come
 *  up, shared out over the days that are left.
 */
function ready(its, now) {
  const today = day(now);
  const use = its.filter(o => !o.rests && !o.aside);
  const due = [];
  const soon = [];
  const fresh = [];
  const groups = new Map();
  for (const o of use) {
    const k = `${o.c.code}|${o.u.notTested ? o.u.path : o.g.id}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
    if (o.s) {
      if (o.s.soon) {
        soon.push(o);
      } else if (back(o.s, o.chance) <= now) {
        due.push(o);
      }
    }
  }
  for (const group of groups.values()) {
    const {n, exam} = group[0];
    const began = group.filter(o => o.s && day(o.s.first) === today);
    const left = group.filter(o => !o.s);
    const over = n > LAST ? n - LAST : Math.max(1, n || 1);
    const pace = !exam
      ? 20
      : n < 0
        ? 0
        : Math.max(5, Math.ceil((left.length + began.length) / over));
    const mark = o => `${o.u.path}|${o.card.like}`;
    const seen = new Set(began.filter(o => o.card.like).map(x => mark(x)));
    let more = pace - began.length;
    for (const o of left) {
      if (more <= 0) break;
      // look-alikes start on different days
      if (!o.read || (o.card.like && seen.has(mark(o)))) continue;
      if (o.card.like) seen.add(mark(o));
      fresh.push(o);
      more--;
    }
    if (n > 0 && n <= LAST) {
      const on = new Set(due);
      const weak = group
        .filter(
          o =>
            o.s &&
            !o.s.soon &&
            !on.has(o) &&
            day(o.s.last) !== today &&
            strength(o, now) < SURE,
        )
        .toSorted((a, b) => strength(a, now) - strength(b, now));
      const did = group.filter(
        o =>
          o.s &&
          !o.s.soon &&
          day(o.s.last) === today &&
          day(o.s.first) !== today,
      ).length;
      due.push(
        ...weak.slice(0, Math.max(0, Math.ceil((weak.length + did) / n) - did)),
      );
    }
  }
  due.sort((a, b) => chanceNow(a, now) - chanceNow(b, now));
  soon.sort((a, b) => back(a.s) - back(b.s));
  return {due, fresh, soon};
}

/**
 * The ones to go on with when you want more than what's ready: new ones, or the
 * weakest of those you've started and haven't seen today.
 */
const extra = (its, how, now) => {
  const use = its.filter(o => !o.aside);
  return how === 'new'
    ? use.filter(o => !o.s && o.read)
    : how === 'unread'
      ? use.filter(o => !o.s)
      : use
          .filter(o => o.s && !o.s.soon && day(o.s.last) !== day(now))
          .toSorted((a, b) => strength(a, now) - strength(b, now));
};

/**
 * The next card, and how many there are with it. how: 'ready', 'new', 'unread',
 * or 'weak'. last: the card before it. nth: how many came before, to mix the
 * new ones in.
 *  not: the ones you went by without an answer, so not those.
 */
function next(its, how, now, last, nth = 0, not = new Set()) {
  const r =
    how === 'ready'
      ? ready(its, now)
      : {
          due: extra(its, how, now),
          fresh: [],
          soon: its
            .filter(
              o => o.s && o.s.soon && !o.aside && day(o.s.last) === day(now),
            )
            .toSorted((a, b) => back(a.s) - back(b.s)),
        };
  const [due, fresh, soon] = [r.due, r.fresh, r.soon].map(l =>
    l.filter(o => !not.has(o.id)),
  );
  const back1 = soon.find(o => back(o.s) <= now && o.id !== last);
  const one =
    fresh.length && (!due.length || nth % 4 === 3) ? fresh[0] : due[0];
  return {
    o: back1 || one || soon.find(o => o.id !== last) || soon[0] || null,
    left: r.due.length + r.fresh.length + r.soon.length,
  };
}

/**
 * How an exam's cards stand: { all, started, recall: the share you'd be
 * expected to recall on its day with no more study }.
 */
function stand(its, now) {
  const use = its.filter(o => !o.u.notTested);
  const on = use.filter(o => o.s);
  return {
    all: use.length,
    started: on.length,
    recall: use.length
      ? on.reduce((n, o) => n + strength(o, now), 0) / use.length
      : 0,
  };
}

/**
 * The printed pages to try for a card, the best first: where its answer is,
 * then where it was asked.
 */
const pages = c => {
  const s = c.s || '';
  const at = s.search(/\banswers?\b/);
  const inAll = x =>
    [...x.matchAll(/\bpp?\. (\d+)(?!\d*-\d*[A-Z])/g)].map(m => Number(m[1]));
  return at < 0 ? inAll(s) : [...inAll(s.slice(at)), ...inAll(s.slice(0, at))];
};

export {
  FORMAT,
  NAMES,
  w,
  recall,
  lasts,
  answer,
  back,
  wait,
  parse,
  fits,
  blank,
  replay,
  nameOf,
  sections,
  all,
  ready,
  extra,
  next,
  stand,
  strength,
  pages,
  gather,
};

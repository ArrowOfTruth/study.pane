// The flashcards' screen: beside a chapter after the calendar, or a screen of
// its own where there's no room for that (map.ts puts it there). First what
// there is to study: everything that's ready, this chapter and its topics, and
// each exam. Then one card at a time, which you answer or go by: Left and
// Right, or a finger's swipe. The rules are in cards.ts.
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {bar, plural} from './chapters.ts';
import {BACK, NEXT, PLAY, el, icon} from './el.ts';
import {menus} from './menus.ts';
import {act, enlarge, fit} from './panel.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {tools} from './tools.ts';
import * as cards from '../rules/cards.ts';
import * as dates from '../rules/dates.ts';
import {cardOf, hintOf, keyName, keyTip, readKeys} from '../rules/keys.ts';
import * as rules from '../rules/rules.ts';

const STOP = 'M19 12H5.500M11 6.500L5.500 12l5.500 5.500';
const ICON =
  'M8 4.500h9.500A1.500 1.500 0 0 1 19 6v11M5 7.500h9.500A1.500 1.500 0 0 1 16 9v9.500a1.500 1.500 0 0 1-1.500 1.500H5a1.500 1.500 0 0 1-1.500-1.500V9A1.500 1.500 0 0 1 5 7.500z';
const UNDO = 'M8.500 5.500L4.500 9.500l4 4M5 9.500h9a5 5 0 0 1 0 10H9';
// run: what you're studying now, with its trail: the cards you've seen, in
// order
let list = null;
let stamp = '';
let lines = {};
let known = {};
let took = 12;
let its = [];
let of = null;
let run = null;
let root = null;
let problems = [];
// the one you're on: { id, o: the card, shown: its answer, pick, g: your
// answer, when, since, ink, shots }. None at the end
const on = () => run && run.trail[run.at];
const now = () => Date.now();
const min = n => dates.about(Math.max(1, (n * took) / 60));
const sideOf = u => (/\/lab\//.test(u.path) ? 'lab' : 'lec');

/** The list and everyone's answers, when they changed. True if they did. */
async function load() {
  const d = await pane.yours('cards', stamp);
  if (!d) return false;
  const read = Object.entries(d.files).map(([c, files]) => [
    c,
    cards.gather(files),
  ]);
  ({stamp, list} = d);
  lines = Object.fromEntries(read.map(([c, x]) => [c, x.lines]));
  problems = [
    ...d.problems,
    ...read.flatMap(([c, x]) =>
      x.problems.map(
        p =>
          `Some of your answers for ${c} can't be read: ${p}. Nothing will be written over them.`,
      ),
    ),
  ];
  known = Object.fromEntries(
    Object.entries(lines).map(([c, l]) => [c, cards.replay(l)]),
  );
  of = null;
  return true;
}
/** Every card, as things are now. */
function gather() {
  const key = `${state.data.asked}|${dates.iso(new Date())}`;
  if (list && of !== key) {
    of = key;
    its = cards.all(list, state.data.courses, known, now());
    took = Math.max(
      ...state.data.courses.map(c => (known[c.code] || {took: 12}).took),
    );
  }
  return list ? its : [];
}
const count = some => {
  const r = cards.ready(some, now());
  return r.due.length + r.fresh.length + r.soon.length;
};
const ready = (c, u) => count(u ? inUnit(c, u) : gather());

// ---- what to study

const inUnit = (c, u) =>
  gather().filter(o => o.c.code === c.code && o.u.path === u.path);
const inGroup = (c, g) =>
  gather().filter(o => o.c.code === c.code && o.g.id === g.id);
const SCOPES = {
  all: () => gather(),
  unit: s => inUnit(s.c, s.u),
  topic: s => inUnit(s.c, s.u).filter(o => o.topic === s.topic),
  group: s => inGroup(s.c, s.g),
};
const scoped = s => SCOPES[s.kind](s);
const HOW = {
  ready: 'Ready',
  new: 'New ones',
  weak: 'Weakest first',
  unread: 'Not read yet',
};

/** Begin. Without `how`: what's ready, or else more of the same. */
function start(scope, how) {
  const some = scoped(scope);
  how ||=
    ['ready', 'new', 'weak', 'unread'].find(h =>
      h === 'ready' ? count(some) : cards.extra(some, h, now()).length,
    ) || 'ready';
  run = {
    scope,
    how,
    done: 0,
    again: 0,
    began: now(),
    last: null,
    trail: [],
    at: 0,
    left: 0,
  };
  onward();
}
/**
 * Study something, from a chapter's page, an exam's day, or a topic: in the
 * window that has the flashcards.
 */
function begin(scope, how) {
  const names = {
    kind: scope.kind,
    topic: scope.topic,
    c: scope.c && (scope.c.code || scope.c),
    u: scope.u && (scope.u.path || scope.u),
    g: scope.g && (scope.g.id || scope.g),
  };
  if (apart.away('cards', 'start', names, how)) return;
  const c = state.data.courses.find(x => x.code === names.c);
  const u = c && c.groups.flatMap(g => g.units).find(x => x.path === names.u);
  const g = c && c.groups.find(x => x.id === names.g);
  act('cards', true);
  if (kind1(names, c, u, g)) {
    start({kind: names.kind, topic: names.topic, c, u, g}, how);
  }
}
const kind1 = (n, c, u, g) =>
  !!SCOPES[n.kind] &&
  !!c &&
  (!n.u || !!u) &&
  (!n.g || !!g) &&
  (n.kind !== 'topic' || inUnit(c, u).some(o => o.topic === n.topic));
function end() {
  if (!run) return false;
  run = null;
  pane.stopped('cards');
  draw1();
  refocus('all');
  return true;
}

/**
 * What you're studying now, by its names, to come back to after an update
 * (main.ts). Nothing at its end.
 */
function where() {
  if (!on()) return null;
  const {scope: s, how, done, again, last, trail, at} = run;
  return {
    scope: {
      kind: s.kind,
      topic: s.topic,
      c: s.c && s.c.code,
      u: s.u && s.u.path,
      g: s.g && s.g.id,
    },
    how,
    done,
    again,
    last,
    at,
    trail: trail.map(({id, g, when, shown, pick}) => ({
      id,
      g,
      when,
      shown,
      pick,
    })),
  };
}
/**
 * Go on with it. If its chapter or the flashcard you were on is gone, there's
 * nothing to go on with, and the list shows.
 */
function resume(w) {
  const {kind, topic, ...of1} = w.scope;
  const c = state.data.courses.find(x => x.code === of1.c);
  const gs = c ? c.groups : [];
  const all = new Map(gather().map(o => [o.id, o]));
  const scope = {
    kind,
    topic,
    c,
    u: gs.flatMap(g => g.units).find(x => x.path === of1.u),
    g: gs.find(x => x.id === of1.g),
  };
  const on1 = w.trail[w.at];
  if (
    !SCOPES[kind] ||
    (of1.u && !scope.u) ||
    (of1.g && !scope.g) ||
    !on1 ||
    !all.has(on1.id)
  ) {
    return;
  }
  const trail = w.trail
    .filter(e => all.has(e.id))
    .map(e => ({...seen(all.get(e.id)), ...e}));
  run = {
    scope,
    how: w.how,
    done: w.done,
    again: w.again,
    last: w.last,
    began: now(),
    trail,
    at: 0,
    left: 0,
  };
  arrive(trail.findIndex(e => e.id === on1.id && e.g === on1.g));
}

const share = x => `${Math.round(100 * x)}%`;
const topicName = t => t.replace(/^\d\d /, '');
/** The ways to go on beyond what's ready. */
const more = (scope, go = start, k = 'h') =>
  ['new', 'weak', 'unread']
    .map(h => [h, cards.extra(scoped(scope), h, now()).length])
    .filter(([h, n], i, all) => n && !(h === 'unread' && all[0][1] === n))
    .map(([h, n]) =>
      el(
        'button.btn',
        {
          'data-k': `${k}${h}`,
          title: {
            new: "New ones from sections you've completed",
            weak: "Those you've started, the weakest first",
            unread: "Every new one, also from sections you haven't completed",
          }[h],
          onclick: () => go(scope, h),
        },
        HOW[h],
        el('span.num', `${n}`),
      ),
    );

const byTopic = mine =>
  [...new Set(mine.map(o => o.topic))].map(t => {
    const own = mine.filter(o => o.topic === t);
    return {t, all: own.length, n: count(own), on: own.filter(o => o.s).length};
  });

function home() {
  const every1 = gather();
  const c = state.data.courses.find(x => x.code === (state.it || {}).c?.code);
  const u = state.it && state.it.u;
  const mine = c && u ? inUnit(c, u) : [];
  const n = ready();
  const today = dates.iso(new Date());
  const head = parts.head(
    'cards',
    'Every course',
    'Flashcards',
    n
      ? el(
          'button.btn.dot',
          {'data-k': 'all', onclick: () => start({kind: 'all'}, 'ready')},
          icon(PLAY),
          `Study ${plural(n, 'flashcard')}`,
        )
      : null,
  );
  if (!list || !every1.length) {
    return [
      head,
      el(
        'p.soft',
        list
          ? 'No chapter has flashcards yet.'
          : "The list of flashcards isn't here yet. It comes from the computer.",
      ),
    ];
  }
  const here = {kind: 'unit', c, u};
  const k = mine.length ? count(mine) : 0;
  const begun = mine.filter(o => o.s).length;
  const wait = mine.filter(o => !o.s && !o.read).length;
  const groups = state.data.courses
    .flatMap(x => x.groups.map(g => ({c: x, g, own: inGroup(x, g)})))
    .filter(x => x.own.length)
    .map(x => ({
      ...x,
      ...cards.stand(x.own, now()),
      n: count(x.own),
      day: x.own.find(o => o.exam)?.exam || null,
    }));
  const aside = every1.filter(o => o.aside);
  const courses = state.data.courses.filter(x => every1.some(o => o.c === x));
  return [
    head,
    el(
      'div.calbody',
      {'data-scroll': 'cards'},
      el(
        'div.whole',
        el(
          'p',
          n ? `${n} ready, ${min(n)}.` : 'Nothing is ready now.',
          el('span.soft', ' New ones join when you complete their section.'),
        ),
        ...problems.map(p => el('p.soft', p)),
        mine.length
          ? el(
              'section',
              el(
                'div.over3',
                el('h3', `${u.label}: ${u.title}`),
                el('span.soft.num.small', `${begun} of ${mine.length} started`),
              ),
              el(
                'div.acts.ways',
                k
                  ? el(
                      'button.btn.main',
                      {'data-k': 'here', onclick: () => start(here, 'ready')},
                      `Study ${k}`,
                    )
                  : null,
                ...more(here),
              ),
              wait
                ? el(
                    'p.soft.small',
                    `${plural(wait, 'flashcard')} ${wait === 1 ? 'waits' : 'wait'} for ${wait === 1 ? 'its section' : 'their sections'} to be completed.`,
                  )
                : null,
              el(
                'div.list',
                ...byTopic(mine).map(x =>
                  el(
                    'button.row.line',
                    {
                      'data-k': `t${x.t}`,
                      title: `Study ${topicName(x.t)}`,
                      onclick: () => start({kind: 'topic', c, u, topic: x.t}),
                    },
                    el('strong.num', x.t.slice(0, 2)),
                    el('span.t', topicName(x.t)),
                    el(
                      'span.soft.num',
                      [x.n && `${x.n} ready`, `${x.on} of ${x.all}`]
                        .filter(Boolean)
                        .join(', '),
                    ),
                  ),
                ),
              ),
            )
          : null,
        el(
          'section',
          el('h3', 'By exam'),
          el(
            'p.soft.small',
            "The number is how much of it you'd be expected to recall that day, with no more study.",
          ),
          el(
            'div.exams',
            ...groups.map(x =>
              el(
                'button.test2',
                {
                  'data-k': `g${x.c.code}${x.g.id}`,
                  onclick: () => start({kind: 'group', c: x.c, g: x.g}),
                },
                el('strong', `${x.c.name} ${x.g.label}`),
                el(
                  'span.big2.num',
                  x.day && x.day < today ? 'Past' : share(x.recall),
                ),
                el(
                  'span.small.num.soft',
                  [
                    x.day && dates.short(x.day),
                    `${x.started} of ${x.all} started`,
                    x.n && `${x.n} ready`,
                  ]
                    .filter(Boolean)
                    .join(', '),
                ),
              ),
            ),
          ),
        ),
        aside.length
          ? el(
              'section',
              el('h3', 'To fix'),
              el(
                'p.soft.small',
                "Flashcards you've missed 4 times. They don't come up until they're reworded: ask Claude to fix them, then put them back.",
              ),
              el(
                'div.list',
                ...aside.map(o =>
                  el(
                    'div.row',
                    el('strong.num', `${o.u.label}, ${o.card.id}`),
                    el(
                      'span.what',
                      o.card.q.split('\n')[0].replaceAll(/\*\*|__/g, ''),
                    ),
                    el(
                      'button.btn',
                      {
                        'data-k': `b${o.id}`,
                        onclick: () => {
                          note(o.c.code, [o.key, 'back', now()]);
                          pane.stopped('cards');
                          draw1();
                        },
                      },
                      'Put it back',
                    ),
                  ),
                ),
              ),
            )
          : null,
        el(
          'section',
          el('h3', 'Rest a course'),
          el(
            'p.soft.small',
            'Its flashcards are never ready until you turn this off. You can still study them yourself.',
          ),
          el(
            'div.acts.ways',
            ...courses.map(x => {
              const r = !!(known[x.code] || {}).rests;
              return el(
                'button.btn',
                {
                  'aria-pressed': r,
                  'data-k': `r${x.code}`,
                  onclick: () => {
                    note(x.code, ['', r ? 'go' : 'rest', now()]);
                    pane.stopped('cards');
                    draw1();
                  },
                },
                r ? `${x.name} rests` : x.name,
              );
            }),
          ),
        ),
      ),
    ),
  ];
}

// ---- one card at a time

/** Write an answer down, here and in this device's file. */
function note(course, line, how) {
  (lines[course] ||= []).push(line);
  if (how && known[course]) {
    known[course].at.set(line[0], how);
  } else {
    known[course] = cards.replay(lines[course]);
  }
  pane.keep('cards', course, line);
  of = null;
}
/**
 * The card to go on with, and how many are left. not: also leave out the ones
 * you went by.
 */
const upcoming = not =>
  cards.next(
    scoped(run.scope),
    run.how,
    now(),
    run.last,
    run.trail.length,
    not && new Set(run.trail.filter(e => !e.g).map(e => e.id)),
  );
const seen = o => ({
  id: o.id,
  o,
  shown: false,
  pick: null,
  g: 0,
  since: 0,
  ink: [],
  shots: new Map(),
});
function arrive(at) {
  run.at = at;
  const e = on();
  // or a long look somewhere else would count as a slow answer
  if (e && !e.g) e.since = now();
  run.left = upcoming().left;
  draw1();
}
/**
 * After an answer: the next one of those you've seen and not answered, a new
 * one, or the first one you went by.
 */
function onward() {
  const later = run.trail.findIndex((e, n) => n > run.at && !e.g);
  if (later !== -1) return arrive(later);
  const o = upcoming(true).o || upcoming().o;
  // one you went by is there only once
  if (o) run.trail = [...run.trail.filter(e => e.g || e.id !== o.id), seen(o)];
  arrive(o ? run.trail.length - 1 : run.trail.length);
}
/**
 * Whether there's one to the right. A new one comes once you've been to all the
 * others.
 */
const further = () =>
  run.at < run.trail.length - 1 || (!!on() && (!!on().g || !!upcoming(true).o));
/**
 * To the one before (-1) or after (1). It saves nothing, and one you go by
 * comes again at the end.
 */
function step(n) {
  if (!run) return;
  if (n < 0) {
    if (run.at > 0) arrive(run.at - 1);
  } else if (run.at < run.trail.length - 1) {
    arrive(run.at + 1);
  } else if (on() && further()) {
    const {o} = upcoming(true);
    if (o) run.trail.push(seen(o));
    arrive(run.at + 1);
  }
}
function reveal(pick) {
  const e = on();
  if (!e || e.shown) return;
  if (pick !== undefined) e.pick = pick;
  e.shown = true;
  draw1(true);
  sayAnswer();
}
/**
 * Tell a screen reader what no focus says: the answer once it shows, and the
 * next question once it's graded (main.html has the line).
 */
function aloud(said) {
  document.querySelector('#said')?.replaceChildren(el('p', said.join(' ')));
}
/** What these parts of the card say, one after the other. */
const wordsIn = q => [...root.querySelectorAll(q)].map(e => e.textContent);
/** A picture says what it is, where there are no words. */
const pictures = q => [...root.querySelectorAll(q)].map(i => i.alt);
/** The right choice and yours, the answer, and its note. */
function sayAnswer() {
  const [right] = wordsIn('.choice.right .what');
  const said = [
    ...['.choice.right', '.choice.wrong']
      .flatMap(q => [...root.querySelectorAll(q)])
      .map(b => `${[...b.children].map(x => x.textContent).join(', ')}.`),
    ...wordsIn('.answer > p, .face > p.soft:not(.small)').filter(
      x => x !== right,
    ),
  ];
  aloud(said.length ? said : pictures('.face > hr ~ * img'));
}
/** The next question, or at the end that there is none. */
function sayNext() {
  const said = wordsIn('.ask1 > p, .whole h3');
  aloud(said.length ? said : pictures('.face img'));
}
/**
 * What Space means once the answer shows: Good, or Again after a wrong pick.
 */
const suggested = () =>
  on().pick !== null && on().pick !== on().o.card.r ? 1 : 3;
function grade(g) {
  const e = on();
  if (!e || !e.shown || e.g) return;
  const {o} = e;
  const t = now();
  const before = known[o.c.code].at.get(o.key) || null;
  note(
    o.c.code,
    [o.key, g, t, Math.min(120, Math.round((t - e.since) / 1000))],
    cards.answer(before, g, t),
  );
  Object.assign(e, {g, when: t});
  run.last = o.id;
  run.done++;
  if (g === 1) run.again++;
  onward();
  sayNext();
}
const answered = () => (run ? run.trail.filter(e => e.g) : []);
/**
 * Take an answer back, and see its card again: the last one, or the one you're
 * on.
 */
function undo(e = answered().toSorted((a, b) => b.when - a.when)[0]) {
  if (!e) return;
  note(e.o.c.code, [e.o.key, 0, now(), e.when]);
  run.done--;
  if (e.g === 1) run.again--;
  const o = gather().find(x => x.id === e.id) || e.o;
  const at = run.trail.indexOf(e);
  run.trail[at] = seen(o);
  run.last = at ? run.trail[at - 1].id : null;
  run.trail = run.trail.filter((x, n) => n === at || x.g || x.id !== e.id);
  arrive(run.trail.findIndex(x => x.id === e.id && !x.g));
}

/** Text with **bold** and __underlined__ parts, a line at a time. */
const rich = (text, tag = 'p') =>
  text.split('\n').map(l =>
    el(
      tag,
      ...l
        .split(/(\*\*.+?\*\*|(?<!_)__(?!_).+?(?<!_)__(?!_))/)
        .filter(Boolean)
        .map(x =>
          /^\*\*.+\*\*$/.test(x)
            ? el('b', x.slice(2, -2))
            : /^__[^_].*__$/.test(x)
              ? el('u', x.slice(2, -2))
              : x,
        ),
    ),
  );
const picture = (name, says) => {
  const {shots} = on();
  // the same one when the answer shows: a new one would have no size yet
  if (shots.has(name)) return shots.get(name);
  const i = el('img', {alt: says});
  const b = el(
    'button.shot',
    {
      'aria-label': `${says}. Larger, or smaller again.`,
      title: 'Larger, or smaller again',
      onclick: () => b.classList.toggle('large'),
      ondragstart: () => false,
    },
    i,
  );
  i.onload = toAnswer;
  pane
    .picture(name)
    .then(src => {
      i.src = src;
    })
    .catch(() => {}); // it stays empty
  shots.set(name, b);
  return b;
};

/**
 * Where in the book a flashcard is: the very spot, or else the page its source
 * names, or the section it's in.
 */
function inBook(o) {
  const all = o.u.items.filter(
    i => i.type === 'reading' && !i.optional && i.file,
  );
  const at = o.card.at;
  const spot1 =
    at &&
    [...o.about, ...all].find(
      x =>
        x.file && x.type === 'reading' && at[0] >= x.first && at[0] <= x.last,
    );
  if (spot1) {
    return {
      i: spot1,
      page: at[0],
      marks: at[1],
      says: 'It stands out on the page',
    };
  }
  for (const p of cards.pages(o.card)) {
    const i = all.find(x => rules.pdfPage(x, p));
    if (i) {
      return {
        i,
        page: rules.pdfPage(i, p),
        marks: null,
        says: 'The page it comes from',
      };
    }
  }
  const i = o.about.find(x => x.file) || all[0];
  return i
    ? {i, page: i.first, marks: null, says: 'Where its section begins'}
    : null;
}
function book() {
  const {o} = on();
  const x = inBook(o);
  if (x) app.open(o.c, x.i, {page: x.page, marks: x.marks});
}
/**
 * Where the book says what one of its questions asks, by the question's ID.
 * Null if that isn't marked.
 */
const spot = (c, u, id) =>
  (
    (((list || {}).courses || {})[c.code] || {})[u.path] || {cards: []}
  ).cards.find(x => x.id === id)?.at || null;
/**
 * When a vid says it, and which of the professor's slides has it (moments.py),
 * if that vid or file is there.
 */
const saidAt = o => {
  const [id, at, words] = o.card.v || [];
  const i = id && o.u.items.find(x => x.id === id);
  return i ? {i, at, words} : null;
};
const slideOf1 = o => {
  const [name, page, title] = o.card.p || [];
  // the computer's page is given a file's name, the Android app its path
  const called = l =>
    l.name || (l.file || '').replaceAll('\\', '/').split('/').pop();
  const n = name ? o.u.links.findIndex(l => !l.gone && called(l) === name) : -1;
  return n < 0
    ? null
    : {n, page, title, by: o.u.links[n].by || o.u.links[n].label};
};
function vid() {
  const {o} = on();
  const x = saidAt(o);
  if (x) app.open(o.c, x.i, {at: x.at});
}
function slide() {
  const {o} = on();
  const x = slideOf1(o);
  if (x) pane.link(o.c.code, o.u.path, x.n, false, x.page);
}
const placeOf = o => o.about.map(i => i.section).find(s => (o.u.fits || {})[s]);
const mapped = o =>
  !!placeOf(o) && o.u.links.some(l => l.kind === 'concept.map' && !l.gone);
/**
 * To its place on the concept map. The flashcard is still here when you come
 * back.
 */
function onMap() {
  const {o} = on();
  const place = placeOf(o);
  const whole = state.big;
  if (state.it.u.path !== o.u.path) app.show(o.c.code, sideOf(o.u), o.u.path);
  if (whole && shape.roomy) enlarge(false);
  // oxlint-disable-next-line unicorn/no-array-method-this-argument -- the concept map's own
  app.concept.find(place, o.card.id);
}

/**
 * Every place a flashcard comes from, under its answer. Only the ones that are
 * known.
 */
function places(o) {
  const v = saidAt(o);
  const b = inBook(o);
  const p = slideOf1(o);
  const f = mapped(o) && o.u.fits[placeOf(o)];
  const row = (id, kind, title, says, go) =>
    el(
      'button.row.place1',
      {
        'data-k': `go.${id}`,
        title: `${title}${hintOf(state.hot, `card.${id}`)}`,
        onclick: go,
      },
      el(`span.kind1.${id}`, kind),
      el('span.what', el('span', title), el('span.soft.small', says)),
      state.hot[`card.${id}`].length
        ? el(
            'kbd.keys',
            {'aria-hidden': 'true'},
            readKeys(state.hot[`card.${id}`].slice(0, 1)),
          )
        : null,
    );
  const all = [
    v &&
      row(
        'vid',
        'Vid',
        `${v.i.title}, at ${rules.clock(v.at)}`,
        `“${v.words}”`,
        vid,
      ),
    b &&
      row(
        'book',
        'Book',
        `${b.i.bookName || 'The book'}, p. ${rules.printedAt(b.i, b.page)}`,
        b.says,
        book,
      ),
    p &&
      row(
        'slide',
        'Slide',
        `${o.c.dates?.by || p.by}, slide ${p.page}`,
        p.title,
        slide,
      ),
    f &&
      row('map', 'Map', `Concept map: ${f.title}`, topicName(o.topic), onMap),
  ].filter(Boolean);
  return all.length
    ? [
        el('h3.where1', 'Where this is'),
        el(
          'div.list.places1',
          {role: 'group', 'aria-label': 'Where this is'},
          ...all,
        ),
      ]
    : [];
}

function face() {
  const {o, shown, pick} = on();
  const {card: asked} = o;
  const side = o.card.o;
  // a short one has larger letters, so it fills the flashcard
  const size = t =>
    t.length < 70 && !/\n.*\n/.test(t)
      ? '.short'
      : t.length < 150
        ? '.mid'
        : '';
  const body = el(
    `div.face${shown || side ? '' : '.unanswered'}`,
    el(
      'p.soft.small',
      `${o.u.label}, ${topicName(o.topic)}${o.s ? '' : ', new'}`,
    ),
    ...(asked.f || []).map(x =>
      picture(x, 'The picture this flashcard asks about'),
    ),
    el(`div.ask1${side || asked.f ? '' : size(asked.q)}`, ...rich(asked.q)),
    side
      ? el(
          'div.choices',
          {role: 'group', 'aria-label': 'Choices'},
          ...side.map((x, n) =>
            el(
              `button.choice${shown && n === asked.r ? '.right' : shown && n === pick ? '.wrong' : ''}`,
              {
                'data-k': `c${n}`,
                onclick: () => reveal(n),
                ...(shown && {'aria-disabled': 'true'}),
              },
              el('b', 'abcdefgh'[n]),
              el('span.what', x),
              shown && n === asked.r
                ? el('span.small', 'Right')
                : shown && n === pick
                  ? el('span.small', 'Your pick')
                  : null,
            ),
          ),
        )
      : null,
  );
  if (shown) {
    body.append(
      el('hr'),
      el(`div.answer${side || asked.b ? '' : size(asked.a)}`, ...rich(asked.a)),
      ...(asked.n ? rich(asked.n, 'p.soft') : []),
      ...(asked.b || []).map(x => picture(x, 'A picture for the answer')),
      ...places(o),
      el('p.soft.small', asked.s),
    );
  }
  if (pane.can.pen) {
    body.append(
      el(
        'p.soft.small.hint',
        shown
          ? ''
          : 'You can write your answer here with the pen. It isn’t kept.',
      ),
    );
  }
  return body;
}

/**
 * The pen writes over the card, and a finger still moves it. What you write
 * goes with the card.
 */
function pen(over) {
  const c = el('canvas', {'aria-hidden': 'true'});
  const me = on();
  let line1 = null;
  let held = false;
  const paint = () => {
    const k = devicePixelRatio;
    const g = c.getContext('2d');
    // not what it scrolls: the canvas itself would count
    const [w, h] = [over.offsetWidth, over.offsetHeight];
    c.width = w * k;
    c.height = h * k;
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    Object.assign(g, {
      lineWidth: 2.2 * k,
      lineCap: 'round',
      lineJoin: 'round',
      strokeStyle: getComputedStyle(over).color,
    });
    for (const s of me.ink) {
      g.beginPath();
      for (const [n, [x, y]] of s.entries()) {
        g[n ? 'lineTo' : 'moveTo'](x * k, y * k);
      }
      g.stroke();
    }
  };
  const at = e => {
    const r = over.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  over.append(c);
  over.addEventListener('pointerdown', e => {
    held = e.pointerType === 'pen' && !e.target.closest('button:not(.shot)');
    if (!held) return;
    e.preventDefault();
    line1 = [at(e)];
    me.ink.push(line1);
    over.setPointerCapture(e.pointerId);
    wipe.hidden = false;
  });
  over.addEventListener('pointermove', e => {
    if (!line1 || e.pointerType !== 'pen') return;
    for (const x of e.getCoalescedEvents?.() || [e]) {
      line1.push(at(x));
    }
    paint();
  });
  for (const n of ['pointerup', 'pointercancel']) {
    over.addEventListener(n, () => {
      line1 = null;
      held = false;
    });
  }
  // or the page would move with the pen
  over.addEventListener(
    'touchstart',
    e => {
      if (held) e.preventDefault();
    },
    {passive: false},
  );
  new ResizeObserver(() => requestAnimationFrame(paint)).observe(over);
  const wipe = el(
    'button.btn.wipe',
    {
      'data-k': 'wipe',
      onclick: () => {
        me.ink.length = 0;
        wipe.hidden = true;
        paint();
      },
    },
    'Clear',
  );
  wipe.hidden = !me.ink.length;
  over.append(wipe);
}

function card() {
  const {scope, how, done, again} = run;
  const {o, shown, g: said} = on() || {};
  const name =
    scope.kind === 'all'
      ? 'Every course'
      : scope.kind === 'group'
        ? `${scope.c.name} ${scope.g.label}`
        : scope.kind === 'topic'
          ? topicName(scope.topic)
          : `${scope.u.label}: ${scope.u.title}`;
  const head = el(
    'div.calhead.now2',
    el(
      'button.btn.icon',
      {
        'data-k': 'stop',
        'aria-label': 'Stop, back to all flashcards',
        title: `Stop${keyTip('Esc')}`,
        onclick: end,
      },
      icon(STOP),
    ),
    el(
      'div.what',
      el('p.small', name),
      el(
        'p.soft.small.num',
        o
          ? `${run.left} left${how === 'ready' ? '' : `, ${HOW[how].toLowerCase()}`}`
          : '',
      ),
    ),
    answered().length
      ? el(
          'button.btn.icon',
          {
            'data-k': 'undo',
            'aria-label': 'Take the last answer back',
            title: `Take the last answer back${hintOf(state.hot, 'card.undo')}`,
            onclick: () => undo(),
          },
          icon(UNDO),
        )
      : null,
    el(
      'button.btn.icon',
      {
        'data-k': 'before',
        'aria-label': 'The flashcard before',
        title: `The one before${hintOf(state.hot, 'card.before')}`,
        onclick: () => step(-1),
        ...(!run.at && {disabled: ''}),
      },
      icon(BACK),
    ),
    el(
      'button.btn.icon',
      {
        'data-k': 'after',
        'aria-label': 'The next flashcard',
        title: further()
          ? `The next one, without an answer${hintOf(state.hot, 'card.after')}`
          : 'Those are all of them',
        onclick: () => step(1),
        ...(!further() && {disabled: ''}),
      },
      icon(NEXT),
    ),
    apart.button('cards'),
  );
  if (!o) {
    return [
      head,
      el(
        'div.calbody.over4',
        el(
          'div.whole',
          el(
            'h3',
            how === 'ready'
              ? "That's all that was ready."
              : "That's all of them.",
          ),
          el(
            'p',
            `${plural(done, 'answer')}${again ? `, ${again} of them Again` : ''}, ${dates.about((now() - run.began) / 60e3)}.`,
          ),
          el(
            'div.acts.ways',
            ...more(scope),
            el('button.btn.main', {'data-k': 'fin', onclick: end}, 'Done'),
          ),
        ),
      ),
    ];
  }
  const f = face();
  const s = o.s;
  const best = shown ? suggested() : 0;
  const foot = said
    ? el(
        'div.grades.one1.said',
        el('p', 'Your answer: ', el('strong', cards.NAMES[said])),
        el(
          'button.btn',
          {
            'data-k': 'change',
            title: 'Take this answer back, and answer again',
            onclick: () => undo(on()),
          },
          'Change',
        ),
      )
    : shown
      ? el(
          'div.grades',
          ...[1, 2, 3, 4].map(g =>
            el(
              `button.btn${g === best ? '.main' : ''}`,
              {
                'data-k': `g${g}`,
                title: `${['', "You couldn't recall it, or were wrong", 'Right, but slow or unsure', 'Right, with some effort', 'Right at once'][g]} (${g}${g === best ? ' or Space' : ''})`,
                onclick: () => grade(g),
              },
              el('span', cards.NAMES[g]),
              el('span.small.num', cards.wait(s, g, now(), o.chance)),
            ),
          ),
        )
      : el(
          'div.grades.one1',
          el(
            'button.btn.main',
            {
              'data-k': 'show',
              title: readKeys(state.hot['card.show']),
              onclick: () => reveal(),
            },
            card1(o) ? 'Show the answer, or pick one' : 'Show the answer',
          ),
        );
  const quiz = el('div.quiz', {'data-scroll': 'quiz'}, f);
  pen(f);
  return [head, quiz, foot];
}
const card1 = o => !!o.card.o;

// ---- on the page

function refocus(k) {
  if (fit.contains(root)) {
    (
      root.querySelector(`[data-k="${k}"]`) ||
      root.querySelector('button.main, button')
    )?.focus({preventScroll: true});
  }
}
/** Draw it again. `keep`: the same card, so it stays where it was. */
function draw1(keep) {
  if (!root) return;
  const had = root.contains(document.activeElement);
  const k = had && document.activeElement.dataset.k;
  const y = root.querySelector('[data-scroll]')?.scrollTop || 0;
  const same = !run && !!root.querySelector('[data-scroll="cards"]');
  root.className = `cal study${run ? ' asks' : ''}`;
  root.replaceChildren(...(run ? card() : home()).filter(Boolean));
  if (run && (had || document.activeElement === document.body)) {
    refocus(
      !on()
        ? 'fin'
        : on().g
          ? 'after'
          : on().shown
            ? `g${suggested()}`
            : 'show',
    );
  } else if (had) {
    refocus(k);
  }
  const box = root.querySelector('[data-scroll]');
  if (box && (keep || same)) box.scrollTop = y;
  if (keep) toAnswer();
  tally();
  tell();
}
/** So the answer can be seen, also under a large picture. */
function toAnswer() {
  const answer = root.querySelector('.answer');
  const box = root.querySelector('[data-scroll]');
  if (
    answer &&
    answer.offsetTop + answer.offsetHeight > box.scrollTop + box.clientHeight
  ) {
    box.scrollTop = Math.min(
      answer.offsetTop - 60,
      answer.offsetTop + answer.offsetHeight - box.clientHeight + 20,
    );
  }
}
/**
 * Which of the flashcard's two-letter keys do something now
 * (apps/windows/main.ts asks no page when one is pressed).
 */
let told = '';
function tell() {
  const here =
    run &&
    root &&
    fit.contains(root) &&
    !fit.hidden &&
    state.it.tab === 'cards';
  const e = here && on();
  const open = e && e.shown;
  const all = [
    here && answered().length && 'card.undo',
    open && inBook(e.o) && 'card.book',
    open && mapped(e.o) && 'card.map',
    open && saidAt(e.o) && 'card.vid',
    open && slideOf1(e.o) && 'card.slide',
  ].filter(Boolean);
  if (told !== String(all)) {
    told = String(all);
    pane.also(all);
  }
}
/** Put it in the panel, as it was. */
function draw() {
  if (!root) {
    // with a name, Android's reader follows it from the list to the first
    // flashcard
    root = el('div.cal.study', {role: 'group', 'aria-label': 'Flashcards'});
    // a finger's swipe to the side. The pen always writes, and up or down moves
    // the page
    let from = null;
    // at the screen's edge it's Android's Back
    root.addEventListener('pointerdown', e => {
      from =
        run &&
        e.pointerType === 'touch' &&
        e.clientX > 30 &&
        e.clientX < innerWidth - 30
          ? [e.clientX, e.clientY]
          : null;
    });
    root.addEventListener('pointercancel', () => {
      from = null;
    });
    root.addEventListener('pointerup', e => {
      const [x, y] = from ? [e.clientX - from[0], e.clientY - from[1]] : [0, 0];
      from = null;
      if (Math.abs(x) >= 60 && Math.abs(x) >= 3 * Math.abs(y)) {
        step(x < 0 ? 1 : -1);
      }
    });
  }
  queueMicrotask(() => draw1(true));
  return root;
}
/**
 * Something changed on the page around it: the list of what to study follows,
 * and a card you're on stays as it is.
 */
function refresh() {
  if (!run) {
    draw1();
  } else {
    tally();
  }
}
/** How many are ready, on the button that leads here. */
function tally() {
  tools.draw();
}
/** The ways to begin, for the button's menu. */
function menu() {
  const {c, u} = state.it;
  const g = u && c.groups.find(x => x.units.includes(u));
  const all = [
    [{kind: 'all'}, "What's ready"],
    u && [{kind: 'unit', c, u}, u.label],
    g && [{kind: 'group', c, g}, g.label],
  ]
    .filter(Boolean)
    .map(([s, name]) => ({s, name, n: count(scoped(s))}));
  return [
    ...all
      .filter(x => x.n)
      .map(x => [
        `${x.name}: ${plural(x.n, 'flashcard')}`,
        () => start(x.s, 'ready'),
      ]),
    ...(u && cards.extra(inUnit(c, u), 'weak', now()).length
      ? [
          [
            `${u.label}, weakest first`,
            () => start({kind: 'unit', c, u}, 'weak'),
          ],
        ]
      : []),
    ...(all.some(x => x.n) ? [] : [['None is ready now.']]),
  ];
}
/** Study one topic of a chapter, from the course map. */
const topic = (c, u, name) => begin({kind: 'topic', c, u, topic: name});

addEventListener('keydown', e => {
  if (!run || !root || !fit.contains(root) || fit.hidden || menus.on) return;
  const has = document.activeElement;
  const k = cardOf(state.hot, keyName(e));
  const it1 = on();
  if (
    (has !== document.body && !fit.contains(has)) ||
    has.tagName === 'SELECT'
  ) {
    return;
  }
  const main1 =
    has.tagName !== 'BUTTON' || /^(show|g\d)$/.test(has.dataset.k || '');
  const open1 = it1 && !it1.g;
  const f =
    k === 'show'
      ? main1 && open1 && (() => (it1.shown ? grade(suggested()) : reveal()))
      : k === 'before'
        ? () => step(-1)
        : k === 'after'
          ? () => step(1)
          : /^[1-4]$/.test(k) && open1
            ? () =>
                it1.shown
                  ? grade(Number(k))
                  : it1.o.card.o &&
                    Number(k) <= it1.o.card.o.length &&
                    reveal(Number(k) - 1)
            : null;
  if (f) {
    e.preventDefault();
    if (!e.repeat) f();
  }
});

/**
 * A chapter's own part of the main screen, as its reading and its vids have:
 * what's ready and the ways to study, and each topic with how far you are.
 */
function section(c, u) {
  const mine = inUnit(c, u);
  if (!mine.length) return null;
  const n = count(mine);
  const begun = mine.filter(o => o.s).length;
  const wait = mine.filter(o => !o.s && !o.read).length;
  const here = {kind: 'unit', c, u};
  const ways = more(here, begin, 'sh');
  return {
    id: 'deck',
    name: 'Flashcards',
    says: el('span.soft.num', `${begun} of ${mine.length} started`),
    body: [
      el(
        'div.list.secs',
        el(
          'div.card.deck1',
          el(
            'div.top2',
            icon(ICON),
            el(
              'div.what',
              el('h3', n ? `${n} ready, ${min(n)}` : 'Nothing is ready now'),
              el(
                'p.num',
                wait
                  ? `${plural(wait, 'flashcard')} ${wait === 1 ? 'waits' : 'wait'} for ${wait === 1 ? 'its section' : 'their sections'} to be completed`
                  : 'Every section with flashcards is completed',
              ),
            ),
          ),
          bar(
            begun / mine.length,
            `${begun} of ${plural(mine.length, 'flashcard')} started`,
          ),
          el(
            'div.end',
            ways.length ? el('div.acts', ...ways) : null,
            n
              ? el(
                  'button.btn.dot',
                  {
                    'data-k': 'cards1',
                    title: `Study what's ready${hintOf(state.hot, 'cards')}`,
                    onclick: () => begin(here, 'ready'),
                  },
                  icon(PLAY),
                  `Study ${n}`,
                )
              : null,
          ),
        ),
        ...byTopic(mine).map(x =>
          el(
            'button.row.sec.topic',
            {
              'data-k': `st${x.t}`,
              title: `Study ${topicName(x.t)}`,
              onclick: () => begin({kind: 'topic', c, u, topic: x.t}),
            },
            el('strong.num', x.t.slice(0, 2)),
            el('span.t', topicName(x.t)),
            el(
              'span.how1.num',
              el(
                'span',
                x.n ? el('b', `${x.n} ready, `) : null,
                `${x.on} of ${x.all}`,
              ),
              bar(x.on / x.all, `${x.on} of ${x.all} started`),
            ),
          ),
        ),
      ),
    ],
  };
}
/** The same for an exam, on its day in the calendar. */
function exam(c, g) {
  const own = g ? inGroup(c, g) : [];
  if (!own.length) return null;
  const s = cards.stand(own, now());
  return el(
    'button.btn.nextclass',
    {
      'data-k': `xc${c.code}${g.id}`,
      title: 'Study its flashcards',
      onclick: () => begin({kind: 'group', c, g}),
    },
    icon(ICON),
    `Flashcards: ${s.started} of ${s.all} started, ${share(s.recall)} expected that day`,
  );
}

export const study = {
  id: 'cards',
  k: 'cards',
  name: 'Flashcards',
  key: 'cards',
  icon: ICON,
  keeps: true,
  about: () => '',
  count: ready,
  whole: () => !!run,
  done: () => {
    if (list) pane.stopped('cards');
  },
  back: end,
  shut: tell,
  drawn: tell,
  acts: {
    'card.undo': () => undo(),
    'card.vid': vid,
    'card.book': book,
    'card.slide': slide,
    'card.map': onMap,
  },
  load,
  draw,
  refresh,
  menu,
  section,
  where,
  resume,
  ready,
  exam,
  topic,
  begin,
  spot,
  now: () => run,
};
parts.add(study);

Object.assign(app, {study});

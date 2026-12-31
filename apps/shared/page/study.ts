// The flashcards' screen: beside a chapter after the calendar, or a screen of
// its own where there's no room for that (map.ts puts it there). First what
// there is to study: everything that's ready, this chapter and its topics, and
// each exam. Then one card at a time, which you answer or go by: Left and
// Right, or a finger's swipe. The rules are in cards.ts.
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {bar, plural} from './chapters.ts';
import {
  BACK,
  NEXT,
  PLAY,
  aloud,
  el,
  focused,
  icon,
  shown as present,
} from './el.ts';
import {menus} from './menus.ts';
import {act, enlarge, fit, sorry} from './panel.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {tools} from './tools.ts';
import * as cards from '../rules/cards.ts';
import * as dates from '../rules/dates.ts';
import {cardOf, hintOf, keyName, keyTip, readKeys} from '../rules/keys.ts';
import * as rules from '../rules/rules.ts';
import {sure} from '../rules/sure.ts';
import type {Child} from './el.ts';
import type {Entry, Section} from './parts.ts';
import type {Answer, Grade, How, Replayed} from '../rules/cards.ts';
import type {DeckList, Dealt, Known, Mark} from '../rules/deck.ts';
import type {
  Course,
  Group,
  ShownLink,
  ShownReading,
  Side,
  Unit,
} from '../rules/list.ts';

/** What you study: everything, a chapter, one of its topics, or an exam. */
interface Scope {
  readonly kind: string;
  readonly topic?: string | undefined;
  readonly c?: Course | undefined;
  readonly u?: Unit | undefined;
  readonly g?: Group | undefined;
}
/** The same, as it's asked for: each thing itself, or by its name. */
interface Asked {
  readonly kind: string;
  readonly topic?: string | undefined;
  readonly c?: Course | string | undefined;
  readonly u?: Unit | string | undefined;
  readonly g?: Group | string | undefined;
}
/** A flashcard you've seen. g: your answer, or 0. */
interface Seen {
  readonly id: string;
  readonly o: Dealt;
  shown: boolean;
  pick: number | null;
  g: Grade | 0;
  when?: number | undefined;
  since: number;
  /** What the pen wrote on it: each line's points. */
  readonly ink: Array<Array<[x: number, y: number]>>;
  /** Its pictures, by name. */
  readonly shots: Map<string, HTMLElement>;
}
/** What you're studying. at: where you are in the trail. */
interface Run {
  readonly scope: Scope;
  readonly how: How;
  done: number;
  again: number;
  readonly began: number;
  last: string | null;
  trail: Seen[];
  at: number;
  left: number;
}
/** The same by its names, to come back to after an update. */
interface Saved {
  readonly scope: {
    readonly kind: string;
    readonly topic?: string | undefined;
    readonly c?: string | undefined;
    readonly u?: string | undefined;
    readonly g?: string | undefined;
  };
  readonly how: How;
  readonly done: number;
  readonly again: number;
  readonly last: string | null;
  readonly at: number;
  readonly trail: ReadonlyArray<
    Pick<Seen, 'id' | 'g' | 'when' | 'shown' | 'pick'>
  >;
}

const STOP = 'M19 12H5.500M11 6.500L5.500 12l5.500 5.500';
const ICON =
  'M8 4.500h9.500A1.500 1.500 0 0 1 19 6v11M5 7.500h9.500A1.500 1.500 0 0 1 16 9v9.500a1.500 1.500 0 0 1-1.500 1.500H5a1.500 1.500 0 0 1-1.500-1.500V9A1.500 1.500 0 0 1 5 7.500z';
// what a button that leads to them says when their list can't be read
const UNREAD = "Flashcards: can't be read";
const UNDO = 'M8.500 5.500L4.500 9.500l4 4M5 9.500h9a5 5 0 0 1 0 10H9';
// run: what you're studying now, with its trail: the cards you've seen, in
// order
let list: DeckList | null | undefined = null;
let stamp = '';
let lines: Record<string, Answer[]> = {};
let known: Record<string, Required<Replayed>> = {};
let took = 12;
let its: Dealt[] = [];
let of: string | null = null;
let run: Run | null = null;
let root: HTMLElement | null = null;
let problems: string[] = [];
// the list itself can't be read, or shown here: that's no list without any
let broken = false;
// the one you're on: { id, o: the card, shown: its answer, pick, g: your
// answer, when, since, ink, shots }. None at the end
const on = () => run && run.trail[run.at];
/** What you're studying, where there has to be something. */
const doing = (): Run => sure(run, 'what you study');
const now = () => Date.now();
const min = (n: number) => dates.about(Math.max(1, (n * took) / 60));
const sideOf = (u: Unit): Side => (u.path.includes('/lab/') ? 'lab' : 'lec');

/** The list and everyone's answers, when they changed. True if they did. */
async function load() {
  const d = await pane.yours('cards', stamp);
  if (!d) return false;
  const read = Object.entries(d.files).map(
    ([c, files]): [string, ReturnType<typeof cards.gather>] => [
      c,
      cards.gather(files),
    ],
  );
  ({stamp, list} = d);
  broken = d.problems.length > 0;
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
      ...state.data.courses.map(c => (known[c.code] ?? {took: 12}).took),
    );
  }
  return list ? its : [];
}
const count = (some: readonly Dealt[]) => {
  const r = cards.ready(some, now());
  return r.due.length + r.fresh.length + r.soon.length;
};
const ready = (c?: Course, u?: Unit | null) =>
  count(u ? inUnit(sure(c), u) : gather());

// ---- what to study

const inUnit = (c: Course, u: Unit) =>
  gather().filter(o => o.c.code === c.code && o.u.path === u.path);
const inGroup = (c: Course, g: Group) =>
  gather().filter(o => o.c.code === c.code && o.g.id === g.id);
const SCOPES: Partial<Record<string, (s: Scope) => Dealt[]>> = {
  all: () => gather(),
  unit: s => inUnit(sure(s.c), sure(s.u)),
  topic: s => inUnit(sure(s.c), sure(s.u)).filter(o => o.topic === s.topic),
  group: s => inGroup(sure(s.c), sure(s.g)),
};
const scoped = (s: Scope) => sure(SCOPES[s.kind], s.kind)(s);
const HOW: Readonly<Record<How, string>> = {
  ready: 'Ready',
  new: 'New ones',
  weak: 'Weakest first',
  unread: 'Not read yet',
};

/** Begin. Without `how`: what's ready, or else more of the same. */
function start(scope: Scope, how?: How) {
  const some = scoped(scope);
  how ||=
    (['ready', 'new', 'weak', 'unread'] satisfies How[]).find(h =>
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
function begin(scope: Asked, how?: How) {
  const names = {
    kind: scope.kind,
    topic: scope.topic,
    c: typeof scope.c === 'object' ? scope.c.code : scope.c,
    u: typeof scope.u === 'object' ? scope.u.path : scope.u,
    g: typeof scope.g === 'object' ? scope.g.id : scope.g,
  };
  if (apart.away('cards', 'start', names, how)) return;
  const c = state.data.courses.find(x => x.code === names.c);
  const u = c?.groups.flatMap(g => g.units).find(x => x.path === names.u);
  const g = c?.groups.find(x => x.id === names.g);
  act('cards', true);
  if (kind1(names, c, u, g)) {
    start({kind: names.kind, topic: names.topic, c, u, g}, how);
  }
}
const kind1 = (n: Asked, c?: Course, u?: Unit, g?: Group) =>
  !!SCOPES[n.kind] &&
  !!c &&
  (!n.u || !!u) &&
  (!n.g || !!g) &&
  (n.kind !== 'topic' || inUnit(c, sure(u)).some(o => o.topic === n.topic));
function end() {
  if (!run) return false;
  run = null;
  void pane.stopped('cards');
  draw1();
  refocus('all');
  return true;
}

/**
 * What you're studying now, by its names, to come back to after an update
 * (main.ts). Nothing at its end.
 */
function where(): Saved | null {
  if (!on()) return null;
  const {scope: s, how, done, again, last, trail, at} = doing();
  return {
    scope: {
      kind: s.kind,
      topic: s.topic,
      c: s.c?.code,
      u: s.u?.path,
      g: s.g?.id,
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
function resume(w: Saved) {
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
    .map(e => ({...seen(sure(all.get(e.id))), ...e}));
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

const share = (x: number) => `${Math.round(100 * x)}%`;
const topicName = (t: string) => t.replace(/^\d\d /, '');
/** What each way beyond what's ready says about itself. */
const TITLES: Partial<Record<How, string>> = {
  new: "New ones from sections you've completed",
  weak: "Those you've started, the weakest first",
  unread: "Every new one, also from sections you haven't completed",
};
/** The ways to go on beyond what's ready. */
const more = (
  scope: Scope,
  go: (scope: Scope, how: How) => void = start,
  k = 'h',
) =>
  (['new', 'weak', 'unread'] satisfies How[])
    .map((h): [How, number] => [h, cards.extra(scoped(scope), h, now()).length])
    .filter(([h, n], _i, all) => n && !(h === 'unread' && all[0]?.[1] === n))
    .map(([h, n]) =>
      el(
        'button.btn',
        {
          'data-k': `${k}${h}`,
          title: TITLES[h],
          onclick: () => {
            go(scope, h);
          },
        },
        HOW[h],
        el('span.num', `${n}`),
      ),
    );

const byTopic = (mine: readonly Dealt[]) =>
  [...new Set(mine.map(o => o.topic))].map(t => {
    const own = mine.filter(o => o.topic === t);
    return {t, all: own.length, n: count(own), on: own.filter(o => o.s).length};
  });

function home(): Child[] {
  const every1 = gather();
  const c = state.data.courses.find(x => x.code === state.it?.c.code);
  const u = state.it?.u ?? undefined;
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
          {
            'data-k': 'all',
            onclick: () => {
              start({kind: 'all'}, 'ready');
            },
          },
          icon(PLAY),
          `Study ${plural(n, 'flashcard')}`,
        )
      : null,
  );
  if (broken) return [head, sorry(problems.join(' '), 'cards')];
  if (!list || !every1.length) {
    return [
      head,
      el(
        'p.soft',
        list
          ? 'No chapter has flashcards yet.'
          : "The list of flashcards isn't here yet. It comes from the computer.",
      ),
      ...problems.map(p => el('p.soft', p)),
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
                el('h3', `${sure(u).label}: ${sure(u).title}`),
                el('span.soft.num.small', `${begun} of ${mine.length} started`),
              ),
              el(
                'div.acts.ways',
                k
                  ? el(
                      'button.btn.main',
                      {
                        'data-k': 'here',
                        onclick: () => {
                          start(here, 'ready');
                        },
                      },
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
                    'button.row.line.byname',
                    {
                      'data-k': `t${x.t}`,
                      title: `Study ${topicName(x.t)}`,
                      onclick: () => {
                        start({kind: 'topic', c, u, topic: x.t});
                      },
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
                  onclick: () => {
                    start({kind: 'group', c: x.c, g: x.g});
                  },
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
                      sure(o.card.q.split('\n')[0]).replaceAll(/\*\*|__/g, ''),
                    ),
                    el(
                      'button.btn',
                      {
                        'data-k': `b${o.id}`,
                        onclick: () => {
                          note(o.c.code, [o.key, 'back', now()]);
                          void pane.stopped('cards');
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
              const r = !!known[x.code]?.rests;
              return el(
                'button.btn',
                {
                  'aria-pressed': r,
                  'data-k': `r${x.code}`,
                  onclick: () => {
                    note(x.code, ['', r ? 'go' : 'rest', now()]);
                    void pane.stopped('cards');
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
function note(course: string, line: Answer, how?: Known) {
  (lines[course] ||= []).push(line);
  if (how && known[course]) {
    known[course].at.set(line[0], how);
  } else {
    known[course] = cards.replay(sure(lines[course]));
  }
  void pane.keep('cards', course, line);
  of = null;
}
/**
 * The card to go on with, and how many are left. not: also leave out the ones
 * you went by.
 */
const upcoming = (not?: true) =>
  cards.next(
    scoped(doing().scope),
    doing().how,
    now(),
    doing().last,
    doing().trail.length,
    not &&
      new Set(
        doing()
          .trail.filter(e => !e.g)
          .map(e => e.id),
      ),
  );
const seen = (o: Dealt): Seen => ({
  id: o.id,
  o,
  shown: false,
  pick: null,
  g: 0,
  since: 0,
  ink: [],
  shots: new Map(),
});
function arrive(at: number) {
  doing().at = at;
  const e = on();
  // or a long look somewhere else would count as a slow answer
  if (e && !e.g) e.since = now();
  doing().left = upcoming().left;
  draw1();
}
/**
 * After an answer: the next one of those you've seen and not answered, a new
 * one, or the first one you went by.
 */
function onward() {
  const later = doing().trail.findIndex((e, n) => n > doing().at && !e.g);
  if (later !== -1) {
    arrive(later);
    return;
  }
  const o = upcoming(true).o ?? upcoming().o;
  // one you went by is there only once
  if (o) {
    doing().trail = [
      ...doing().trail.filter(e => e.g || e.id !== o.id),
      seen(o),
    ];
  }
  arrive(o ? doing().trail.length - 1 : doing().trail.length);
}
/**
 * Whether there's one to the right. A new one comes once you've been to all the
 * others.
 */
const further = () =>
  doing().at < doing().trail.length - 1 ||
  (!!on() && (!!on()?.g || !!upcoming(true).o));
/**
 * To the one before (-1) or after (1). It saves nothing, and one you go by
 * comes again at the end.
 */
function step(n: number) {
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
function reveal(pick?: number) {
  const e = on();
  if (!e || e.shown) return;
  if (pick !== undefined) e.pick = pick;
  e.shown = true;
  draw1(true);
  sayAnswer();
}
/** What these parts of the card say, one after the other. */
const wordsIn = (q: string) =>
  [...sure(root).querySelectorAll(q)].map(e => e.textContent);
/** A picture says what it is, where there are no words. */
const pictures = (q: string) =>
  [...sure(root).querySelectorAll<HTMLImageElement>(q)].map(i => i.alt);
/**
 * What no focus says: the answer once it shows, with the right choice and yours
 * and its note.
 */
function sayAnswer() {
  const [right] = wordsIn('.choice.right .what');
  const said = [
    ...['.choice.right', '.choice.wrong']
      .flatMap(q => [...sure(root).querySelectorAll(q)])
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
  sure(on()).pick !== null && sure(on()).pick !== sure(on()).o.card.r ? 1 : 3;
function grade(g: Grade) {
  const e = on();
  if (!e?.shown || e.g) return;
  const {o} = e;
  const t = now();
  const before = sure(known[o.c.code]).at.get(o.key) ?? null;
  note(
    o.c.code,
    [o.key, g, t, Math.min(120, Math.round((t - e.since) / 1000))],
    cards.answer(before, g, t),
  );
  Object.assign(e, {g, when: t});
  doing().last = o.id;
  doing().done++;
  if (g === 1) doing().again++;
  onward();
  sayNext();
}
const answered = () => (run ? run.trail.filter(e => e.g) : []);
/**
 * Take an answer back, and see its card again: the last one, or the one you're
 * on.
 */
function undo(
  e: Seen | null | undefined = answered().toSorted(
    (a, b) => Number(b.when) - Number(a.when),
  )[0],
) {
  if (!e) return;
  note(e.o.c.code, [e.o.key, 0, now(), sure(e.when)]);
  doing().done--;
  if (e.g === 1) doing().again--;
  const o = gather().find(x => x.id === e.id) ?? e.o;
  const at = doing().trail.indexOf(e);
  doing().trail[at] = seen(o);
  doing().last = at ? sure(doing().trail[at - 1]).id : null;
  doing().trail = doing().trail.filter(
    (x, n) => n === at || x.g || x.id !== e.id,
  );
  arrive(doing().trail.findIndex(x => x.id === e.id && !x.g));
}

/** Text with **bold** and __underlined__ parts, a line at a time. */
const rich = (text: string, tag = 'p') =>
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
const picture = (name: string, says: string) => {
  const {shots} = sure(on());
  // the same one when the answer shows: a new one would have no size yet
  if (shots.has(name)) return sure(shots.get(name));
  const i = el('img', {alt: says});
  const b = el(
    'button.shot',
    {
      'aria-label': `${says}. Larger, or smaller again.`,
      title: 'Larger, or smaller again',
      onclick: () => {
        b.classList.toggle('large');
      },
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
function inBook(o: Dealt): {
  i: ShownReading;
  page: number;
  marks: Mark[] | null;
  says: string;
} | null {
  const all = o.u.items.filter(
    (i): i is ShownReading => i.type === 'reading' && !i.optional && !!i.file,
  );
  const at = o.card.at;
  const spot1 =
    at &&
    [...o.about, ...all].find(
      x => x.file && at[0] >= x.first && at[0] <= x.last,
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
  const i = o.about.find(x => x.file) ?? all[0];
  return i
    ? {i, page: i.first, marks: null, says: 'Where its section begins'}
    : null;
}
function book() {
  const {o} = sure(on());
  const x = inBook(o);
  if (x) app.open(o.c, x.i, {page: x.page, marks: x.marks});
}
/**
 * Where the book says what one of its questions asks, by the question's ID.
 * Null if that isn't marked.
 */
const spot = (c: Course, u: Unit, id: string) =>
  list?.courses[c.code]?.[u.path]?.cards.find(x => x.id === id)?.at ?? null;
/**
 * When a vid says it, and which of the professor's slides has it (moments.py),
 * if that vid or file is there.
 */
const saidAt = (o: Dealt) => {
  if (!o.card.v) return null;
  const [id, at, words] = o.card.v;
  const i = id && o.u.items.find(x => x.id === id);
  return i ? {i, at, words} : null;
};
const slideOf1 = (o: Dealt) => {
  if (!o.card.p) return null;
  const [name, page, title] = o.card.p;
  // the computer's page is given a file's name, the Android app its path
  const called = (l: ShownLink) =>
    l.name ||
    (typeof l.file === 'string' ? l.file : '')
      .replaceAll('\\', '/')
      .split('/')
      .pop();
  const n = name ? o.u.links.findIndex(l => !l.gone && called(l) === name) : -1;
  return n < 0
    ? null
    : {
        n,
        page,
        title,
        by: sure(o.u.links[n]).by || sure(o.u.links[n]).label,
      };
};
function vid() {
  const {o} = sure(on());
  const x = saidAt(o);
  if (x) app.open(o.c, x.i, {at: x.at});
}
function slide() {
  const {o} = sure(on());
  const x = slideOf1(o);
  if (x) pane.link(o.c.code, o.u.path, x.n, false, x.page);
}
const placeOf = (o: Dealt) =>
  o.about.map(i => i.section).find(s => o.u.fits?.[s]);
const mapped = (o: Dealt) =>
  !!placeOf(o) && o.u.links.some(l => l.kind === 'concept.map' && !l.gone);
/**
 * To its place on the concept map. The flashcard is still here when you come
 * back.
 */
function onMap() {
  const {o} = sure(on());
  const place = placeOf(o);
  const whole = state.big;
  if (sure(state.it?.u).path !== o.u.path) {
    app.show(o.c.code, sideOf(o.u), o.u.path);
  }
  if (whole && shape.roomy) enlarge(false);
  // oxlint-disable-next-line unicorn/no-array-method-this-argument -- the concept map's own
  app.concept.find(place, o.card.id);
}

/**
 * Every place a flashcard comes from, under its answer. Only the ones that are
 * known.
 */
function places(o: Dealt) {
  const v = saidAt(o);
  const b = inBook(o);
  const p = slideOf1(o);
  const f = mapped(o) && sure(o.u.fits)[sure(placeOf(o))];
  const row = (
    id: string,
    kind: string,
    title: string,
    says: string,
    go: () => void,
  ) =>
    el(
      'button.row.place1',
      {
        'data-k': `go.${id}`,
        title: `${title}${hintOf(state.hot, `card.${id}`)}`,
        onclick: go,
      },
      el(`span.kind1.${id}`, kind),
      el('span.what', el('span', title), el('span.soft.small', says)),
      sure(state.hot[`card.${id}`]).length
        ? el(
            'kbd.keys',
            {'aria-hidden': 'true'},
            readKeys(sure(state.hot[`card.${id}`]).slice(0, 1)),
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
  const {o, shown, pick} = sure(on());
  const {card: asked} = o;
  const side = o.card.o;
  // a short one has larger letters, so it fills the flashcard
  const size = (t: string) =>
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
    ...(asked.f ?? []).map(x =>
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
                onclick: () => {
                  reveal(n);
                },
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
      ...(asked.b ?? []).map(x => picture(x, 'A picture for the answer')),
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
function pen(over: HTMLElement) {
  const c = el('canvas', {'aria-hidden': 'true'});
  const me = sure(on());
  let line1: Seen['ink'][number] | null = null;
  let held = false;
  const paint = () => {
    const k = devicePixelRatio;
    const g = sure(c.getContext('2d'));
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
  const at = (e: PointerEvent): [number, number] => {
    const r = over.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  over.append(c);
  over.addEventListener('pointerdown', e => {
    const to = e.target;
    held =
      e.pointerType === 'pen' &&
      !(to instanceof Element && to.closest('button:not(.shot)'));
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
  new ResizeObserver(() => {
    requestAnimationFrame(paint);
  }).observe(over);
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

function card(): Child[] {
  const {scope, how, done, again} = doing();
  const {o, shown, g: said}: Partial<Seen> = on() ?? {};
  const name =
    scope.kind === 'all'
      ? 'Every course'
      : scope.kind === 'group'
        ? `${sure(scope.c).name} ${sure(scope.g).label}`
        : scope.kind === 'topic'
          ? topicName(sure(scope.topic))
          : `${sure(scope.u).label}: ${sure(scope.u).title}`;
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
          ? `${doing().left} left${how === 'ready' ? '' : `, ${HOW[how].toLowerCase()}`}`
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
            onclick: () => {
              undo();
            },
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
        onclick: () => {
          step(-1);
        },
        ...(!doing().at && {disabled: ''}),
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
        onclick: () => {
          step(1);
        },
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
            `${plural(done, 'answer')}${again ? `, ${again} of them Again` : ''}, ${dates.about((now() - doing().began) / 60e3)}.`,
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
            onclick: () => {
              undo(on());
            },
          },
          'Change',
        ),
      )
    : shown
      ? el(
          'div.grades',
          ...([1, 2, 3, 4] satisfies Grade[]).map(g =>
            el(
              `button.btn${g === best ? '.main' : ''}`,
              {
                'data-k': `g${g}`,
                title: `${['', "You couldn't recall it, or were wrong", 'Right, but slow or unsure', 'Right, with some effort', 'Right at once'][g]} (${g}${g === best ? ' or Space' : ''})`,
                onclick: () => {
                  grade(g);
                },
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
              title: readKeys(sure(state.hot['card.show'])),
              onclick: () => {
                reveal();
              },
            },
            card1(o) ? 'Show the answer, or pick one' : 'Show the answer',
          ),
        );
  const quiz = el('div.quiz', {'data-scroll': 'quiz'}, f);
  pen(f);
  return [head, quiz, foot];
}
const card1 = (o: Dealt) => !!o.card.o;

// ---- on the page

function refocus(k: string) {
  if (fit.contains(root)) {
    (
      sure(root).querySelector<HTMLElement>(`[data-k="${k}"]`) ??
      sure(root).querySelector<HTMLElement>('button.main, button')
    )?.focus({preventScroll: true});
  }
}
/** Draw it again. `keep`: the same card, so it stays where it was. */
function draw1(keep?: boolean) {
  if (!root) return;
  const had = root.contains(document.activeElement);
  const k = focused(root);
  const y = root.querySelector('[data-scroll]')?.scrollTop || 0;
  const same = !run && !!root.querySelector('[data-scroll="cards"]');
  root.className = `cal study${run ? ' asks' : ''}`;
  root.replaceChildren(...present(run ? card() : home()));
  if (run && (had || document.activeElement === document.body)) {
    refocus(
      !on()
        ? 'fin'
        : on()?.g
          ? 'after'
          : on()?.shown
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
  const answer = sure(root).querySelector<HTMLElement>('.answer');
  const box = sure(root).querySelector('[data-scroll]');
  if (
    answer &&
    answer.offsetTop + answer.offsetHeight >
      sure(box).scrollTop + sure(box).clientHeight
  ) {
    sure(box).scrollTop = Math.min(
      answer.offsetTop - 60,
      answer.offsetTop + answer.offsetHeight - sure(box).clientHeight + 20,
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
    sure(state.it).tab === 'cards';
  const e = here && on();
  const open = e && e.shown;
  const all = (
    [
      here && answered().length && 'card.undo',
      open && inBook(e.o) && 'card.book',
      open && mapped(e.o) && 'card.map',
      open && saidAt(e.o) && 'card.vid',
      open && slideOf1(e.o) && 'card.slide',
    ] satisfies Array<`card.${string}` | 0 | false | null | undefined>
  ).filter(x => !!x);
  if (told !== String(all)) {
    told = String(all);
    pane.also(all);
  }
}
/** Put it in the panel, as it was. */
function draw(): HTMLElement {
  if (!root) {
    // with a name, Android's reader follows it from the list to the first
    // flashcard
    root = el('div.cal.study', {role: 'group', 'aria-label': 'Flashcards'});
    // a finger's swipe to the side. The pen always writes, and up or down moves
    // the page
    let from: [x: number, y: number] | null = null;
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
      const [x, y] = (
        from ? [e.clientX - from[0], e.clientY - from[1]] : [0, 0]
      ) satisfies [number, number];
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
function menu(): Entry[] {
  const {c, u} = sure(state.it);
  const g = u && c.groups.find(x => x.units.includes(u));
  const all = (
    [
      [{kind: 'all'}, "What's ready"],
      u && [{kind: 'unit', c, u}, u.label],
      g && [{kind: 'group', c, g}, g.label],
    ] satisfies Array<[Scope, string] | null | undefined>
  )
    .filter(x => !!x)
    .map(([s, name]: [Scope, string]) => ({s, name, n: count(scoped(s))}));
  return [
    ...all
      .filter(x => x.n)
      .map((x): Entry => [
        `${x.name}: ${plural(x.n, 'flashcard')}`,
        () => {
          start(x.s, 'ready');
        },
      ]),
    ...(u && cards.extra(inUnit(c, u), 'weak', now()).length
      ? [
          [
            `${u.label}, weakest first`,
            () => {
              start({kind: 'unit', c, u}, 'weak');
            },
          ] satisfies Entry,
        ]
      : []),
    ...(all.some(x => x.n) ? [] : [['None is ready now.'] satisfies Entry]),
  ];
}
/** Study one topic of a chapter, from the course map. */
const topic = (c: Course, u: Unit, name: string) => {
  begin({kind: 'topic', c, u, topic: name});
};

addEventListener('keydown', e => {
  if (!run || !root || !fit.contains(root) || fit.hidden || menus.on) return;
  const has = document.activeElement;
  const k = cardOf(state.hot, keyName(e));
  const it1 = on();
  if (
    (has !== document.body && !fit.contains(has)) ||
    sure(has).tagName === 'SELECT'
  ) {
    return;
  }
  const main1 =
    sure(has).tagName !== 'BUTTON' ||
    /^(show|g\d)$/.test((has instanceof HTMLElement && has.dataset['k']) || '');
  const open1 = it1 && !it1.g;
  const f =
    k === 'show'
      ? main1 &&
        open1 &&
        (() => {
          if (it1.shown) grade(suggested());
          else reveal();
        })
      : k === 'before'
        ? () => {
            step(-1);
          }
        : k === 'after'
          ? () => {
              step(1);
            }
          : /^[1-4]$/.test(String(k)) && open1
            ? () => {
                if (it1.shown) {
                  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the test above: 1 to 4
                  grade(Number(k) as Grade);
                } else if (it1.o.card.o && Number(k) <= it1.o.card.o.length) {
                  reveal(Number(k) - 1);
                }
              }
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
function section(c: Course, u: Unit): Section | null {
  if (broken) {
    // it can't be told whether this chapter has any
    return {
      id: 'deck',
      name: 'Flashcards',
      says: null,
      body: [
        el(
          'div.list.secs',
          el(
            'div.card.deck1',
            el(
              'div.top2',
              icon(ICON),
              el('div.what', el('h3', "The list of flashcards can't be read")),
            ),
            el(
              'div.end',
              el(
                'div.acts',
                el(
                  'button.btn',
                  {
                    'data-k': 'cardsagain',
                    onclick: async () => {
                      study.forget();
                      if (await load()) app.redraw();
                    },
                  },
                  'Try again',
                ),
              ),
            ),
          ),
        ),
      ],
    };
  }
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
                    onclick: () => {
                      begin(here, 'ready');
                    },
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
              onclick: () => {
                begin({kind: 'topic', c, u, topic: x.t});
              },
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
function exam(c: Course, g: Group | undefined) {
  if (broken) {
    return el(
      'button.btn.nextclass',
      {
        'data-k': `xc${c.code}${g?.id ?? ''}`,
        onclick: () => {
          act('cards', true);
        },
      },
      icon(ICON),
      UNREAD,
    );
  }
  const own = g ? inGroup(c, g) : [];
  if (!own.length) return null;
  const s = cards.stand(own, now());
  return el(
    'button.btn.nextclass',
    {
      'data-k': `xc${c.code}${sure(g).id}`,
      title: 'Study its flashcards',
      onclick: () => {
        begin({kind: 'group', c, g});
      },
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
    if (list) void pane.stopped('cards');
  },
  back: end,
  shut: tell,
  drawn: tell,
  acts: {
    'card.undo': () => {
      undo();
    },
    'card.vid': vid,
    'card.book': book,
    'card.slide': slide,
    'card.map': onMap,
  },
  load,
  // one that can't be read is read again, also when it's as old as before
  forget: () => {
    if (broken) stamp = '';
  },
  draw,
  refresh,
  menu,
  section,
  where,
  resume,
  ready,
  broken: () => (broken ? UNREAD : ''),
  exam,
  topic,
  begin,
  spot,
  now: () => run,
};
parts.add(study);

Object.assign(app, {study});

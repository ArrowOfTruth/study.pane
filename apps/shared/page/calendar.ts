// The calendar: the first view beside a chapter, or a screen of its own where
// there's no room for that (map.ts puts it there). A month or a week of every
// course, or of the ones you pick: its classes, quizzes, and exams from
// schedule.md, and the sections and vids you put on a day yourself. Under it is
// the day you picked, the same in both: what's on it at the left, and what's
// still left at the right. Everything on a day is a bar in two colors, the
// course's and that of what it is (style.css). It shows what's left, and never
// says when to do it.
import {apart} from './apart.ts';
import {app, state} from './app.ts';
import {
  groupsOf,
  hours,
  minutesLeft,
  pagesOf,
  plural,
  sectionsOf,
  sidesOf,
  unfinished,
} from './chapters.ts';
import {colors} from './colors.ts';
import {BACK, GO, NEXT, PLAY, el, icon, its as targetOf} from './el.ts';
import {menus} from './menus.ts';
import {enlarge, fit, frame} from './panel.ts';
import {parts} from './parts.ts';
import {shape} from './shape.ts';
import {tools} from './tools.ts';
import * as dates from '../rules/dates.ts';
import {hintOf, keyTip} from '../rules/keys.ts';
import * as rules from '../rules/rules.ts';
import {readOwn, sure} from '../rules/sure.ts';
import type {Child} from './el.ts';
import type {Entry} from './parts.ts';
import type {
  Course,
  Group,
  ShownItem,
  ShownReading,
  ShownVid,
  Side,
  Unit,
} from '../rules/list.ts';

/** A section or a vid. */
type Dated = ShownReading | ShownVid;
/** One of those, with its place. */
interface Own {
  readonly c: Course;
  readonly g: Group;
  readonly u: Unit;
  readonly i: Dated;
  readonly key: string;
}
/** A class on a day. extra: not in the schedule, there for its notes. */
type OnDay = dates.Class & {readonly extra?: boolean};

const two = {month: 'Month', week: 'Week'};
const ON =
  'M6 5.500h12a1.500 1.500 0 0 1 1.500 1.500v11a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18V7A1.500 1.500 0 0 1 6 5.500zM4.500 10h15M8.500 3.500v4M15.500 3.500v4';
const PLUS = 'M12 5.500v13M5.500 12h13';
const TICK = 'M5.500 12.500l4 4 9-9.500';
const SCREEN = 'M4 5h16v11H4zM12 16v3.500M8.500 19.500h7';
// only: the courses you picked to see, by their codes. None: all of them
let view: string =
  localStorage.getItem('calendar') === 'week' ? 'week' : 'month';
let today = dates.iso(new Date());
let day = today;
let only = chosen();
const side = {lec: 'LEC', lab: 'LAB'};
const short = (c: Course) => c.name.split(' ').pop();
const find = (c: Course, path: string) =>
  c.groups.flatMap(g => g.units).find(u => u.path.endsWith(path));
function chosen() {
  try {
    const its = readOwn<string[] | null>(
      localStorage.getItem('calendar.courses') ?? 'null',
    );
    return Array.isArray(its) ? its : [];
  } catch {
    return [];
  }
}
/**
 * The courses that show. One that's finished since doesn't leave the calendar
 * empty.
 */
const seen = () => {
  const its = state.data.courses.filter(c => only.includes(c.code));
  return its.length ? its : state.data.courses;
};
/** Midnight can pass while the pane is open. */
function fresh() {
  const t = dates.iso(new Date());
  if (t !== today) {
    if (day === today) day = t;
    today = t;
  }
}
const every = (): Own[] =>
  state.data.courses.flatMap(c =>
    c.groups.flatMap(g =>
      g.units.flatMap(u =>
        u.items
          .filter(i => i.type === 'vid' || i.type === 'reading')
          .map(i => ({c, g, u, i, key: `${c.code}|${i.id}`})),
      ),
    ),
  );
/**
 * Draw it again. The keyboard stays in it, on the day if what it was on is
 * gone.
 */
function again() {
  const had = fit.contains(document.activeElement);
  void frame();
  if (had && !fit.contains(document.activeElement)) {
    (
      fit.querySelector<HTMLElement>(`[data-k="d${day}"]`) ??
      fit.querySelector<HTMLElement>('.calhead button')
    )?.focus({preventScroll: true});
  }
}
/**
 * Put something on a day, or take it off. One of a course that doesn't show
 * brings its course along, or it would seem lost.
 */
const put = async (key: string, to: string | null) => {
  const code = sure(key.split('|')[0]);
  if (to && !seen().some(c => c.code === code)) keep([...only, code]);
  return pane.plan(key, to);
};

// ---- in a few words

/** "Ch 18, 28", "Ex 5-6", or a class's first word: "Review". */
function brief(x: OnDay) {
  if (!x.units.length) {
    return (/^Ex [\d, -]*\d/.exec(x.title) ??
      /^[^\s,;:]+/.exec(x.title) ?? [''])[0];
  }
  const all = x.units.map(
    p =>
      find(x.c, p)?.label ||
      p.replace(
        /^.*\/(\w)(\w)\./,
        (_m, a: string, b: string) => `${a.toUpperCase()}${b} `,
      ),
  );
  return [all[0], ...all.slice(1).map(l => l.replace(/^\D+/, ''))].join(', ');
}
/** "18-4", "Ex 27, 1", or "Lark 2". */
function name({u, i}: Own) {
  if (i.type === 'reading') {
    return /^\d/.test(i.section)
      ? i.section
      : `${u.label}, ${i.section.replace(/^Activity /, '')}`;
  }
  const m = sure(/^(.*?)(?:(?:, part (\d+))|[,:] .*)?$/.exec(i.title));
  return `${sure(m[1]).split(' ').pop()}${m[2] ? ` ${m[2]}` : ''}`;
}
const size = (i: Dated) =>
  i.type === 'reading'
    ? pagesOf(i)
    : i.done
      ? 'Watched'
      : i.share > 0
        ? `${hours(minutesLeft(i))} left`
        : i.minutes
          ? hours(i.minutes)
          : '';
const time = (x: OnDay) => (x.time || '').replace(/-.*/, '');
const ends = (x: OnDay) => (x.time || '').replaceAll(/^[^-]*|( [AP]M)?$/g, '');
const room = (x: OnDay) => (x.room || '').split(' ').pop();
const plainly = (s: string) => s.toLowerCase().replaceAll(/\bthe /g, '');
const quizzes = (xs: readonly OnDay[]) => {
  const n = xs.flatMap(x => (x.quiz ? [sure(/\d+/.exec(x.quiz))[0]] : []));
  return n.length
    ? `Quiz ${n.toSorted((a, b) => Number(a) - Number(b)).join(', ')}`
    : '';
};

/**
 * What's on a day: a bar in two colors with a black line between them, the
 * course by its number, then what it is. On a phone the number has no room, and
 * its color stays.
 */
const bar = (kind: string, c: Course, ...says: Child[]) =>
  el(
    `span.entry.${kind}`,
    {'data-course': colors.of(state.data.courses)[c.code]},
    el('b.co', short(c)),
    ' ',
    el('span.words1', ...says),
  );
/** "Practical 1", which is "Prac 1" where a day is narrow. */
const test = (t: string) =>
  t
    .replace(/ (?=\d)/, '\u00A0')
    .split('tical')
    .flatMap((x, n) => (n ? [el('i', 'tical'), x] : [x]));
const aloud = (says: string) => el('span.aloud', says);
/**
 * A bar in the month, with what a screen reader says besides what's on it: ",
 * KITE 101 LEC Ch 18". So a day is called what's seen on it, in that order.
 */
function told(its: HTMLElement, c: Course, kind = '', after = '') {
  its.prepend(aloud(`, ${c.name.slice(0, -sure(short(c)).length)}`));
  if (kind) its.lastChild?.before(aloud(`${kind} `));
  if (after) its.append(aloud(`, ${after}`));
  return its;
}
const sort = (i: Dated) =>
  i.done ? 'done' : i.type === 'vid' ? 'vid' : 'read';

/**
 * Yellow for what to read next, orange for the vid to go on with, green for
 * what's completed: the same as in the chapter.
 */
let next: ShownItem | null = null;
let film: ShownItem | null | undefined = null;
const kind = (i: Dated) =>
  i.done ? 'done' : i === next ? 'now' : i === film ? 'film' : '';

/**
 * "Exam 1 in 9 days, about 1 h a day", for an exam or practical of a course.
 * Nothing when it has no date.
 */
function until(c: Course, g: Group): string {
  fresh();
  const t = dates.tests([c]).find(x => x.id === g.id);
  if (!t) return '';
  const n = dates.between(today, t.day);
  return n < 0
    ? `${g.label} was ${dates.say(t.day, {month: 'short', day: 'numeric'})}`
    : [
        `${g.label} ${dates.days(n)}`,
        dates.aDay(dates.left(g.units), today, t.day),
      ]
        .filter(Boolean)
        .join(', ');
}

// ---- going around

function pick(d: string, focus?: boolean) {
  day = d;
  again();
  if (focus) {
    const to = fit.querySelector<HTMLElement>(`[data-k="d${d}"]`);
    to?.focus({preventScroll: true});
    // where a bar lies over the bottom (style.css), the day isn't left under
    // it. After draw() has put the scrolling back
    queueMicrotask(() => {
      const its = to?.closest('.cal');
      if (its && getComputedStyle(its).scrollPaddingBottom !== 'auto') {
        to?.scrollIntoView({block: 'nearest'});
      }
    });
  }
}
function turn(n: number) {
  day = view === 'week' ? dates.plus(day, 7 * n) : dates.nextMonth(day, n);
  again();
}
function now1() {
  day = today;
  again();
}
function show(v: string) {
  view = v;
  localStorage.setItem('calendar', v);
  again();
}
/** To a day from under the calendar, with its name in sight. */
function go(d: string) {
  pick(d);
  fit.querySelector('.dayrow')?.scrollIntoView({block: 'nearest'});
}
/** The arrow keys, from day to day. */
const steps = (d: string) => ({
  onkeydown: (e: KeyboardEvent) => {
    const by: Partial<Record<string, number>> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const n = by[e.key];
    if (n) {
      e.preventDefault();
      pick(dates.plus(d, n), true);
    }
  },
});

function keep(codes: readonly string[]) {
  only = codes.filter(
    (c, n) =>
      codes.indexOf(c) === n && state.data.courses.some(x => x.code === c),
  );
  localStorage.setItem('calendar.courses', JSON.stringify(only));
}
/**
 * Which courses show: all, or the ones you pick, as many as you want. With the
 * last one off, it's all of them again.
 */
function filter() {
  if (state.data.courses.length < 2) return null;
  const on = (c: Course) => only.includes(c.code);
  const none = !state.data.courses.some(x => on(x));
  const turns = (f: () => void) => () => {
    f();
    again();
  };
  return el(
    'div.filter',
    {role: 'group', 'aria-label': 'Courses that show'},
    el(
      'button.btn',
      {
        'data-k': 'byall',
        'aria-pressed': none,
        title: `Every course${hintOf(state.hot, 'calcourse')}`,
        onclick: turns(() => keep([])),
      },
      'All',
    ),
    ...state.data.courses.map(c =>
      el(
        'button.btn',
        {
          'data-k': `by${c.code}`,
          'data-course': colors.of(state.data.courses)[c.code],
          'aria-pressed': on(c),
          onclick: turns(() =>
            keep(on(c) ? only.filter(x => x !== c.code) : [...only, c.code]),
          ),
        },
        el('i'),
        c.name,
      ),
    ),
  );
}
/**
 * Its key: the first course by itself, then the next, then all of them again.
 */
function nextCourse() {
  const first = state.data.courses.findIndex(c => only.includes(c.code));
  const c = state.data.courses[first + 1];
  keep(c ? [c.code] : []);
  again();
}

/** Drag a section or a vid onto a day, from the chapter too. */
const drags = <E extends HTMLElement>(e: E, key: string) =>
  Object.assign(e, {
    draggable: true,
    ondragstart: (ev: DragEvent) => {
      const data = sure(ev.dataTransfer);
      data.setData('text/plain', key);
      data.effectAllowed = 'move';
      ev.stopPropagation();
    },
  });
const takes = <E extends HTMLElement>(e: E, d: string) =>
  Object.assign(e, {
    ondragover: (ev: DragEvent) => {
      ev.preventDefault();
      e.classList.add('drop');
    },
    ondragleave: () => {
      e.classList.remove('drop');
    },
    ondrop: (ev: DragEvent) => {
      ev.preventDefault();
      e.classList.remove('drop');
      const key = sure(ev.dataTransfer).getData('text/plain');
      if (every().some(o => o.key === key)) void put(key, d);
    },
  });
addEventListener('keydown', e => {
  if (
    menus.on ||
    !fit.querySelector('.cal') ||
    !(state.big || fit.contains(document.activeElement)) ||
    e.ctrlKey ||
    e.altKey ||
    e.metaKey
  ) {
    return;
  }
  const does: Partial<Record<string, () => void>> = {
    PageUp: () => {
      turn(-1);
    },
    PageDown: () => {
      turn(1);
    },
    Home: now1,
  };
  const f = does[e.key];
  if (f) {
    e.preventDefault();
    f();
  }
});

// ---- what is on a day

/**
 * A section or a vid you put on a day. The arrow keys move it to the day before
 * or after.
 */
function own(o: Own) {
  const {c, u, i, key} = o;
  const k = kind(i);
  const by: Partial<Record<string, number>> = {ArrowLeft: -1, ArrowRight: 1};
  return drags(
    el(
      `div.own${k ? `.${k}` : ''}`,
      {
        tabindex: 0,
        'data-k': `w${key}`,
        role: 'group',
        'aria-label': `${c.name}, ${name(o)}: ${i.title}. Left and right arrow move it a day.`,
        onkeydown: async (e: KeyboardEvent) => {
          const n = by[e.key];
          if (!n || !i.planned) return;
          e.preventDefault();
          day = dates.plus(i.planned, n);
          await put(key, day);
          fit
            .querySelector<HTMLElement>(`[data-k="w${CSS.escape(key)}"]`)
            ?.focus();
        },
      },
      el(
        'label.tick',
        el('input', {
          type: 'checkbox',
          checked: !!i.done,
          'data-k': `ct${key}`,
          'aria-label': `Completed: ${name(o)}`,
          onchange: e => pane.mark(key, targetOf(e, HTMLInputElement).checked),
        }),
      ),
      el(
        'button.what',
        {
          'data-k': `co${key}`,
          title: `${u.label}: ${i.title}`,
          onclick: () => {
            app.open(c, i);
          },
        },
        bar(sort(i), c, name(o)),
        i.type === 'vid' && !i.title.includes(': ')
          ? null
          : el(
              'span.t',
              i.title.replace(/^[^:]{1,20}: /, i.type === 'vid' ? '' : '$&'),
            ),
        el('span.small.num', size(i)),
      ),
      el(
        'button.btn.icon',
        {
          'data-k': `cm${key}`,
          'aria-label': `Move ${name(o)} to another day`,
          title: 'Move it to another day',
          onclick: () => {
            move(key);
          },
        },
        icon(ON),
      ),
    ),
    key,
  );
}

/**
 * A class under the calendar, a card of its own: a band across its top like its
 * bar in the month, what it covers, its buttons, each section at its page, and
 * the professor's slides.
 */
function covers(x: OnDay, d: string) {
  const {c} = x;
  const units = x.units.map(p => find(c, p)).filter(u => u !== undefined);
  const k = `${c.code}${x.side}`;
  const book = (u: Unit) =>
    `${x.side === 'lab' ? 'Lab manual' : 'Txtbk'}, ${u.label}`;
  const card = (type: string, says: string, ...its: Child[]) =>
    el(
      'section.class2',
      el(
        `div.entry.band.${type}`,
        {'data-course': colors.of(state.data.courses)[c.code]},
        el('b.co', c.name),
        ' ',
        el(
          'span.words1',
          el('b', says),
          ' ',
          el('span.num', [x.time, room(x)].filter(Boolean).join(', ')),
        ),
      ),
      x.quiz ? el('p.quiz2', x.quiz) : null,
      ...its,
    );
  if (x.test) {
    const g = c.groups.find(y => y.id === x.id);
    const cards = app.study.exam(c, g);
    return card(
      'test',
      x.test,
      x.title !== x.test || cards
        ? el('div.in2', x.title !== x.test ? el('h3', x.title) : null, cards)
        : null,
      ...(g ? g.units.filter(u => !u.notTested) : []).map(u =>
        el(
          'button.row.line',
          {
            'data-k': `t${c.code}${u.path}`,
            onclick: () => {
              leave(c, x.side, u);
            },
          },
          el('strong.num', u.label),
          el('span.t', u.title),
          el('span.soft.num', rules.counts(u).join(' of ')),
        ),
      ),
    );
  }
  const firsts = units
    .map((u): [Unit, ShownReading[]] => [u, sectionsOf(u)])
    .filter(([, its]) => its.length);
  const none: Unit[] = [];
  const slides = units.flatMap(u => {
    const its = u.links
      .map((l, n) => ({l, n}))
      .filter(({l}) => l.kind === 'lecture' && !l.gone);
    if (!its.length) none.push(u);
    return its.map(({l, n}) =>
      el(
        'button.row.line',
        {
          'data-k': `p${k}${u.path}${n}`,
          onclick: () => pane.link(c.code, u.path, n),
        },
        icon(SCREEN),
        el('span.t', l.label),
      ),
    );
  });
  return card(
    x.side,
    side[x.side],
    el(
      'div.in2',
      x.extra
        ? null
        : el('h3', units.length ? units.map(u => u.title).join('; ') : x.title),
      units.length &&
        !plainly(x.title)
          .split('; ')
          .every(p => units.some(u => plainly(u.title).includes(p)))
        ? el('p.soft', x.title)
        : null,
      el(
        'div.acts',
        app.notes.button(c, x.side, d),
        ...firsts.map(([u, [i]]) =>
          i?.file
            ? el(
                'button.btn.main',
                {
                  'data-k': `b${k}${u.path}`,
                  title: 'Open the book there',
                  onclick: () => {
                    app.open(c, i, {page: i.first});
                  },
                },
                icon(GO),
                book(u),
              )
            : el('span.soft', book(u)),
        ),
      ),
    ),
    ...firsts.flatMap(([u, its]) => [
      firsts.length > 1 ? el('p.unit2', `${u.label}: ${u.title}`) : null,
      ...its.map(i =>
        el(
          i.file ? 'button.row.line' : 'div.row.line',
          {
            'data-k': `s${k}${i.id}`,
            title: `Open the book at ${pagesOf(i)}`,
            ...(i.file
              ? {
                  onclick: () => {
                    app.open(c, i, {page: i.first});
                  },
                }
              : {}),
          },
          el('strong.num', i.section.replace(/^Activity /, '')),
          el('span.t', i.title),
          el('span.soft.num', i.printed),
        ),
      ),
    ]),
    ...slides,
    ...none.map(u =>
      el(
        'p.row.line.soft.missrow',
        {'data-add': `${u.path}|slides`},
        icon(SCREEN),
        el(
          'span.t',
          `${c.dates?.by || 'The professor'}'s slides${units.length > 1 ? ` for ${u.label}` : ''}: not added yet`,
        ),
        app.adding.button(c, u, 'slides'),
      ),
    ),
  );
}
/** To a chapter, from an exam's list of them. */
function leave(c: Course, s: Side, u: Unit) {
  if (!shape.roomy) enlarge(false);
  app.show(c.code, s, u.path);
}

/**
 * Under the calendar, the day you picked. Where it's wide enough, in two
 * halves: what's yours and the classes at the left, and what's still left at
 * the right.
 */
function whole(d: string, all: readonly Own[]) {
  const {classes, off} = dates.on(seen(), d);
  const its = all.filter(o => o.i.planned === d);
  // notes of a class that isn't in the schedule
  const extra = seen().flatMap(c =>
    (['lec', 'lab'] satisfies Side[])
      .filter(
        s =>
          app.notes.has(c, s, d) &&
          !classes.some(x => x.c === c && x.side === s && !x.test),
      )
      .map(s => ({c, side: s, units: [], title: '', extra: true})),
  );
  const after =
    classes.length || off
      ? null
      : seen()
          .flatMap(c =>
            (c.dates ?? {days: []}).days
              .filter(x => !x.off && x.day > d)
              .map(x => x.day),
          )
          .toSorted()[0];
  return el(
    'div.whole.under2',
    el(
      'div.dayrow',
      el('h2', dates.long(d)),
      el(
        'button.btn.icon',
        {
          'data-k': `a${d}`,
          'aria-label': `Put something on ${dates.long(d)}`,
          title: 'Put a section or a vid here',
          onclick: () => {
            choose(d);
          },
        },
        icon(PLUS),
      ),
      el(
        'span.soft',
        d === today
          ? 'Today'
          : dates
              .days(dates.between(today, d))
              .replace(/^in -(\d+) days$/, (_m, n: string) =>
                n === '1' ? 'yesterday' : `${n} days ago`,
              ),
      ),
    ),
    el(
      'div.day1',
      off ? el('p', off) : null,
      ...its.map(x => own(x)),
      ...[...classes, ...extra].map(x => covers(x, d)),
      after
        ? el(
            'button.btn.nextclass',
            {
              'data-k': 'nextclass',
              onclick: () => {
                pick(after);
              },
            },
            `Next class: ${dates.short(after)}`,
            icon(NEXT),
          )
        : null,
    ),
    stillLeft(),
  );
}

// ---- the month, the week, and what's still left

/** The kinds of things there are on a day, in the order they stand in. */
// classes by when they begin
const KINDS = {
  off: 0,
  test: 1,
  quiz1: 2,
  read: 3,
  vid: 4,
  lec: 5,
  lab: 5,
  done: 6,
};
type Kind = keyof typeof KINDS;

function monthOf(all: readonly Own[]) {
  const weeks = dates.month(day);
  const label = (d: string) => dates.say(d, {weekday: 'short'});
  const cell = (d: string) => {
    const {classes, off} = dates.on(seen(), d);
    const its = all.filter(o => o.i.planned === d);
    const noted = (x: OnDay) => app.notes.has(x.c, x.side, d);
    const byCourse = [...new Set(classes.map(x => x.c))]
      .map((c): [Course, string] => [
        c,
        quizzes(classes.filter(x => x.c === c)),
      ])
      .filter(([, q]) => q);
    const no = `${Number(d.slice(8))}`;
    const on = (
      [
        off && [
          'off',
          el('span.entry.off', aloud(', '), el('span.words1', off)),
        ],
        ...classes.map((x): [Kind, HTMLElement] =>
          x.test
            ? ['test', told(bar('test', x.c, ...test(x.test)), x.c)]
            : [x.side, told(bar(x.side, x.c, brief(x)), x.c, side[x.side])],
        ),
        ...byCourse.map(([c, q]): [Kind, HTMLElement] => [
          'quiz1',
          told(bar('quiz1', c, q.replace(/ (?=\d)/, '\u00A0')), c),
        ]),
        ...its.map((o): [Kind, HTMLElement] => [
          sort(o.i),
          told(
            bar(sort(o.i), o.c, name(o)),
            o.c,
            '',
            o.i.done ? 'completed' : '',
          ),
        ]),
      ] satisfies Array<'' | [Kind, HTMLElement]>
    ).filter(x => !!x);
    on.sort((x, y) => KINDS[x[0]] - KINDS[y[0]]);
    return takes(
      el(
        `button.day${d.slice(0, 7) !== day.slice(0, 7) ? '.out' : ''}${d === today ? '.today' : ''}`,
        {
          'data-k': `d${d}`,
          'data-day': d,
          'aria-pressed': d === day,
          onclick: () => {
            pick(d);
          },
          ...steps(d),
        },
        aloud(dates.long(d).slice(0, -no.length)),
        el('span.no.num', no),
        el('span.entries', ...on.map(([, e]) => e), el('span.entry.more', '')),
        classes.some(x => noted(x)) && aloud(', with notes'),
      ),
      d,
    );
  };
  const grid = el(
    'div.grid',
    {
      role: 'group',
      'aria-label': dates.say(day, {month: 'long', year: 'numeric'}),
    },
    ...sure(weeks[0]).map(d =>
      el(
        'span.name',
        el('span', label(d)),
        el('abbr', {'aria-hidden': 'true'}, label(d)[0]),
      ),
    ),
    ...weeks.flat().map(x => cell(x)),
  );
  // the days' names: they're as wide as the month, and unlike it aren't made
  // higher or lower by crowd()
  new ResizeObserver(() => {
    crowd(grid);
  }).observe(sure(grid.firstElementChild));
  return el(`div.wholemonth${weeks.length > 5 ? '.six' : ''}`, grid);
}
/**
 * Each week is as high as its fullest day needs, up to a limit (style.css), so
 * the day you pick isn't pushed out of sight by empty ones. A day shows as many
 * of its lines as it has room for, whole ones, and says how many more there
 * are. All of them are under the month when you pick the day.
 */
function crowd(grid: HTMLElement) {
  const boxes = [...grid.querySelectorAll<HTMLElement>('.entries')].map(
    box => ({
      box,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- el() made each of them
      its: [...(box.children as HTMLCollectionOf<HTMLElement>)].slice(0, -1),
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the line that says how many more
      more: box.lastChild as HTMLElement,
    }),
  );
  for (const {its, more} of boxes) {
    more.textContent = '0 more';
    for (const e of [...its, more]) {
      e.hidden = false;
    }
  }
  // room: how high its lines may be, once the weeks have their heights
  interface Size {
    over: number;
    ends: number[];
    line: number;
    room?: number;
  }
  const sizes = boxes.map(({box, its, more}): Size => ({
    over:
      box.offsetTop + 7 /* the day's own edge and what's under its last bar */,
    ends: its.map(e => e.offsetTop + e.offsetHeight - box.offsetTop),
    line: more.offsetHeight + 2,
  }));
  const needs: number[] = [];
  for (const [n, x] of sizes.entries()) {
    const w = Math.floor(n / 7);
    needs[w] = Math.max(needs[w] || 0, x.over + (x.ends.at(-1) || 0));
  }
  grid.style.setProperty(
    '--weeks',
    needs.map(n => `clamp(50px, ${Math.ceil(n)}px, var(--week))`).join(' '),
  );
  for (const [n, {box}] of boxes.entries()) {
    sure(sizes[n]).room = box.clientHeight;
  }
  for (const [n, {its, more}] of boxes.entries()) {
    const {room: height = 0, ends: bottoms, line} = sure(sizes[n]);
    const all = !bottoms.length || sure(bottoms.at(-1)) <= height;
    const fits = all
      ? its.length
      : Math.max(0, bottoms.findLastIndex(e => e + line <= height) + 1);
    for (const [k, e] of its.entries()) {
      e.hidden = k >= fits;
    }
    more.hidden = all;
    more.replaceChildren(
      aloud(', '),
      `${its.length - fits} more`,
      aloud(
        its
          .slice(fits)
          .map(e => e.textContent)
          .join(''),
      ),
    );
  }
}

/**
 * A class in the week. In a column it's a small card with a band like its bar,
 * and in a row (a phone, style.css) only bars: what's in .row2 shows only
 * there, and what's in .col2 only in a column.
 */
const lesson = (x: OnDay, d: string) =>
  el(
    'button.lesson',
    {
      'data-k': `l${d}${x.c.code}${x.side}`,
      title: x.title,
      onclick: () => {
        pick(d);
      },
    },
    ...(x.quiz
      ? [
          bar('quiz1', x.c, x.quiz.split(',')[0], ' ', el('span.num', time(x))),
        ].map(e => {
          e.classList.add('row2');
          return e;
        })
      : []),
    bar(
      x.side,
      x.c,
      el('span', side[x.side], el('span.row2', `, ${brief(x)}`)),
      ' ',
      el('span.num.row2', [time(x), room(x)].filter(Boolean).join(', ')),
    ),
    el(
      'span.in2.col2',
      el('strong', brief(x)),
      el('span.t', x.title),
      el(
        'span.soft.small.num',
        el('span', time(x), el('i', ends(x))),
        ' ',
        el('span', room(x)),
      ),
    ),
    x.quiz ? el('span.quiz2.col2', x.quiz.split(',')[0]) : null,
  );
const weekOf = (all: readonly Own[]) =>
  el(
    'div.days',
    ...dates.week(day).map(d => {
      const {classes, off} = dates.on(seen(), d);
      const its = all.filter(o => o.i.planned === d);
      return takes(
        el(
          `section.oneday${d === today ? '.today' : ''}${d === day ? '.picked' : ''}`,
          {
            'data-day': d,
            onclick: e => {
              const on = e.target;
              if (!(on instanceof Element && on.closest('button'))) pick(d);
            },
          },
          el(
            'button.dayname',
            {
              'data-k': `d${d}`,
              'aria-pressed': d === day,
              'aria-label': dates.long(d),
              onclick: () => {
                pick(d);
              },
              ...steps(d),
            },
            el('span.soft', dates.say(d, {weekday: 'short'})),
            ' ',
            el('b.no.num', `${Number(d.slice(8))}`),
          ),
          el(
            'div.its2',
            off ? el('span.entry.off', el('span.words1', off)) : null,
            ...classes.map(x =>
              x.test ? bar('test', x.c, ...test(x.test)) : lesson(x, d),
            ),
            ...its.map(o => drags(bar(sort(o.i), o.c, name(o)), o.key)),
          ),
        ),
        d,
      );
    }),
  );

/**
 * Every exam and practical ahead, each course by itself: its date, how many
 * days that is, and what's still left before it. Then the breaks.
 */
function stillLeft() {
  const all = dates.tests(seen()).filter(t => t.day >= today);
  const when = (d: string) => dates.say(d, {month: 'short', day: 'numeric'});
  const far = (d: string) => Math.max(0, dates.between(today, d));
  const breaks = [
    ...new Set(
      seen().flatMap(c =>
        (c.dates ?? {days: []}).days
          .filter(d => d.off && (d.to ?? '') >= today)
          .map(d => `${d.day}|${d.to}|${d.off}`),
      ),
    ),
  ]
    .toSorted()
    .map(b => b.split('|'));
  if (!all.length && !breaks.length) return null;
  const row = (
    says: Child,
    k: string,
    d: string,
    date: string,
    what?: string,
  ) =>
    el(
      'button.left3',
      {
        'data-k': k,
        onclick: () => {
          go(d);
        },
      },
      says,
      ' ',
      el('span.soft.num', date),
      ' ',
      el('b.num', {title: dates.days(far(d))}, `${far(d)}`),
      what ? el('span.soft.small.num', what) : null,
    );
  const exam = (t: dates.Test) => {
    const g = t.c.groups.find(x => x.id === t.id);
    const its = g && dates.left(g.units);
    const what =
      its &&
      [
        its.sections && plural(its.sections, 'section'),
        its.film >= 1 &&
          `${its.film < 60 ? hours(its.film) : `${(its.film / 60).toFixed(1).replace('.0', '')} h`} of vids`,
        dates.aDay(its, today, t.day),
      ]
        .filter(Boolean)
        .join(', ');
    return row(
      el('strong', t.test),
      `e${t.c.code}${t.id}`,
      t.day,
      when(t.day),
      what ||
        (g && g.units.some(u => !u.notTested && u.items.length)
          ? 'Nothing left'
          : ''),
    );
  };
  return el(
    'section.left2',
    el(
      'div.left3.over5',
      el('h2', 'Still left'),
      ' ',
      el('span.small.soft', 'Date'),
      ' ',
      el('span.small.soft', 'Days'),
    ),
    ...seen()
      .map((c): [Course, dates.Test[]] => [c, all.filter(t => t.c === c)])
      .filter(([, its]) => its.length)
      .map(([c, its]) =>
        el(
          'div.group2',
          el(
            'h3',
            {'data-course': colors.of(state.data.courses)[c.code]},
            el('i'),
            c.name,
          ),
          ...its.map(x => exam(x)),
        ),
      ),
    breaks.length
      ? el(
          'div.group2.breaks',
          ...breaks.map(([d = '', to = '', off = '']) =>
            row(
              el('span', off),
              `f${d}${off}`,
              d,
              when(d) +
                (to !== d
                  ? `–${to.slice(0, 7) === d.slice(0, 7) ? Number(to.slice(8)) : when(to)}`
                  : ''),
            ),
          ),
        )
      : null,
  );
}

/** The calendar as it is now, for the panel. */
function draw(): HTMLElement {
  fresh();
  const was = [
    ...fit.querySelectorAll<HTMLElement>(
      '.cal[data-scroll], .cal [data-scroll]',
    ),
  ].map((e): [string | undefined, number] => [
    e.dataset['scroll'],
    e.scrollTop,
  ]);
  next = state.now && rules.current(sectionsOf(state.now));
  film =
    unfinished()?.i ??
    (state.now && rules.current(state.now.items.filter(i => i.type === 'vid')));
  const planned = every().filter(o => o.i.planned && seen().includes(o.c));
  const week = dates.week(day);
  const shown = view === 'month' ? dates.month(day).flat() : week;
  // only what's still to come can change
  const tentative = seen().some(
    c =>
      c.dates?.tentative &&
      c.dates.days.some(d => d.day >= today && shown.includes(d.day)),
  );
  const month = (d: string) => dates.say(d, {month: 'long'});
  const title =
    view === 'month'
      ? dates.say(day, {month: 'long', year: 'numeric'})
      : week.includes(today) && !(state.big && shape.roomy)
        ? 'This week'
        : `${month(sure(week[0]))} ${Number(sure(week[0]).slice(8))} to ${month(sure(week[6])) === month(sure(week[0])) ? '' : `${month(sure(week[6]))} `}${Number(sure(week[6]).slice(8))}`;
  const step = (d: string, n: number, says: string) =>
    el(
      'button.btn.icon',
      {
        'data-k': `turn${n}`,
        'aria-label': says,
        title: `${says} (${n < 0 ? 'Page Up' : 'Page Down'})`,
        onclick: () => {
          turn(n);
        },
      },
      icon(d),
    );
  const seg = el(
    'div.either',
    {role: 'group', 'aria-label': 'The calendar shows'},
    ...Object.entries(two).map(([v, text]) =>
      el(
        'button.btn',
        {
          'aria-pressed': view === v,
          'data-k': `v${v}`,
          title: `Month or week${hintOf(state.hot, 'calview')}`,
          onclick: () => {
            show(v);
          },
        },
        text,
      ),
    ),
    el('button.btn.phone', {'data-k': 'today2', onclick: now1}, 'Today'),
  );
  const head = parts.head(
    'calendar',
    tentative
      ? 'Dates are tentative'
      : seen().length === state.data.courses.length
        ? 'Every course'
        : seen()
            .map(c => c.name)
            .join(', '),
    title,
    step(BACK, -1, `The ${view} before`),
    el(
      'button.btn',
      {'data-k': 'today', title: 'Today (Home)', onclick: now1},
      'Today',
    ),
    step(NEXT, 1, `The next ${view}`),
    seg,
  );
  const cal = el(
    `div.cal.${view}`,
    {'data-scroll': `all${view}`},
    head,
    filter(),
    el(
      'div.calbody',
      {'data-scroll': view},
      view === 'month' ? monthOf(planned) : weekOf(planned),
      el('div.under', whole(day, planned)),
    ),
  );
  queueMicrotask(() => {
    for (const [k, y] of was) {
      const e = [
        cal,
        ...cal.querySelectorAll<HTMLElement>('[data-scroll]'),
      ].find(x => x.dataset['scroll'] === k);
      if (e) e.scrollTop = y;
    }
    menus.fill();
  });
  return cal;
}
/** To a day, from the notes of a class on it. */
function at(d: string) {
  if (apart.away('calendar', 'day', d)) return;
  day = d;
  tools.open('calendar');
}

// ---- putting something on a day

/** Move a section or a vid to another day, or take it off. */
function move(key: string) {
  const get = () => sure(every().find(o => o.key === key));
  const first = get().i.planned;
  let to = first ? dates.plus(first, 1) : today;
  let shown = to;
  menus.ask(() => {
    const o = get();
    const on = o.i.planned;
    const tests = dates.tests(state.data.courses);
    const step = (d: string, n: number, says: string) =>
      el(
        'button.btn.icon',
        {
          'data-k': `mt${n}`,
          'aria-label': says,
          title: says,
          onclick: () => {
            shown = dates.nextMonth(shown, n);
            menus.fill();
          },
        },
        icon(d),
      );
    return [
      el('h2', on ? `Move ${name(o)}` : `Put ${name(o)} on a day`),
      el('p.soft', on ? `Now on ${dates.long(on)}` : o.i.title),
      el(
        'div.over3',
        step(BACK, -1, 'The month before'),
        el('h3', dates.say(shown, {month: 'long', year: 'numeric'})),
        step(NEXT, 1, 'The next month'),
      ),
      el(
        'div.small3',
        ...sure(dates.month(shown)[0]).map(d =>
          el('span.soft', dates.say(d, {weekday: 'short'})[0]),
        ),
        ...dates
          .month(shown)
          .flat()
          .map(d => {
            const t = tests.find(x => x.day === d);
            return el(
              `button.num${d.slice(0, 7) !== shown.slice(0, 7) ? '.out' : ''}${d === on ? '.on' : ''}`,
              {
                'data-k': `md${d}`,
                'aria-pressed': d === to,
                'aria-label':
                  dates.long(d) + (t ? `, ${t.c.name} ${t.test}` : ''),
                onclick: () => {
                  to = d;
                  menus.fill();
                },
                ondblclick: () => {
                  void put(key, d);
                  menus.close();
                },
              },
              `${Number(d.slice(8))}`,
              t
                ? el('small', t.test.startsWith('Exam') ? 'exam' : 'lab')
                : null,
            );
          }),
      ),
      el(
        'div.end2',
        on
          ? el(
              'button.btn',
              {
                'data-k': 'off',
                onclick: () => {
                  void put(key, null);
                  menus.close();
                },
              },
              'Take it off',
            )
          : null,
        el(
          'button.btn.main',
          {
            'data-k': 'to',
            onclick: () => {
              void put(key, to);
              menus.close();
            },
          },
          icon('M5 12h14M13 6l6 6-6 6'),
          dates.short(to),
        ),
      ),
      el(
        'p.soft.small.keys',
        `Or drag it${keyTip('') && ', or press ← or →'} to move it a day.`,
      ),
    ];
  });
}

/** Choose sections and vids for a day, from any chapter. */
function choose(d: string) {
  const places = state.data.courses.flatMap(c =>
    sidesOf(c).flatMap(s =>
      groupsOf(c, s).flatMap(g =>
        g.units.map(u => ({
          c,
          s,
          id: `${c.code}|${u.path}`,
          text: `${u.label}: ${u.title}`,
        })),
      ),
    ),
  );
  const path = state.now?.path;
  let from =
    (path &&
      (
        places.find(p => p.id === `${state.it?.c.code}|${path}`) ??
        places.find(p => p.id.endsWith(`|${path}`))
      )?.id) ||
    places[0]?.id;
  menus.ask(() => {
    const all = every().filter(
      o =>
        `${o.c.code}|${o.u.path}` === from &&
        !(o.i.type === 'reading' && o.i.optional) &&
        (!o.i.done || o.i.planned === d),
    );
    const groups = [...new Set(places.map(p => `${p.c.name} ${side[p.s]}`))];
    const pickFrom = el(
      'select',
      {
        'aria-label': 'Chapter',
        'data-k': 'from',
        onchange: e => {
          from = targetOf(e, HTMLSelectElement).value;
          menus.fill();
        },
      },
      ...groups.map(g => {
        const e = el('optgroup', {label: g});
        e.append(
          ...places
            .filter(p => `${p.c.name} ${side[p.s]}` === g)
            .map(p => el('option', {value: p.id}, p.text)),
        );
        return e;
      }),
    );
    pickFrom.value = from ?? '';
    return [
      el('h2', `Put on ${dates.short(d)}`),
      pickFrom,
      el(
        'div.pickfrom',
        ...all.map(o => {
          const here = o.i.planned === d;
          return el(
            'button.row.line',
            {
              'aria-pressed': here,
              'data-k': `f${o.key}`,
              onclick: async () => put(o.key, here ? null : d),
            },
            here ? icon(TICK) : icon(o.i.type === 'vid' ? PLAY : PLUS),
            el(
              'strong.num',
              o.i.type === 'vid' ? '' : o.i.section.replace(/^Activity /, ''),
            ),
            el('span.t', o.i.title),
            el(
              'span.soft.num',
              o.i.planned && !here ? dates.short(o.i.planned) : size(o.i),
            ),
          );
        }),
        all.length ? null : el('p.soft', 'Everything here is completed.'),
      ),
      el(
        'div.over3.other',
        el('span.soft', 'Or take notes:'),
        el(
          'div.acts',
          ...state.data.courses.flatMap(c =>
            sidesOf(c)
              .filter(
                s =>
                  !dates.on([c], d).classes.some(x => x.side === s && !x.test),
              )
              .map(s =>
                el(
                  'button.btn',
                  {
                    'data-k': `on${c.code}${s}`,
                    onclick: () => {
                      menus.close();
                      app.notes.open(c, s, d);
                    },
                  },
                  `${short(c)} ${side[s]}`,
                ),
              ),
          ),
        ),
      ),
      el(
        'div.end2',
        el(
          'button.btn.main',
          {'data-k': 'okay', onclick: () => menus.close()},
          'Done',
        ),
      ),
    ];
  });
}

// on another day, it starts at that one
const where = () => ({on: today, day});
const resume = (w: {readonly on: string; readonly day: string}) => {
  if (w.on === today) ({day} = w);
};
const flip = () => {
  show(view === 'month' ? 'week' : 'month');
};
export const calendar = {
  id: 'calendar',
  k: 'cal',
  name: 'Calendar',
  key: 'cal',
  icon: ON,
  draw,
  where,
  resume,
  acts: {calview: flip, calcourse: nextCourse},
  menu: (): Entry[] => [
    [
      'Month',
      () => {
        show('month');
      },
    ],
    [
      'Week',
      () => {
        show('week');
      },
    ],
    ['Today', now1],
  ],
  until,
  drags,
  at,
  move,
  show,
};
parts.add(calendar);

Object.assign(app, {calendar});

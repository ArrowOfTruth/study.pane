// The calendar's colors on a page: which ones count now, and choosing them in
// Settings. The two lists, and how a choice is kept, are in rules/palette.ts.
import {app} from './app.ts';
import {byName, el, focused, icon} from './el.ts';
import * as dates from '../rules/dates.ts';
import * as palette from '../rules/palette.ts';
import {sure} from '../rules/sure.ts';
import type {Course} from '../rules/list.ts';
import type {Child} from './el.ts';

type ListName = 'courses' | 'items';

const {ALL, LIGHT, DEEP, ITEMS, FIRST, gather, trade} = palette;
let chosen: ReturnType<typeof gather> = {problems: []};
let stamp = '';
/** Which of the six light colors each course has: { "kite.101": 1 }. */
const of = (courses: readonly Course[]) =>
  dates.colors(courses, chosen.courses?.is ?? {});
const items = () => chosen.items?.is ?? FIRST;
/** The name the style has for one of the deep colors, from 1. */
const deep = (n: number) => sure(DEEP[n - 1], 'a color')[1];
/**
 * The calendar's bars go by --is-read and so on, and without them by the first
 * colors.
 */
function put() {
  for (const [n, [id]] of ITEMS.entries()) {
    const s = document.documentElement.style;
    if (chosen.items?.is) {
      s.setProperty(`--is-${id}`, `var(--${deep(sure(items()[n]))})`);
    } else {
      s.removeProperty(`--is-${id}`);
    }
  }
}
/** Read them again. True when any changed. */
async function load() {
  const d = await pane.yours('colors', stamp);
  if (!d) return false;
  stamp = d.stamp;
  const now = gather(d.files[ALL] ?? []);
  const same = JSON.stringify(now) === JSON.stringify(chosen);
  chosen = now;
  put();
  return !same;
}
/**
 * Choose a whole list, or null to put it back. It counts here at once, and goes
 * to the other devices.
 */
async function choose(
  list: ListName,
  is: number[] | Record<string, number> | null,
) {
  // also after a device whose clock is ahead
  const at = Math.max(Date.now(), (chosen[list]?.at ?? 0) + 1);
  chosen = {...chosen, [list]: {is, at}};
  put();
  return (
    (await pane.keep('colors', ALL, {list, is, at})) ||
    (await pane.stopped('colors'))
  );
}

/**
 * What Settings has for it: a week as it looks, and a row for each course and
 * each kind of item with its colors to pick from. draw(): show it again, for
 * these courses.
 */
function choices() {
  const root = el('section.colors');
  const said = el('p.small', {role: 'status'});
  let courses: Course[] = [];
  const short = (c: Course) => c.name.split(' ').pop();
  const bar = (kind: string, c: Course, text: string) =>
    el(
      `span.entry.${kind}`,
      {'data-course': of(courses)[c.code]},
      el('b.co', short(c)),
      ' ',
      el('span.words1', text),
    );
  const KIND = {
    read: 'read',
    lab: 'lab',
    quiz: 'quiz1',
    exam: 'test',
    vid: 'vid',
    done: 'done',
  };
  const pick = async (
    list: ListName,
    is: number[] | Record<string, number> | null,
    says: string,
  ) => {
    const wait = choose(list, is);
    said.textContent = says;
    draw();
    const wrong = await wait;
    if (wrong) said.textContent = `That couldn't be saved: ${wrong}`;
  };
  /**
   * One of them, with its line as it looks now and the six colors. now: the
   * number of its own. hasIt: the name of the one that has a color. trades: the
   * whole list once it has that color, and the color the other one gets.
   */
  const row = (
    list: ListName,
    who: string | number,
    name: string,
    look: Child,
    {
      names,
      now,
      hasIt,
      trades,
      color,
    }: {
      readonly names: string[];
      readonly now: number | undefined;
      readonly hasIt: (n: number) => string | undefined;
      readonly trades: (n: number) => {
        readonly is: number[] | Record<string, number>;
        readonly got: number | undefined;
      };
      readonly color: (n: number) => string;
    },
  ) =>
    el(
      'div.row.crow',
      el('div.who', look, el('span.what', name)),
      el(
        'div.swatches',
        {role: 'group', 'aria-label': name},
        ...names.map((c, i) => {
          const n = i + 1;
          const on = now === n;
          const other = on ? undefined : hasIt(n);
          const t = other ? `${c}: ${other} has it, so they trade places` : c;
          return el(
            `button.sw${list === 'items' ? '.deep' : ''}`,
            {
              'data-k': `${list}.${who}.${n}`,
              'aria-pressed': on,
              'aria-label': t,
              title: t,
              style: `--of: var(--${color(n)})`,
              onclick: () => {
                if (on) return;
                const {is, got} = trades(n);
                const also = got && names[got - 1];
                void pick(
                  list,
                  is,
                  `${name} is ${c.toLowerCase()} now${other && also ? `, and ${other} is ${also.toLowerCase()}` : ''}.`,
                );
              },
            },
            on ? icon('M5.5 12.500l4 4 9-9.500') : null,
          );
        }),
      ),
    );
  const part = (
    list: ListName,
    name: string,
    first: boolean,
    ...rows: HTMLElement[]
  ) => [
    el(
      'div.headrow',
      el('h3', name),
      el(
        'button.btn',
        {
          'data-k': `${list}.back`,
          'aria-label': `Put back: ${name}`,
          onclick: async () =>
            pick(list, null, `${name}: back to how they started.`),
          ...(first ? {disabled: ''} : {}),
        },
        'Put back',
      ),
    ),
    el('div.list', ...rows),
  ];
  function draw(its = courses) {
    const at = focused(root);
    courses = its;
    const [a, b = a] = courses;
    root.hidden = !a;
    if (!a || !b) return;
    const mine = of(courses);
    const kinds = items();
    const week: Array<[string, ...Array<[keyof typeof KIND, Course]>]> = [
      ['Mon', ['read', a], ['vid', a], ['done', b]],
      ['Tue', ['quiz', a], ['lab', a], ['read', b]],
      ['Wed', ['read', a], ['quiz', b]],
      ['Thu', ['exam', a], ['vid', b], ['read', b]],
      ['Fri', ['exam', b], ['done', a]],
    ];
    root.replaceChildren(
      el('h2', 'Calendar colors'),
      el(
        'p.soft',
        'Each color is used once. Pick one that something else has, and the two trade places. They change on every device.',
      ),
      el(
        'div.list.sample',
        {'aria-hidden': 'true'},
        ...week.map(([d, ...classes]) =>
          el(
            'div',
            el('span.no', d),
            ...classes.map(([k, c]) =>
              bar(KIND[k], c, sure(ITEMS.find(x => x[0] === k))[2]),
            ),
          ),
        ),
      ),
      ...part(
        'courses',
        'Courses',
        JSON.stringify(mine) === JSON.stringify(dates.colors(courses)),
        ...courses.map(c =>
          row('courses', c.code, c.name, bar('read', c, 'Ch 18'), {
            names: LIGHT,
            now: mine[c.code],
            hasIt: n => courses.find(x => mine[x.code] === n)?.name,
            trades: n => {
              const {is, with: other = ''} = trade(mine, c.code, n);
              return {is, got: is[other]};
            },
            color: n => `course-${n}`,
          }),
        ),
      ),
      ...part(
        'items',
        'What it is',
        items().join(',') === FIRST.join(','),
        ...ITEMS.map(([id, name, text], who) =>
          row('items', who, name, bar(KIND[id], a, text), {
            names: DEEP.map(d => d[0]),
            now: kinds[who],
            hasIt: n => ITEMS[kinds.indexOf(n)]?.[1],
            trades: n => {
              const {is, with: other} = trade(kinds, who, n);
              return {is, got: is[Number(other)]};
            },
            color: deep,
          }),
        ),
      ),
      said,
      ...chosen.problems.map(p => el('p.small.bad', p)),
    );
    if (at) {
      const was = byName(at, root);
      (was?.matches(':enabled') ? was : root.querySelector('button'))?.focus();
    }
  }
  return {root, draw};
}

export const colors = {of, load, choices, problems: () => chosen.problems};

Object.assign(app, {colors});

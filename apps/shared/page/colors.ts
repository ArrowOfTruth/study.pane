// The calendar's colors on a page: which ones count now, and choosing them in
// Settings. The two lists, and how a choice is kept, are in rules/palette.ts.
import {app} from './app.ts';
import {el, icon} from './el.ts';
import * as dates from '../rules/dates.ts';
import * as palette from '../rules/palette.ts';

const {ALL, LIGHT, DEEP, ITEMS, FIRST, gather, trade} = palette;
let chosen = {problems: []};
let stamp = '';
/** Which of the six light colors each course has: { "kite.101": 1 }. */
const of = courses => dates.colors(courses, chosen.courses?.is);
const items = () => chosen.items?.is || FIRST;
/**
 * The calendar's bars go by --is-read and so on, and without them by the first
 * colors.
 */
function put() {
  for (const [n, [id]] of ITEMS.entries()) {
    const s = document.documentElement.style;
    if (chosen.items?.is) {
      s.setProperty(`--is-${id}`, `var(--${DEEP[items()[n] - 1][1]})`);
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
  const now = gather(d.files[ALL] || []);
  const same = JSON.stringify(now) === JSON.stringify(chosen);
  chosen = now;
  put();
  return !same;
}
/**
 * Choose a whole list, or null to put it back. It counts here at once, and goes
 * to the other devices.
 */
async function choose(list, is) {
  // also after a device whose clock is ahead
  const at = Math.max(Date.now(), (chosen[list]?.at || 0) + 1);
  chosen = {...chosen, [list]: {is, at}};
  put();
  return (
    (await pane.keep('colors', ALL, {list, is, at})) ||
    (await pane.stopped('colors')) ||
    ''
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
  let courses = [];
  const short = c => c.name.split(' ').pop();
  const bar = (kind, c, text) =>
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
  const pick = async (list, is, says) => {
    const wait = choose(list, is);
    said.textContent = says;
    draw();
    const wrong = await wait;
    if (wrong) said.textContent = `That couldn't be saved: ${wrong}`;
  };
  /**
   * One of them, with its line as it looks now and the six colors. all: [[its
   * key, its name], ...] of its list.
   */
  const row = (list, names, now, all, [who, name], look, color) =>
    el(
      'div.row.crow',
      el('div.who', look, el('span.what', name)),
      el(
        'div.swatches',
        {role: 'group', 'aria-label': name},
        ...names.map((c, i) => {
          const n = i + 1;
          const on = now[who] === n;
          const has = !on && all.find(([k]) => now[k] === n);
          const t = has ? `${c}: ${has[1]} has it, so they trade places` : c;
          return el(
            `button.sw${list === 'items' ? '.deep' : ''}`,
            {
              'data-k': `${list}.${who}.${n}`,
              'aria-pressed': on,
              'aria-label': t,
              title: t,
              style: `--of: var(--${color(i)})`,
              onclick: () => {
                if (on) return;
                const got = trade(now, who, n);
                const other =
                  got.with !== undefined &&
                  all.find(([k]) => String(k) === got.with);
                pick(
                  list,
                  got.is,
                  `${name} is ${c.toLowerCase()} now${other ? `, and ${other[1]} is ${names[got.is[got.with] - 1].toLowerCase()}` : ''}.`,
                );
              },
            },
            on ? icon('M5.5 12.500l4 4 9-9.500') : null,
          );
        }),
      ),
    );
  const part = (list, name, first, ...rows) => [
    el(
      'div.headrow',
      el('h3', name),
      el(
        'button.btn',
        {
          'data-k': `${list}.back`,
          'aria-label': `Put back: ${name}`,
          onclick: () => pick(list, null, `${name}: back to how they started.`),
          ...(first ? {disabled: ''} : {}),
        },
        'Put back',
      ),
    ),
    el('div.list', ...rows),
  ];
  function draw(its = courses) {
    const at =
      root.contains(document.activeElement) && document.activeElement.dataset.k;
    courses = its;
    root.hidden = !courses.length;
    if (root.hidden) return;
    const a = courses[0];
    const b = courses[1] || a;
    const mine = of(courses);
    const all = courses.map(c => [c.code, c.name]);
    const kinds = ITEMS.map(([, name], n) => [n, name]);
    const week = [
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
              bar(KIND[k], c, ITEMS.find(x => x[0] === k)[2]),
            ),
          ),
        ),
      ),
      ...part(
        'courses',
        'Courses',
        JSON.stringify(mine) === JSON.stringify(dates.colors(courses)),
        ...courses.map((c, n) =>
          row(
            'courses',
            LIGHT,
            mine,
            all,
            all[n],
            bar('read', c, 'Ch 18'),
            i => `course-${i + 1}`,
          ),
        ),
      ),
      ...part(
        'items',
        'What it is',
        items().join(',') === FIRST.join(','),
        ...ITEMS.map(([id, , text], n) =>
          row(
            'items',
            DEEP.map(d => d[0]),
            items(),
            kinds,
            kinds[n],
            bar(KIND[id], a, text),
            i => DEEP[i][1],
          ),
        ),
      ),
      said,
      ...chosen.problems.map(p => el('p.small.bad', p)),
    );
    if (at) {
      (
        root.querySelector(`[data-k="${at}"]:not(:disabled)`) ||
        root.querySelector('button')
      ).focus();
    }
  }
  return {root, draw};
}

export const colors = {of, load, choices, problems: () => chosen.problems};

Object.assign(app, {colors});

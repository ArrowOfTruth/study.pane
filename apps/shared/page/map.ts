// A chapter's concept map, drawn here in the pane's own look, from the data of
// the map's page (rules/maps.ts): its boxes in order, from what comes first to
// what follows from it, with the section you're on lit up.
import {apart} from './apart.ts';
import {app, on as current} from './app.ts';
import {sectionsOf} from './chapters.ts';
import {MAP, el, icon, its as targetOf, one} from './el.ts';
import {parts} from './parts.ts';
import {study} from './study.ts';
import {tools} from './tools.ts';
import * as rules from '../rules/rules.ts';
import {sure, wordsOf} from '../rules/sure.ts';
import type {It} from './app.ts';
import type {Entry, Wrong} from './parts.ts';
import type {Box, Panel, Row, Table, WholeMap} from '../rules/chart.ts';
import type {Course, Fact, Fit, Unit} from '../rules/list.ts';

/** The box or row you picked, and the questions behind it. */
interface Picked {
  readonly n: number;
  readonly name: string | undefined;
  readonly facts: string[];
}
/**
 * Where you are in a map. of: the section that's lit up. fact: the one you came
 * for, until it's found.
 */
interface Stands {
  readonly key?: string;
  readonly place?: string;
  readonly of?: string | undefined;
  panel: number;
  part: Picked | null;
  fact?: string | null;
}
type Show = (part: Picked | null) => void;

// known: the maps read before. at: where you are in the one that's on, for {
// key: a chapter, place: its section }
let known: Record<string, WholeMap> = {};
let map: WholeMap | null = null;
let root: HTMLElement | null = null;
let at: Stands = {panel: 0, part: null};
/**
 * Where you are in it: a chapter or a section you go on to starts at its own
 * part. `of`: the section that's lit up.
 */
function here() {
  // a list from before 2026.12.26 says only its words
  const {key, place, u} = current();
  const own = () => {
    const f = u?.fits?.[String(at.of)];
    return f && f.panel >= 0 && f.main ? f : null;
  };
  if (at.key !== key || at.place !== place) {
    at = {
      key,
      place,
      of: place,
      panel: at.key === key ? at.panel : 0,
      part: null,
    };
    const f = own();
    at.panel = f ? f.panel : at.panel;
  }
  return {at, own: own()};
}
/**
 * A chapter's whole map: { panels, facts }, or { wrong: what's wrong with it }.
 */
async function read({key, c, u}: It): Promise<WholeMap | Wrong> {
  if (known[key]) return known[key];
  try {
    // oxlint-disable-next-line unicorn/no-array-callback-reference, unicorn/no-array-method-this-argument -- a map's file, and no array
    const m = await pane.map(c.code, sure(u, 'the chapter').path);
    if (m && 'panels' in m) {
      known[key] = m;
      return m;
    }
    return {
      wrong: m?.wrong || "This map can't be drawn here.",
      damaged: m?.damaged,
    };
  } catch (e) {
    return {wrong: `This map can't be read: ${wordsOf(e)}.`};
  }
}
async function draw(): Promise<HTMLElement | Wrong> {
  const {u} = current();
  root = null;
  map = null;
  const m = await read(current());
  if (!('panels' in m)) return {...m, of: u};
  map = m;
  return (root = el('div.inmap'));
}

/**
 * Pick the part of the map with the fact you came for, from a flashcard: in the
 * part that's there if it has it, else in the first that does.
 */
function sought() {
  const id = sure(at.fact, 'the fact');
  at.fact = null;
  const {panels} = sure(map, 'the map');
  for (const n of [at.panel, ...panels.keys()]) {
    const p = sure(panels[n], 'its part');
    const pieces: ReadonlyArray<Box | Row> = 'boxes' in p ? p.boxes : p.rows;
    const arrows = 'arrows' in p ? p.arrows : [];
    const its = pieces.map((x, i) => [
      ...new Set([
        ...x.facts,
        ...arrows.filter(a => a.b === i).flatMap(a => a.facts),
      ]),
    ]);
    const i1 = its.findIndex(f => f.includes(id));
    if (i1 === -1) continue;
    at.panel = n;
    at.part = {
      n: i1,
      name: 'boxes' in p ? sure(p.boxes[i1]).t : sure(p.rows[i1]).cells[0],
      facts: [id, ...sure(its[i1]).filter(f => f !== id)],
    };
    return;
  }
}

/**
 * One of the map's panels, with a list to pick another, and below it what the
 * book says about the part you picked.
 */
function panel() {
  if (!root || !map) return;
  const {own: its} = here();
  if (at.fact) sought();
  // the map was built again, with fewer parts
  if (!map.panels[at.panel]) at.panel = 0;
  const p = sure(map.panels[at.panel], 'a part of the map');
  const own = its && its.panel === at.panel ? its : null;
  const go = (n: number) => {
    const {length} = sure(map, 'the map').panels;
    at.panel = (n + length) % length;
    at.part = null;
    panel();
  };
  const pick = el(
    'select',
    {
      'aria-label': 'Part of the map',
      'data-k': 'panel',
      onchange: e => {
        go(Number(targetOf(e, HTMLSelectElement).value));
      },
    },
    ...map.panels.map((x, n) => el('option', {value: n}, x.title)),
  );
  pick.value = String(at.panel);
  const step = (d: string, by: number, name: string) =>
    el(
      'button.btn.icon',
      {
        'aria-label': name,
        title: name,
        'data-k': `by${by}`,
        onclick: () => {
          go(at.panel + by);
          one(`[data-k="by${by}"]`, sure(root, 'the map')).focus();
        },
      },
      icon(d),
    );
  const stage = el('div.stage2', {
    tabindex: 0,
    role: 'group',
    'aria-label': p.title,
  });
  const detail = el('div.card.vid.detail');
  const show: Show = part => {
    at.part = part;
    for (const e of stage.querySelectorAll<HTMLElement>('[data-n]')) {
      const isIt = !!part && Number(e.dataset['n']) === part.n;
      e.classList.toggle('picked', isIt);
      const button = e.matches('button') ? e : e.querySelector('button');
      button?.setAttribute('aria-pressed', String(isIt));
    }
    const facts = part
      ? part.facts.map(f => sure(map, 'the map').facts[f]).filter(x => !!x)
      : own?.words
        ? [own.words]
        : [];
    detail.replaceChildren(
      ...[
        part
          ? el('h3', part.name)
          : own
            ? el('h3', `Where ${at.of} fits`)
            : null,
        ...facts.map(f =>
          words(current().c, sure(current().u, 'the chapter'), f),
        ),
        facts.length
          ? null
          : el(
              'p.soft',
              part
                ? 'The book has no question about this one.'
                : 'Pick a part of the map to see what the book says about it.',
            ),
      ].filter(x => !!x),
    );
    detail.scrollTop = 0;
  };
  root.replaceChildren(
    parts.head(
      'concept.map',
      `${current().c.name}, ${sure(current().u, 'the chapter').label}`,
      'Concept map',
      el(
        'div.over2.picks',
        step('M14.5 5.5L8 12l6.500 6.500', -1, 'The part before'),
        pick,
        step('M9.500 5.500L16 12l-6.500 6.500', 1, 'The next part'),
      ),
    ),
    p.note ? el('p.soft.small', p.note) : '',
    stage,
    detail,
  );
  if (p.type === 'table') {
    table(stage, p, own, show);
  } else {
    boxes(stage, p, own, show);
  }
  show(at.part);
  // from here on a screen reader hears it change, but not what was there first
  detail.setAttribute('aria-live', 'polite');
  const lit =
    stage.querySelector<HTMLElement>('.picked') ??
    stage.querySelector<HTMLElement>('.on');
  if (lit && lit.offsetTop + lit.offsetHeight > stage.clientHeight) {
    stage.scrollTop = lit.offsetTop - stage.clientHeight / 2;
  }
}

function table(stage: HTMLElement, p: Table, own: Fit | null, show: Show) {
  stage.append(
    el(
      'table',
      el('thead', el('tr', ...p.cols.map(x => el('th', x)))),
      el(
        'tbody',
        ...p.rows.map((r, n) => {
          const pick = () => {
            show({n, name: r.cells[0], facts: r.facts});
          };
          const isOn = !!own?.main.includes(n);
          // the keyboard has its first word, and the mouse all of it
          const [first = '', ...rest] = r.cells;
          return el(
            `tr${isOn ? '.on' : ''}`,
            {'data-n': n, onclick: pick},
            el(
              'td',
              el(
                'button.first1',
                {'data-k': `row${n}`, ...(isOn && {'aria-current': 'true'})},
                first,
              ),
            ),
            ...rest.map(x => el('td', x)),
          );
        }),
      ),
    ),
  );
}

/**
 * The boxes in steps: each one after everything that leads to it. What goes
 * back to an earlier one (a circle, or feedback) doesn't count.
 */
function steps(p: Panel) {
  const on = p.arrows.filter(a => !a.inh && a.a !== a.b);
  const out = p.boxes.map((_, n) => on.filter(a => a.a === n).map(a => a.b));
  const states: number[] = [];
  const order: number[] = [];
  const back = new Set<string>();
  const visit = (n: number) => {
    states[n] = 1;
    for (const m of sure(out[n], 'a box')) {
      if (states[m] === 1) {
        back.add(`${n}>${m}`);
      } else if (!states[m]) {
        visit(m);
      }
    }
    states[n] = 2;
    order.unshift(n);
  };
  const led = new Set(on.map(a => a.b));
  for (const n of p.boxes.keys()) {
    if (!led.has(n) && !states[n]) visit(n);
  }
  for (const n of p.boxes.keys()) {
    if (!states[n]) visit(n);
  }
  const row = p.boxes.map(() => 0);
  const leads = (n: number) =>
    sure(out[n], 'a box').filter(m => !back.has(`${n}>${m}`));
  for (const n of order) {
    for (const m of leads(n)) {
      row[m] = Math.max(sure(row[m]), sure(row[n]) + 1);
    }
  }
  // right before what it leads to
  for (const n of order) {
    if (!led.has(n) && leads(n).length) {
      row[n] = Math.min(...leads(n).map(m => sure(row[m]))) - 1;
    }
  }
  const rows: number[][] = [];
  for (const [n, s] of row.entries()) (rows[s] ??= []).push(n);
  const all = rows.filter(Boolean);
  const place: number[] = [];
  for (const r of all) {
    // each near what leads to it, else as the map has them
    const near = (n: number) => {
      const from = on
        .filter(a => a.b === n && place[a.a] !== undefined && !r.includes(a.a))
        .map(a => sure(place[a.a]));
      return from.length ? from.reduce((x, y) => x + y, 0) / from.length : 0.5;
    };
    const key = new Map(r.map(n => [n, near(n)]));
    r.sort(
      (x, y) =>
        sure(key.get(x)) - sure(key.get(y)) ||
        sure(p.boxes[x]).x - sure(p.boxes[y]).x ||
        sure(p.boxes[x]).y - sure(p.boxes[y]).y,
    );
    for (const [i, n] of r.entries()) {
      place[n] = (i + 0.5) / r.length;
    }
  }
  return all;
}

function boxes(stage: HTMLElement, p: Panel, own: Fit | null, show: Show) {
  const all = steps(p);
  const across = all.length <= Math.max(4, Math.floor(stage.clientWidth / 210));
  const lit = new Set(own?.lit);
  const main = new Set(own?.main);
  const spots: HTMLElement[] = [];
  const says = (n: number, inh: boolean) =>
    [
      ...new Set(
        p.arrows.filter(a => a.b === n && !!a.inh === inh && a.l).map(a => a.l),
      ),
    ].join('; ');
  // the drawn arrows, in words: what leads to it, or holds it back
  const from = (n: number, inh: boolean) => {
    const its = p.arrows
      .filter(a => a.b === n && !!a.inh === inh)
      .map(a => (a.a === n ? 'itself' : sure(p.boxes[a.a], 'a box').t));
    return [...new Set(its)].join(', ');
  };
  const facts = (n: number) => [
    ...new Set([
      ...sure(p.boxes[n], 'a box').facts,
      ...p.arrows.filter(a => a.b === n).flatMap(a => a.facts),
    ]),
  ];
  const draws = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  draws.setAttribute('aria-hidden', 'true');
  const flow = el(
    `div.flow${across ? '.across' : ''}`,
    draws,
    ...all.map(r =>
      el(
        'div',
        ...r.map(n => {
          const b = sure(p.boxes[n], 'a box');
          const by = says(n, false);
          const held = says(n, true);
          const after = from(n, false);
          const heldBy = from(n, true);
          return (spots[n] = el(
            `button.box${main.has(n) ? '.on' : lit.has(n) ? '.lit' : ''}`,
            {
              'data-n': n,
              'data-k': `box${n}`,
              ...(main.has(n) && {'aria-current': 'true'}),
              onclick: () => {
                show({n, name: b.t, facts: facts(n)});
              },
            },
            by ? el('small', by) : null,
            el('b', b.t),
            b.sl.length ? el('span', b.sl.join(' ')) : null,
            held ? el('small.held', `Held back: ${held}`) : null,
            after ? el('span.aloud', `From ${after}`) : null,
            heldBy ? el('span.aloud', `Held back by ${heldBy}`) : null,
          ));
        }),
      ),
    ),
  );
  stage.append(flow);
  const lines = () => {
    // from edge to edge, once the boxes have their sizes
    const o = flow.getBoundingClientRect();
    const side = (n: number) => {
      const r = sure(spots[n], 'a box').getBoundingClientRect();
      return {
        l: r.left - o.left,
        r: r.right - o.left,
        t: r.top - o.top,
        b: r.bottom - o.top,
        x: (r.left + r.right) / 2 - o.left,
        y: (r.top + r.bottom) / 2 - o.top,
      };
    };
    draws.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`);
    draws.replaceChildren(
      ...p.arrows
        .map((a, n) => ({a, on: !!own && (own.arrows ?? []).includes(n)}))
        .toSorted((x, y) => Number(x.on) - Number(y.on))
        .map(({a, on}) => {
          const f = side(a.a);
          const t = side(a.b);
          const line = document.createElementNS(draws.namespaceURI, 'path');
          const [s, e, c, d]: [number, number, number, number] = across
            ? [f.r, t.l, f.y, t.y]
            : [f.b, t.t, f.x, t.x];
          const xy = (u: number, v: number) =>
            across ? `${u} ${v}` : `${v} ${u}`;
          let path;
          let tip = e;
          // on to the next step
          if (e >= s) {
            const m = (s + e) / 2;
            path = `M${xy(s, c)}L${xy(m, c)}L${xy(m, d)}L${xy(e - 2, d)}`;
          }
          // back, or to one in the same step
          else {
            const z = Math.max(s, across ? t.r : t.b) + 12;
            tip = across ? t.r : t.b;
            path = `M${xy(s, c)}L${xy(z, c)}L${xy(z, d)}L${xy(tip + 2, d)}`;
          }
          const w = e >= s ? -6 : 6;
          line.setAttribute(
            'd',
            `${path}M${xy(tip + w + Math.sign(-w), d - 4)}L${xy(tip - Math.sign(w) * -1, d)}L${xy(tip + w + Math.sign(-w), d + 4)}`,
          );
          line.setAttribute(
            'class',
            `wire${a.inh ? ' held' : ''}${on ? ' lit' : ''}`,
          );
          return line;
        }),
    );
  };
  new ResizeObserver(lines).observe(flow);
}

export const concept = {
  id: 'concept.map',
  k: 'map',
  name: 'Concept map',
  key: 'mapkey',
  icon: MAP,
  draw,
  drawn: panel,
  refresh: panel,
  there: () =>
    current().u?.links.some(l => l.kind === 'concept.map' && !l.gone),
  forget: () => {
    known = {};
  },
  menu: async () => {
    const m = await read(current());
    return ('panels' in m ? m.panels : []).map((p, n): Entry => [
      p.title,
      () => {
        here();
        at.panel = n;
        at.part = null;
        panel();
      },
    ]);
  },
  where: () => at,
  resume: (w: Stands) => {
    at = w;
  },
  /** To where a section is on it, or to the part that says a fact. */
  find(place: string | undefined, fact: string) {
    if (apart.away('concept.map', 'place', place, fact)) return;
    const {key, u} = current();
    const its = sure(u, 'the chapter').fits?.[String(place)];
    at = {
      key,
      place: current().place,
      of: place,
      panel: sure(its, 'its part').panel || 0,
      part: null,
      fact,
    };
    tools.open('concept.map');
  },
};
parts.add(concept);

/**
 * What the book says: one of its questions, the answer, and the page it's on,
 * where it stands out.
 */
export function words(c: Course, u: Unit, f: Fact) {
  const spot = study.spot(c, u, f.id);
  const i =
    spot &&
    sectionsOf(u).find(x => x.file && spot[0] >= x.first && spot[0] <= x.last);
  const page = i ? rules.printedAt(i, sure(spot)[0]) : f.page;
  return el(
    'div.words',
    el('div.what', el('p.soft.small', f.q), el('p', f.a)),
    page
      ? el(
          'button.btn',
          {
            onclick: () => {
              if (i) app.openSpot(c, u, sure(spot));
              else app.openPage(c, u, f.page);
            },
          },
          `Open p. ${page}`,
        )
      : null,
  );
}

Object.assign(app, {concept});

// A chapter's concept map, drawn here in the pane's own look, from the data of
// the map's page (rules/maps.js): its boxes in order, from what comes first to
// what follows from it, with the section you're on lit up.
import {apart} from './apart.js';
import {app, state} from './app.js';
import {sectionsOf} from './chapters.js';
import {MAP, el, icon} from './el.js';
import {parts} from './parts.js';
import {study} from './study.js';
import {tools} from './tools.js';
import * as rules from '../rules/rules.js';

// known: the maps read before. at: where you are in the one that's on, for {
// key: a chapter, place: its section }
let known = {};
let map = null;
let root = null;
let at = {panel: 0, part: null};
/**
 * Where you are in it: a chapter or a section you go on to starts at its own
 * part. `of`: the section that's lit up.
 */
function here() {
  // a list from before 2026.12.26 says only its words
  const {key, place, u} = state.it;
  const own = () => {
    const f = ((u && u.fits) || {})[at.of];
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
    at.panel = own() ? own().panel : at.panel;
  }
  return {at, own: own()};
}
/**
 * A chapter's whole map: { panels, facts }, or { wrong: what's wrong with it }.
 */
async function read({key, c, u}) {
  if (known[key]) return known[key];
  try {
    // oxlint-disable-next-line unicorn/no-array-callback-reference, unicorn/no-array-method-this-argument -- a map's file, and no array
    const m = await pane.map(c.code, u.path);
    if (m && m.panels) {
      known[key] = m;
      return m;
    }
    return {wrong: (m && m.wrong) || "This map can't be drawn here."};
  } catch (e) {
    return {wrong: `This map can't be read: ${e.message}.`};
  }
}
async function draw() {
  const {u} = state.it;
  root = null;
  map = null;
  const m = await read(state.it);
  if (m.wrong) return {wrong: m.wrong, of: u};
  map = m;
  return (root = el('div.inmap'));
}

/**
 * Pick the part of the map with the fact you came for, from a flashcard: in the
 * part that's there if it has it, else in the first that does.
 */
function sought() {
  const id = at.fact;
  at.fact = null;
  for (const n of [at.panel, ...map.panels.keys()]) {
    const p = map.panels[n];
    const its = (p.boxes || p.rows).map((x, i) => [
      ...new Set([
        ...x.facts,
        ...(p.arrows || []).filter(a => a.b === i).flatMap(a => a.facts),
      ]),
    ]);
    const i1 = its.findIndex(f => f.includes(id));
    if (i1 === -1) continue;
    at.panel = n;
    at.part = {
      n: i1,
      name: p.boxes ? p.boxes[i1].t : p.rows[i1].cells[0],
      facts: [id, ...its[i1].filter(f => f !== id)],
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
  const p = map.panels[at.panel];
  const own = its && its.panel === at.panel ? its : null;
  const go = n => {
    at.panel = (n + map.panels.length) % map.panels.length;
    at.part = null;
    panel();
  };
  const pick = el(
    'select',
    {
      'aria-label': 'Part of the map',
      'data-k': 'panel',
      onchange: e => go(Number(e.target.value)),
    },
    ...map.panels.map((x, n) => el('option', {value: n}, x.title)),
  );
  pick.value = at.panel;
  const step = (d, by, name) =>
    el(
      'button.btn.icon',
      {
        'aria-label': name,
        title: name,
        'data-k': `by${by}`,
        onclick: () => {
          go(at.panel + by);
          root.querySelector(`[data-k="by${by}"]`).focus();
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
  const show = part => {
    at.part = part;
    for (const e of stage.querySelectorAll('[data-n]')) {
      e.classList.toggle('picked', !!part && Number(e.dataset.n) === part.n);
    }
    const facts = part
      ? part.facts.map(f => map.facts[f]).filter(Boolean)
      : own && own.words
        ? [own.words]
        : [];
    detail.replaceChildren(
      ...[
        part
          ? el('h3', part.name)
          : own
            ? el('h3', `Where ${at.of} fits`)
            : null,
        ...facts.map(f => words(state.it.c, state.it.u, f)),
        facts.length
          ? null
          : el(
              'p.soft',
              part
                ? 'The book has no question about this one.'
                : 'Pick a part of the map to see what the book says about it.',
            ),
      ].filter(Boolean),
    );
    detail.scrollTop = 0;
  };
  root.replaceChildren(
    parts.head(
      'concept.map',
      `${state.it.c.name}, ${state.it.u.label}`,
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
  const lit = stage.querySelector('.picked') || stage.querySelector('.on');
  if (lit && lit.offsetTop + lit.offsetHeight > stage.clientHeight) {
    stage.scrollTop = lit.offsetTop - stage.clientHeight / 2;
  }
}

function table(stage, p, own, show) {
  stage.append(
    el(
      'table',
      el('thead', el('tr', ...p.cols.map(x => el('th', x)))),
      el(
        'tbody',
        ...p.rows.map((r, n) => {
          const pick = () => show({n, name: r.cells[0], facts: r.facts});
          return el(
            `tr${own && own.main.includes(n) ? '.on' : ''}`,
            {
              'data-n': n,
              tabindex: 0,
              onclick: pick,
              onkeydown: e => {
                if (e.key === 'Enter') pick();
              },
            },
            ...r.cells.map(x => el('td', x)),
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
function steps(p) {
  const on = p.arrows.filter(a => !a.inh && a.a !== a.b);
  const out = p.boxes.map((b, n) => on.filter(a => a.a === n).map(a => a.b));
  const states = [];
  const order = [];
  const back = new Set();
  const visit = n => {
    states[n] = 1;
    for (const m of out[n]) {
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
  const leads = n => out[n].filter(m => !back.has(`${n}>${m}`));
  for (const n of order) {
    for (const m of leads(n)) {
      row[m] = Math.max(row[m], row[n] + 1);
    }
  }
  // right before what it leads to
  for (const n of order) {
    if (!led.has(n) && leads(n).length) {
      row[n] = Math.min(...leads(n).map(m => row[m])) - 1;
    }
  }
  const rows = [];
  for (const [n, s] of row.entries()) (rows[s] ||= []).push(n);
  const all = rows.filter(Boolean);
  const place = [];
  for (const r of all) {
    // each near what leads to it, else as the map has them
    const near = n => {
      const from = on
        .filter(a => a.b === n && place[a.a] !== undefined && !r.includes(a.a))
        .map(a => place[a.a]);
      return from.length ? from.reduce((x, y) => x + y, 0) / from.length : 0.5;
    };
    const key = new Map(r.map(n => [n, near(n)]));
    r.sort(
      (x, y) =>
        key.get(x) - key.get(y) ||
        p.boxes[x].x - p.boxes[y].x ||
        p.boxes[x].y - p.boxes[y].y,
    );
    for (const [i, n] of r.entries()) {
      place[n] = (i + 0.5) / r.length;
    }
  }
  return all;
}

function boxes(stage, p, own, show) {
  const all = steps(p);
  const across = all.length <= Math.max(4, Math.floor(stage.clientWidth / 210));
  const lit = new Set(own && own.lit);
  const main = new Set(own && own.main);
  const spots = [];
  const says = (n, inh) =>
    [
      ...new Set(
        p.arrows.filter(a => a.b === n && !!a.inh === inh && a.l).map(a => a.l),
      ),
    ].join('; ');
  const facts = n => [
    ...new Set([
      ...p.boxes[n].facts,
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
          const b = p.boxes[n];
          const by = says(n, false);
          const held = says(n, true);
          return (spots[n] = el(
            `button.box${main.has(n) ? '.on' : lit.has(n) ? '.lit' : ''}`,
            {
              'data-n': n,
              'data-k': `box${n}`,
              onclick: () => show({n, name: b.t, facts: facts(n)}),
            },
            by ? el('small', by) : null,
            el('b', b.t),
            b.sl.length ? el('span', b.sl.join(' ')) : null,
            held ? el('small.held', `Held back: ${held}`) : null,
          ));
        }),
      ),
    ),
  );
  stage.append(flow);
  const lines = () => {
    // from edge to edge, once the boxes have their sizes
    const o = flow.getBoundingClientRect();
    const side = n => {
      const r = spots[n].getBoundingClientRect();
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
        .map((a, n) => ({a, on: !!own && (own.arrows || []).includes(n)}))
        .toSorted((x, y) => x.on - y.on)
        .map(({a, on}) => {
          const f = side(a.a);
          const t = side(a.b);
          const line = document.createElementNS(draws.namespaceURI, 'path');
          const [s, e, c, d] = across
            ? [f.r, t.l, f.y, t.y]
            : [f.b, t.t, f.x, t.x];
          const xy = (u, v) => (across ? `${u} ${v}` : `${v} ${u}`);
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
    state.it.u &&
    state.it.u.links.some(l => l.kind === 'concept.map' && !l.gone),
  forget: () => {
    known = {};
  },
  menu: async () =>
    ((await read(state.it)).panels || []).map((p, n) => [
      p.title,
      () => {
        here();
        at.panel = n;
        at.part = null;
        panel();
      },
    ]),
  where: () => at,
  resume: w => {
    at = w;
  },
  /** To where a section is on it, or to the part that says a fact. */
  find(place, fact) {
    if (apart.away('concept.map', 'place', place, fact)) return;
    const {key, u} = state.it;
    at = {
      key,
      place: state.it.place,
      of: place,
      panel: u.fits[place].panel || 0,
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
export function words(c, u, f) {
  const spot = study.spot(c, u, f.id);
  const i =
    spot &&
    sectionsOf(u).find(x => x.file && spot[0] >= x.first && spot[0] <= x.last);
  const page = i ? rules.printedAt(i, spot[0]) : f.page;
  return el(
    'div.words',
    el('div.what', el('p.soft.small', f.q), el('p', f.a)),
    page
      ? el(
          'button.btn',
          {
            onclick: () =>
              i ? app.openSpot(c, u, spot) : app.openPage(c, u, f.page),
          },
          `Open p. ${page}`,
        )
      : null,
  );
}

Object.assign(app, {concept});

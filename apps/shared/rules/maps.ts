// A chapter's concept map, read from the page it's built as (product/maps/, by
// build_concept_map.py), and which part of it goes with each section of the
// book. The main screen draws it in its own look (page/map.ts), and the Android
// app shows a section's part of it.
//   A map is panels (boxes and arrows) and tables. Each names the chapter's
//   topics it's about, and each box, arrow, and row the book's own questions
//   behind it, which say their section and page. The readme's Topics table says
//   which sections a topic covers.

import type {
  Arrow,
  Box,
  ConceptMap,
  DrawnArrow,
  FactSaid,
  MapSide,
  Panel,
  Row,
  Section,
  Table,
  Topic,
  WholeMap,
} from './chart.ts';
import type {Fit} from './list.ts';
import {hasFields, readOwn, sure} from './sure.ts';

/** { panels, facts } of a map's page, or null if there's none in it. */
function read(text: string): ConceptMap | null {
  // made in a way this doesn't know: the map still opens as a page of its own
  try {
    const line = sure(text.split('\n').find(l => l.startsWith('const P=')));
    const cut = line.lastIndexOf(",NS='");
    const mid = line.lastIndexOf(',E={', cut);
    return parts({
      panels: readOwn(line.slice(8, mid)),
      facts: readOwn(line.slice(mid + 3, cut)),
    });
  } catch {
    return null;
  }
}
/**
 * What's on a course map's page (build_course_map.py): lecture and lab, each {
 * name, cols: [{ h: its exam, chs: [{ c: its number, title, topics, cards }] }]
 * }. Null if there's none in it.
 */
function course(text: string): MapSide[] | null {
  const from = text.indexOf('const DATA=');
  const to = text.indexOf('];const COL', from);
  try {
    const d: unknown = JSON.parse(text.slice(from + 11, to + 1));
    const isSide = (s: unknown): s is MapSide =>
      hasFields(s) && Array.isArray(s['cols']);
    return Array.isArray(d) && d.every(s => isSide(s)) ? d : null;
  } catch {
    return null;
  }
}

const isDrawn = (a: Arrow): a is DrawnArrow => 'd' in a;

/**
 * Say which boxes each arrow is between: the page only has their names, and two
 * boxes can have the same one.
 */
function parts(map: ConceptMap): ConceptMap {
  for (const p of map.panels.filter(x => x.type === 'panel')) {
    const near = (name: string, x = 0, y = 0) =>
      p.boxes
        .map((b, n) => ({n, b, far: Math.hypot(b.x - x, b.y - y)}))
        .filter(o => o.b.t === name)
        .toSorted((a, b) => a.far - b.far)[0]?.n ?? -1;
    for (const a of p.arrows) {
      if (!isDrawn(a)) continue;
      const at = (a.d.match(/-?[\d.]+/g) ?? []).map(Number);
      a.a = near(a.from_t, at[0], at[1]);
      a.b = near(a.to_t, at[4], at[5]);
    }
    p.arrows = p.arrows.filter(a => a.a >= 0 && a.b >= 0);
  }
  return map;
}

const numbers = (s: string) => {
  const out = new Set<number>();
  for (const [, a, b] of s.matchAll(/(\d+)\s*(?:[–-]\s*(\d+))?/g)) {
    for (let n = Number(a); n <= Number(b || a); n++) {
      out.add(n);
    }
  }
  return out;
};

/** The rows of a readme's Topics table: { n, name, where }. */
function topics(readme: string): Topic[] {
  const [part = ''] = (readme.split(/^## Topics$/m)[1] ?? '').split(/^## /m);
  return [...part.matchAll(/^\| (\d\d) ([^|]+?) \| ([^|]*?) \|/gm)].map(
    ([, n, name = '', where = '']) => ({n: Number(n), name, where}),
  );
}

/** Whether a printed page is one of these: "3-4". */
const isOn = (page: number, printed: string) => {
  const [from, to] = (printed.match(/\d+/g) ?? []).map(Number);
  return from !== undefined && page >= from && page <= (to || from);
};

/**
 * Whether a list of sections ("18-4, 18-5", "Activities 1-3, 8", "pp. 58-59")
 * has this one.
 */
function names(where: string, item: Pick<Section, 'section' | 'printed'>) {
  if (/^pp?\. /.test(where)) {
    return [...numbers(where)].some(p => isOn(p, item.printed));
  }
  const kind = /^([A-Za-z]+) (\d+)[A-Z]?$/.exec(item.section);
  if (!kind) {
    return where
      .split(/[,;]\s*/)
      .some(w => w.trim().toLowerCase() === item.section.toLowerCase());
  }
  const [, first = '', number] = kind;
  const word = first.toLowerCase().replace(/y$/, ''); // Activity, Activities
  let on = false;
  return where.split(/[,;]\s*|\s+and\s+/).some(w => {
    const says = /^([A-Za-z]+)/.exec(w.trim());
    if (says) on = says[0].toLowerCase().replace(/(y|ies)$/, '') === word;
    return on && numbers(w).has(Number(number));
  });
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replaceAll(/[^a-z0-9₀-₉ ]+/g, ' ')
    .split(/\s+/)
    .filter(
      w =>
        w.length > 2 &&
        ![
          'the',
          'and',
          'for',
          'with',
          'from',
          'gland',
          'glands',
          'cell',
          'cells',
        ].includes(w),
    )
    .map(w => w.replace(/s$/, ''));

/**
 * The printed page a question is about: where its answer is in the chapter, or
 * else where it's asked. 0 if neither is in these sections.
 */
function pageOf(fact: FactSaid, items: readonly Section[]) {
  const [asked = '', answer = ''] = fact.src.split(/, answers? /);
  const all = (t: string) =>
    [...t.matchAll(/\bpp?\. (\d+)/g)].map(m => Number(m[1]));
  const has = (p: number) =>
    items.some(i => !/[a-z]/i.test(i.printed) && isOn(p, i.printed));
  return [...all(answer), ...all(asked)].find(x => has(x)) || 0;
}

/** A map's boxes, or its rows, and the name of one. */
const piecesOf = (p: Panel | Table): ReadonlyArray<Box | Row> =>
  p.type === 'panel' ? p.boxes : p.rows;
const nameOf = (x: Box | Row) => ('t' in x ? x.t : (x.cells[0] ?? ''));
/** The questions behind a box, a row, or an arrow. */
const factsOf = (map: ConceptMap, x: {readonly facts: readonly string[]}) =>
  x.facts.flatMap(f => map.facts[f] ?? []);

/** The part of a map a section is in: which one, and its boxes or rows. */
interface Found {
  readonly score: number;
  readonly n: number;
  readonly p: Panel | Table;
  readonly main: number[];
}

/** Whether a question is one of this section's own. */
const isOf = (fact: FactSaid, item: Section) => {
  const [s = ''] = fact.src.split(' | ');
  return (
    s === item.section ||
    (s.startsWith('Activit') && names(s, item)) ||
    (/^(Table|Figure) /.test(s) && !!pageOf(fact, [item]))
  );
};

/**
 * For each section: the part of the map it's in. { panel: which one, main: its
 * boxes or rows, lit and arrows: what leads to them and on from them,
 *  chain: up to four of those in a row, words: what the book says about it }.
 *  Empty when the map has nothing on it.
 */
function fits(
  map: ConceptMap | null,
  all: readonly Topic[],
  items: readonly Section[],
): Record<string, Fit> {
  const out: Record<string, Fit> = {};
  if (!map) return out;
  for (const item of items) {
    const its = new Set(all.filter(t => names(t.where, item)).map(t => t.n));
    const title = new Set(words(item.title));
    let best: Found | null = null;
    for (const [n, p] of map.panels.entries()) {
      // one about nothing else says more
      const about = [...numbers(p.topics)];
      const shared = about.filter(t => its.has(t)).length / about.length;
      if (!shared) continue;
      const pieces = piecesOf(p);
      const facts = (x: {readonly facts: readonly string[]}) => factsOf(map, x);
      const named = pieces.flatMap((x, i) => {
        const w = words(nameOf(x));
        return w.length && w.every(y => title.has(y)) ? [i] : [];
      });
      const own = pieces.flatMap((x, i) =>
        facts(x).some(f => isOf(f, item)) ||
        (p.type === 'panel' &&
          p.arrows.some(a => a.b === i && facts(a).some(f => isOf(f, item))))
          ? [i]
          : [],
      );
      // "Thyroid gland", not only "Thyroid C cells"
      const inFull = named.some(i =>
        item.title
          .toLowerCase()
          .includes(nameOf(sure(pieces[i])).toLowerCase()),
      );
      // a diagram shows where it fits better than a table does
      const score =
        (inFull ? 2 : 0) +
        (named.length ? 4 : 0) +
        (own.length ? 2 : 0) +
        (p.type === 'panel' ? 1 : 0) +
        shared;
      if (!best || score > best.score) {
        best = {score, n, p, main: named.length ? named : own};
      }
    }
    if (best) out[item.section] = around(map, best, item, items);
  }
  return out;
}

function around(
  map: ConceptMap,
  {n, p, main}: Found,
  item: Section,
  items: readonly Section[],
): Fit {
  const got: Fit = {panel: n, title: p.title, main};
  let from = main.flatMap(i => factsOf(map, sure(piecesOf(p)[i])));
  if (p.type === 'panel') {
    const lit = new Set(main);
    const arrows = new Set<number>();
    // more than that is most of the panel: then nothing has to lead to it
    const [m] = main;
    if (m !== undefined && main.length < 4) {
      for (const one of main) {
        for (let at = one, i = 0; i < 4; i++) {
          // back to where it starts
          const to = at;
          const a = p.arrows.findIndex(
            x => x.b === to && !x.inh && !lit.has(x.a),
          );
          if (a === -1) break;
          arrows.add(a);
          at = sure(p.arrows[a]).a;
          lit.add(at);
        }
        for (const [i, x] of p.arrows.entries()) {
          if (x.a === one && !x.inh) {
            arrows.add(i);
            lit.add(x.b);
          } else if (x.b === one && lit.has(x.a) && !x.inh) {
            arrows.add(i);
          }
        }
      }
      const back: number[] = [];
      const on = p.arrows.find(x => x.a === m && !x.inh);
      for (let at = m; back.length < 2;) {
        const to = at;
        const a = p.arrows.find(
          x =>
            x.b === to &&
            !x.inh &&
            lit.has(x.a) &&
            !back.includes(x.a) &&
            x.a !== m,
        );
        if (!a) break;
        at = a.a;
        back.unshift(at);
      }
      const row = [...back, m, ...(on ? [on.b] : [])];
      if (row.length > 1) {
        got.chain = row.map(i => {
          const {t, s, sl} = sure(p.boxes[i]);
          return [t, s ?? sl.join(' '), i === m];
        });
      }
    }
    got.lit = [...lit];
    got.arrows = [...arrows];
    from = [
      ...from,
      ...p.arrows
        .filter(a => main.includes(a.b) || main.includes(a.a))
        .flatMap(x => factsOf(map, x)),
    ];
  }
  const f = from.find(x => isOf(x, item)) ?? from[0];
  if (f) got.words = {id: f.id, q: f.q, a: f.a, page: pageOf(f, items)};
  return got;
}

/**
 * What the main screen draws a whole map from: its panels, and what the book
 * says about each part of it.
 */
function whole(
  map: ConceptMap | null,
  items: readonly Section[],
): WholeMap | null {
  if (!map) return null;
  return {
    panels: map.panels,
    facts: Object.fromEntries(
      Object.entries(map.facts).map(([k, f]) => [
        k,
        {id: k, q: f.q, a: f.a, page: pageOf(f, items)},
      ]),
    ),
  };
}

export {read, course, topics, fits, whole, names};

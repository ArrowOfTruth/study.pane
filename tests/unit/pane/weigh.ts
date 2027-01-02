// One device's own file, here and another one in OneDrive
// (apps/windows/progress.ts, weigh): an older one of its own never brings back
// what you took away since, and nothing that another computer with the same name
// did is left out. With the files that the real Progress writes, for every kind
// of what's yours.
import test from 'node:test';
import type {TestContext} from 'node:test';
import type {Note} from '../../../apps/shared/rules/notebook.ts';
import {hasFields, readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {together} from '../../../apps/shared/rules/together.ts';
import {joined, weigh} from '../../../apps/windows/progress.ts';
import {
  C,
  Progress,
  assert,
  folder,
  fs,
  notes,
  path,
} from '../../helpers/unit.kit.ts';
import {random} from '../../integration/syncing/computer/fuzz.ts';

const DAY = 'lec/2027-02-02';
const V = 'vid:madeup01801';
const CARD = 'ch.18:CP-01';
const KINDS = {
  progress: `${C}.json`,
  cards: `${C}.cards.json`,
  notes: `${C}.notes.json`,
  colors: 'all.colors.json',
} as const;
type Name = keyof typeof KINDS;
const NAMES = ['progress', 'cards', 'notes', 'colors'] as const;
const at = (k: Name) =>
  `study.pane/cloud.sync/progress/devices/my.pc/${KINDS[k]}`;

/** A page with the note open, which does as editor.ts does. */
interface Open {
  html: string;
  at: number;
  saw: Note['saw'];
}
const linesOf = (html: string) => html.split(/(?<=<\/div>)/).filter(Boolean);

/**
 * A computer called MY-PC, and what you do on it. now: its clock. Each thing you
 * do is in its file right after, and had() gives every version there was.
 */
function computer(t: TestContext) {
  const top = folder(t);
  const clock = {now: 1.8e12};
  t.mock.method(Date, 'now', () => clock.now);
  const p = new Progress(top, 'MY-PC');
  const had: Record<Name, string[]> = {
    progress: [],
    cards: [],
    notes: [],
    colors: [],
  };
  const file = (k: Name) => path.join(top, 'devices/my.pc', KINDS[k]);
  const saves = (k: Name) => {
    assert.deepEqual(p.saveNow(), []);
    const text = fs.readFileSync(file(k), 'utf8');
    if (had[k].at(-1) !== text) had[k].push(text);
  };
  const fromFile = () => {
    const its = fs.existsSync(file('notes'))
      ? readOwn<{notes: Record<string, Note>}>(
          fs.readFileSync(file('notes'), 'utf8'),
        ).notes[DAY]
      : undefined;
    return its && {...its, device: 'my.pc'};
  };
  return {
    p,
    clock,
    had,
    file,
    does(change: Parameters<Progress['change']>[2]) {
      p.change(C, V, change);
      saves('progress');
    },
    sits(id: string) {
      p.record(C, {id, start: new Date(clock.now).toISOString(), seconds: 9});
      saves('progress');
    },
    answers(...line: [what: number | string, when: number, which?: number]) {
      void p.kept.cards.keep(C, [CARD, ...line]);
      saves('cards');
    },
    picks(is: number[] | null) {
      void p.kept.colors.keep('all', {list: 'items', is, at: clock.now});
      saves('colors');
    },
    paints(color: number) {
      const its = {list: 'courses', is: {[C]: color}, at: clock.now};
      void p.kept.colors.keep('all', its);
      saves('colors');
    },
    opens: (): Open => {
      const {html, at: when, saw} = fromFile() ?? {html: '', at: 0, saw: {}};
      return {html, at: when, saw: {...saw, 'my.pc': when}};
    },
    /** hears: it takes in first what another window typed meanwhile. */
    types(on: Open, change: (html: string) => string, hears = true) {
      const n = fromFile();
      let html = change(on.html);
      const its = hears && n && notes.news({...on, kept: on.at}, n);
      if (its) {
        const here = linesOf(html);
        html = together(linesOf(on.html), here, linesOf(its.now.html), {
          knew: its.knew,
        })
          .map(x => (typeof x === 'number' ? sure(here[x]) : x))
          .join('');
        Object.assign(on, its.now);
      }
      if (html === on.html) return;
      const [last, sum] = [on.at, notes.sum(on.html)];
      Object.assign(on, {html, at: Math.max(clock.now, on.at + 1)});
      const note = {html, at: on.at, saw: on.saw};
      void p.kept.notes.keep(C, {key: DAY, note, last, sum});
      saves('notes');
    },
  };
}

/** What counts of two versions: the texts are put in files, as the syncing does. */
function asked(t: TestContext) {
  const d = folder(t);
  const [a, b] = [path.join(d, 'a'), path.join(d, 'b')];
  return (k: Name, here: string, other: string) => {
    fs.writeFileSync(a, here);
    fs.writeFileSync(b, other);
    return weigh(at(k), a, b);
  };
}

/** None of the older versions of a file has anything that the newest lacks. */
function nothingBack(
  had: Record<Name, string[]>,
  ask: ReturnType<typeof asked>,
  why = '',
) {
  for (const k of NAMES) {
    const now = had[k].at(-1);
    if (now === undefined) continue;
    for (const [n, old] of had[k].slice(0, -1).entries()) {
      assert.equal(ask(k, now, old), 'here', `${why} ${k}, its version ${n}`);
    }
  }
}

void test('what you took away never comes back from an older file: a checkmark, a plan, a rating, a text, a color', t => {
  const c = computer(t);
  const step = () => (c.clock.now += 60_000);
  c.does({done: new Date(c.clock.now).toISOString(), planned: '2027-02-02'});
  step();
  c.does({done: null, planned: null});
  c.does({at: 300, length: 600, watched: [[0, 300]]});
  step();
  c.does({at: 20, watched: [[300, 320]]});
  c.answers(4, c.clock.now);
  const first = c.clock.now;
  step();
  c.answers(0, c.clock.now, first);
  c.answers('back', step());
  const on = c.opens();
  for (const html of ['<div>one</div><div>two</div>', '<div>one</div>', '']) {
    step();
    c.types(on, () => html);
  }
  c.picks([2, 1, 3, 4, 5, 6]);
  step();
  c.picks(null);
  const sizes = NAMES.map(k => c.had[k].length);
  assert.deepEqual(sizes, [4, 3, 3, 2]);
  nothingBack(c.had, asked(t));
});

void test('at random, with one window or two, and a clock that is set back or is an hour off', t => {
  const ask = asked(t);
  for (let round = 0; round < 10; round++) {
    const rnd = random(round);
    const which = (n: number) => Math.floor(rnd() * n);
    const pick = <X>(a: readonly X[]): X => sure(a[which(a.length)]);
    const c = computer(t);
    const windows = [c.opens(), c.opens()];
    for (let n = 0; n < 25; n++) {
      c.clock.now += pick([0, 1, 40, 5000, 90_000]);
      if (rnd() < 0.1) c.clock.now -= 3_600_000;
      const iso = new Date(c.clock.now).toISOString();
      const what = rnd();
      if (what < 0.3) {
        c.does(
          pick([
            {done: iso},
            {done: null},
            {planned: '2027-02-03'},
            {planned: null},
            {at: n * 10, length: 600, watched: [[n * 10, n * 10 + 7.33]]},
          ]),
        );
      } else if (what < 0.35) {
        c.sits(`s${n}`);
      } else if (what < 0.5) {
        c.answers(pick([1, 2, 3, 4, 'back']), c.clock.now);
      } else if (what < 0.6) {
        c.picks(
          [null, [2, 1, 3, 4, 5, 6], [1, 2, 3, 4, 6, 5]][which(3)] ?? null,
        );
      } else {
        const on = round % 2 ? pick(windows) : sure(windows[0]);
        c.types(on, html => {
          const all = linesOf(html);
          const x = rnd();
          if (x < 0.1) return '';
          if (x < 0.4) return all.slice(1).join('');
          return [...all, `<div>t${n}</div>`].join('');
        });
      }
    }
    nothingBack(c.had, ask, `round ${round}:`);
    t.mock.reset();
  }
});

void test('two computers of one name: whatever either did is in both, and both come to the very same', t => {
  const ask = asked(t);
  const [a, b] = [computer(t), computer(t)];
  for (const [c, n] of [
    [a, 1],
    [b, 2],
  ] as const) {
    t.mock.method(Date, 'now', () => 1.8e12 + n);
    c.does({[n === 1 ? 'done' : 'planned']: n === 1 ? '2027-02-02' : null});
    c.sits(`s${n}`);
    c.answers(n, 1.8e12 + n);
    c.types(c.opens(), () => `<div>by ${n}</div>`);
    if (n === 1) c.picks([2, 1, 3, 4, 5, 6]);
    else c.paints(4);
  }
  for (const k of NAMES) {
    const [x, y] = [a, b].map(c => fs.readFileSync(c.file(k), 'utf8'));
    const [mine, its] = [sure(x), sure(y)];
    const both = ask(k, mine, its);
    assert.ok(both && both !== 'here', k);
    // the other one takes it, and the first one had it: neither goes on
    assert.deepEqual(ask(k, its, both.text), {text: both.text}, k);
    assert.equal(ask(k, both.text, its), 'here', k);
    assert.equal(ask(k, both.text, mine), 'here', k);
    // and when both put them together at once, and only one could be sent: the
    // other one takes that, or sends its own, and the first one takes it
    const other = ask(k, its, mine);
    assert.ok(other && other !== 'here', k);
    if (other.text !== both.text) {
      const now = ask(k, other.text, both.text);
      assert.ok(now, k);
      const sent = now === 'here' ? other.text : now.text;
      if (sent !== both.text) {
        assert.deepEqual(ask(k, both.text, sent), {text: sent}, k);
      }
    }
  }
  const all = (k: Name) => {
    const r = ask(
      k,
      fs.readFileSync(a.file(k), 'utf8'),
      fs.readFileSync(b.file(k), 'utf8'),
    );
    return r && r !== 'here' ? r.text : '';
  };
  assert.match(all('progress'), /s1[^]*s2/);
  assert.match(all('cards'), new RegExp(`${CARD}",1[^]*${CARD}",2`));
  assert.match(all('notes'), /by 1[^]*by 2|by 2[^]*by 1/);
  assert.match(all('colors'), /"kite.101": 4[^]*2,\s*1,\s*3/);
});

void test("nobody can tell with one that's cut off, empty, or of a newer version: none of it is ever left out", t => {
  const ask = asked(t);
  const c = computer(t);
  c.does({done: '2027-02-02'});
  c.answers(3, 1.8e12);
  c.types(c.opens(), () => '<div>a</div>');
  c.picks([2, 1, 3, 4, 5, 6]);
  for (const k of NAMES) {
    const now = sure(c.had[k].at(-1));
    const d = readOwn<Record<string, unknown>>(now);
    const bad = {
      'no bytes': '',
      'only nulls': '\0'.repeat(now.length),
      'cut off': now.slice(0, -9),
      'nothing in it': '{}',
      'a list': '[]',
      'a newer version': JSON.stringify({...d, version: 99}),
      'a field nobody knows': JSON.stringify({...d, later: {a: 1}}),
    };
    for (const [why, text] of Object.entries(bad)) {
      const [r, q] = [ask(k, now, text), ask(k, text, now)];
      // one field more of its own, on all that's here: it can count as it is
      if (why === 'a field nobody knows' && r) {
        assert.deepEqual([r, q], [{text}, 'here'], k);
        continue;
      }
      assert.deepEqual([r, q], [null, null], `${k}: ${why}`);
    }
  }
  // deeper in it, where a part is put together from two
  const more: Array<[k: Name, from: string, to: string]> = [
    ['progress', '"set": {', '"later": 1, "set": {'],
    ['notes', '"saw": {', '"later": 1, "saw": {'],
    ['colors', '"at":', '"later": 1, "at":'],
    ['cards', '",3,', '","later",'],
  ];
  for (const [k, from, to] of more) {
    const now = sure(c.had[k].at(-1));
    const its = now.replace(from, to);
    assert.notEqual(its, now, k);
    const r = ask(k, now, its);
    if (r) assert.match(r === 'here' ? now : r.text, /later/, k);
  }
  // nor where both have something of their own, at any level of either one
  const o = computer(t);
  t.mock.method(Date, 'now', () => 1.8e12 + 5);
  o.does({planned: '2027-02-04'});
  o.answers(1, 1.8e12 + 5);
  o.types(o.opens(), () => '<div>o</div>');
  o.paints(4);
  const levels = (x: unknown): string[] => {
    const all: string[] = [];
    const go = (y: unknown) => {
      if (hasFields(y)) {
        Object.assign(y, {later: 1});
        all.push(JSON.stringify(x));
        Reflect.deleteProperty(y, 'later');
      }
      if (!hasFields(y) && !Array.isArray(y)) return;
      for (const z of Object.values(y)) go(z);
    };
    go(x);
    return all;
  };
  for (const k of NAMES) {
    const [x, y] = [sure(c.had[k].at(-1)), sure(o.had[k].at(-1))];
    for (const [one, two] of [
      [x, y],
      [y, x],
    ] as const) {
      for (const its of levels(JSON.parse(one))) {
        for (const [here, other] of [
          [its, two],
          [two, its],
        ] as const) {
          const r = ask(k, here, other);
          if (r) assert.match(r === 'here' ? here : r.text, /later/, its);
        }
      }
    }
  }
  // nor as the folder moves, which puts two together the same way
  const d = folder(t);
  const [a, b] = ['a', 'b'].map(n => path.join(d, n));
  const now = sure(c.had.progress.at(-1));
  fs.writeFileSync(sure(a), now);
  fs.writeFileSync(sure(b), now.replace('"set": {', '"later": 1, "set": {'));
  assert.equal(joined(at('progress'), sure(a), sure(b)), null);
});

// At the start, another program keeps the pane from reading what waited on this
// computer (apps/windows/progress.ts, olds). It's there, so it's never taken for
// none: nothing is put over it, what comes meanwhile goes in the next file, and
// all of it is in the courses' files once it can be read, each once.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  C,
  Progress,
  assert,
  folder,
  fs,
  notes,
  path,
} from '../../helpers/unit.kit.ts';

const OTHER = 'tide.102';
const K = 'lec/2027-01-19';
const made = (d: string) => {
  const p = new Progress(path.join(d, 'progress'), 'pc');
  for (const k of Object.values(p.kept)) k.keepIn(path.join(d, 'here'));
  return p;
};
const here = (d: string) =>
  fs.existsSync(path.join(d, 'here'))
    ? fs.readdirSync(path.join(d, 'here')).filter(f => !f.endsWith('.tmp'))
    : [];
/** What's there after the pane ended right now. */
function copyOf(t: TestContext, d: string) {
  const at = path.join(folder(t), 'after');
  fs.cpSync(d, at, {recursive: true});
  return at;
}
/**
 * Another program has these open: nobody reads them, writes over them, or takes
 * them away. By their names, in any folder. Gives what lets them go.
 */
function shut(t: TestContext, ...names: string[]) {
  const look = (f: unknown) => {
    if (typeof f === 'string' && names.includes(path.basename(f))) {
      if (!fs.existsSync(f)) return;
      throw Object.assign(new Error('EBUSY: in use'), {code: 'EBUSY'});
    }
  };
  const {readFileSync, renameSync, rmSync} = fs;
  const all = [
    t.mock.method(fs, 'readFileSync', (...a: unknown[]) => {
      look(a[0]);
      return Reflect.apply(readFileSync, fs, a) as unknown;
    }),
    t.mock.method(fs, 'renameSync', (a: string, b: string) => {
      look(b);
      renameSync(a, b);
    }),
    t.mock.method(fs, 'rmSync', (f: string, o?: fs.RmOptions) => {
      look(f);
      rmSync(f, o);
    }),
  ];
  return () => {
    for (const m of all) m.mock.restore();
  };
}
const note = (html: string, at: number, last = 0, key = K) => ({
  key,
  note: {html, at, saw: {}},
  last,
});
const typed = (p: Progress, course = C, key = K) =>
  notes.gather(p.kept.notes.all(course).files).notes[key]?.html;

/** Each kind: its file, two changes to it, and which of them are saved. */
const KINDS = {
  notes: {
    file: 'notes.json',
    course: C,
    changes: [
      note('a', 10, 0, 'lec/2027-01-19'),
      note('b', 20, 0, 'lec/2027-01-21'),
      note('c', 30, 0, 'lec/2027-01-26'),
    ],
    its: (p: Progress) =>
      Object.values(p.kept.notes.own(C).notes).map(n => n.html),
  },
  cards: {
    file: 'answers.jsonl',
    course: C,
    changes: [
      ['a', 3, 10, 5],
      ['b', 3, 20, 5],
      ['c', 3, 30, 5],
    ],
    its: (p: Progress) => p.kept.cards.own(C).answers.map(a => a[0]),
  },
  colors: {
    file: 'colors.json',
    course: 'all',
    changes: [
      {list: 'items', is: [2, 1, 3, 4, 5, 6], at: 10},
      {list: 'courses', is: {[C]: 2}, at: 20},
      {list: 'courses', is: {[C]: 3}, at: 30},
    ],
    its: (p: Progress) => {
      const {items, courses} = p.kept.colors.own('all');
      return [
        items?.at === 10 && 'a',
        courses?.at === 20 && 'b',
        courses?.at === 30 && 'c',
      ].filter(Boolean);
    },
  },
  progress: {
    file: 'progress.unsaved.json',
    course: C,
    changes: ['a', 'b', 'c'].map(start => ({
      sitting: {id: 'v', start, seconds: 5},
    })),
    its: (p: Progress) => p.kept.progress.own(C).log.map(x => x.start),
  },
};
type Name = keyof typeof KINDS;
const NAMES: Name[] = ['notes', 'cards', 'colors', 'progress'];
/** Have this waiting in the file on this computer, as a crash leaves it. */
async function waiting(t: TestContext, name: Name) {
  const d = folder(t);
  const p = made(d);
  const {course, changes, file} = KINDS[name];
  await p.kept[name].keep(course, changes[0]);
  if (!p.kept[name].isAlways) {
    // only once its own file couldn't be written
    const close = shut(t, `${course}.json`);
    fs.writeFileSync(p.kept[name].file(course), '');
    assert.equal((await p.save()).length, 1);
    close();
    fs.rmSync(p.kept[name].file(course));
  }
  assert.ok(here(d).includes(file), file);
  return copyOf(t, d);
}

void test('a file that waits on this computer and that nobody can read at the start: nothing is put over it, and all of it is there once, for every kind', async t => {
  for (const name of NAMES) {
    for (const held of ['', '.parts', 'both']) {
      for (const how of ['saved', 'closed', 'ended', 'ended at once']) {
        const say = `${name}${held}, ${how}`;
        const {file, course, changes, its} = KINDS[name];
        const d = await waiting(t, name);
        const first = path.join(d, 'here', file);
        if (held) {
          const text = fs.readFileSync(first, 'utf8');
          fs.writeFileSync(
            `${first}.parts`,
            JSON.stringify({before: 'x', of: 'x', parts: {}}),
          );
          assert.ok(text);
        }
        const was = fs.readFileSync(first, 'utf8');
        const open = shut(
          t,
          ...(held === '.parts' ? [] : [file]),
          ...(held ? [`${file}.parts`] : []),
        );
        let p = made(d);
        assert.equal(
          await p.kept[name].keep(course, changes[1]),
          '',
          `${say}: kept`,
        );
        if (how !== 'ended at once') assert.deepEqual(await p.save(), [], say);
        let at = d;
        if (how.startsWith('ended')) {
          at = copyOf(t, d);
          p = made(at);
          assert.equal(await p.kept[name].keep(course, changes[2]), '', say);
          assert.deepEqual(await p.save(), [], say);
        }
        assert.ok(
          p.busy && p.kept[name].isHeld,
          `${say}: it may have something`,
        );
        open();
        assert.equal(
          fs.readFileSync(path.join(at, 'here', file), 'utf8'),
          was,
          say,
        );
        assert.deepEqual(
          how === 'closed' ? p.saveNow() : await p.save(),
          [],
          say,
        );
        const all = its(p).map(String).toSorted();
        const isLast = how.startsWith('ended');
        const expected =
          name === 'progress' && how === 'ended at once'
            ? ['a', 'c']
            : name === 'colors' && isLast
              ? ['a', 'c']
              : isLast
                ? ['a', 'b', 'c']
                : ['a', 'b'];
        assert.deepEqual(all, expected, say);
        assert.ok(!p.busy && !p.kept[name].isDue, say);
        assert.deepEqual(here(at), [], say);
        assert.equal(
          path.basename(p.kept[name].safe),
          file,
          'the first is used again',
        );
      }
    }
  }
});

void test('ended a second time, with both of them held: what comes goes in a third, and all of it is there once', async t => {
  for (const name of ['notes', 'cards'] as const) {
    const {file, course, changes, its} = KINDS[name];
    const d = await waiting(t, name);
    let open = shut(t, file);
    await made(d).kept[name].keep(course, changes[1]);
    open();
    open = shut(t, file, `${file}.2`);
    const p = made(d);
    assert.equal(await p.kept[name].keep(course, changes[2]), '');
    assert.deepEqual(
      here(d).filter(f => !f.endsWith('.parts')),
      [file, `${file}.2`, `${file}.3`],
    );
    assert.deepEqual(await p.save(), []);
    open();
    // one of them is free first
    open = shut(t, `${file}.2`);
    assert.deepEqual(await p.save(), []);
    assert.deepEqual(its(p).toSorted(), ['a', 'c']);
    open();
    assert.deepEqual(await p.save(), []);
    assert.deepEqual(its(p).toSorted(), ['a', 'b', 'c']);
    assert.deepEqual(here(d), []);
  }
});

void test('what is newest is only beside the file, and that cannot be read: it is there once all the same', async t => {
  const d = folder(t);
  const p = made(d);
  await p.kept.notes.keep(C, note('a', 10));
  // the file itself is open just now, so what's typed on goes beside it
  const {renameSync} = fs;
  const one = t.mock.method(fs, 'renameSync', (a: string, b: string) => {
    if (b === p.kept.notes.safe) {
      throw Object.assign(new Error('EPERM'), {code: 'EPERM'});
    }
    renameSync(a, b);
  });
  assert.match(await p.kept.notes.keep(C, note('ab', 20, 10)), /EPERM/);
  one.mock.restore();
  const at = copyOf(t, d);
  const open = shut(t, 'notes.json.parts');
  const after = made(at);
  await after.kept.notes.keep(C, note('c', 30, 0, 'lec/2027-01-21'));
  await after.save();
  open();
  assert.deepEqual(await after.save(), []);
  assert.equal(typed(after), 'ab');
  assert.equal(typed(after, C, 'lec/2027-01-21'), 'c');
  assert.deepEqual(here(at), []);
});

void test('it is said once it is held for ten seconds, and not anymore once it is read', async t => {
  const d = await waiting(t, 'notes');
  const from = Date.now();
  let now = from;
  t.mock.method(Date, 'now', () => now);
  const open = shut(t, 'notes.json');
  const p = made(d);
  const {notes: its} = p.kept;
  assert.deepEqual(await its.tidy(), [], 'a moment is nothing');
  now = from + 10_000;
  assert.deepEqual(await its.tidy(), ['notes.json: EBUSY: in use']);
  await its.keep(C, note('b', 20, 0, 'lec/2027-01-21'));
  assert.equal(await its.tidy(), null, 'a save does it');
  assert.deepEqual(await p.save(), ['notes.json: EBUSY: in use']);
  assert.deepEqual(
    await its.tidy(),
    ['notes.json: EBUSY: in use'],
    'each time',
  );
  open();
  assert.deepEqual(await its.tidy(), []);
  assert.equal(await its.tidy(), null);
  assert.equal(typed(p), 'a');
});

void test('it was read, and cannot be taken away: what was in it does not come back, and it is asked less and less', async t => {
  const d = await waiting(t, 'notes');
  const open = shut(t, 'notes.json');
  const p = made(d);
  const {notes: its} = p.kept;
  open();
  const {rmSync} = fs;
  let tries = 0;
  const stuck = t.mock.method(fs, 'rmSync', (f: string, o?: fs.RmOptions) => {
    if (path.basename(f) === 'notes.json') {
      tries++;
      throw Object.assign(new Error('EPERM'), {code: 'EPERM'});
    }
    rmSync(f, o);
  });
  const from = Date.now();
  let now = from;
  const clock = t.mock.method(Date, 'now', () => now);
  assert.deepEqual(await p.save(), ['notes.json: EPERM']);
  assert.equal(typed(p), 'a');
  // typed on, and ended: the old text isn't under it
  const last = sure(its.own(C).notes[K]).at;
  await its.keep(C, {
    ...note('ab', last + 1, last),
    note: {html: 'ab', at: last + 1, saw: {pc: last}},
  });
  await p.save();
  const after = made(copyOf(t, d));
  await after.save();
  assert.equal(typed(after), 'ab');
  tries = 0;
  for (; now < from + 3_600_000; now += 10_000) await its.tidy();
  assert.ok(tries > 3 && tries < 15, String(tries));
  stuck.mock.restore();
  now += 600_000;
  assert.deepEqual(await its.tidy(), []);
  assert.deepEqual(here(d), []);
  clock.mock.restore();
});

void test("one course's file is held while it is taken up: the other's is saved, and ended then, each is there once", async t => {
  const d = folder(t);
  const one = made(d);
  await one.kept.cards.keep(C, ['a', 3, 10, 5]);
  await one.kept.cards.keep(OTHER, ['b', 3, 20, 5]);
  let open = shut(t, 'answers.jsonl');
  const p = made(d);
  open();
  open = shut(t, `${OTHER}.cards.json`);
  fs.writeFileSync(
    p.kept.cards.file(OTHER),
    JSON.stringify({version: 1, answers: []}),
  );
  const wrong = await p.save();
  assert.ok(
    wrong.some(x => x.startsWith(`${OTHER}.cards.json: `)),
    wrong.join('\n'),
  );
  open();
  for (const [q, at] of [
    [made(copyOf(t, d)), ''],
    [p, d],
  ] as const) {
    assert.deepEqual(await q.save(), []);
    assert.deepEqual(
      q.kept.cards.own(C).answers.map(a => a[0]),
      ['a'],
    );
    assert.deepEqual(
      q.kept.cards.own(OTHER).answers.map(a => a[0]),
      ['b'],
    );
    if (at) assert.deepEqual(here(at), []);
  }
});

void test('what a crash left alone beside one goes at the next start', t => {
  const d = folder(t);
  const at = path.join(d, 'here');
  fs.mkdirSync(at, {recursive: true});
  const names = [
    'notes.json.parts',
    'notes.json.2.parts',
    'notes.json.3',
    'notes.json.3.parts',
    'notes.jsonx.parts',
  ];
  for (const f of names) {
    fs.writeFileSync(path.join(at, f), '{"was":{},"waits":{}}');
  }
  made(d);
  assert.deepEqual(here(d), names.slice(2));
});

void test('a note was in its file already, and was typed over while the one from before is held: it does not come back', async t => {
  const d = folder(t);
  const one = made(d);
  await one.kept.notes.keep(C, note('first', 10));
  const at = copyOf(t, d); // ended right after the course's file had it
  await one.save();
  fs.cpSync(path.join(d, 'progress'), path.join(at, 'progress'), {
    recursive: true,
  });
  const page = (p: Progress) =>
    sure(notes.gather(p.kept.notes.all(C).files).notes[K]);
  const type = async (p: Progress, html: string) => {
    const was = page(p);
    const its = {
      key: K,
      last: was.at,
      note: {html, at: was.at + 1, saw: was.saw},
    };
    assert.equal(await p.kept.notes.keep(C, its), '');
  };
  for (const how of [
    '',
    'ended',
    'both held',
    'the list is held',
    'the list is damaged',
  ]) {
    const to = copyOf(t, at);
    let open = shut(t, 'notes.json');
    let p = made(to);
    await type(p, 'second');
    await p.save();
    await type(p, 'third');
    await p.save();
    assert.deepEqual(here(to), ['notes.json', 'notes.json.2']);
    open();
    if (how === 'the list is damaged') {
      fs.writeFileSync(path.join(to, 'here', 'notes.json.2'), '{"was":{"ki');
    }
    if (how) {
      open = shut(
        t,
        how === 'both held' ? 'notes.json' : '',
        how === 'ended' ? '' : 'notes.json.2',
      );
      p = made(to);
      await p.save();
      open();
    }
    await p.save();
    const all = ['first', 'third'].filter(x => page(p).html.includes(x));
    // without the list it's there twice, and never gone
    assert.deepEqual(
      all,
      how.startsWith('the') ? ['first', 'third'] : ['third'],
      how,
    );
    assert.deepEqual(here(to), []);
  }
});

void test('two parts of a note wait in it, and the last was in its file already and typed over: neither comes back', async t => {
  const d = folder(t);
  const at = path.join(d, 'here');
  const one = (html: string, time: number, last: number) => ({
    [C]: {[K]: [{html, at: time, saw: {}}, last]},
  });
  const text = JSON.stringify(one('b', 20, 0));
  fs.mkdirSync(at, {recursive: true});
  fs.writeFileSync(path.join(at, 'notes.json'), text);
  const parts = {[C]: [one('a', 10, 0)[C], one('b', 20, 10)[C]]};
  fs.writeFileSync(
    path.join(at, 'notes.json.parts'),
    JSON.stringify({before: '', of: text, parts}),
  );
  const open = shut(t, 'notes.json');
  const p = made(d);
  fs.writeFileSync(
    p.kept.notes.file(C),
    JSON.stringify({version: 1, notes: {[K]: {html: 'b', at: 20, saw: {}}}}),
  );
  await p.kept.notes.keep(C, note('c', 30, 20));
  await p.save();
  open();
  assert.deepEqual(await p.save(), []);
  assert.equal(typed(p), 'c');
});

void test('a page types on that has not seen yet what was taken up: that stays, under what it types', async t => {
  const d = await waiting(t, 'notes');
  const open = shut(t, 'notes.json');
  const p = made(d);
  const type = async (html: string, at: number, last: number) =>
    p.kept.notes.keep(C, {
      key: K,
      last,
      note: {html, at, saw: last ? {pc: last} : {}},
    });
  await type('one', 200, 0);
  await p.save();
  open();
  await p.save();
  await type('one two', 300, 200);
  await p.save();
  assert.equal(typed(p), 'one two<div><br></div>a');
});

void test('a note made empty is held, and was typed in since: what was typed stays, and nothing else', async t => {
  const d = folder(t);
  const one = made(d);
  await one.kept.notes.keep(C, note('', 20, 10));
  const at = copyOf(t, d);
  const open = shut(t, 'notes.json');
  const p = made(at);
  await p.kept.notes.keep(C, note('since', 30, 10));
  await p.save();
  open();
  await p.save();
  assert.equal(typed(p), 'since');
});

void test('a damaged one is as it was before: it holds up nothing', async t => {
  const d = folder(t);
  fs.mkdirSync(path.join(d, 'here'), {recursive: true});
  fs.writeFileSync(path.join(d, 'here', 'notes.json'), '{"kite.101":{"lec/20');
  const open = shut(t, 'notes.json');
  const p = made(d);
  await p.kept.notes.keep(C, note('b', 20));
  open();
  assert.deepEqual(await p.save(), []);
  assert.equal(typed(p), 'b');
  assert.deepEqual(here(d), []);
});

// ---- at random

const ROUNDS = Number(process.env['PANE_ROUNDS'] ?? 15);
/** 0 to 1, the same again for the same number. */
const chance = (seed: number) => {
  let x = seed * 2_654_435_761 + 1;
  return () => {
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
};
const turnOver = async () =>
  new Promise<void>(resolve => {
    setImmediate(resolve);
  });
const numbers = (html = '') =>
  [...html.matchAll(/note (\d+)/g)].map(x => Number(x[1]));

/**
 * One round: up to five starts, each with some of the files held for a while.
 * You type in one note, over all that's shown of it, and answer cards. The power
 * goes at any moment, and what the disk had no name for can be as it was before.
 * isFailing: the disk fails now and then too.
 */
async function round(t: TestContext, seed: number, isFailing: boolean) {
  const any = chance(seed);
  const upTo = (n: number) => Math.floor(any() * n);
  let d = folder(t);
  interface Move {
    readonly file: string;
    readonly was: Buffer | null;
  }
  // for each disk of the computer as it is now
  let moves: Record<string, Move[]> = {here: [], progress: []};
  let held = new Set<string>();
  const diskOf = (f: string) =>
    f.startsWith(d + path.sep)
      ? moves[sure(path.relative(d, f).split(path.sep)[0])]
      : undefined;
  const isHeld = (f: string) =>
    f.startsWith(path.join(d, 'here')) && held.has(path.basename(f));
  const look = (f: string) => {
    if (isHeld(f)) throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'});
  };
  const fails = (much: number) => {
    if (isFailing && any() < much) {
      throw Object.assign(new Error('EIO'), {code: 'EIO'});
    }
  };
  const {readFileSync, renameSync, rmSync, fsyncSync, openSync} = fs;
  const {open: openLater} = fs.promises;
  const was = (f: string) => (fs.existsSync(f) ? readFileSync(f) : null);
  const open = new Map<number, string>();
  const mocks = [
    t.mock.method(fs, 'readFileSync', (...a: unknown[]) => {
      if (typeof a[0] === 'string' && fs.existsSync(a[0])) look(a[0]);
      return Reflect.apply(readFileSync, fs, a) as unknown;
    }),
    t.mock.method(fs, 'renameSync', (a: string, b: string) => {
      look(b);
      fails(0.03);
      const before = was(b);
      renameSync(a, b);
      diskOf(b)?.push({file: b, was: before});
    }),
    t.mock.method(fs, 'rmSync', (f: string, o?: fs.RmOptions) => {
      look(f);
      const before = f.endsWith('.tmp') ? null : was(f);
      if (before) fails(0.05);
      rmSync(f, o);
      if (before) diskOf(f)?.push({file: f, was: before});
    }),
    t.mock.method(fs, 'openSync', (f: string, how: string) => {
      const n = openSync(f, how);
      open.set(n, f);
      return n;
    }),
    t.mock.method(fs, 'fsyncSync', (n: number) => {
      fsyncSync(n);
      const all = diskOf(sure(open.get(n)));
      if (all) all.length = 0; // and all before it
    }),
    t.mock.method(fs.promises, 'open', async (f: string, how: string) => {
      const its = await openLater(f, how);
      const sync = its.sync.bind(its);
      its.sync = async () => {
        const all = diskOf(f) ?? [];
        const had = new Set(all);
        for (let n = upTo(4); n > 0; n--) await turnOver();
        fails(0.04);
        await sync();
        all.splice(0, all.length, ...all.filter(x => !had.has(x)));
      };
      return its;
    }),
  ];
  let clock = Date.now();
  // what each text was typed over, and with that all it was made from
  const over: Array<Set<number>> = [new Set()];
  const kept = {notes: new Set<number>(), cards: new Set<number>()};
  let cards = 0;
  // the list of what was seen can be in a file that can't be read, while the one
  // before it can: then a text can come back. Twice, never gone
  let isTwice = isFailing;
  let p = made(d);
  const say = (when: string) => `round ${seed}, ${when}`;
  const check = (when: string) => {
    const all = numbers(typed(p));
    const isThere = (n: number): boolean =>
      all.includes(n) || over.some((x, m) => x.has(n) && isThere(m));
    for (const n of kept.notes) {
      assert.ok(
        isThere(n),
        `${say(when)}: note ${n} is gone: ${all.join(', ')}`,
      );
    }
    assert.equal(
      new Set(all).size,
      all.length,
      `${say(when)}: ${all.join(', ')}`,
    );
    if (!isTwice) {
      const back = all.filter(n => all.some(m => over[m]?.has(n)));
      assert.deepEqual(back, [], `${say(when)}: came back: ${all.join(', ')}`);
    }
    const lines = p.kept.cards.own(C).answers.map(a => a[2]);
    assert.equal(new Set(lines).size, lines.length, say(when));
    for (const n of kept.cards) {
      assert.ok(lines.includes(n), `${say(when)}: answer ${n} is gone`);
    }
  };
  const type = () => {
    const n = over.length;
    const v = notes.gather(p.kept.notes.all(C).files).notes[K];
    const seen = numbers(v?.html);
    over.push(new Set(seen.flatMap(x => [x, ...(over[x] ?? [])])));
    clock = Math.max(clock + 1, Date.now());
    const change = {
      key: K,
      note: {html: `<div>note ${n}</div>`, at: clock, saw: v?.saw ?? {}},
      last: v?.at ?? 0,
    };
    const its = p;
    void p.kept.notes.keep(C, change).then(no => {
      if (!no && its === p) kept.notes.add(n);
    });
  };
  for (let start = upTo(4); start >= 0; start--) {
    for (let n = 5 + upTo(15); n > 0; n--) {
      const what = any();
      const its = p;
      if (what < 0.35) {
        type();
      } else if (what < 0.5) {
        const at = ++cards;
        void p.kept.cards.keep(C, ['a', 3, at, 5]).then(no => {
          if (!no && its === p) kept.cards.add(at);
        });
      } else if (what < 0.75) {
        void p.save();
      } else if (what < 0.8) {
        p.saveNow();
      } else if (what < 0.9 && held.size) {
        held.delete(sure([...held][upTo(held.size)]));
      }
      for (let k = upTo(5); k > 0; k--) await turnOver();
    }
    if (!start) break;
    // the power goes, and the pane starts again
    const at = folder(t);
    for (const all of Object.values(moves)) {
      for (const {file, was: before} of all
        .splice(upTo(all.length + 1))
        .toReversed()) {
        if (before) fs.writeFileSync(file, before);
        else rmSync(file, {force: true});
      }
    }
    for (const f of ['here', 'progress']) {
      if (fs.existsSync(path.join(d, f))) {
        fs.cpSync(path.join(d, f), path.join(at, f), {recursive: true});
      }
    }
    moves = {here: [], progress: []};
    d = at;
    held = new Set(here(d).filter(() => any() < 0.5));
    isTwice ||= [...held].some(f => /^notes\.json\.\d/.test(f));
    p = made(d);
  }
  held.clear();
  for (const m of mocks) m.mock.restore();
  for (let n = 0; p.kept.notes.isDue || p.kept.cards.isDue; n++) {
    assert.ok(n < 5, say('it never ends'));
    await p.save();
  }
  check('at the end');
  p = made(d); // it also takes away what a crash left alone beside one
  check('at the next start');
  assert.deepEqual(here(d), [], say('at the next start'));
}

void test(`at random, ${ROUNDS} times: whatever is held at whichever start, and whenever the power goes, nothing is lost or comes back`, async t => {
  const from = Number(process.env['PANE_FROM'] ?? Date.now() % 1e6);
  for (let n = 0; n < ROUNDS; n++) await round(t, from + n, n % 3 === 2);
});

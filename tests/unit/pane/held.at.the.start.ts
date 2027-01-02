// At the start, another program keeps the pane from reading what waited on this
// computer (apps/windows/progress.ts, olds). It's there, so it's never taken for
// none: nothing is put over it, what comes meanwhile goes in the next file, and
// all of it is in the courses' files once it can be read, each once.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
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
// What's held, each as often as it is: one of two can be let go first. What
// stands in for fs is there once for all tests: two of them on top of each other
// can't be taken away in every order
const names: string[] = [];
const canUse = (f: unknown) => {
  if (typeof f === 'string' && names.includes(path.basename(f))) {
    if (f.includes(`${path.sep}tab${path.sep}`)) return; // the tablet's own
    if (!fs.existsSync(f)) return;
    throw Object.assign(new Error('EBUSY: in use'), {code: 'EBUSY'});
  }
};
let beforeMove: (f: string) => void = () => {};
let afterMove: (f: string) => void = () => {};
const {readFileSync: reading, renameSync: moving, rmSync: removing} = fs;
Object.assign(fs, {
  readFileSync: (...a: unknown[]) => {
    canUse(a[0]);
    return Reflect.apply(reading, fs, a) as unknown;
  },
  renameSync: (a: string, b: string) => {
    canUse(b);
    beforeMove(b);
    moving(a, b);
    afterMove(b);
  },
  rmSync: (f: string, o?: fs.RmOptions) => {
    canUse(f);
    beforeMove(f);
    removing(f, o);
    afterMove(f);
  },
});
/**
 * Another program has these open: nobody reads them, writes over them, or takes
 * them away. By their names, in any folder. Gives what lets them go.
 */
function shut(t: TestContext, ...its: string[]) {
  names.push(...its);
  const open = () => {
    for (const f of its.splice(0)) names.splice(names.indexOf(f), 1);
  };
  t.after(open);
  return open;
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
  const all = [
    'notes.json.parts',
    'notes.json.2.parts',
    'notes.json.3',
    'notes.json.3.parts',
    'notes.jsonx.parts',
  ];
  for (const f of all) {
    fs.writeFileSync(path.join(at, f), '{"was":{},"waits":{}}');
  }
  made(d);
  assert.deepEqual(here(d), all.slice(2));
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

const turnOver = async () =>
  new Promise<void>(resolve => {
    setImmediate(resolve);
  });
/** A page with the note open: what it was given, and what it sends. */
class Page {
  html = '';
  at = 0;
  saw: notes.Note['saw'] = {};
  readonly p: Progress;
  constructor(p: Progress) {
    this.p = p;
    this.open();
  }
  open() {
    const its = notes.gather(this.p.kept.notes.all(C).files).notes[K];
    this.html = its?.html ?? '';
    this.at = its?.at ?? 0;
    this.saw = its?.saw ?? {};
  }
  async type(html: string) {
    const last = this.at;
    const sum = notes.sum(this.html);
    this.at = Math.max(Date.now(), last + 1);
    this.html = html;
    const its = {html, at: this.at, saw: this.saw};
    return this.p.kept.notes.keep(C, {key: K, note: its, last, sum});
  }
}
const shown = (p: Progress) => typed(p)?.replaceAll('<div><br></div>', ' / ');

const fileOf = async (d: string, ...texts: string[]) => {
  // each from a page of its own that had seen none of the others
  const p = made(d);
  const pages = texts.map(() => new Page(p));
  for (const [n, x] of texts.entries()) await pages[n]?.type(x);
  await p.save();
  return p;
};
void test("a note is opened while its course's file is held: what you type on takes away nothing you didn't see", async t => {
  for (const how of ['saved', 'closed', 'saved before you type on']) {
    const d = folder(t);
    const p = await fileOf(d, 'before');
    const its = shut(t, `${C}.notes.json`);
    const page = new Page(p);
    assert.equal(page.html, '', 'there is nothing else to show');
    await page.type('since');
    assert.equal((await p.save()).length, 1);
    page.open();
    assert.equal(page.html, 'since', 'only what waits can be shown');
    if (how === 'saved before you type on') {
      its();
      await p.save();
    }
    await page.type('since, and on');
    its();
    if (how === 'closed') p.saveNow();
    else await p.save();
    assert.equal(shown(p), 'since, and on / before', how);
    assert.equal(shown(made(d)), 'since, and on / before', how);
    page.open();
    await page.type('all of it');
    await p.save();
    assert.equal(shown(made(d)), 'all of it', `${how}: now it was seen`);
  }
});

void test("what was typed over doesn't come back when the note is opened while its course's file is held", async t => {
  for (const isOpenedTwice of [false, true]) {
    const d = folder(t);
    const p = await fileOf(d, 'one', 'two');
    const page = new Page(p); // it has both
    assert.equal(shown(p), 'two / one');
    const its = shut(t, `${C}.notes.json`);
    await page.type('three');
    page.open();
    await page.type('three, and on');
    if (isOpenedTwice) page.open();
    await page.type('three, and on, and on');
    its();
    await p.save();
    assert.equal(shown(p), 'three, and on, and on');
    assert.equal(shown(made(d)), 'three, and on, and on');
  }
});

void test('two texts wait while the file is held: typed over, they are gone, and what was not seen stays', async t => {
  for (const isSaved of [false, true]) {
    const d = folder(t);
    const p = await fileOf(d, 'before');
    const its = shut(t, `${C}.notes.json`);
    const [a, b] = [new Page(p), new Page(p)];
    await a.type('one');
    await b.type('two');
    const page = new Page(p);
    assert.equal(shown(p), 'two / one');
    if (isSaved) {
      its();
      await p.save();
      assert.equal(shown(p), 'two / one / before');
    }
    await page.type('both');
    its();
    await p.save();
    assert.equal(shown(made(d)), 'both / before', String(isSaved));
  }
});

void test('the file is held again just as it was written: a page that was given only what waits has not seen the rest', async t => {
  const d = folder(t);
  const p = await fileOf(d, 'before');
  const its = shut(t, `${C}.notes.json`);
  await new Page(p).type('since');
  its();
  const page = new Page(p);
  let isGiven = false;
  afterMove = f => {
    if (path.basename(f) !== `${C}.notes.json`) return;
    afterMove = () => {};
    const again = shut(t, `${C}.notes.json`);
    page.open();
    isGiven = page.html === 'since';
    again();
  };
  await p.save();
  afterMove = () => {};
  assert.ok(isGiven);
  await page.type('since, and on');
  await p.save();
  assert.equal(shown(made(d)), 'since, and on / before');
});

void test("two files are held while you type: what's typed over doesn't come back", async t => {
  for (const how of ['saved', 'closed']) {
    const d = folder(t);
    const one = made(d);
    await new Page(one).type('one');
    fs.cpSync(path.join(d, 'here'), path.join(d, 'kept'), {recursive: true});
    await one.save();
    fs.cpSync(path.join(d, 'kept'), path.join(d, 'here'), {recursive: true});
    const safe = shut(t, 'notes.json');
    const p = made(d);
    const page = new Page(p);
    const its = shut(t, `${C}.notes.json`);
    await page.type('two');
    its();
    if (how === 'closed') p.saveNow();
    else await p.save();
    safe();
    await p.save();
    assert.equal(shown(p), 'two', how);
    assert.equal(shown(made(d)), 'two', how);
  }
});

void test('the clock is set back, and the note is opened again before the held file is read: what was in it stays', async t => {
  const real = Date.now;
  let back = 0;
  t.mock.method(Date, 'now', () => real() - back);
  for (const isOpened of [true, false]) {
    back = 0;
    const d = folder(t);
    await new Page(made(d)).type('before');
    const open = shut(t, 'notes.json');
    const p = made(d);
    const page = new Page(p);
    await page.type('since');
    back = 3_600_000;
    if (isOpened) page.open();
    open();
    await p.save();
    assert.equal(shown(p), 'since / before');
    await page.type('since, and on');
    await p.save();
    assert.equal(shown(made(d)), 'since, and on / before');
  }
});

void test("the held text was typed with the clock ahead: what's typed since stays", async t => {
  const real = Date.now;
  let ahead = 3_600_000;
  t.mock.method(Date, 'now', () => real() + ahead);
  const d = folder(t);
  const one = made(d);
  await new Page(one).type('first');
  await one.save();
  // another page has it too, so neither takes the other's text
  const other = new Page(one);
  ahead += 1000;
  await new Page(one).type('');
  other.open();
  await other.type('before');
  ahead = 0;
  const open = shut(t, 'notes.json');
  const p = made(d);
  const page = new Page(p);
  page.at = 0;
  await page.type('since');
  await p.save();
  open();
  await p.save();
  const text = shown(made(d)) ?? '';
  assert.ok(text.includes('since') && text.includes('before'), text);
});

/**
 * Something typed is in notes.json, and in its course's file too. It's from two
 * pages, so what a page had of it isn't one of its texts.
 */
async function inBoth(d: string, html: string) {
  const one = made(d);
  const other = new Page(one);
  await new Page(one).type(html);
  await other.type('other');
  assert.equal(shown(one), `other / ${html}`);
  fs.cpSync(path.join(d, 'here'), path.join(d, 'kept'), {recursive: true});
  await one.save();
  fs.cpSync(path.join(d, 'kept'), path.join(d, 'here'), {recursive: true});
}

void test("the power goes just as the course's file is written: what was typed over is known by then", async t => {
  for (const how of ['saved', 'closed']) {
    const d = folder(t);
    await inBoth(d, 'one');
    const safe = shut(t, 'notes.json');
    const p = made(d);
    const page = new Page(p);
    const its = shut(t, `${C}.notes.json`);
    await page.type('two');
    its();
    const to = folder(t);
    afterMove = f => {
      if (path.basename(f) !== `${C}.notes.json`) return;
      afterMove = () => {};
      fs.cpSync(d, to, {recursive: true});
    };
    if (how === 'closed') p.saveNow();
    else await p.save();
    afterMove = () => {};
    safe();
    const last = made(to);
    await last.save();
    assert.equal(shown(last), 'two', how);
  }
});

void test("the course's file can be read again just after it was looked at: it's looked at first, and then written", async t => {
  const d = folder(t);
  await inBoth(d, 'one');
  const safe = shut(t, 'notes.json');
  const p = made(d);
  const page = new Page(p);
  const its = shut(t, `${C}.notes.json`);
  void page.type('tw');
  void page.type('two');
  // the last time it was looked at, it was still held
  let n = 0;
  afterMove = f => {
    if (path.basename(f) === 'notes.json.2' && ++n === 2) its();
  };
  await p.save();
  afterMove = () => {};
  assert.equal(n, 2);
  await p.save();
  safe();
  await p.save();
  assert.equal(shown(made(d)), 'two');
});

void test("the same as the pane closes: the course's file is written the next time, once what it had is known", async t => {
  const d = folder(t);
  await inBoth(d, 'one');
  const safe = shut(t, 'notes.json');
  const p = made(d);
  const page = new Page(p);
  const its = shut(t, `${C}.notes.json`);
  const kept = page.type('two');
  // it's let go while the pane's own file is written, after the look at it
  let isLetGo = false;
  afterMove = f => {
    if (path.basename(f) !== 'notes.json.2') return;
    afterMove = () => {};
    its();
    isLetGo = true;
  };
  p.saveNow();
  afterMove = () => {};
  assert.ok(isLetGo);
  await kept;
  safe();
  const last = made(d);
  await last.save();
  assert.equal(shown(last), 'two');
});

void test('what was held shows, and is typed over, and then the power goes: it stays away', async t => {
  const d = folder(t);
  await new Page(made(d)).type('before');
  const open = shut(t, 'notes.json');
  const p = made(d);
  const page = new Page(p);
  await page.type('since');
  open();
  const to = folder(t);
  beforeMove = f => {
    if (path.basename(f) === `${C}.notes.json`) throw new Error('EIO');
  };
  await p.save();
  page.open();
  assert.ok(page.html.includes('before'));
  await page.type('all of it anew');
  fs.cpSync(d, to, {recursive: true});
  beforeMove = () => {};
  const last = made(to);
  await last.save();
  assert.equal(shown(last), 'all of it anew');
});

void test("two are left, and the later one's clock was ahead: the first one's text stays", async t => {
  const real = Date.now;
  let ahead = 0;
  t.mock.method(Date, 'now', () => real() + ahead);
  for (const isTyped of [true, false]) {
    ahead = 0;
    const d = folder(t);
    await new Page(made(d)).type('before');
    const open = shut(t, 'notes.json');
    ahead = 3_600_000;
    const page = new Page(made(d));
    await page.type('since');
    page.open();
    await page.type('since, and on');
    ahead = 0;
    const both = shut(t, 'notes.json.2');
    const p = made(d);
    if (isTyped) await new Page(p).type('now');
    open();
    both();
    await p.save();
    const text = shown(made(d)) ?? '';
    for (const x of ['before', 'since, and on', isTyped ? 'now' : '']) {
      assert.ok(text.includes(x), `${x}: ${text}`);
    }
  }
});

void test("the first of two can be read before the other, whose clock was ahead: the first one's text stays", async t => {
  const real = Date.now;
  let ahead = 0;
  t.mock.method(Date, 'now', () => real() + ahead);
  for (const isTyped of [true, false]) {
    for (const isAgain of [true, false]) {
      ahead = 0;
      const say = `${isTyped}, ${isAgain}`;
      const d = folder(t);
      await new Page(made(d)).type('before');
      const open = shut(t, 'notes.json');
      ahead = 3_600_000;
      const page = new Page(made(d));
      await page.type('since');
      page.open();
      await page.type('since, and on');
      ahead = 0;
      const second = shut(t, 'notes.json.2');
      let p = made(d);
      if (isTyped) await new Page(p).type('now');
      open();
      await p.save();
      assert.ok(shown(p)?.includes('before'), say);
      if (isAgain) {
        p = made(d);
        const other = new Page(p);
        other.saw = {};
        other.at = 0;
        other.html = '';
        await other.type('later');
        await p.save();
      }
      second();
      await p.save();
      const text = shown(made(d)) ?? '';
      for (const x of [
        'before',
        'since, and on',
        isTyped ? 'now' : '',
        isAgain ? 'later' : '',
      ]) {
        assert.ok(text.includes(x), `${say}, ${x}: ${text}`);
      }
    }
  }
});

void test("the first one's clock was ahead, and the other two are read in any order: what was typed after it stays", async t => {
  const real = Date.now;
  let ahead = 0;
  t.mock.method(Date, 'now', () => real() + ahead);
  for (const isTyped of [true, false]) {
    for (const isFirst of [true, false]) {
      ahead = 3_600_000;
      const say = `${isTyped}, ${isFirst}`;
      const d = folder(t);
      const page = new Page(made(d));
      await page.type('first');
      page.open();
      await page.type('before');
      ahead = 0;
      const open = shut(t, 'notes.json');
      const then = made(d);
      await new Page(then).type('since');
      await then.save();
      const second = shut(t, 'notes.json.2');
      const p = made(d);
      const other = new Page(p);
      other.saw = {};
      other.at = 0;
      other.html = '';
      if (isTyped) await other.type('now');
      for (const go of isFirst ? [open, second] : [second, open]) {
        go();
        await p.save();
      }
      const text = shown(made(d)) ?? '';
      for (const x of ['before', 'since', isTyped ? 'now' : '']) {
        assert.ok(text.includes(x), `${say}, ${x}: ${text}`);
      }
    }
  }
});

void test("what was held is saved, but its file can't be taken away or marked, and it's typed over: it stays away", async t => {
  const d = folder(t);
  await new Page(made(d)).type('before');
  const open = shut(t, 'notes.json');
  const p = made(d);
  await new Page(p).type('since');
  open();
  beforeMove = f => {
    if (/^notes\.json(\.parts)?$/.test(path.basename(f))) {
      throw new Error('EIO');
    }
  };
  await p.save();
  const page = new Page(p);
  assert.equal(page.html, shown(p)?.replace(' / ', '<div><br></div>'));
  await page.type('all of it');
  await p.save();
  const to = folder(t);
  fs.cpSync(d, to, {recursive: true});
  beforeMove = () => {};
  const last = made(to);
  await last.save();
  assert.equal(shown(last), 'all of it');
  await p.save();
});

void test("the power goes when the list of what was seen is on the disk, and the course's file with what was held isn't yet: it stays", async t => {
  const d = folder(t);
  await new Page(made(d)).type('before');
  const all = fs.readFileSync(path.join(d, 'here', 'notes.json'));
  const open = shut(t, 'notes.json');
  const then = made(d);
  await new Page(then).type('since');
  await then.save();
  shut(t, 'notes.json.2');
  const p = made(d);
  const page = new Page(p);
  open();
  const waits: Array<Promise<unknown>> = [];
  const file = path.join('progress', 'devices', 'pc', `${C}.notes.json`);
  const was = fs.readFileSync(path.join(d, file));
  afterMove = f => {
    if (path.basename(f) !== path.basename(file)) return;
    afterMove = () => {};
    waits.push(page.type('and on'));
  };
  await p.save();
  assert.equal(waits.length, 1);
  await Promise.all(waits);
  // neither the new file nor that the held one went was on the disk
  const to = folder(t);
  fs.cpSync(d, to, {recursive: true});
  fs.writeFileSync(path.join(to, file), was);
  fs.writeFileSync(path.join(to, 'here', 'notes.json'), all);
  const last = made(to);
  await last.save();
  assert.ok(shown(last)?.includes('before'), shown(last));
});

void test('a page shows a text that waits and one that is saved, and types over both after the held one was taken up: only that one stays', async t => {
  const d = folder(t);
  await new Page(made(d)).type('before');
  const open = shut(t, 'notes.json');
  const p = made(d);
  const page = new Page(p);
  const other = new Page(p);
  await page.type('one');
  await p.save();
  await other.type('two');
  page.open();
  assert.equal(shown(p), 'two / one');
  open();
  await p.save();
  assert.equal(shown(p), 'two / before / one');
  await page.type('both');
  await p.save();
  assert.equal(shown(made(d)), 'both / before');
});

void test('the second of two can be read first: what it knows of the other is kept', async t => {
  for (const isEnded of [false, true]) {
    const d = folder(t);
    await inBoth(d, 'one');
    const safe = shut(t, 'notes.json');
    const before = made(d);
    await new Page(before).type('two');
    await before.save();
    const its = shut(t, 'notes.json.2');
    let p = made(d);
    await p.save();
    its();
    // the power can go just as that one is taken away
    const to = folder(t);
    afterMove = f => {
      if (path.basename(f) === 'notes.json.2' && !fs.existsSync(f)) {
        afterMove = () => {};
        fs.cpSync(d, to, {recursive: true});
      }
    };
    await p.save();
    afterMove = () => {};
    if (isEnded) p = made(to);
    safe();
    await p.save();
    assert.equal(shown(p), 'two', String(isEnded));
  }
});

void test('the note is opened again while the disk takes what was held: nobody types over what they were not given', async t => {
  for (const how of ['typed, opened', 'typed', 'opened', 'opened, typed']) {
    const d = folder(t);
    await new Page(made(d)).type('before');
    const open = shut(t, 'notes.json');
    const p = made(d);
    const page = new Page(p);
    await page.type('since');
    open();
    const {open: now} = fs.promises;
    const waits: Array<() => void> = [];
    const slow = t.mock.method(
      fs.promises,
      'open',
      async (...a: Parameters<typeof now>) => {
        const its = await now(...a);
        const sync = its.sync.bind(its);
        its.sync = async () => {
          if (String(a[0]).includes(`${C}.notes.json`)) {
            await new Promise<void>(resolve => {
              waits.push(resolve);
            });
          }
          await sync();
        };
        return its;
      },
    );
    const over = p.save();
    while (!waits.length) await turnOver();
    let wasGiven = '';
    for (const what of how.split(', ')) {
      if (what === 'opened') {
        page.open();
        wasGiven = page.html;
      } else {
        await page.type('on');
      }
    }
    const last = (async () => {
      await over;
      return true;
    })();
    while (!(await Promise.race([last, turnOver()]))) {
      for (const go of waits.splice(0)) go();
    }
    slow.mock.restore();
    await p.save();
    if (how !== 'opened, typed') {
      assert.ok(shown(p)?.includes('before'), `${how}: ${shown(p)}`);
      await page.type('on and on');
    }
    await p.save();
    // given it, the page took it out. If not, it stays
    const text = shown(made(d)) ?? '';
    assert.equal(
      text.includes('before'),
      !wasGiven.includes('before'),
      `${how}: ${text}`,
    );
    assert.ok(
      text.includes('on') && !text.includes('since'),
      `${how}: ${text}`,
    );
  }
});

void test("the pane writes all of it at once while the safe file waits for the disk, and can't take it away: that's tried again", async t => {
  const d = folder(t);
  const p = made(d);
  let open = () => {};
  afterMove = f => {
    if (path.basename(f) !== 'notes.json') return;
    afterMove = () => {};
    open = shut(t, 'notes.json');
    p.saveNow();
  };
  await new Page(p).type('typed');
  open();
  await p.save();
  assert.deepEqual(here(d), []);
  assert.equal(shown(p), 'typed');
});

/** The tablet's file, with a text that took the place of all it had got. */
const fromTheTablet = (d: string, html: string, seen: number) => {
  const dir = path.join(d, 'progress', 'devices', 'tab');
  const d1 = notes.blank(C);
  d1.notes[K] = {html, at: Date.now(), saw: {pc: seen}};
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, `${C}.notes.json`), JSON.stringify(d1));
};
void test("the pane ends while the note's file is held, after you typed on: nothing you didn't see is gone", async t => {
  for (const how of ['closed', 'ended from outside']) {
    for (const isOpenedAfter of [false, true]) {
      const first = folder(t);
      const p = await fileOf(first, 'yesterday');
      const its = shut(t, `${C}.notes.json`);
      const page = new Page(p);
      await page.type('today');
      page.open();
      assert.equal(page.html, 'today');
      await page.type('today, and on');
      if (how === 'closed') assert.equal(p.saveNow().length, 1);
      const d = copyOf(t, first);
      const next = made(d);
      let text = 'today, and on';
      if (isOpenedAfter) {
        const again = new Page(next);
        assert.equal(again.html, text);
        text = 'today, on and on';
        await again.type(text);
      }
      its();
      await next.save();
      const say = `${how}, opened after: ${isOpenedAfter}`;
      assert.equal(shown(next), `${text} / yesterday`, say);
      assert.equal(shown(made(d)), `${text} / yesterday`, say);
    }
  }
});
void test("what's kept while the file is held says itself what was seen of it, as a version from before reads it too", async t => {
  const d = folder(t);
  const p = await fileOf(d, 'yesterday');
  shut(t, `${C}.notes.json`);
  const page = new Page(p);
  await page.type('today');
  const safe = () => {
    const text = String(fs.readFileSync(path.join(d, 'here', 'notes.json')));
    return sure(readOwn<Record<string, notes.NotesWaiting>>(text)[C]?.[K]);
  };
  assert.equal(safe().length, 3, 'nothing more without need');
  page.open();
  const {at} = page;
  await page.type('today, and on');
  const [its, , , given] = safe();
  assert.equal(its.saw['pc'], 0, 'nothing of the file');
  assert.deepEqual(
    given,
    [[at, notes.sum('today')]],
    'and this of what waited',
  );
  await page.type('today, on and on');
  assert.equal(safe()[3]?.length, 1, 'once, however much is typed');
});
void test("what was typed over doesn't come back after a start, though it's in the file and still waited", async t => {
  const d = folder(t);
  const one = made(d);
  await new Page(one).type('first');
  fs.cpSync(path.join(d, 'here'), path.join(d, 'kept'), {recursive: true});
  await one.save();
  // the power went before it was known that the file has it
  fs.cpSync(path.join(d, 'kept'), path.join(d, 'here'), {recursive: true});
  const its = shut(t, `${C}.notes.json`);
  const p = made(d);
  const page = new Page(p);
  assert.equal(page.html, 'first');
  for (const text of ['two', 'three', 'four']) {
    await page.type(text);
    page.open();
    assert.equal(page.html, text);
  }
  its();
  page.open();
  assert.equal(page.html, 'four', 'also before it is saved');
  await p.save();
  assert.equal(shown(made(d)), 'four');
});
void test("what the tablet took away while the file is held doesn't come back", async t => {
  for (const when of ['before', 'before it is opened again', 'after that']) {
    for (const how of ['', 'ended']) {
      let d = folder(t);
      let p = await fileOf(d, 'yesterday');
      const {at} = new Page(p); // OneDrive gave it to the tablet
      if (when === 'before') fromTheTablet(d, 'from the tablet', at);
      const its = shut(t, `${C}.notes.json`);
      const page = new Page(p);
      await page.type('today');
      if (when === 'before it is opened again') {
        fromTheTablet(d, 'from the tablet', at);
      }
      page.open();
      if (when === 'after that') {
        fromTheTablet(d, 'from the tablet', at);
        p.kept.notes.all(C); // another window shows it, and this one is typed on
      }
      await page.type('today, and all');
      if (how) {
        d = copyOf(t, d);
        p = made(d);
      }
      its();
      await p.save();
      const isSeen = when !== 'after that';
      assert.equal(
        shown(made(d)),
        isSeen
          ? 'today, and all'
          : 'today, and all / <h3>Also typed on tab</h3>from the tablet',
        `${when}, ${how}`,
      );
    }
  }
});
void test('a page from before the file was held has seen it, and one from then on has not', async t => {
  const d = folder(t);
  const p = await fileOf(d, 'before');
  const old = new Page(p);
  const its = shut(t, `${C}.notes.json`);
  await new Page(p).type('since');
  const page = new Page(p);
  assert.equal(page.html, 'since');
  await page.type('since, and on');
  p.kept.notes.all(C); // what's shown has changed, and the first page hasn't
  await page.type('since, on and on');
  const after = made(copyOf(t, d));
  its();
  await after.save();
  assert.equal(shown(after), 'since, on and on / before', 'had it ended here');
  await p.save();
  assert.equal(shown(p), 'since, on and on / before');
  await old.type('before, and on');
  await p.save();
  assert.equal(shown(made(d)), 'before, and on / since, on and on');
});
void test('two pages were given another part with the very same time: what only one of them had is not gone', async t => {
  const d = folder(t);
  const p = await fileOf(d, 'before');
  let its = shut(t, `${C}.notes.json`);
  const now = Date.now() + 1000;
  const clock = t.mock.method(Date, 'now', () => now);
  await new Page(p).type('one');
  const page = new Page(p);
  assert.equal(page.html, 'one');
  its();
  await p.save();
  its = shut(t, `${C}.notes.json`);
  page.open();
  assert.equal(page.html, '', 'nothing waits');
  await page.type('two');
  page.open();
  await page.type('two, and on');
  clock.mock.restore();
  its();
  await p.save();
  assert.equal(shown(made(d)), 'two, and on / one / before');
});
void test("what you saw between two times that the file is held, and typed over, doesn't come back", async t => {
  const d = folder(t);
  const p = await fileOf(d, 'before');
  let its = shut(t, `${C}.notes.json`);
  const page = new Page(p);
  await page.type('since');
  page.open();
  await page.type('since, and on');
  page.open();
  page.open();
  assert.equal(p.kept.notes.partly[C]?.[K]?.length, 2, 'each once');
  its();
  page.open();
  assert.equal(page.html, 'since, and on<div><br></div>before');
  its = shut(t, `${C}.notes.json`);
  for (const text of ['all', 'all of it', 'all of it, and on']) {
    await page.type(text);
    page.open();
    assert.equal(page.html, text);
  }
  its();
  await p.save();
  assert.equal(shown(made(d)), 'all of it, and on');
  const {at} = new Page(made(d));
  assert.equal(new Page(p).at, at, "and it's the time that the file says");
});
void test('made empty while the file is held, and kept from being read at the next start: it stays empty', async t => {
  const first = folder(t);
  const one = made(first);
  await new Page(one).type('first');
  fs.cpSync(path.join(first, 'here'), path.join(first, 'kept'), {
    recursive: true,
  });
  await one.save();
  // the power went before it was known that the file has it
  fs.cpSync(path.join(first, 'kept'), path.join(first, 'here'), {
    recursive: true,
  });
  const its = shut(t, `${C}.notes.json`);
  const p = made(first);
  const page = new Page(p);
  await page.type('two');
  page.open();
  await page.type('');
  const d = copyOf(t, first);
  its();
  const open = shut(t, 'notes.json');
  const next = made(d);
  open();
  await next.save();
  assert.equal(shown(made(d)), '');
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
const numbers = (html = '') =>
  [...html.matchAll(/note (\d+)/g)].map(x => Number(x[1]));

/**
 * One round: up to five starts, each with some of the files held for a while.
 * You type in one note, over all that its page was given, and answer cards. The
 * page is opened again at any moment, the course's file can be held too, the disk
 * is slow now and then, and the clock goes back. The power
 * goes at any moment, and what the disk had no name for can be as it was before.
 * isFailing: the disk fails now and then too. hasTablet: you also type on a tablet,
 * over what it had from OneDrive.
 */
async function round(
  t: TestContext,
  seed: number,
  {isFailing = false, hasTablet = false},
) {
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
    f.startsWith(d + path.sep) &&
    held.has(path.basename(f)) &&
    !f.includes(`${path.sep}tab${path.sep}`);
  const look = (f: string) => {
    if (isHeld(f)) throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'});
  };
  const fails = (much: number) => {
    if (isFailing && any() < much) {
      throw Object.assign(new Error('EIO'), {code: 'EIO'});
    }
  };
  const {readFileSync, renameSync, rmSync, fsyncSync, openSync} = fs;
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
    // the real one takes its own time, and then a round isn't the same again
    t.mock.method(fs.promises, 'stat', async (f: string) => {
      await turnOver();
      return fs.statSync(f);
    }),
    t.mock.method(fs.promises, 'open', async (f: string, how: string) => {
      await turnOver();
      const its = openSync(f, how);
      const sync = async () => {
        const all = diskOf(f) ?? [];
        const had = new Set(all);
        for (let n = upTo(any() < 0.3 ? 60 : 4); n > 0; n--) await turnOver();
        fails(0.04);
        all.splice(0, all.length, ...all.filter(x => !had.has(x)));
      };
      return {
        sync,
        close: async () => {
          fs.closeSync(its);
          await turnOver();
        },
      };
    }),
  ];
  // a clock of its own, so a round is the same each time
  let now = Date.UTC(2027, 0, 19);
  let back = 0;
  mocks.push(
    t.mock.method(Date, 'now', () => {
      now += upTo(3) ? 0 : 1;
      return now - back;
    }),
  );
  // what each text was typed over, and with that all it was made from
  const over: Array<Set<number>> = [new Set()];
  const kept = {notes: new Set<number>(), cards: new Set<number>()};
  let cards = 0;
  // the list of what was seen can be in a file that can't be read, while the one
  // before it can: then a text can come back. Twice, never gone
  let isTwice = isFailing;
  // Known, and not corrected yet: two parts can wait at a start with both in the
  // course's file already, when the power goes as a save ends. Once the last one is
  // typed on, nothing tells that an earlier one is there, and it's put in again.
  // Only these can come back, and none may be gone
  const known = new Set<number>();
  const knows = () => {
    for (const f of here(d).filter(x => /^notes\.json.*\.parts$/.test(x))) {
      const text = readFileSync(path.join(d, 'here', f), 'utf8');
      const {parts} = readOwn<{parts: Record<string, notes.NotesWaiting[]>}>(
        text,
      );
      for (const w of (parts[C] ?? []).slice(0, -1)) {
        for (const n of numbers(w[K]?.[0].html)) known.add(n);
      }
    }
  };
  let p = made(d);
  let page = new Page(p);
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
    // over the tablet's, one can: what it took away is known once its file is here
    if (!isTwice && !hasTablet) {
      const again = all.filter(
        n => !known.has(n) && all.some(m => over[m]?.has(n)),
      );
      assert.deepEqual(again, [], `${say(when)}: came back: ${all.join(', ')}`);
    }
    const lines = p.kept.cards.own(C).answers.map(a => a[2]);
    assert.equal(new Set(lines).size, lines.length, say(when));
    for (const n of kept.cards) {
      assert.ok(lines.includes(n), `${say(when)}: answer ${n} is gone`);
    }
  };
  const type = () => {
    const n = over.length;
    const given = numbers(page.html);
    over.push(new Set(given.flatMap(x => [x, ...(over[x] ?? [])])));
    if (hasTablet) now += 1000;
    const its = p;
    void page.type(`<div>note ${n}</div>`).then(no => {
      if (!no && its === p) kept.notes.add(n);
    });
  };
  /** What's typed on the tablet: it gets both files as they are right then. */
  const writes = () => {
    now += 1000; // a person does this, so there's time in between
    const at = path.join(d, 'progress', 'devices', 'tab', `${C}.notes.json`);
    const pc = path.join(d, 'progress', 'devices', 'pc', `${C}.notes.json`);
    const both = [['tab', at] as const, ['pc', pc] as const].flatMap(
      ([device, f]) =>
        fs.existsSync(f) ? [{device, text: readFileSync(f, 'utf8')}] : [],
    );
    const its = notes.gather(both).notes[K];
    const n = over.length;
    over.push(
      new Set(numbers(its?.html).flatMap(x => [x, ...(over[x] ?? [])])),
    );
    fs.mkdirSync(path.dirname(at), {recursive: true});
    const made1 = notes.blank(C);
    made1.notes[K] = {
      html: `<div>note ${n}</div>`,
      at: Math.max(Date.now(), (its?.saw['tab'] ?? 0) + 1),
      saw: its?.saw ?? {},
    };
    now += 1000;
    fs.writeFileSync(at, JSON.stringify(made1));
    kept.notes.add(n);
  };
  for (let start = upTo(4); start >= 0; start--) {
    for (let n = 5 + upTo(15); n > 0; n--) {
      const what = any();
      const its = p;
      // also while the course's file is held: then it shows only what waits
      if (any() < 0.25) page.open();
      if (any() < 0.05 && !hasTablet) back = upTo(3) * 3_600_000;
      if (any() < 0.08) held.add(`${C}.notes.json`);
      if (any() < 0.3) held.delete(`${C}.notes.json`);
      if (any() < 0.08) {
        // the note is opened while only what waits can be shown, and again
        held.add(`${C}.notes.json`);
        if (upTo(2)) page.open();
        type();
        for (let k = upTo(5); k > 0; k--) await turnOver();
        if (hasTablet && upTo(2)) writes();
        page.open();
        type();
        for (let k = upTo(9); k > 0; k--) await turnOver();
        if (!upTo(3)) break; // and it ends before it can be saved
      }
      if (hasTablet && any() < 0.12) writes();
      const first = [...held].find(f => f === 'notes.json');
      const how = first ? any() : 1;
      if (how < 0.15) {
        // it's let go, and the note is opened again while it's taken up
        type();
        held.clear();
        void p.save();
        for (let k = upTo(12); k > 0; k--) await turnOver();
        page.open();
        for (let k = upTo(12); k > 0; k--) await turnOver();
        type();
      } else if (how < 0.3) {
        // the course's file is held too, just while you type
        held.add(`${C}.notes.json`);
        type();
        for (let k = upTo(3); k > 0; k--) await turnOver();
        held.delete(`${C}.notes.json`);
        void p.save();
      } else if (what < 0.35) {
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
    // what OneDrive has of it by then, the tablet can have seen: so that's there
    if (hasTablet) sure(moves['progress']).length = 0;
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
    held = new Set(here(d).filter(() => any() < 0.6));
    isTwice ||= [...held].some(f => /^notes\.json\.\d/.test(f));
    knows();
    p = made(d);
    page = new Page(p);
    if (any() < 0.2) held.add(`${C}.notes.json`);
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
  for (let n = 0; n < ROUNDS; n++) {
    await round(t, from + n, {isFailing: n % 3 === 2, hasTablet: n % 4 === 3});
  }
});

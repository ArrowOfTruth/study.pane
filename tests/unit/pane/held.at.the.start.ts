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

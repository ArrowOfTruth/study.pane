// The pane goes on while the disk takes what was saved (apps/windows/whole.ts,
// wholeLater, and progress.ts): what happens between the two waits, in every
// order. The disk here waits until it's told, and it can crash: what it had no
// name for yet is gone then, as NTFS would leave it.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {
  allNow,
  away,
  whole,
  wholeLater,
  wholeNewLater,
} from '../../../apps/windows/whole.ts';
import type {ProgressFile} from '../../../apps/shared/rules/rules.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  C,
  Progress,
  assert,
  done,
  folder,
  fs,
  notes,
  path,
  rules,
} from '../../helpers/unit.kit.ts';

const K = 'lec/2027-01-19';
const OTHER = 'tide.102';
const error = (code: string) => Object.assign(new Error(code), {code});
const soon = async (ms = 0) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });

/** Let everything else have its turn once. */
const turnOver = async () =>
  new Promise<void>(resolve => {
    setImmediate(resolve);
  });

/** A wait for the disk: of which file, and what ends it. */
interface Wait {
  readonly file: string;
  /** Whether it's for what's in it, or for its name. */
  readonly isPart: boolean;
  readonly go: (e?: Error) => void;
}
/** Have the disk wait until it's told. Gives every wait that's under way. */
function slow(t: TestContext) {
  const waits: Wait[] = [];
  const {open} = fs.promises;
  t.mock.method(fs.promises, 'open', async (...a: Parameters<typeof open>) => {
    const its = await open(...a);
    const sync = its.sync.bind(its);
    its.sync = async () => {
      await new Promise<void>((resolve, reject) => {
        const file = String(a[0]);
        const one: Wait = {
          file,
          isPart: !file.includes('.name.study.pane.'),
          go: e => {
            waits.splice(waits.indexOf(one), 1);
            if (e) reject(e);
            else resolve();
          },
        };
        waits.push(one);
      });
      await sync();
    };
    return its;
  });
  const next = async (of: string, isPart: boolean) => {
    for (let n = 0; n < 500; n++) {
      const it = waits.find(w =>
        path
          .basename(w.file)
          .startsWith(`${of}${isPart ? '' : '.name'}.study.pane.`),
      );
      if (it) return it;
      await soon(1);
    }
    throw new Error(`never waited for: ${of}, ${isPart ? 'part' : 'name'}`);
  };
  /** Let all of it through, also what's only asked for after that. */
  const all = async <T>(over: Promise<T>): Promise<T> => {
    const last = (async () => {
      await over.catch(() => {});
      return true;
    })();
    while (!(await Promise.race([last, soon(1)]))) {
      for (const w of waits.toReversed()) w.go();
    }
    return over;
  };
  return {waits, next, all};
}

const made = (d: string) => {
  const p = new Progress(path.join(d, 'progress'), 'pc');
  for (const k of Object.values(p.kept)) k.keepIn(path.join(d, 'here'));
  return p;
};
const note = (html: string, at: number, last = 0) => ({
  key: K,
  note: {html, at, saw: {}},
  last,
});
const typed = (p: Progress) =>
  notes.gather(p.kept.notes.all(C).files).notes[K]?.html;
/** What's there after the pane ended right now, as another start finds it. */
function ended(t: TestContext, d: string) {
  const at = path.join(folder(t), 'after');
  fs.cpSync(d, at, {recursive: true});
  return made(at);
}
const sittings = (p: Progress) =>
  p.kept.progress
    .own(C)
    .log.map(x => x.start)
    .toSorted();

void test('while the disk takes two seconds, a key has its answer at once, and it is only said to be saved after that', async t => {
  const d = folder(t);
  const p = made(d);
  const {open} = fs.promises;
  t.mock.method(fs.promises, 'open', async (...a: Parameters<typeof open>) => {
    const its = await open(...a);
    const sync = its.sync.bind(its);
    its.sync = async () => {
      await soon(1000); // twice for each file: what's in it, and its name
      await sync();
    };
    return its;
  });
  let late = 0;
  let last = performance.now();
  const key = setInterval(() => {
    late = Math.max(late, performance.now() - last - 10);
    last = performance.now();
  }, 10);
  t.after(() => {
    clearInterval(key);
  });
  p.change(C, 'vid:1', {done: new Date().toISOString()});
  const from = performance.now();
  const kept = p.kept.notes.keep(C, note('a', 10));
  const saved = p.kept.progress.save();
  assert.ok(performance.now() - from < 100);
  assert.ok(done(p, 'vid:1') && typed(p) === 'a', 'both count at once');
  assert.equal(await kept, '');
  assert.deepEqual(await saved, []);
  assert.ok(performance.now() - from > 1900, 'said before the disk had it');
  assert.ok(late < 100, `a key waited ${Math.round(late)} ms`);
});

void test('what is done while it is written waits for the next time, and is there whenever the pane ends', async t => {
  const d = folder(t);
  const disk = slow(t);
  const p = made(d);
  const at = new Date().toISOString();
  p.change(C, 'vid:1', {done: at});
  p.record(C, {id: 'vid:1', start: '1', seconds: 9});
  await disk.all(p.kept.notes.keep(C, note('a', 10)));
  await disk.all(p.kept.cards.keep(C, ['a', 3, 1000, 5]));
  const first = p.save();
  const files = [`${C}.json`, `${C}.notes.json`, `${C}.cards.json`];
  const check = (when: string) => {
    for (const its of [p, ended(t, d)]) {
      const has = its === p ? 'here' : 'after the end';
      assert.equal(typed(its), its === p ? 'ab' : 'a', `${when}, ${has}`);
      assert.equal(its.kept.cards.own(C).answers.length, its === p ? 2 : 1);
    }
    assert.ok(done(p, 'vid:1') && done(p, 'vid:2'));
    assert.deepEqual(sittings(p), ['1', '2'], when);
  };
  for (const f of files) await disk.next(f, true);
  // typed while what's in them is waited for. The safe files wait as well
  const more = [
    p.kept.notes.keep(C, note('ab', 20, 10)),
    p.kept.cards.keep(C, ['b', 3, 2000, 5]),
  ];
  p.change(C, 'vid:2', {done: at});
  p.record(C, {id: 'vid:2', start: '2', seconds: 9});
  check('before it is moved');
  for (const f of files) (await disk.next(f, true)).go();
  for (const f of files) await disk.next(f, false);
  check('before its name is there');
  for (const f of files) (await disk.next(f, false)).go();
  await disk.all(Promise.all(more));
  assert.equal(typed(ended(t, d)), 'ab', 'it was said to be kept');
  assert.equal(ended(t, d).kept.cards.own(C).answers.length, 2);
  assert.deepEqual(await disk.all(first), []);
  assert.ok(p.busy, 'the rest still waits');
  check2(p);
  assert.deepEqual(await disk.all(p.save()), []);
  assert.ok(!p.busy);
  assert.deepEqual(fs.readdirSync(path.join(d, 'here')), []);
  check2(ended(t, d));
});
const check2 = (p: Progress) => {
  assert.equal(typed(p), 'ab');
  assert.ok(done(p, 'vid:1') && done(p, 'vid:2'));
  assert.deepEqual(sittings(p), ['1', '2']);
  assert.deepEqual(
    p.kept.cards.own(C).answers.map(a => a[0]),
    ['a', 'b'],
  );
};

void test('two courses and two kinds at once: one that fails keeps what is its own, and the next one goes through', async t => {
  const d = folder(t);
  const disk = slow(t);
  const p = made(d);
  for (const c of [C, OTHER]) {
    p.change(c, 'vid:1', {done: new Date().toISOString()});
    await disk.all(p.kept.notes.keep(c, note(c, 10)));
  }
  const over = p.save();
  await disk.next(`${C}.json`, true);
  await disk.next(`${OTHER}.notes.json`, true);
  (await disk.next(`${C}.json`, true)).go(error('EIO'));
  const wrong = await disk.all(over);
  assert.match(wrong.join('\n'), /^kite\.101\.json: EIO$/);
  assert.deepEqual(Object.keys(p.kept.progress.waits), [C]);
  assert.ok(!p.kept.notes.busy);
  // kept on this computer, since it couldn't be written
  assert.ok(done(ended(t, d), 'vid:1'));
  assert.deepEqual(await disk.all(p.save()), []);
  assert.ok(!p.busy && done(ended(t, d), 'vid:1'));
  // a name that the disk doesn't take: it's in the file, and still waits
  p.record(C, {id: 'v', start: '1', seconds: 9});
  await disk.all(p.kept.notes.keep(C, note('one', 20, 10)));
  const second = p.save();
  for (const f of [`${C}.json`, `${C}.notes.json`]) {
    (await disk.next(f, true)).go();
    await disk.next(f, false);
  }
  const more = p.kept.notes.keep(C, note('one, two', 30, 20));
  for (const f of [`${C}.json`, `${C}.notes.json`]) {
    (await disk.next(f, false)).go(error('EIO'));
  }
  assert.equal((await disk.all(second)).length, 2);
  await disk.all(more);
  for (const its of [p, ended(t, d)]) {
    assert.equal(typed(its), 'one, two', 'not twice');
    assert.deepEqual(sittings(its), ['1']);
  }
  assert.deepEqual(await disk.all(p.save()), []);
  assert.equal(typed(ended(t, d)), 'one, two');
  assert.deepEqual(sittings(ended(t, d)), ['1']);
});

void test('closing the pane, or Windows, while something is written has all of it there before the next line, and nothing older comes after it', async t => {
  for (const isPart of [true, false]) {
    for (const what of [`${C}.notes.json`, 'notes.json']) {
      const d = folder(t);
      const disk = slow(t);
      const p = made(d);
      const settings = path.join(d, 'here/settings.json');
      const own = {is: 1};
      const first = p.kept.notes.keep(C, note('a', 10));
      p.change(C, 'vid:1', {done: new Date().toISOString()});
      const text = () => JSON.stringify(own);
      const setting = wholeLater(settings, text);
      let over: Promise<unknown> = first;
      if (what !== 'notes.json') {
        await disk.all(first);
        over = p.save();
      }
      if (!isPart) (await disk.next(what, true)).go();
      await disk.next(what, isPart);
      const last = p.kept.notes.keep(C, note('ab', 20, 10));
      own.is = 2;
      const again = wholeLater(settings, text);
      const moves = t.mock.method(fs, 'renameSync');
      assert.deepEqual(p.saveNow(), []);
      allNow();
      const here = () => [
        typed(p),
        typed(ended(t, d)),
        fs.readFileSync(settings, 'utf8'),
        fs.existsSync(path.join(d, 'here/notes.json')),
      ];
      const right = ['ab', 'ab', '{"is":2}', false];
      assert.deepEqual(here(), right, `${what} ${isPart}`);
      const n = moves.mock.callCount();
      await disk.all(Promise.all([over, last, setting, again]));
      assert.deepEqual(here(), right, 'once the disk went on');
      assert.equal(moves.mock.callCount(), n, 'nothing is written twice');
      assert.ok(!p.busy);
      t.mock.restoreAll();
    }
  }
});

void test('what the syncing puts in this very file meanwhile is never lost', async t => {
  const d = folder(t);
  const disk = slow(t);
  const p = made(d);
  p.change(C, 'vid:1', {done: new Date().toISOString()});
  await disk.all(p.save());
  p.change(C, 'vid:2', {done: new Date().toISOString()});
  const over = p.save();
  const part = await disk.next(`${C}.json`, true);
  // as syncing.ts, brings(): joined with what was in the folder before
  const its = rules.parse(fs.readFileSync(p.file(C), 'utf8'));
  its.items['vid:3'] = {done: new Date().toISOString(), set: {done: 9}};
  whole(p.file(C), JSON.stringify(its));
  part.go();
  assert.deepEqual(await disk.all(over), []);
  const {items} = readOwn<ProgressFile>(fs.readFileSync(p.file(C), 'utf8'));
  assert.deepEqual(Object.keys(items), ['vid:1', 'vid:3', 'vid:2']);
  // and another program, again and again: then it's done in one step
  const f = path.join(d, 'busy.txt');
  const read = () => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
  const all = wholeLater(f, () => `${read()}.`);
  for (const n of [1, 2, 3]) {
    const one = await disk.next('busy.txt', true);
    fs.writeFileSync(f, String(n));
    one.go();
  }
  await disk.all(all);
  assert.equal(read(), '3.');
});

void test('one at a time for each place: what is asked for meanwhile is written once after it, as it is by then', async t => {
  const d = folder(t);
  const disk = slow(t);
  const f = path.join(d, 'a.json');
  const wrote: string[] = [];
  const write = (x: string) => async () =>
    wholeLater(f, () => {
      wrote.push(x);
      return x;
    });
  const all = [write('1')(), write('2')(), write('3')()];
  const other = wholeLater(path.join(d, 'b.json'), () => 'b');
  await disk.next('b.json', true); // another place doesn't wait for this one
  (await disk.next('a.json', true)).go(error('ENOSPC'));
  await assert.rejects(sure(all[0]), /ENOSPC/);
  await disk.all(Promise.all([all[1], all[2], other]));
  assert.deepEqual(wrote, ['1', '3']);
  assert.equal(fs.readFileSync(f, 'utf8'), '3');
  // taken away meanwhile: what isn't wanted anymore doesn't come back
  let now: string | null = '4';
  const last = wholeLater(f, () => now);
  const part = await disk.next('a.json', true);
  now = null;
  away(f);
  part.go();
  await disk.all(last);
  assert.ok(!fs.existsSync(f));
  // a new one never takes the place of another
  const one = wholeNewLater(f, 'one');
  const two = wholeNewLater(f, 'two');
  const isNew = await disk.all(Promise.all([one, two]));
  assert.equal(isNew.filter(Boolean).length, 1);
  assert.deepEqual(fs.readdirSync(d).toSorted(), ['a.json', 'b.json']);
});

// ---- at random

const ROUNDS = Number(process.env['PANE_ROUNDS'] ?? 40);
/** 0 to 1, the same again for the same number. */
const chance = (seed: number) => {
  let x = seed * 2_654_435_761 + 1;
  return () => {
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/**
 * One round: you do things, it saves, the disk is slow or fails, the pane
 * closes, and the power goes. What the disk had no name for by then can be as it
 * was before, in the order of each disk.
 */
async function round(t: TestContext, seed: number) {
  const any = chance(seed);
  const upTo = (n: number) => Math.floor(any() * n);
  const d = folder(t);
  const [here, there] = [path.join(d, 'here'), path.join(d, 'progress')];
  // for each disk, what was moved or taken away, with what was there before
  interface Move {
    readonly file: string;
    readonly was: Buffer | null;
  }
  const moves: Record<string, Move[]> = {[here]: [], [there]: []};
  const diskOf = (f: string) => sure(moves[f.startsWith(here) ? here : there]);
  const read = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f) : null);
  const {renameSync, rmSync, fsyncSync, openSync} = fs;
  const open = new Map<number, string>();
  const {open: openLater} = fs.promises;
  const mocks = [
    t.mock.method(fs, 'renameSync', (a: string, b: string) => {
      if (any() < 0.02) throw error('EIO');
      const was = read(b);
      renameSync(a, b);
      diskOf(b).push({file: b, was});
    }),
    t.mock.method(fs, 'rmSync', (f: string, o?: fs.RmOptions) => {
      const was = f.endsWith('.tmp') ? null : read(f);
      rmSync(f, o);
      if (was) diskOf(f).push({file: f, was});
    }),
    t.mock.method(fs, 'openSync', (f: string, how: string) => {
      const n = openSync(f, how);
      open.set(n, f);
      return n;
    }),
    t.mock.method(fs, 'fsyncSync', (n: number) => {
      fsyncSync(n);
      diskOf(sure(open.get(n))).length = 0; // and all before it
    }),
    t.mock.method(fs.promises, 'open', async (f: string, how: string) => {
      const its = await openLater(f, how);
      const sync = its.sync.bind(its);
      its.sync = async () => {
        const all = diskOf(f);
        const had = new Set(all);
        for (let n = upTo(4); n > 0; n--) await turnOver();
        if (any() < 0.04) throw error('EIO');
        await sync();
        all.splice(0, all.length, ...all.filter(x => !had.has(x)));
      };
      return its;
    }),
  ];
  const sayings = {vids: 0, note: 0, cards: 0, sittings: 0};
  const did = {vids: 0, note: 0, cards: 0, sittings: 0};
  const html = (n: number) => `<div>note ${n}</div>`;
  let p = made(d);
  const check = (its: Progress, least: typeof did, when: string) => {
    const say = `round ${seed}, ${when}`;
    const {problems} = its.get(C);
    assert.deepEqual(problems, [], say);
    for (let n = 1; n <= least.vids; n++) {
      assert.ok(its.get(C).of(`vid:${n}`).done, `${say}: vid ${n} is gone`);
    }
    const text = typed(its) ?? '';
    const last = Number(/^<div>note (\d+)<\/div>$/.exec(text)?.[1] ?? 0);
    assert.ok(!text || last, `${say}: the note is ${text}`);
    assert.ok(last >= least.note, `${say}: note ${last} of ${least.note}`);
    const lines = its.kept.cards.own(C).answers.map(a => a[2]);
    assert.equal(new Set(lines).size, lines.length, `${say}: twice`);
    for (let n = 1; n <= least.cards; n++) {
      assert.ok(lines.includes(n), `${say}: answer ${n} is gone`);
    }
    const log = sittings(its).map(Number);
    assert.equal(new Set(log).size, log.length, `${say}: a sitting twice`);
    for (let n = 1; n <= least.sittings; n++) {
      assert.ok(log.includes(n), `${say}: sitting ${n} is gone`);
    }
    return {note: last, cards: lines.length ? Math.max(...lines) : 0};
  };
  /** The power goes: each disk keeps its moves up to one of them. */
  const crash = () => {
    for (const all of Object.values(moves)) {
      for (const {file, was} of all.splice(upTo(all.length + 1)).toReversed()) {
        if (was) fs.writeFileSync(file, was);
        else rmSync(file, {force: true});
      }
      all.length = 0;
    }
  };
  for (let n = 0; n < 40; n++) {
    const what = any();
    const its = p;
    if (what < 0.2) {
      did.vids++;
      its.change(C, `vid:${did.vids}`, {done: new Date().toISOString()});
    } else if (what < 0.3) {
      did.sittings++;
      its.record(C, {id: 'v', start: String(did.sittings), seconds: 5});
    } else if (what < 0.5) {
      const at = ++did.note;
      void its.kept.notes.keep(C, note(html(at), at, at - 1)).then(no => {
        if (!no && its === p) sayings.note = Math.max(sayings.note, at);
      });
    } else if (what < 0.62) {
      const at = ++did.cards;
      void its.kept.cards.keep(C, ['a', 3, at, 5]).then(no => {
        if (!no && its === p) sayings.cards = Math.max(sayings.cards, at);
      });
    } else if (what < 0.8) {
      const {vids, sittings: log} = did;
      void its.save().then(no => {
        if (no.length || its !== p) return;
        sayings.vids = Math.max(sayings.vids, vids);
        sayings.sittings = Math.max(sayings.sittings, log);
      });
    } else if (what < 0.84) {
      if (!its.saveNow().length) Object.assign(sayings, did);
    } else if (what < 0.9) {
      // the power goes, and the pane starts again. What's still under way in
      // the one before never gets to its files
      const copy = folder(t);
      const least = {...sayings}; // the one before goes on saying things
      crash();
      check(p, {vids: 0, note: 0, cards: 0, sittings: 0}, `step ${n}`);
      for (const f of ['here', 'progress']) {
        if (fs.existsSync(path.join(d, f))) {
          fs.cpSync(path.join(d, f), path.join(copy, f), {recursive: true});
        }
      }
      const after = made(copy);
      check(after, least, `after a crash at step ${n}`);
      for (const m of mocks) m.mock.restore();
      assert.deepEqual(await after.save(), []);
      check(after, least, `saved after a crash at step ${n}`);
      allNow();
      p = after;
      return;
    }
    check(p, did, `step ${n}`);
    for (let k = upTo(5); k > 0; k--) await turnOver();
  }
  for (let n = 0; p.busy && n < 50; n++) await p.save();
  for (const m of mocks) m.mock.restore();
  assert.deepEqual(await p.save(), []);
  check(made(d), did, 'at the end');
  assert.deepEqual(
    fs.readdirSync(here).filter(f => !f.endsWith('.tmp')),
    [],
  );
}

void test(`at random, ${ROUNDS} times: whatever fails, and whenever the power goes, nothing is lost or there twice`, async t => {
  const from = Number(process.env['PANE_FROM'] ?? Date.now() % 1e6);
  for (let n = 0; n < ROUNDS; n++) await round(t, from + n);
});

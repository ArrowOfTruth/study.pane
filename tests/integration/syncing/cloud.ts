// What syncing does when something goes wrong halfway
// (apps/windows/syncing/cloud.ts), with a OneDrive in memory: nothing is lost,
// and what's said is what happened. syncing.ts has what goes well.
/* oxlint-disable typescript/unbound-method, typescript/require-await -- a stand-in calls the real one on its own object, and answers with a promise as that one does */
import test from 'node:test';
import type {TestContext} from 'node:test';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  Cloud,
  Missing,
  Over,
  Trouble,
} from '../../../apps/windows/syncing/cloud.ts';
import {OURS, into} from '../../../apps/windows/whole.ts';
import type {Item, Rules} from '../../../apps/windows/syncing/cloud.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import type {Memory, Stored} from '../../helpers/unit.kit.ts';
import {Fake} from './computer/fuzz.ts';

const T = 'T'; // the courses' folder there
const error = (code: string) => Object.assign(new Error(code), {code});
const later = 1.8e12;

/** Both sides with the same three files, synced once. */
async function same(t: TestContext, more: Partial<Rules> = {}) {
  const d = folder(t);
  const root = path.join(d, 'r');
  fs.mkdirSync(root);
  const drive: Memory = new Fake(() => 0.9);
  for (const n of ['a', 'b', 'c']) {
    drive.put(`${T}/k/${n}.md`, Buffer.from(n), 1.7e12);
  }
  const keep = path.join(d, 'k');
  const c = new Cloud({root, keep, drive, where: T, ...more});
  c.quick = true;
  await c.run();
  return {
    c,
    drive,
    d,
    at: (p: string) => path.join(root, ...p.split('/')),
    there: () =>
      Object.fromEntries(
        // oxlint-disable-next-line typescript/require-array-sort-compare -- by the names, which are all different
        [...drive.files(T)]
          .map(([p, b]): [string, string] => [p, String(b)])
          .toSorted(),
      ),
  };
}
/** Have one thing that OneDrive does give an error, this often. */
function fails(
  t: TestContext,
  on: Memory,
  name: 'at' | 'list' | 'since' | 'remove' | 'upload',
  e: Error,
  times = 1,
) {
  const real: (...a: never[]) => unknown = on[name];
  let n = 0;
  t.mock.method(on, name, function does(this: unknown, ...a: never[]) {
    n += 1;
    if (n <= times) throw e;
    return real.apply(this, a);
  });
}

void test('an empty or missing folder on either side never empties the other', async t => {
  const {c, drive, there, at} = await same(t);
  const was = there();
  fs.rmSync(at('k'), {recursive: true});
  await assert.rejects(
    c.run(),
    /nothing in .* anymore, so nothing was changed/,
  );
  fs.rmSync(at(''), {recursive: true});
  await assert.rejects(c.run(), /folder isn't there: .* Nothing was changed/);
  assert.deepEqual(there(), was);
  fs.mkdirSync(at('k'), {recursive: true});
  fs.writeFileSync(at('k/a.md'), 'a');
  for (const n of ['a', 'b', 'c']) drive.del(`${T}/k/${n}.md`);
  await assert.rejects(c.run(), /There was nothing in T in your OneDrive/);
  drive.gone(sure(drive.look(T)));
  c.state.folders = {};
  await assert.rejects(c.run(), /There's no folder T in your OneDrive/);
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'a');
  fails(t, drive, 'at', new Trouble('offline'));
  await assert.rejects(c.run(), /^Error: offline$/);
});

/** Two courses, the second with this many files, on both sides alike. */
async function courses(t: TestContext, files: number) {
  const d = folder(t);
  const root = path.join(d, 'r');
  fs.mkdirSync(root);
  const drive: Memory = new Fake(() => 0.9);
  for (const c of ['kite.101', 'tide.102']) {
    drive.put(`${T}/${c}/agent/course/course.json`, Buffer.from('{}'), 1.7e12);
  }
  for (let i = 0; i < files; i += 1) {
    drive.put(`${T}/tide.102/w/f${i}.pdf`, Buffer.from(`w${i}`), 1.7e12);
  }
  const c = new Cloud({root, keep: path.join(d, 'k'), drive, where: T});
  c.quick = true;
  await c.run();
  const at = (p: string) => path.join(root, ...p.split('/'));
  return {
    c,
    drive,
    at,
    /** Dragged somewhere else, as Explorer does it: the whole folder, or one in it. */
    away: (p = '') => {
      fs.renameSync(at(p), path.join(d, 'elsewhere'));
    },
    there: () =>
      [...drive.files(T).keys()].filter(p => p.endsWith('.pdf')).length,
    here: () => fs.readdirSync(at('tide.102/w')).length,
  };
}

for (const files of [20, 40]) {
  void test(`the courses' folder is gone, with ${files} files in a course: OneDrive keeps them all`, async t => {
    const x = await courses(t, files);
    x.away();
    await assert.rejects(x.c.run(), /folder isn't there: .* Nothing was/);
    fs.mkdirSync(x.at(''));
    await assert.rejects(x.c.run(), /There's nothing in .* anymore/);
    // the pane made it again, as it saved your progress
    const own = x.at('study.pane/cloud.sync/progress/devices/pc/a.json');
    fs.mkdirSync(path.dirname(own), {recursive: true});
    fs.writeFileSync(own, '{}');
    await assert.rejects(x.c.run(), {
      message: `There's no course in ${x.at('')} anymore, so nothing was changed in OneDrive.`,
    });
    assert.equal(x.there(), files);
    // one course that goes, while there's another, is meant
    fs.mkdirSync(x.at('kite.101/agent/course'), {recursive: true});
    fs.writeFileSync(x.at('kite.101/agent/course/course.json'), '{}');
    await x.c.run();
    assert.equal(x.there(), 0);
  });

  // each folder is read, and then the files in it are looked at
  for (const [what, gone, at] of [
    ["the courses' folder", '', 'tide.102/w'],
    ["the courses' folder, with nothing in it looked at yet,", '', ''],
    ["a course's folder", 'tide.102', 'tide.102/w'],
  ] as const) {
    void test(`${what} goes while the ${files} files are listed: nothing is taken away`, async t => {
      const x = await courses(t, files);
      const {readdirSync} = fs;
      let isGone = false;
      t.mock.method(fs, 'readdirSync', (...a: [string]) => {
        const all = readdirSync(...a);
        if (!isGone && a[0] === x.at(at)) {
          isGone = true;
          x.away(gone);
        }
        return all;
      });
      const its = x.at(gone);
      await assert.rejects(x.c.run(), {
        message: `The courses' folder isn't there: ${its}. Nothing was changed.`,
      });
      assert.ok(isGone);
      assert.equal(x.there(), files);
    });
  }
}

void test('forty files gone at once are taken away on the other side too, and a copy of each stays', async t => {
  const x = await courses(t, 40);
  const drive = sure(x.drive instanceof Fake ? x.drive : null);
  const all = Array.from({length: 40}, (_, i) => `w${i}`).toSorted();
  fs.rmSync(x.at('tide.102/w'), {recursive: true});
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.there(), 0);
  assert.deepEqual(
    drive.bin.map(String).toSorted(),
    all,
    "in OneDrive's recycle bin",
  );
  const y = await courses(t, 40);
  for (let i = 0; i < 40; i += 1) y.drive.del(`${T}/tide.102/w/f${i}.pdf`);
  assert.deepEqual((await y.c.run()).asks, {});
  assert.equal(fs.existsSync(y.at('tide.102/w')), false);
  assert.deepEqual(
    y.c
      .copies()
      .map(k => fs.readFileSync(k.file, 'utf8'))
      .toSorted(),
    all,
    'with the older copies',
  );
});

void test('of forty files gone at once, those that were written on since stay, on either side', async t => {
  const x = await courses(t, 40);
  for (let i = 0; i < 40; i += 1) x.drive.del(`${T}/tide.102/w/f${i}.pdf`);
  for (let i = 0; i < 30; i += 1) {
    fs.writeFileSync(x.at(`tide.102/w/f${i}.pdf`), `mine ${i}`);
  }
  await x.c.run();
  assert.equal(x.here(), 30);
  assert.equal(x.there(), 30);
  assert.equal(x.c.copies().length, 10);
  const y = await courses(t, 40);
  fs.rmSync(y.at('tide.102/w'), {recursive: true});
  for (let i = 0; i < 30; i += 1) {
    y.drive.put(`${T}/tide.102/w/f${i}.pdf`, Buffer.from('tablet'), later);
  }
  await y.c.run();
  assert.equal(y.here(), 30);
  assert.equal(y.there(), 30);
  assert.equal(fs.readFileSync(y.at('tide.102/w/f7.pdf'), 'utf8'), 'tablet');
});

void test('a question about many files that the version before left open is gone, and its files go, unless they came back', async t => {
  for (const which of ['remove', 'drop']) {
    for (const pick of [undefined, 'yes', 'no']) {
      const x = await courses(t, 40);
      const names = Array.from({length: 40}, (_, i) => `tide.102/w/f${i}.pdf`);
      const back = sure(names[3]);
      for (const p of names) {
        if (which === 'remove') fs.rmSync(x.at(p));
        else x.drive.del(`${T}/${p}`);
      }
      const {root, keep, drive} = x.c;
      fs.writeFileSync(
        x.c.at,
        JSON.stringify({...x.c.state, many: {which, files: names, pick}}),
      );
      if (which === 'remove') fs.writeFileSync(x.at(back), 'w3');
      else x.drive.put(`${T}/${back}`, Buffer.from('w3'), 1.7e12);
      const c = new Cloud({root, keep, drive, where: T});
      assert.ok(c.base(back), 'what was known is still known');
      await c.run();
      assert.equal(x.here(), 1);
      assert.equal(x.there(), 1);
      assert.ok(fs.existsSync(x.at(back)));
      assert.doesNotMatch(fs.readFileSync(c.at, 'utf8'), /"many"/);
    }
  }
});

void test('what OneDrive says that cannot be right stops it before anything is touched', async t => {
  const {c, drive, there} = await same(t);
  drive.put(`${T}/k/con`, Buffer.from('x'), later);
  await assert.rejects(c.run(), /a name this computer can't use.*k\/con$/);
  drive.del(`${T}/k/con`);
  drive.put(`${T}/k/A.md`, Buffer.from('x'), later);
  await assert.rejects(c.run(), /a name this computer can't use.*k\/[aA]\.md$/);
  drive.del(`${T}/k/A.md`);
  await c.run();
  assert.equal(Object.keys(there()).length, 3);
  fails(t, drive, 'list', new Missing());
  drive.put(`${T}/k/d.md`, Buffer.from('d'), later);
  await assert.rejects(c.run(), /went away meanwhile, so nothing was changed/);
  fails(t, drive, 'since', new Over());
  await c.run(); // its list is out of date: everything is looked at
  assert.equal(Object.keys(there()).length, 4);
  fails(t, drive, 'since', new Trouble('offline'));
  await assert.rejects(c.run(), /offline/);
  fails(t, drive, 'list', new Trouble('offline'));
  await assert.rejects(c.run(true), /offline/);
  const {give} = drive;
  t.mock.method(drive, 'give', (x: Stored) => ({
    ...give.call(drive, x),
    hash: '',
  }));
  await assert.rejects(c.run(true), /4 files couldn't be synced: .*no check/);
});

void test('a file that keeps coming through damaged is told, and the one that is here stays', async t => {
  const {c, drive, at} = await same(t);
  for (let i = 0; i < 6; i += 1) {
    drive.put(`${T}/k/n${i}.md`, Buffer.from('new'), later);
  }
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  t.mock.method(drive, 'download', async (_: string, to: string) => {
    fs.writeFileSync(to, 'cut');
  });
  await assert.rejects(c.run(), /7 files couldn't be synced: .*, and more$/);
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'a');
  for (let i = 0; i < 6; i += 1) drive.del(`${T}/k/n${i}.md`);
  t.mock.method(drive, 'download', async () => {
    throw new Error('it broke');
  });
  await assert.rejects(c.run(), /1 file couldn't be synced: .*it broke\)$/);
  t.mock.method(drive, 'download', async () => {
    throw new Trouble('offline');
  });
  await assert.rejects(c.run(), /offline/);
});

void test('one that goes away in OneDrive while it is fetched is looked at again', async t => {
  const {c, drive, at} = await same(t);
  const {download} = drive;
  let n = 0;
  t.mock.method(drive, 'download', async (id: string, to: string) => {
    n += 1;
    if (n > 1) return download.call(drive, id, to);
    drive.del(`${T}/k/d.md`);
    throw new Missing();
  });
  drive.put(`${T}/k/d.md`, Buffer.from('d'), later);
  await c.run();
  assert.equal(fs.existsSync(at('k/d.md')), false);
  n = 1;
  drive.put(`${T}/k/d.md`, Buffer.from('d'), later);
  t.mock.method(drive, 'download', async (_: string, to: string) => {
    n += 1;
    fs.writeFileSync(to, 'cut');
    drive.del(`${T}/k/d.md`); // so there's no other to try again with
  });
  await c.run();
  assert.equal(n, 2);
  assert.equal(fs.existsSync(at('k/d.md')), false);
});

void test('a file that a program has open waits, and one that is written meanwhile is never lost', async t => {
  let open = new Set<string>();
  const {c, drive, at, there} = await same(t, {held: p => open.has(p)});
  open = new Set(['k/a.md']);
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  assert.deepEqual((await c.run()).waits, ['k/a.md']);
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'a');
  // it's opened only when the new one has come down
  open = new Set();
  const {still} = c;
  t.mock.method(c, 'still', async (...a: Parameters<Cloud['still']>) => {
    open.add('k/a.md');
    return still.apply(c, a);
  });
  assert.deepEqual((await c.run()).waits, ['k/a.md']);
  t.mock.restoreAll();
  open = new Set();
  // written while it was on its way: both are there, and it's asked
  const {download} = drive;
  t.mock.method(drive, 'download', async (id: string, to: string) => {
    await download.call(drive, id, to);
    fs.writeFileSync(at('k/a.md'), 'mine');
  });
  assert.deepEqual(Object.keys((await c.run()).asks), ['k/a.md']);
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'mine');
  assert.equal(there()['k/a.md'], 'newer');
});

void test('a file that cannot be read, put in place, or taken away just now waits for the next time', async t => {
  const {c, drive, at, there} = await same(t);
  const real = {...fs};
  const locked = (name: 'copyFileSync' | 'renameSync', which: string) =>
    t.mock.method(fs, name, (...a: [from: fs.PathLike, to: fs.PathLike]) => {
      if (a.some(x => String(x).endsWith(which))) throw error('EBUSY');
      real[name](...a);
    });
  const waits = async (p: string) => {
    assert.deepEqual((await c.run()).waits, [p]);
    t.mock.restoreAll();
  };
  fs.writeFileSync(at('k/b.md'), 'mine');
  locked('copyFileSync', 'b.md');
  await waits('k/b.md');
  assert.equal(there()['k/b.md'], 'b');
  t.mock.method(c, 'hash', async () => {
    throw error('EBUSY');
  });
  assert.equal((await c.run()).waits.length, 3);
  t.mock.restoreAll();
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  locked('renameSync', 'a.md'); // a program has the one here open
  await waits('k/a.md');
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'a');
  drive.del(`${T}/k/c.md`);
  locked('renameSync', 'c.md');
  await waits('k/c.md');
  assert.equal(fs.readFileSync(at('k/c.md'), 'utf8'), 'c');
  t.mock.method(fs, 'renameSync', (from: string, to: string) => {
    if (from.endsWith('c.md')) throw error('EIO');
    real.renameSync(from, to);
  });
  await assert.rejects(c.run(), /EIO/);
  t.mock.restoreAll();
  await c.run();
  assert.equal(fs.existsSync(at('k/c.md')), false);
  assert.equal(
    sure(c.copies()[0]).path,
    'k/c.md',
    'a copy of it stays a while',
  );
});

void test('one that is taken away there and changed here at the same moment stays', async t => {
  let open = '';
  const {c, drive, at} = await same(t, {held: p => p === open});
  drive.del(`${T}/k/a.md`);
  const {drop} = c;
  let n = 0;
  t.mock.method(c, 'drop', async (p: string, was: string | null) => {
    n += 1;
    if (n === 1) open = p; // a program opens it just then
    if (n === 2) fs.writeFileSync(at(p), 'mine');
    return drop.call(c, p, was);
  });
  assert.deepEqual((await c.run()).waits, ['k/a.md']);
  open = '';
  await c.run();
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'mine');
  drive.del(`${T}/k/b.md`);
  t.mock.method(c, 'drop', async (p: string, was: string | null) => {
    fs.rmSync(at(p), {force: true}); // someone takes it away here too
    return drop.call(c, p, was);
  });
  await c.run();
  assert.equal(c.base('k/b.md'), null);
});

void test('what goes up can come through damaged, and what is taken away can be back meanwhile', async t => {
  const {c, drive, at, there} = await same(t);
  fs.writeFileSync(at('k/a.md'), 'mine');
  const {upload} = drive;
  t.mock.method(
    drive,
    'upload',
    async (...a: Parameters<Memory['upload']>) => ({
      ...(await upload.apply(drive, a)),
      hash: 'other',
    }),
  );
  await assert.rejects(c.run(), /came through damaged/);
  t.mock.restoreAll();
  fs.rmSync(at('k/b.md'));
  const {remove} = c;
  t.mock.method(c, 'remove', async (p: string, x?: Item) => {
    if (!fs.existsSync(at(p))) fs.writeFileSync(at(p), 'back');
    await remove.call(c, p, x);
  });
  await c.run();
  assert.equal(there()['k/b.md'], 'back');
  t.mock.restoreAll();
  fs.rmSync(at('k/b.md'));
  fails(t, drive, 'remove', new Trouble('offline'));
  await assert.rejects(c.run(), /offline/);
  fails(t, drive, 'remove', new Missing());
  await c.run();
  assert.equal('k/b.md' in there(), false);
});

void test("what can't go up stays as it is here, is told, and goes up the next time", async t => {
  const {c, drive, at, there} = await same(t);
  fs.writeFileSync(at('k/a.md'), 'mine');
  fails(t, drive, 'upload', new Trouble('offline'));
  await assert.rejects(c.run(), /^Error: offline$/);
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'mine');
  assert.equal(there()['k/a.md'], 'a');
  await c.run();
  assert.equal(there()['k/a.md'], 'mine');
});

void test('it waits as long as OneDrive says, stops when it is told to, and gives up when that never ends', async t => {
  const {c, drive} = await same(t);
  fails(t, drive, 'since', new Trouble('busy', 1), 2);
  await c.run();
  c.stop();
  await assert.rejects(
    c.patient(async () => 1),
    /was stopped/,
  );
  await assert.rejects(c.pass(true), /was stopped/);
  const {look} = c;
  t.mock.method(c, 'look', async (...a: Parameters<Cloud['look']>) => {
    const its = await look.apply(c, a);
    c.stop();
    return its;
  });
  await assert.rejects(c.run(), /was stopped/);
  t.mock.method(c, 'pass', async () => true);
  await assert.rejects(c.run(), /kept changing meanwhile/);
});

void test('there has to be room for what comes, and its size is said', async t => {
  const {c, drive} = await same(t);
  drive.put(`${T}/k/d.md`, Buffer.alloc(3_000_000), later);
  t.mock.method(c, 'free', () => 5);
  await assert.rejects(c.run(), /isn't enough free space for 3 MB/);
  const {give} = drive;
  t.mock.method(drive, 'give', (x: Stored) => ({
    ...give.call(drive, x),
    ...(x.name === 'd.md' && {size: 3e9}),
  }));
  await assert.rejects(c.run(true), /isn't enough free space for 3\.0 GB/);
  t.mock.restoreAll();
  drive.put(`${T}/k/d.md`, Buffer.alloc(0), later);
  await c.run();
  assert.equal(c.base('k/d.md') === null, false, 'an empty one needs none');
});

void test('one that is only in OneDrive is lent when it comes through whole', async t => {
  const {c, drive, d} = await same(t);
  const to = path.join(d, 'lent');
  await assert.rejects(c.lend('k/none.md', to), /isn't in your OneDrive/);
  t.mock.method(drive, 'download', async (_: string, file: string) => {
    fs.writeFileSync(file, 'cut');
  });
  await assert.rejects(c.lend('k/a.md', to), /came through damaged/);
  assert.equal(fs.existsSync(to), false);
});

void test('older copies go after a while, and a choice counts only for what was asked about', async t => {
  const {c, drive, at} = await same(t);
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  await c.run();
  assert.equal(c.copies().length, 1);
  const now = Date.now();
  Object.assign(c, {
    now: () => now + 40 * 86_400_000,
  } satisfies Partial<Cloud>);
  await c.run();
  assert.deepEqual(c.copies(), []);
  t.mock.method(fs, 'readdirSync', () => {
    throw error('EIO');
  });
  assert.throws(() => c.copies(), /EIO/);
  t.mock.restoreAll();
  // both are kept, and it's written on at that very moment: asked again
  fs.writeFileSync(at('k/b.md'), 'mine');
  drive.put(`${T}/k/b.md`, Buffer.from('theirs'), later);
  const q = sure((await c.run()).asks['k/b.md']);
  c.choose('k/b.md', 'both', q.here, q.there);
  const {aside} = c;
  t.mock.method(c, 'aside', (p: string, h: string) => {
    fs.writeFileSync(at(p), 'mine, longer');
    return aside.call(c, p, h);
  });
  assert.equal(sure((await c.run()).asks['k/b.md']).pick, undefined);
  assert.equal(fs.readFileSync(at('k/b.md'), 'utf8'), 'mine, longer');
  // yours is chosen, and OneDrive's changes while a copy of it is made
  t.mock.restoreAll();
  const p = sure(c.state.asks['k/b.md']);
  c.choose('k/b.md', 'mine', p.here, p.there);
  const {download} = drive;
  t.mock.method(drive, 'download', async (id: string, to: string) => {
    drive.put(`${T}/k/b.md`, Buffer.from('theirs, newer'), later + 1);
    await download.call(drive, id, to);
    t.mock.restoreAll();
  });
  assert.deepEqual(Object.keys((await c.run()).asks), ['k/b.md']);
});

/** Have this file written once, right after it was read to its end. */
function onceRead(t: TestContext, file: string, write: () => void) {
  const {createReadStream} = fs;
  let isDone = false;
  t.mock.method(
    fs,
    'createReadStream',
    (...a: Parameters<typeof createReadStream>) => {
      const its = createReadStream(...a);
      if (a[0] === file && !isDone) {
        isDone = true;
        its.on('end', write);
      }
      return its;
    },
  );
}

void test('what is written here at any moment of a sync goes up', async t => {
  const {c, drive, at, there} = await same(t);
  const file = at('k/a.md');
  const goes = async (moment: string) => {
    await c.run();
    t.mock.restoreAll();
    await c.run(); // the one that the change itself starts
    assert.equal(fs.readFileSync(file, 'utf8'), moment);
    assert.equal(there()['k/a.md'], moment);
    assert.deepEqual(c.copies(), []);
  };
  const {list} = c;
  t.mock.method(c, 'list', () => {
    const all = list.call(c);
    fs.writeFileSync(file, 'before it is read');
    return all;
  });
  await goes('before it is read');
  fs.writeFileSync(file, 'first');
  onceRead(t, file, () => fs.writeFileSync(file, 'once it was read'));
  await goes('once it was read');
  const {upload} = drive;
  for (const moment of ['on its way', 'right after it']) {
    fs.writeFileSync(file, 'first');
    let isDone = false;
    t.mock.method(drive, 'upload', async (...a: Parameters<typeof upload>) => {
      const write = () => {
        if (!isDone) fs.writeFileSync(file, moment);
        isDone = true;
      };
      if (moment === 'on its way') write();
      const its = await upload.apply(drive, a);
      write();
      return its;
    });
    await goes(moment);
  }
});

void test('one that is removed here while the folder is looked through is removed in OneDrive', async t => {
  const {c, at, there} = await same(t);
  const file = at('k/b.md');
  const {statSync} = fs;
  let isGone = false;
  t.mock.method(fs, 'statSync', (...a: Parameters<typeof statSync>) => {
    // its name was listed already, and it goes right before it's looked at
    if (a[0] === file && !isGone) {
      isGone = true;
      fs.rmSync(file);
    }
    return statSync(...a);
  });
  assert.deepEqual((await c.run()).asks, {});
  assert.ok(isGone);
  assert.deepEqual(Object.keys(there()), ['k/a.md', 'k/c.md']);
});

void test('one that is removed here while a newer one is on its way comes back as the newer one', async t => {
  const {c, drive, at, there} = await same(t);
  const file = at('k/a.md');
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  const {download} = drive;
  let times = 0;
  t.mock.method(drive, 'download', async (id: string, to: string) => {
    await download.call(drive, id, to);
    if (times++ === 0) fs.rmSync(file);
  });
  // what's here isn't what it was when this began, so it's all looked at again
  assert.deepEqual((await c.run()).asks, {});
  assert.equal(times, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), 'newer');
  assert.equal(there()['k/a.md'], 'newer');
});

void test('one that is written here right after a newer one took its place goes up', async t => {
  const {c, drive, at, there} = await same(t);
  const file = at('k/a.md');
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  const {linkSync, renameSync} = fs;
  const then =
    (real: (from: string, to: string) => void) =>
    (from: string, to: string) => {
      real(from, to);
      if (to === file) fs.writeFileSync(file, 'mine');
    };
  t.mock.method(fs, 'linkSync', then(linkSync));
  t.mock.method(fs, 'renameSync', then(renameSync));
  await c.run();
  t.mock.restoreAll();
  await c.run();
  assert.equal(fs.readFileSync(file, 'utf8'), 'mine');
  assert.equal(there()['k/a.md'], 'mine');
});

void test('one that is written while both are compared for the first time is asked about only when OneDrive can have something else', async t => {
  for (const [was, isAsked] of [
    ['a', false], // the same as OneDrive's
    ['mine before', true],
  ] as const) {
    const {drive, d, at, there} = await same(t);
    const file = at('k/a.md');
    fs.writeFileSync(file, was);
    // never compared before: nothing is known
    const keep = path.join(d, 'new');
    const c = new Cloud({root: at(''), keep, drive, where: T});
    onceRead(t, file, () => fs.writeFileSync(file, 'mine'));
    assert.deepEqual((await c.run()).waits, ['k/a.md']);
    t.mock.restoreAll();
    const {asks} = await c.run();
    assert.deepEqual(Object.keys(asks), isAsked ? ['k/a.md'] : [], was);
    assert.equal(fs.readFileSync(file, 'utf8'), 'mine');
    assert.equal(there()['k/a.md'], isAsked ? 'a' : 'mine', was);
  }
});

void test('one that is written twice in one tick of the clock, with the same length, goes up', async t => {
  const {c, at, there} = await same(t);
  const file = at('k/a.md');
  const tick = new Date();
  const write = (text: string) => {
    fs.writeFileSync(file, text);
    fs.utimesSync(file, tick, tick);
  };
  write('a'); // as it was, only the time is new
  onceRead(t, file, () => write('b'));
  await c.run();
  t.mock.restoreAll();
  await c.run();
  assert.equal(there()['k/a.md'], 'b');
});

type Two = (from: string, to: string) => void;
/** Do something as one file is moved (rename) or put in its place (link). */
const as = (
  t: TestContext,
  step: 'linkSync' | 'renameSync',
  its: (from: string, to: string) => boolean,
  act: (real: () => void) => void,
) => {
  const real = fs[step] as Two;
  t.mock.method(fs, step, (from: string, to: string) => {
    if (its(from, to)) act(() => real(from, to));
    else real(from, to);
  });
};

void test('one that is written here just as a newer one takes its place stays, and is asked about', async t => {
  type Hold = (file: string, write: () => void) => void;
  const moments: Record<string, Hold> = {
    'after the last look at it': (file, write) => onceRead(t, file, write),
    'right before it is moved': (file, write) => {
      const isIt = (from: string) => from === file;
      as(t, 'renameSync', isIt, real => {
        write();
        real();
      });
    },
    'anew, while there is none': (file, write) => {
      const isIt = (_: string, to: string) => to === file;
      as(t, 'linkSync', isIt, real => {
        write();
        real();
      });
    },
  };
  for (const [moment, hold] of Object.entries(moments)) {
    const {c, drive, at, there} = await same(t);
    const file = at('k/a.md');
    drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
    hold(file, () => {
      t.mock.restoreAll();
      fs.writeFileSync(file, 'mine');
    });
    await c.run();
    assert.equal(fs.readFileSync(file, 'utf8'), 'mine', moment);
    assert.equal(there()['k/a.md'], 'newer', moment);
    assert.deepEqual(Object.keys(c.state.asks), ['k/a.md'], moment);
    assert.equal(fs.readdirSync(at('k')).length, 3, moment);
  }
});

void test('one that a program goes on writing in while a newer one takes its place is kept beside it, and goes up too', async t => {
  const {c, drive, at, there} = await same(t);
  const file = at('k/a.md');
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  const open = fs.openSync(file, 'r+');
  const isIt = (_: string, to: string) => to === file;
  as(t, 'linkSync', isIt, real => {
    fs.writeSync(open, 'mine', 0);
    fs.closeSync(open);
    real();
  });
  await c.run();
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(file, 'utf8'), 'newer');
  assert.equal(fs.readFileSync(at('k/a.copy.2.md'), 'utf8'), 'mine');
  assert.equal(there()['k/a.copy.2.md'], 'mine');
});

void test('the pane is ended while a newer one takes its place: what was here is beside it, and the newer one comes', async t => {
  const {c, drive, d, at} = await same(t);
  const file = at('k/a.md');
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  const left = folder(t);
  const isIt = (_: string, to: string) => to === file;
  as(t, 'linkSync', isIt, real => {
    fs.cpSync(d, left, {recursive: true, preserveTimestamps: true});
    real();
  });
  await c.run();
  t.mock.restoreAll();
  // what's known goes with the folder's place, so the files are put back there.
  // The folders stay: Windows can still hold one that was just in use
  for (const p of fs.readdirSync(d, {withFileTypes: true, recursive: true})) {
    if (p.isFile()) fs.rmSync(path.join(p.parentPath, p.name));
  }
  fs.cpSync(left, d, {recursive: true, preserveTimestamps: true});
  const next = new Cloud({root: at(''), keep: c.keep, drive, where: T});
  assert.ok(!fs.existsSync(file));
  assert.equal(fs.readFileSync(at('k/a.copy.2.md'), 'utf8'), 'a');
  await next.run();
  assert.equal(fs.readFileSync(file, 'utf8'), 'newer');
  assert.equal(fs.readFileSync(at('k/a.copy.2.md'), 'utf8'), 'a');
});

void test('one that is written here just as it goes stays, and goes up', async t => {
  for (const why of ['to be only in OneDrive', 'gone in OneDrive']) {
    for (const moment of ['before it is moved', 'anew', 'by a program']) {
      const what = `${why}, ${moment}`;
      let isKept = true;
      const its = await same(t, {kept: p => isKept || p !== 'k/a.md'});
      const {c, drive, at, there} = its;
      const file = at('k/a.md');
      if (why === 'gone in OneDrive') drive.del(`${T}/k/a.md`);
      else isKept = false;
      const open = fs.openSync(file, 'r+');
      let isDone = false;
      as(
        t,
        'renameSync',
        from => from === file && !isDone,
        real => {
          isDone = true;
          if (moment === 'before it is moved') fs.writeFileSync(file, 'mine');
          real();
          if (moment === 'anew') fs.writeFileSync(file, 'mine');
          if (moment === 'by a program') fs.writeSync(open, 'mine', 0);
        },
      );
      await c.run();
      t.mock.restoreAll();
      fs.closeSync(open);
      await c.run();
      assert.ok(isDone, what);
      assert.equal(there()['k/a.md'], 'mine', what);
      assert.equal(fs.existsSync(file), isKept, what);
      assert.equal(fs.existsSync(at('k/a.copy.2.md')), false, what);
    }
  }
});

void test("what's only in OneDrive can be opened at any moment of a sync", async t => {
  const {c, at} = await same(t, {kept: p => p !== 'k/b.md'});
  assert.deepEqual(Object.keys(c.off), ['k/b.md']);
  const file = at('k/a.md');
  fs.writeFileSync(file, 'mine');
  let seen: string[] = [];
  onceRead(t, file, () => {
    seen = Object.keys(c.off);
  });
  await c.run();
  assert.deepEqual(seen, ['k/b.md']);
  assert.deepEqual(Object.keys(c.off), ['k/b.md']);
  // and once it's to be here again, it's no longer on the list
  Object.assign(c, {kept: () => true});
  await c.run();
  assert.deepEqual(c.off, {});
});

void test('the place of a file is never empty while something is read or copied', async t => {
  const seen: string[] = [];
  const big = Buffer.alloc(5_000_000, 'a');
  for (const why of ['replaced', 'only in OneDrive', 'gone in OneDrive']) {
    let isKept = true;
    const {c, drive, at} = await same(t, {kept: () => isKept});
    const file = at('k/a.md');
    fs.writeFileSync(file, big);
    await c.run();
    if (why === 'gone in OneDrive') drive.del(`${T}/k/a.md`);
    else if (why === 'replaced') {
      drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
    } else isKept = false;
    const look = (step: string) => {
      const isBeside = fs.existsSync(at('k/a.copy.2.md'));
      if (isBeside && !fs.existsSync(file)) seen.push(`${why}: ${step}`);
    };
    const {createReadStream, copyFileSync} = fs;
    t.mock.method(fs, 'createReadStream', (f: string, its: object) => {
      look('read');
      return createReadStream(f, its);
    });
    t.mock.method(fs, 'copyFileSync', (from: string, to: string) => {
      look('copied');
      copyFileSync(from, to);
    });
    // what comes down is on another disk
    as(
      t,
      'linkSync',
      from => from.endsWith('.part'),
      () => {
        throw error('EXDEV');
      },
    );
    await c.run();
    t.mock.restoreAll();
    const now = why === 'replaced' ? fs.readFileSync(file, 'utf8') : '';
    assert.equal(now, why === 'replaced' ? 'newer' : '');
    assert.equal(fs.existsSync(file), why === 'replaced', why);
    assert.ok(!fs.readdirSync(at('k')).some(f => /copy|tmp/.test(f)), why);
  }
  assert.deepEqual(seen, []);
});

/** Have a step fail for the files it's about, with this code. */
const breaks = (
  t: TestContext,
  step: 'linkSync' | 'renameSync' | 'rmSync',
  code: string,
  its: (from: string, to: string) => boolean,
) => {
  const real: (...a: never[]) => void = fs[step];
  let n = 0;
  t.mock.method(fs, step, (...a: never[]) => {
    if (its(String(a[0]), String(a[1])) && n++ === 0) throw error(code);
    real(...a);
  });
  return () => n;
};

void test("one that can't be taken away is back in its place, whole, and goes the next time", async t => {
  for (const why of ['only in OneDrive', 'gone in OneDrive']) {
    for (const code of ['EBUSY', 'ENOSPC']) {
      const what = `${why}, ${code}`;
      let isKept = true;
      const its = await same(t, {kept: p => isKept || p !== 'k/a.md'});
      const {c, drive, at} = its;
      const file = at('k/a.md');
      if (why === 'gone in OneDrive') drive.del(`${T}/k/a.md`);
      else isKept = false;
      const count = breaks(
        t,
        why === 'gone in OneDrive' ? 'renameSync' : 'rmSync',
        code,
        from => from === at('k/a.copy.2.md'),
      );
      if (code === 'EBUSY') {
        assert.deepEqual((await c.run()).waits, ['k/a.md'], what);
      } else {
        await assert.rejects(c.run(), /ENOSPC/, what);
      }
      t.mock.restoreAll();
      assert.ok(count() > 0, what);
      assert.equal(fs.readFileSync(file, 'utf8'), 'a', what);
      assert.equal(fs.readdirSync(at('k')).length, 3, what);
      await c.run();
      assert.ok(!fs.existsSync(file), what);
    }
  }
});

void test("when a newer one can't be put in its place, the one before is back there, whole, and the newer one comes the next time", async t => {
  for (const disk of ['with links', 'without links']) {
    for (const code of ['EBUSY', 'EIO']) {
      const what = `${disk}, ${code}`;
      const {c, drive, at} = await same(t);
      const file = at('k/a.md');
      drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
      const isIt = (from: string, to: string) =>
        from.endsWith('.tmp') && to === file;
      if (disk === 'with links') {
        breaks(t, 'linkSync', code, isIt);
      } else {
        t.mock.method(fs, 'linkSync', () => {
          throw error('EPERM');
        });
      }
      const count = breaks(t, 'renameSync', code, isIt);
      if (code === 'EBUSY') {
        assert.deepEqual((await c.run()).waits, ['k/a.md'], what);
      } else {
        await assert.rejects(c.run(), /EIO/, what);
      }
      t.mock.restoreAll();
      assert.ok(count() > 0, what);
      assert.equal(fs.readFileSync(file, 'utf8'), 'a', what);
      assert.equal(fs.readdirSync(at('k')).length, 3, what);
      await c.run();
      assert.equal(fs.readFileSync(file, 'utf8'), 'newer', what);
      assert.equal(fs.readdirSync(at('k')).length, 3, what);
    }
  }
});

void test('a file is put in an empty place only, also on a disk without links', t => {
  const d = folder(t);
  const [from, to] = [path.join(d, 'from'), path.join(d, 'to')];
  const disks = {'the same': '', 'one without links': 'EPERM'};
  const {linkSync} = fs;
  for (const [disk, no] of Object.entries(disks)) {
    t.mock.method(fs, 'linkSync', (a: string, b: string) => {
      if (no) throw error(no);
      linkSync(a, b);
    });
    fs.writeFileSync(from, 'new');
    assert.equal(into(from, to), true, disk);
    assert.equal(fs.readFileSync(to, 'utf8'), 'new', disk);
    assert.deepEqual(fs.readdirSync(d), ['to'], disk);
    fs.writeFileSync(from, 'newer');
    assert.equal(into(from, to), false, disk);
    assert.equal(fs.readFileSync(to, 'utf8'), 'new', disk);
    assert.deepEqual(fs.readdirSync(d).toSorted(), ['from', 'to'], disk);
    fs.rmSync(to);
    t.mock.restoreAll();
  }
});

void test('from another disk a file is copied into place, and whole', async t => {
  const {c, drive, at} = await same(t);
  const isIt = (from: string) => from.endsWith('.part');
  as(t, 'linkSync', isIt, () => {
    throw error('EXDEV');
  });
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  await c.run();
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'newer');
  assert.deepEqual(fs.readdirSync(at('k')).toSorted(), [
    'a.md',
    'b.md',
    'c.md',
  ]);
});

void test('a folder .git in a course in OneDrive is passed over like one here, and syncing comes to an end', async t => {
  const {c, drive, at, there} = await same(t);
  for (const p of ['.git/HEAD', '.git/refs/heads/main', 'sub/.git/HEAD']) {
    drive.put(`${T}/k/${p}`, Buffer.from('x'), later);
  }
  // only a folder of that very name: these sync like any other
  for (const p of ['.github/x.yml', '.gitignore', 'd.git/e.md']) {
    drive.put(`${T}/k/${p}`, Buffer.from('x'), later);
  }
  await c.run();
  assert.ok(!fs.existsSync(at('k/.git')) && !fs.existsSync(at('k/sub/.git')));
  for (const p of ['.github/x.yml', '.gitignore', 'd.git/e.md']) {
    assert.equal(fs.readFileSync(at(`k/${p}`), 'utf8'), 'x');
  }
  const was = there();
  for (const all of [false, true]) {
    const {came, went} = await c.run(all);
    assert.deepEqual([came, went], [0, 0]);
  }
  assert.deepEqual(there(), was); // and what's there stays as it was
});

void test('an older copy is kept whole on another disk too, where nothing can be moved to in one step', async t => {
  const {c, at, drive} = await same(t, {written: () => true});
  const {renameSync, linkSync} = fs;
  const isFar = (a: fs.PathLike, b: fs.PathLike) =>
    String(a).startsWith(c.keep) !== String(b).startsWith(c.keep);
  t.mock.method(fs, 'renameSync', (a: fs.PathLike, b: fs.PathLike) => {
    if (isFar(a, b)) throw error('EXDEV');
    renameSync(a, b);
  });
  t.mock.method(fs, 'linkSync', (a: fs.PathLike, b: fs.PathLike) => {
    if (isFar(a, b)) throw error('EXDEV');
    linkSync(a, b);
  });
  drive.put(`${T}/k/a.md`, Buffer.from('newer'), later);
  await c.run();
  assert.equal(fs.readFileSync(at('k/a.md'), 'utf8'), 'newer');
  const [copy, ...more] = c.copies();
  assert.deepEqual([copy?.path, more], ['k/a.md', []]);
  assert.equal(fs.readFileSync(sure(copy).file, 'utf8'), 'a');
  assert.deepEqual(fs.readdirSync(at('k')).toSorted(), [
    'a.md',
    'b.md',
    'c.md',
  ]);
});

/**
 * Write down what's known, and what the disk was waited for right before that:
 * 'named' for a place in the courses' folder, 'through' for a file of ours made
 * for it. `held`: what can't be opened just now.
 */
function watched(t: TestContext, c: Cloud, held: (f: string) => boolean) {
  const did: string[] = [];
  const {fsyncSync, openSync, renameSync} = fs;
  const open = new Map<number, string>();
  t.mock.method(fs, 'openSync', (f: fs.PathLike, how: string) => {
    if (how === 'r+' && held(String(f))) throw error('EBUSY');
    const its = openSync(f, how);
    open.set(its, String(f));
    return its;
  });
  t.mock.method(fs, 'fsyncSync', (its: number) => {
    fsyncSync(its);
    const f = open.get(its) ?? '';
    if (path.dirname(f) === c.root && OURS.test(f)) did.push('through');
    else if (f.startsWith(c.root) && !OURS.test(f)) did.push('named');
  });
  t.mock.method(fs, 'renameSync', (a: fs.PathLike, b: fs.PathLike) => {
    renameSync(a, b);
    if (b === c.at) did.push('known');
  });
  return did;
}
const bases = (c: Cloud) =>
  Object.keys(
    readOwn<Cloud['state']>(fs.readFileSync(c.at, 'utf8')).files,
  ).toSorted();

void test("a file that came and is open right then: what's known waits for its name all the same", async t => {
  const {c, drive, at, there} = await same(t);
  drive.put(`${T}/k/new.md`, Buffer.from('new'), later);
  const did = watched(t, c, f => f === at('k/new.md'));
  await c.run();
  assert.match(did.join(' '), /through known( known)*$/);
  assert.ok(bases(c).includes('k/new.md'));
  // nothing at all can be waited for: it doesn't count as here yet, or a crash
  // could have it taken away in OneDrive
  t.mock.restoreAll();
  drive.put(`${T}/k/next.md`, Buffer.from('next'), later);
  const more = watched(t, c, f => f.startsWith(c.root));
  await c.run();
  assert.ok(!bases(c).includes('k/next.md'), more.join(' '));
  assert.equal(c.placed, at('k/next.md'));
  t.mock.restoreAll();
  await c.run();
  assert.ok(bases(c).includes('k/next.md'));
  assert.equal(c.placed, '');
  assert.equal(there()['k/next.md'], 'next');
  assert.deepEqual(
    fs.readdirSync(c.root).filter(n => OURS.test(n)),
    [],
  );
});

void test('what went up, or away, counts only once the disk has the names here', async t => {
  const {c, drive, at} = await same(t);
  for (const does of [
    () => {
      fs.writeFileSync(at('k/filed.md'), 'filed'); // moved here by another program
    },
    () => {
      fs.rmSync(at('k/filed.md'));
    },
    () => {
      drive.del(`${T}/k/a.md`);
    },
  ]) {
    does();
    const did = watched(t, c, () => false);
    await c.run();
    t.mock.restoreAll();
    assert.match(did.join(' '), /through known( known)*$/);
  }
  assert.deepEqual(bases(c), ['k/b.md', 'k/c.md']);
});

void test("yours goes up only once the disk has a whole copy of OneDrive's, and its name", async t => {
  const {c, drive, at, there} = await same(t);
  const choose = async () => {
    const q = sure((await c.run()).asks['k/b.md']);
    c.choose('k/b.md', 'mine', q.here, q.there);
  };
  fs.writeFileSync(at('k/b.md'), 'mine');
  drive.put(`${T}/k/b.md`, Buffer.from('theirs'), later);
  await choose();
  const did: string[] = [];
  const {download, upload} = drive;
  const older = path.join(c.keep, 'older');
  t.mock.method(
    drive,
    'download',
    async (...a: Parameters<typeof download>) => {
      did.push(a[1].startsWith(older) ? 'in place' : 'beside');
      return download.apply(drive, a);
    },
  );
  t.mock.method(drive, 'upload', async (...a: Parameters<typeof upload>) => {
    did.push('up');
    return upload.apply(drive, a);
  });
  const {openSync} = fs;
  t.mock.method(fs, 'openSync', (f: fs.PathLike, how: string) => {
    if (how === 'r+' && String(f).startsWith(older)) did.push('named');
    return openSync(f, how);
  });
  await c.run();
  t.mock.restoreAll();
  assert.deepEqual(did, ['beside', 'named', 'up']);
  assert.equal(there()['k/b.md'], 'mine');
  const [copy] = c.copies();
  assert.equal(fs.readFileSync(sure(copy).file, 'utf8'), 'theirs');
  // the disk can't say it has it: OneDrive's stays, and it's tried again
  drive.put(`${T}/k/b.md`, Buffer.from('theirs, newer'), later + 1);
  fs.writeFileSync(at('k/b.md'), 'mine, newer');
  await choose();
  t.mock.method(fs, 'openSync', (f: fs.PathLike, how: string) => {
    if (how === 'r+' && String(f).startsWith(older)) throw error('EBUSY');
    return openSync(f, how);
  });
  await assert.rejects(c.run(), /kept changing/);
  assert.equal(there()['k/b.md'], 'theirs, newer');
  t.mock.restoreAll();
  await c.run();
  assert.equal(there()['k/b.md'], 'mine, newer');
});

void test('what came counts as here only once the disk has its name, so a crash never has it seem removed', async t => {
  const {c, drive, there} = await same(t);
  for (const n of ['a', 'b', 'd']) {
    drive.put(`${T}/k/${n}.md`, Buffer.from(`newer ${n}`), later);
  }
  const did: string[] = [];
  const {linkSync, openSync, renameSync} = fs;
  const isPlace = (f: fs.PathLike) =>
    String(f).startsWith(c.root) && !OURS.test(String(f));
  t.mock.method(fs, 'linkSync', (a: fs.PathLike, b: fs.PathLike) => {
    linkSync(a, b);
    if (isPlace(b)) did.push('placed');
  });
  t.mock.method(fs, 'openSync', (f: fs.PathLike, how: string) => {
    if (isPlace(f) && how === 'r+') did.push('named');
    return openSync(f, how);
  });
  t.mock.method(fs, 'renameSync', (a: fs.PathLike, b: fs.PathLike) => {
    if (b === c.at) did.push('known');
    renameSync(a, b);
  });
  await c.run();
  t.mock.restoreAll();
  assert.equal(did.filter(x => x === 'placed').length, 3);
  assert.match(did.join(' '), /^(known )*(placed )+named known( known)*$/);
  assert.equal(there()['k/d.md'], 'newer d');
});

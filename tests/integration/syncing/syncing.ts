// The computer's own syncing (apps/windows/syncing/syncing.ts, cloud.ts,
// onedrive.ts, live.ts), with a stand-in for Microsoft on this computer.
// computer/fuzz.ts does the same at random, for much longer.
/* oxlint-disable typescript/promise-function-async, typescript/require-await -- a stand-in gives back the real one's own promise, so nothing comes a moment later */
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  Cloud,
  day,
  dayOf,
  decide,
} from '../../../apps/windows/syncing/cloud.ts';
import type {Choice} from '../../../apps/windows/syncing/cloud.ts';
import {Live} from '../../../apps/windows/syncing/live.ts';
import {Drive} from '../../../apps/windows/syncing/onedrive.ts';
import {Progress} from '../../../apps/windows/progress.ts';
import {Syncing, kind} from '../../../apps/windows/syncing/syncing.ts';
import {PANE, assert, folder, fs, os, path} from '../../helpers/unit.kit.ts';
import type {Memory} from '../../helpers/unit.kit.ts';
import {Fake, round} from './computer/fuzz.ts';
import {server} from './computer/server.ts';

const until = async (f: () => unknown, w: string) => {
  for (let i = 0; i < 200; i++) {
    if (await f()) return;
    await new Promise(resolve => {
      setTimeout(resolve, 50);
    });
  }
  throw new Error(`never: ${w}`);
};

void test('for each file, what is done follows from what both sides had the last time they were the same', () => {
  const all = {
    'a a a': 'same',
    'a a b': 'down',
    'b a a': 'up',
    'b a c': 'ask',
    '- a a': 'remove',
    'a a -': 'drop',
    '- a b': 'down',
    'b a -': 'up',
    '- - a': 'down',
    'a - -': 'up',
    'a - b': 'ask',
    'a - a': 'same',
    '- a -': 'forget',
  };
  for (const [k, want] of Object.entries(all)) {
    assert.equal(
      decide(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each line of the list has three
        ...(k.split(' ').map(x => (x === '-' ? null : x)) as Parameters<
          typeof decide
        >),
      ),
      want,
      k,
    );
  }
});

void test('one that changed in two places is asked about, nothing is touched until you choose, and each choice does what it says', async () => {
  for (const pick of ['mine', 'theirs', 'both'] satisfies Choice[]) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'asks.'));
    const root = path.join(d, 'r');
    const f: Memory = new Fake(() => 0.9);
    const at = path.join(root, 'k/w.pdf');
    fs.mkdirSync(root);
    f.put('T/k/w.pdf', Buffer.from('first'), 1.7e12);
    const c = new Cloud({root, keep: path.join(d, 'k'), drive: f, where: 'T'});
    await c.run();
    fs.writeFileSync(at, 'mine');
    f.put('T/k/w.pdf', Buffer.from('theirs'), 1.8e12);
    for (let n = 0; n < 2; n++) {
      const q = (await c.run()).asks['k/w.pdf'];
      assert.ok(q && !q.pick);
      assert.equal(
        fs.readFileSync(at, 'utf8') + String(f.files('T').get('k/w.pdf')),
        'minetheirs',
      );
    }
    const q = sure(c.state.asks['k/w.pdf']);
    assert.equal(c.choose('k/w.pdf', pick, 'x', q.there), false);
    assert.equal(c.choose('k/w.pdf', pick, q.here, q.there), true);
    await c.run();
    const want: Record<string, string> =
      pick === 'mine'
        ? {'k/w.pdf': 'mine'}
        : pick === 'theirs'
          ? {'k/w.pdf': 'theirs'}
          : {'k/w.copy.2.pdf': 'mine', 'k/w.pdf': 'theirs'};
    assert.deepEqual(
      Object.fromEntries(
        // oxlint-disable-next-line typescript/require-array-sort-compare -- by the names, which are all different
        [...f.files('T')]
          .map(([p, b]): [string, string] => [p, String(b)])
          .toSorted(),
      ),
      want,
    );
    for (const [p, s] of Object.entries(want)) {
      assert.equal(fs.readFileSync(path.join(root, p), 'utf8'), s);
    }
    if (pick !== 'both') {
      assert.deepEqual(
        c.copies().map(x => fs.readFileSync(x.file, 'utf8')),
        [pick === 'mine' ? 'theirs' : 'mine'],
        'the other one stays for a while',
      );
    }
    fs.rmSync(d, {recursive: true});
  }
});

void test('an older copy goes after 30 days, and nothing else in that folder ever does', () => {
  const t = Date.now();
  assert.equal(dayOf(day(t)), t);
  assert.equal(dayOf('notes'), Infinity);
});

void test("the whole books and the saved vids are what can stay in OneDrive only, and nothing that's yours", () => {
  for (const [p, k] of Object.entries({
    'kite.101/source/reading/hale/chapters/ch.18.pdf': 'books',
    'kite.101/source/reading/hale/readme.md': '',
    'kite.101/_untracked/source/vids/lec/ch.18/x/v.mkv': 'vids',
    'kite.101/product/wkshts/lec/ch.18/w.wksht.pdf': '',
    'study.pane/cloud.sync/progress/devices/a/x.json': '',
    'kite.101/product/notes/lec/n.notes.pdf': '',
  })) {
    assert.equal(kind(p), k, p);
  }
});

void test('the new folder is filled from the one beside it, and only what is exactly the same counts', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'near.'));
  const near = path.join(d, 'old');
  const root = path.join(d, 'new');
  fs.mkdirSync(root, {recursive: true});
  const f: Memory = new Fake(() => 0.9);
  let got = 0;
  const dl = f.download.bind(f);
  f.download = (...a: Parameters<Memory['download']>) => {
    got++;
    return dl(...a);
  };
  for (let i = 0; i < 30; i++) {
    const p = `a/f${i}.md`;
    const b = Buffer.from(`text ${i}`.padEnd(5000));
    f.put(`T/${p}`, b, 1.7e12);
    if (i < 25) {
      fs.mkdirSync(path.join(near, 'a'), {recursive: true});
      fs.writeFileSync(
        path.join(near, p),
        i === 3 ? Buffer.from('other'.padEnd(5000)) : b,
      );
    }
  }
  const s = () =>
    fs
      .readdirSync(path.join(near, 'a'))
      .map(x => fs.readFileSync(path.join(near, 'a', x), 'utf8'))
      .join(',');
  const was = s();
  const c = new Cloud({
    root,
    keep: path.join(d, 'k'),
    drive: f,
    where: 'T',
    near,
  });
  const r = await c.run();
  assert.equal(r.came, 30);
  assert.equal(got, 6);
  assert.equal(s(), was);
  for (const [p, b] of f.files('T')) {
    assert.ok(fs.readFileSync(path.join(root, p)).equals(b));
  }
  fs.rmSync(d, {recursive: true});
});

void test("what isn't kept on this computer stays in OneDrive, and is fetched when it's opened", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kept.'));
  const root = path.join(d, 'r');
  fs.mkdirSync(root);
  const f: Memory = new Fake(() => 0.9);
  let on = true;
  for (let i = 0; i < 40; i++) {
    f.put(`T/k/source/b${i}.pdf`, Buffer.from(`b${i}`), 1.7e12);
  }
  f.put('T/k/product/w.md', Buffer.from('w'), 1.7e12);
  const make = () =>
    new Cloud({
      root,
      keep: path.join(d, 'k'),
      drive: f,
      where: 'T',
      kept: p => on || !p.includes('/source/'),
    });
  let c = make();
  await c.run();
  assert.equal(fs.readdirSync(path.join(root, 'k/source')).length, 40);
  fs.writeFileSync(path.join(root, 'k/source/b7.pdf'), 'changed here');
  on = false;
  await c.run();
  assert.equal(f.files('T').size ?? [...f.files('T')].length, 41);
  assert.equal(
    sure([...f.files('T')].find(([p]) => p.endsWith('b7.pdf')))[1].toString(),
    'changed here',
  );
  await c.run();
  const left = fs.existsSync(path.join(root, 'k/source'))
    ? fs.readdirSync(path.join(root, 'k/source'))
    : [];
  assert.deepEqual(left, []);
  assert.equal([...f.files('T')].length, 41);
  c = make();
  await c.run();
  assert.equal([...f.files('T')].length, 41);
  const l = await c.lend('k/source/b3.pdf', path.join(d, 'lent'));
  assert.equal(fs.readFileSync(l, 'utf8'), 'b3');
  assert.equal(await c.lend('k/source/b3.pdf', path.join(d, 'lent')), l);
  on = true;
  await c.run();
  assert.equal(fs.readdirSync(path.join(root, 'k/source')).length, 40);
  fs.rmSync(d, {recursive: true});
});

void test('signing in, large and empty files, a rename as a move, being told to wait, the live line, and a sign-in that is over', async t => {
  const s = await server({page: 3});
  t.after(s.close);
  let tok: string | null = null;
  const kept = {
    get: () => tok,
    set: (x: string) => {
      tok = x;
    },
    drop: () => {
      tok = null;
    },
  };
  const d = new Drive({fetch, kept, test: s.test});
  const TOP = 'edu/current';
  const dir = folder(t);
  const root = path.join(dir, 'c');
  const keep = path.join(dir, 'k');
  fs.mkdirSync(root);
  const page = d.signIn();
  assert.equal(
    await d.finish(s.yes(page).replace(/state=.*/, 'state=x')),
    false,
  );
  assert.equal(await d.finish(s.yes(page)), true);
  assert.ok(tok);
  assert.equal(await d.finish(s.yes(page)), false);
  for (let i = 0; i < 8; i++) {
    s.fake.put(
      `${TOP}/a/n ${i} é#.md`,
      Buffer.from(`f${i}`),
      1.7e12 + i * 1000,
    );
  }
  s.fake.put(`${TOP}/study.pane/snapshot.json`, Buffer.from('{}'), 1.7e12);
  assert.deepEqual(await d.named('snapshot.json'), [
    `${TOP}/study.pane/snapshot.json`,
  ]);
  const c = new Cloud({root, keep, drive: d, where: TOP});
  let r = await c.run();
  assert.equal(r.came, 9);
  const big = Buffer.alloc(23_000_000, 7);
  big[5] = 1;
  fs.mkdirSync(path.join(root, 'a/new'), {recursive: true});
  fs.writeFileSync(path.join(root, 'a/new/big.pdf'), big);
  fs.writeFileSync(path.join(root, 'a/empty.txt'), '');
  fs.rmSync(path.join(root, 'a/n 1 é#.md'));
  fs.renameSync(path.join(root, 'a/n 2 é#.md'), path.join(root, 'a/moved.md'));
  s.passes.clear(); // the hour is over
  r = await c.run();
  assert.equal(r.went, 4);
  const f = s.fake.files(TOP);
  assert.ok(sure(f.get('a/new/big.pdf')).equals(big));
  assert.equal(sure(f.get('a/empty.txt')).length, 0);
  assert.ok(
    !f.has('a/n 1 é#.md') &&
      !f.has('a/n 2 é#.md') &&
      sure(f.get('a/moved.md')).toString() === 'f2',
  );
  assert.equal(s.asked.filter(x => x.startsWith('PATCH')).length, 1);
  await c.run();
  s.say = (_, p) =>
    p.includes('delta') ? [429, {}, {'retry-after': '100'}] : null;
  await assert.rejects(c.run(), /wait 100 seconds/);
  const m = s.asked.length;
  await assert.rejects(c.run(), /wait/);
  assert.equal(s.asked.length, m);
  s.say = null;
  d.hold = 0;
  let news = 0;
  let on = false;
  const l = new Live({
    address: () => d.live(),
    news: () => {
      news++;
    },
    state: x => {
      on = x;
    },
    first: 50,
  });
  t.after(() => l.end());
  l.start();
  await until(() => news, 'the line is open');
  assert.equal(on, true);
  s.tell();
  await until(() => news > 1, 'it says that something changed');
  for (const k of s.sockets) {
    k.destroy();
  }
  await until(() => news > 2, 'it is open again');
  assert.equal(on, true);
  assert.equal(news, 3);
  l.end();
  s.refresh = 'other';
  s.passes.clear();
  await assert.rejects(c.run(), /sign in again: It is over\.$/);
  assert.equal(tok, null);
});

/**
 * A stand-in OneDrive with a course in it, and what makes a Syncing for it.
 * Everything ends with the test, also when that fails.
 */
async function ground(t: TestContext) {
  const s = await server();
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'syncing.'));
  const T = 'edu/current';
  const mine = path.join(d, 'mine');
  const setting = path.join(d, 'set.json');
  let tok: string | null = null;
  const put = (p: string, x: string) =>
    s.fake.put(`${T}/${p}`, Buffer.from(x), 1.7e12);
  put('kite.101/agent/course/course.json', '{}');
  put('study.pane/cloud.sync/tablet/snapshot.json', '{}');
  for (let i = 0; i < 40; i++) {
    put(`kite.101/product/f${i}.md`, `t${i}`);
  }
  const drive = new Drive({
    fetch,
    kept: {
      get: () => tok,
      set: (x: string) => {
        tok = x;
      },
      drop: () => {
        tok = null;
      },
    },
    test: s.test,
  });
  const made: Syncing[] = [];
  const make = (
    using: string | null = null,
    more: Partial<ConstructorParameters<typeof Syncing>[0]> = {},
  ) => {
    const y = new Syncing({
      drive,
      live: o => new Live({...o, first: 50}),
      keep: path.join(d, 'keep'),
      using,
      mine,
      setting,
      rules: {made: p => p.endsWith('snapshot.json')},
      ...more,
    });
    made.push(y);
    return y;
  };
  const used = () =>
    readOwn<{courses: string}>(fs.readFileSync(setting, 'utf8')).courses;
  t.after(async () => {
    for (const y of made) {
      y.stop();
    }
    s.close();
    await Promise.all(made.map(async y => y.going)); // it writes until then
    fs.rmSync(d, {recursive: true, force: true, maxRetries: 5});
  });
  return {
    s,
    d,
    T,
    mine,
    setting,
    put,
    drive,
    make,
    used,
    signIn: () => drive.finish(s.yes(drive.signIn())),
  };
}

void test('a new computer: nothing until you sign in, then every file comes, and only then is the folder used', async t => {
  const {s, T, mine, setting, make, used, signIn} = await ground(t);
  const y = make();
  y.start();
  assert.equal(y.timer, undefined);
  assert.equal(y.s.step, 'filling');
  await signIn();
  let early = false;
  Object.assign(y, {
    told: () => {
      early ||=
        fs.existsSync(setting) &&
        fs.readdirSync(path.join(mine, 'kite.101/product')).length < 40;
    },
  } satisfies Partial<Syncing>);
  y.start();
  await until(() => y.s.step === 'on', 'full');
  assert.equal(early, false);
  assert.equal(used(), mine);
  assert.equal(
    fs.readFileSync(path.join(mine, 'kite.101/product/f39.md'), 'utf8'),
    't39',
  );
  assert.equal(
    s.asked.some(a => /^(PUT|PATCH|DELETE)/.test(a)),
    false,
    'nothing in OneDrive was changed',
  );
  assert.equal(y.status().off.length, 0);
  assert.ok(s.fake.look(`${T}/kite.101/product/f1.md`));
});

void test('what stops it is said, a fault of our own too, and it goes on the next time', async t => {
  const {mine, make, signIn} = await ground(t);
  const y = make();
  await signIn();
  fs.mkdirSync(mine);
  const {drive} = y;
  const named = drive.named.bind(drive);
  drive.named = () => Promise.reject(new Error('the list is odd'));
  await y.run();
  assert.equal(y.trouble, 'Syncing stopped: the list is odd');
  assert.equal(y.running, false);
  drive.named = named;
  await y.run();
  assert.equal(y.trouble, '');
  assert.equal(y.s.step, 'on');
});

void test('stopped halfway, and its folder emptied or gone meanwhile: it goes on, and never takes anything away in OneDrive', async t => {
  for (const lost of ['nothing', 'some', 'everything']) {
    const {s, T, mine, setting, make, used, signIn} = await ground(t);
    const y = make();
    await signIn();
    fs.mkdirSync(mine);
    const fetch = y.drive.download.bind(y.drive);
    let n = 0;
    y.drive.download = (...a: Parameters<Memory['download']>) => {
      if (++n === 30) sure(y.cloud).stop();
      return fetch(...a);
    };
    await y.run();
    assert.equal(y.s.step, 'filling');
    assert.ok(!fs.existsSync(setting));
    sure(y.cloud).write(); // as it is every few seconds of a longer one
    y.stop();
    const here = path.join(mine, 'kite.101/product');
    const got = fs.readdirSync(here);
    assert.ok(got.length > 5 && got.length < 40);
    if (lost === 'some') {
      for (const f of got.slice(0, 4)) {
        fs.rmSync(path.join(here, f));
      }
    }
    if (lost === 'everything') fs.rmSync(mine, {recursive: true});
    const z = make();
    z.start();
    await until(() => z.s.step === 'on', `full, with ${lost} lost`);
    assert.equal(used(), mine);
    assert.equal(fs.readdirSync(here).length, 40);
    for (let i = 0; i < 40; i++) {
      assert.ok(s.fake.look(`${T}/kite.101/product/f${i}.md`));
    }
    assert.equal(
      s.asked.some(a => a.startsWith('DELETE')),
      false,
    );
  }
});

void test('the folder it worked from is gone: the pane is set up again, and OneDrive keeps everything', async t => {
  const {s, T, mine, make, signIn} = await ground(t);
  const y = make();
  await signIn();
  y.start();
  await until(() => y.s.step === 'on', 'full');
  await y.end();
  fs.rmSync(mine, {recursive: true});
  // where.ts finds no course there, so there's no folder in use
  const z = make();
  assert.equal(z.s.step, 'filling');
  z.start();
  await until(() => z.s.step === 'on', 'full again');
  assert.equal(fs.readdirSync(path.join(mine, 'kite.101/product')).length, 40);
  assert.ok(s.fake.look(`${T}/kite.101/product/f7.md`));
});

void test("when OneDrive's list of a folder can't be read to its end, nothing here counts as gone", async t => {
  const s = await server({page: 10});
  t.after(s.close);
  s.any = true;
  for (let i = 0; i < 40; i++) {
    s.fake.put(`T/k/f${i}.md`, Buffer.from(`t${i}`), 1.7e12);
  }
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cut.'));
  t.after(() => fs.rmSync(d, {recursive: true}));
  const root = path.join(d, 'r');
  fs.mkdirSync(root);
  for (const [what, says] of [
    [[500, {}], /problem of its own/],
    [[404, {}], /went away meanwhile, so nothing was changed/],
    [[403, {}], /OneDrive said no/],
    [[200, {}], /no list in it, so nothing was changed/],
    [[200, {value: null}], /no list in it, so nothing was changed/],
    [[200, Buffer.from('{"value":[{"id"')], /something else answered/],
    // last, since it's then left alone for that long
    [[503, {}, {'retry-after': '99'}], /asked the pane to wait/],
  ] satisfies Array<
    [NonNullable<ReturnType<NonNullable<typeof s.say>>>, RegExp]
  >) {
    const drive = new Drive({
      fetch,
      kept: {get: () => 'x', set: () => {}, drop: () => {}},
      test: s.test,
    });
    const c = new Cloud({root, keep: path.join(d, 'k'), drive, where: 'T'});
    c.quick = true;
    await c.run();
    // the third page of four
    s.say = q => (q.url?.includes('skip=20') ? what : null);
    await assert.rejects(c.run(true), says);
    s.say = null;
    assert.equal(fs.readdirSync(path.join(root, 'k')).length, 40);
    assert.deepEqual(c.copies(), []);
  }
});

void test('one file that OneDrive goes quiet on: the rest comes, what is written here goes up, and that one comes the next time', async t => {
  for (const how of ['no answer', 'halfway'] as const) {
    const s = await server();
    t.after(s.close);
    s.any = true;
    const root = folder(t);
    const keep = folder(t);
    for (let i = 0; i < 12; i++) {
      s.fake.put(`T/k/f${i}.md`, Buffer.from(`text ${i}`), 1.7e12);
    }
    const drive = new Drive({
      fetch,
      kept: {get: () => 'x', set: () => {}, drop: () => {}},
      test: s.test,
      wait: 1000,
    });
    const c = new Cloud({root, keep, drive, where: 'T'});
    c.quick = true;
    const names = () => fs.readdirSync(path.join(root, 'k')).toSorted();
    const asked = () => {
      const all = s.asked.filter(x => x.startsWith('GET /data/'));
      s.asked.length = 0;
      return all;
    };
    s.hush.set('T/k/f0.md', how); // the first of all
    fs.mkdirSync(path.join(root, 'k'));
    fs.writeFileSync(path.join(root, 'k/mine.md'), 'written here');
    await assert.rejects(c.run(), /can't be reached/, how);
    assert.equal(names().length, 12);
    assert.ok(!names().includes('f0.md'));
    assert.equal(String(s.fake.files('T').get('k/mine.md')), 'written here');
    assert.deepEqual(fs.readdirSync(path.join(keep, 'parts')), []);
    const its = `GET /data/${sure(s.fake.look('T/k/f0.md')).id}`;
    assert.ok(asked().includes(its));
    // still quiet: what's new comes first, and it's asked for again. Four are
    // asked for at once, so the last three can be heard after it
    for (let i = 20; i < 28; i++) {
      s.fake.put(`T/k/f${i}.md`, Buffer.from(`text ${i}`), 1.7e12);
    }
    await assert.rejects(c.run(), /can't be reached/, how);
    assert.equal(names().length, 20);
    assert.ok(asked().indexOf(its) >= 5, 'the others are started first');
    // more than are fetched at once: it stops, and the others have been first
    for (let i = 0; i < 9; i++) {
      s.fake.put(`T/k/a${i}.md`, Buffer.from(`text ${i}`), 1.7e12);
      s.hush.set(`T/k/a${i}.md`, how);
    }
    await assert.rejects(c.run(), /can't be reached/, how);
    assert.ok(asked().length < 9);
    for (let n = 0; n < 5 && !names().includes('z.md'); n++) {
      s.fake.put('T/k/z.md', Buffer.from('new'), 1.7e12);
      await assert.rejects(c.run(), /can't be reached/, how);
    }
    assert.ok(names().includes('z.md'), 'they never keep the others away');
    s.hush.clear();
    assert.equal((await c.run()).came, 10);
    assert.equal(names().length, 31);
  }
});

void test("the courses' folder is dragged away while the pane runs, and your progress is saved: OneDrive keeps everything", async t => {
  const {s, d, T, mine, make, put, signIn} = await ground(t);
  // few enough that nothing else would stop it
  for (let i = 20; i < 40; i++) s.fake.del(`${T}/kite.101/product/f${i}.md`);
  put('study.pane/cloud.sync/x.json', '{}');
  await signIn();
  const first = make();
  first.start();
  await until(() => first.s.step === 'on', 'full');
  await first.end();
  const y = make(mine);
  y.start();
  await until(() => y.last && !y.going, 'the first look');
  const progress = new Progress(
    path.join(mine, 'study.pane/cloud.sync/progress'),
    'pc',
  );
  const all = [...s.fake.files(T).keys()].filter(p => p.startsWith('kite.101'));
  assert.equal(all.length, 21);
  const elsewhere = path.join(d, 'elsewhere');
  fs.renameSync(mine, elsewhere);
  progress.record('kite.101', {id: 'a', start: '2027-02-02', seconds: 60});
  assert.deepEqual(await progress.save(), []);
  assert.deepEqual(fs.readdirSync(mine), ['study.pane']);
  await y.run();
  await y.run();
  assert.equal(
    y.status().trouble,
    `There's no course in ${mine} anymore, so nothing was changed in OneDrive.`,
  );
  for (const p of all) assert.ok(s.fake.look(`${T}/${p}`), p);
  // back in its place, it goes on
  fs.rmSync(mine, {recursive: true});
  fs.renameSync(elsewhere, mine);
  await y.run();
  assert.equal(y.status().trouble, '');
});

void test("what OneDrive's own program has here is copied, only read, only when it's the same, and never once the folder is used", async t => {
  const {s, d, T, mine, make, signIn} = await ground(t);
  const theirs = path.join(d, 'theirs');
  const asked: string[] = [];
  const put = (p: string, x: string) => {
    fs.mkdirSync(path.dirname(path.join(theirs, p)), {recursive: true});
    fs.writeFileSync(path.join(theirs, p), x);
  };
  // one isn't there, and one is another version
  for (let i = 1; i < 40; i++) {
    put(`kite.101/product/f${i}.md`, i === 5 ? 'x5' : `t${i}`);
  }
  put('kite.101/product/only.there.md', 'x');
  const near = (at: string) => {
    asked.push(at);
    return theirs;
  };
  const y = make(null, {near});
  await signIn();
  y.start();
  await until(() => y.s.step === 'on', 'full');
  assert.deepEqual(asked, [T]);
  // those two, the list, and course.json
  assert.equal(s.asked.filter(a => a.startsWith('GET /data')).length, 4);
  assert.equal(
    fs.readFileSync(path.join(mine, 'kite.101/product/f5.md'), 'utf8'),
    't5',
  );
  assert.ok(!fs.existsSync(path.join(mine, 'kite.101/product/only.there.md')));
  assert.equal(
    fs.readdirSync(path.join(theirs, 'kite.101/product')).length,
    40,
  );
  await y.end();
  fs.rmSync(theirs, {recursive: true});
  const z = make(mine, {near});
  z.start();
  await until(() => z.last, 'again');
  assert.equal(z.trouble, '');
  assert.equal(sure(z.cloud).near, null);
  assert.equal(asked.length, 1);
});

void test('where the courses are in OneDrive, also before any device has made the list, and what is said when that is not clear', async t => {
  const {s, T, put, make, signIn} = await ground(t);
  const y = make();
  await signIn();
  assert.equal(await y.place(), T);
  s.fake.del(`${T}/study.pane/cloud.sync/tablet/snapshot.json`);
  assert.equal(await y.place(), T);
  put('tide.102/agent/course/course.json', '{}');
  assert.equal(await y.place(), T);
  s.fake.put(
    'elsewhere/kite.101/agent/course/course.json',
    Buffer.from('{}'),
    1.7e12,
  );
  await assert.rejects(y.place(), /more than one folder with courses/);
  for (const p of [`${T}/kite.101`, `${T}/tide.102`, 'elsewhere/kite.101']) {
    s.fake.del(`${p}/agent/course/course.json`);
  }
  await assert.rejects(y.place(), /weren't found/);
});

void test('what is written goes up, what is written elsewhere comes down, many files removed here go in OneDrive too, and the folder can be moved', async t => {
  const {s, d, T, mine, make, used, signIn} = await ground(t);
  const at = (p: string) => path.join(mine, 'kite.101/product', p);
  const there = (p: string) => s.fake.look(`${T}/kite.101/product/${p}`);
  await signIn();
  const first = make();
  first.start();
  await until(() => first.s.step === 'on', 'full');
  await first.end();
  let y = make(mine);
  y.start();
  await until(() => y.last, 'the first look');
  fs.writeFileSync(at('new.md'), 'mine');
  await until(() => there('new.md'), 'up');
  await until(() => !y.going && y.line.on, 'rest');
  s.fake.put(`${T}/kite.101/product/f1.md`, Buffer.from('tablet'), 1.7e12);
  s.tell();
  await until(() => fs.readFileSync(at('f1.md'), 'utf8') === 'tablet', 'down');
  await until(() => !y.going, 'rest');
  for (let i = 2; i < 40; i++) {
    fs.rmSync(at(`f${i}.md`));
  }
  await until(() => !there('f39.md') && !y.going, 'gone there too');
  for (let i = 2; i < 40; i++) {
    assert.ok(!there(`f${i}.md`));
  }
  assert.ok(there('f1.md') && there('new.md'));
  await y.want('books', false);
  assert.equal(y.s.off.join(','), 'books');
  await y.want('books', true);
  const to = path.join(d, 'other');
  assert.match(await y.move(path.join(mine, 'in')), /isn't in/);
  assert.equal(await y.move(to), '');
  assert.equal(used(), to);
  assert.equal(
    fs.readFileSync(path.join(to, 'kite.101/product/f1.md'), 'utf8'),
    'tablet',
  );
  fs.writeFileSync(at('f2.md'), 'just after the move');
  y = make(to);
  assert.equal(y.s.mine, to);
  // the old one only goes once the disk has the name of what came from it last
  const came = path.join(to, 'kite.101/product/f2.md');
  const {openSync} = fs;
  const did: string[] = [];
  const look = t.mock.method(fs, 'openSync', (f: fs.PathLike, how: string) => {
    if (f === came && how === 'r+') did.push('named');
    return openSync(f, how);
  });
  await y.clear(async f => {
    did.push('gone');
    fs.rmSync(f, {recursive: true});
  });
  look.mock.restore();
  assert.deepEqual(did, ['named', 'gone']);
  assert.ok(!fs.existsSync(mine));
  y.start();
  await until(() => y.last && !y.going, 'after the move');
  assert.equal(y.trouble, '');
  assert.deepEqual(y.status().asks, []);
  assert.equal(String(sure(there('f2.md')).data), 'just after the move');
  assert.ok(there('f1.md'));
});

void test('what is written here is known to wait until it is in OneDrive, and so is a file that a program has open', async t => {
  const {s, T, mine, make, signIn} = await ground(t);
  const at = path.join(mine, 'kite.101/product/new.md');
  const there = () =>
    String(s.fake.look(`${T}/kite.101/product/new.md`)?.data ?? '');
  await signIn();
  const first = make();
  first.start();
  await until(() => first.s.step === 'on', 'full');
  await first.end();
  const y = make(mine);
  const waits = () => y.status().changed || y.status().waits > 0;
  y.start();
  await until(() => y.last && !y.going && !waits(), 'the first look');
  // at each moment that Settings hears of
  const early: string[] = [];
  let text = '';
  Object.assign(y, {
    told: () => {
      if (there() !== text && !waits()) early.push(y.doing || 'nothing');
    },
  } satisfies Partial<Syncing>);
  text = 'mine';
  fs.writeFileSync(at, text);
  await until(waits, 'known to wait');
  assert.equal(there(), '', 'it is known before it is sent');
  await until(() => there() === text && !y.going && !waits(), 'up');
  assert.deepEqual(early, []);
  // a program has it open: it's tried again at the next look
  const {copyFileSync} = fs;
  t.after(() => Object.assign(fs, {copyFileSync}));
  Object.assign(fs, {
    copyFileSync: (...a: Parameters<typeof copyFileSync>) => {
      if (String(a[0]) === at) {
        throw Object.assign(new Error('locked'), {code: 'EBUSY'});
      }
      copyFileSync(...a);
    },
  });
  text = 'mine, newer';
  fs.writeFileSync(at, text);
  await until(() => y.waits && !y.going, 'tried');
  assert.equal(there(), 'mine');
  assert.equal(y.status().trouble, '');
  assert.ok(waits());
  await y.run();
  assert.ok(waits(), 'also after another look');
  Object.assign(fs, {copyFileSync});
  await y.run();
  assert.equal(there(), text);
  await until(() => !waits(), 'nothing waits anymore');
  assert.deepEqual(early, []);
});

void test('nothing is left of the old folder and the way back to it', () => {
  for (const f of [
    'apps/windows/syncing/syncing.ts',
    'apps/windows/main.ts',
    'apps/windows/page/syncing.ts',
    'apps/windows/where.ts',
    'tools/common/where.py',
  ]) {
    assert.doesNotMatch(
      fs.readFileSync(path.join(PANE, f), 'utf8'),
      /courses\.txt|canGoBack|go back to the old|old folder|two weeks/i,
      f,
    );
  }
});

void test('the folder you chose is the one the pane and its scripts use, and one with no course in it never is', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chosen.'));
  const at = path.join(d, 'courses');
  const env: NodeJS.ProcessEnv = {...process.env, USERPROFILE: d, HOME: d};
  delete env['STUDY_PANE_COURSES'];
  delete env['STUDY_PANE_OWN'];
  fs.mkdirSync(path.join(d, 'study.pane'));
  fs.writeFileSync(
    path.join(d, 'study.pane/courses.folder.json'),
    JSON.stringify({courses: at}),
  );
  const js = () =>
    cp.execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import {HOME} from '${pathToFileURL(path.join(PANE, 'apps/windows/where.ts')).href}'; process.stdout.write(String(HOME))`,
      ],
      {env, encoding: 'utf8'},
    );
  const py = () =>
    cp.execFileSync(
      'python',
      [
        '-c',
        `import sys; sys.path.insert(0, ${JSON.stringify(path.join(PANE, 'tools/common'))}); import where; print(where.HOME, end='')`,
      ],
      {env: {...env, PYTHONDONTWRITEBYTECODE: '1'}, encoding: 'utf8'},
    );
  assert.notEqual(js(), at);
  assert.notEqual(py(), at);
  fs.mkdirSync(path.join(at, 'kite.101/agent/course'), {recursive: true});
  fs.writeFileSync(path.join(at, 'kite.101/agent/course/course.json'), '{}');
  assert.equal(js(), at);
  assert.equal(py(), at);
  fs.rmSync(d, {recursive: true});
});

void test('at random, for a few rounds: nothing anyone wrote is lost', async () => {
  for (let i = 0; i < 12; i++) {
    await round((Date.now() % 1e6) + i);
  }
});

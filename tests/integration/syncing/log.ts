// A device's log as it syncs (apps/windows/device.log.ts): this computer's goes
// up, the tablet's comes, and a sync that fails doesn't bring the next one.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {DeviceLog} from '../../../apps/windows/device.log.ts';
import {Syncing} from '../../../apps/windows/syncing/syncing.ts';
import {isOwn, weigh} from '../../../apps/windows/syncing/own.ts';
import {Drive} from '../../../apps/windows/syncing/onedrive.ts';
import {Trouble} from '../../../apps/windows/syncing/cloud.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import {server} from './computer/server.ts';

const LOGS = 'study.pane/cloud.sync/logs';
const TABLET = `${LOGS}/sm.x910/2027.01.txt`;

/** What reaches the stand-in for OneDrive, signed in there. */
async function signedIn(s: Awaited<ReturnType<typeof server>>) {
  let tok: string | null = null;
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
  await drive.finish(s.yes(drive.signIn()));
  return drive;
}

/**
 * Start it, and hear of each change here that Windows tells it of, with how long
 * it then waits with the next sync, or null when that change brings none. A
 * change can be told of late, such as of a folder that the first sync filled.
 * So whether a sync is set says nothing. Which change set it does.
 */
function hears(
  y: Syncing,
  now: number,
  heard: (p: string, ms: number | null) => void,
) {
  y.start();
  // what it begins with isn't tried here
  if (y.next) clearTimeout(y.next);
  y.next = null;
  let ms: number | null = null;
  const soon = y.soon.bind(y);
  y.soon = its => {
    soon(its);
    ms = y.at - now;
  };
  // after its own, for the same change
  sure(y.watch).on('change', (_, p) => {
    heard(String(p).replaceAll(path.sep, '/'), ms);
    ms = null;
  });
}

void test("this computer's log goes up, the tablet's comes here, and a failed sync is a line in it, with no other sync after it", async t => {
  const d = folder(t);
  const mine = path.join(d, 'mine');
  fs.mkdirSync(mine);
  const s = await server();
  s.fake.put('T/kite.101/agent/course/course.json', Buffer.from('{}'), 1.7e12);
  s.fake.put(`T/${TABLET}`, Buffer.from('a line\n'), 1.7e12);
  const drive = await signedIn(s);
  const log = new DeviceLog({
    logs: path.join(mine, LOGS),
    device: 'my.pc',
    own: path.join(d, 'own'),
    version: '1',
  });
  const y = new Syncing({
    drive,
    // only a change here can bring a sync, so that it's plain what did
    live: () => ({on: false, start: () => {}, end: () => {}}),
    keep: path.join(d, 'keep'),
    setting: path.join(d, 'set.json'),
    mine,
    log,
    rules: {its: isOwn('my.pc'), weigh},
  });
  y.s = {...y.s, where: 'T'};
  t.after(async () => {
    y.stop();
    s.close();
    await y.going;
  });
  await y.run();
  assert.equal(y.trouble, '');
  assert.equal(fs.readFileSync(path.join(mine, TABLET), 'utf8'), 'a line\n');
  const now = Date.now();
  const line = Promise.withResolvers<null>();
  const brought: string[] = [];
  hears(y, now, (p, ms) => {
    if (ms !== null && p.startsWith(LOGS)) brought.push(p);
    if (/my\.pc\/[^/]+\.txt$/.test(p)) line.resolve(null);
  });
  const since = drive.since.bind(drive);
  for (const e of [
    new Trouble('This computer is offline.'),
    new SyntaxError('what I typed'),
  ]) {
    drive.since = async () => {
      await Promise.resolve();
      throw e;
    };
    await y.run();
  }
  await log.done();
  await line.promise;
  assert.deepEqual(brought, [], 'a line in the log brings another sync');
  drive.since = since;
  await y.run();
  await log.done();
  await y.run();
  const [at = ''] = fs.globSync(`${LOGS}/my.pc/*.txt`, {cwd: mine});
  const text = fs.readFileSync(path.join(mine, at), 'utf8');
  assert.match(
    text,
    /^[^\n]* \| sync failed \| This computer is offline\.\n[^\n]* \| sync failed \| SyntaxError at [^\n]*\n[^\n]* \| sync works again \| after \d+ that failed\n$/,
  );
  assert.ok(!text.includes('typed'));
  assert.equal(
    String(s.fake.files('T').get(at.replaceAll(path.sep, '/'))),
    text,
    'OneDrive has all of it',
  );
});

/** What you make: a stroke on a wksht, a note, and your progress. */
const YOURS = [
  'kite.101/product/wksht/a.pdf',
  'kite.101/product/notes/lec/2027.01.02.md',
  'study.pane/cloud.sync/progress/devices/my.pc/kite.101.json',
];

/**
 * How long after one of these is written a sync is set to begin, in ms. A clock
 * that stands still says it exactly, however busy this computer is.
 */
async function waits(t: TestContext, its: string, hasLog: boolean) {
  const d = folder(t);
  const mine = path.join(d, 'mine');
  const s = await server();
  s.fake.put('T/kite.101/agent/course/course.json', Buffer.from('{}'), 1.7e12);
  for (const p of YOURS) s.fake.put(`T/${p}`, Buffer.from('first'), 1.7e12);
  fs.mkdirSync(mine);
  const log = new DeviceLog({
    logs: path.join(mine, LOGS),
    device: 'my.pc',
    own: path.join(d, 'own'),
    version: '1',
  });
  const now = Date.now();
  const y = new Syncing({
    drive: await signedIn(s),
    live: () => ({on: false, start: () => {}, end: () => {}}),
    keep: path.join(d, 'keep'),
    setting: path.join(d, 'set.json'),
    mine,
    now: () => now,
    ...(hasLog && {log}),
    rules: {its: isOwn('my.pc'), weigh},
  });
  y.s = {...y.s, where: 'T'};
  t.after(async () => {
    y.stop();
    s.close();
    await y.going;
  });
  await y.run();
  const set = Promise.withResolvers<number | null>();
  hears(y, now, (p, ms) => {
    if (p === its) set.resolve(ms);
  });
  // the log has something to say just before, and just after
  const says = async (words: string) => {
    if (!hasLog) return;
    log.say('trial', words);
    await log.done();
  };
  await says('before');
  fs.writeFileSync(path.join(mine, its), 'yours');
  await says('after');
  const ms = await set.promise;
  assert.ok(ms !== null, `${its} brings no sync`);
  assert.ok(y.changed, 'it shows as something that waits');
  await y.run();
  assert.equal(String(s.fake.files('T').get(its)), 'yours');
  return ms;
}
void test('with a log, a stroke, a note, and your progress go up as soon as without one', async t => {
  for (const its of YOURS) {
    const without = await waits(t, its, false);
    assert.equal(await waits(t, its, true), without, its);
    assert.ok(without <= 3000, `${its} waits ${without} ms`);
  }
});

/** A computer whose log is its own, with these files here, and OneDrive. */
async function synced(t: TestContext, here: Record<string, string>) {
  const d = folder(t);
  const mine = path.join(d, 'mine');
  const s = await server();
  s.fake.put('T/kite.101/agent/course/course.json', Buffer.from('{}'), 1.7e12);
  const put = (p: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(mine, p)), {recursive: true});
    fs.writeFileSync(path.join(mine, p), text);
  };
  for (const [p, text] of Object.entries(here)) put(p, text);
  const y = new Syncing({
    drive: await signedIn(s),
    live: () => ({on: false, start: () => {}, end: () => {}}),
    keep: path.join(d, 'keep'),
    setting: path.join(d, 'set.json'),
    mine,
    rules: {its: isOwn('my.pc'), weigh},
  });
  y.s = {...y.s, where: 'T'};
  t.after(async () => {
    y.stop();
    s.close();
    await y.going;
  });
  const there = () =>
    Object.fromEntries(
      [...s.fake.files('T')]
        .filter(([p]) => p.startsWith(LOGS))
        .map(([p, data]) => [p.slice(LOGS.length + 1), String(data)]),
    );
  await y.run();
  assert.equal(y.trouble, '');
  return {d, mine, s, y, put, there};
}
const MINE = `${LOGS}/my.pc/2027.01.txt`;

void test("this computer's log stays as it is here, whatever becomes of it in OneDrive, and nothing is asked", async t => {
  const {s, y, put, there, mine} = await synced(t, {[MINE]: 'a\n'});
  put(MINE, 'a\nb\n');
  await y.run();
  for (const back of [null, 'a\n']) {
    if (back === null) s.fake.del(`T/${MINE}`);
    else s.fake.put(`T/${MINE}`, Buffer.from(back), 1.8e12);
    await y.run();
    assert.deepEqual(there(), {'my.pc/2027.01.txt': 'a\nb\n'});
  }
  // another computer with the same name wrote in it too
  s.fake.put(`T/${MINE}`, Buffer.from('a\nc\n'), 1.9e12);
  put(MINE, 'a\nb\nd\n');
  await y.run();
  assert.deepEqual(there(), {'my.pc/2027.01.txt': 'a\nb\nc\nd\n'});
  assert.equal(fs.readFileSync(path.join(mine, MINE), 'utf8'), 'a\nb\nc\nd\n');
  assert.deepEqual(y.status().asks, []);
});

void test('three months of each device are kept, here and in OneDrive', async t => {
  const months = ['2026.07', '2026.08', '2026.09', '2026.10', '2026.11'];
  // the phone was off for long: its three newest stay, however old they are
  const files = [
    ...[...months, '2026.12', '2027.01'].map(m => `tablet/${m}.txt`),
    ...months.map(m => `phone/${m}.txt`),
    ...[...months, '2027.01'].map(m => `my.pc/${m}.txt`),
    'tablet/2026.07.copy.2.txt',
  ];
  const {d, mine, y, there} = await synced(
    t,
    Object.fromEntries(files.map(f => [`${LOGS}/${f}`, `${f}\n`])),
  );
  assert.equal(Object.keys(there()).length, files.length);
  const log = new DeviceLog({
    logs: path.join(mine, LOGS),
    device: 'my.pc',
    own: path.join(d, 'own'),
    version: '1',
  });
  // a clock that's months behind takes nothing away
  await log.clear(new Date(2026, 8, 2));
  assert.equal(
    fs.globSync('*/*', {cwd: path.join(mine, LOGS)}).length,
    files.length,
  );
  await log.clear(new Date(2027, 0, 2));
  const left = [
    'my.pc/2026.10.txt',
    'my.pc/2026.11.txt',
    'my.pc/2027.01.txt',
    'phone/2026.09.txt',
    'phone/2026.10.txt',
    'phone/2026.11.txt',
    'tablet/2026.07.copy.2.txt',
    'tablet/2026.11.txt',
    'tablet/2026.12.txt',
    'tablet/2027.01.txt',
  ];
  for (let n = 0; n < 2; n++) {
    await y.run();
    assert.deepEqual(Object.keys(there()).toSorted(), left);
    assert.deepEqual(
      fs
        .globSync('*/*', {cwd: path.join(mine, LOGS)})
        .map(f => f.replaceAll(path.sep, '/'))
        .toSorted(),
      left,
    );
  }
});

void test("what's yours goes up before the log, and a log that can't be read now doesn't show as waiting", async t => {
  const {y, put, there} = await synced(t, {[MINE]: 'a\n'});
  const went: string[] = [];
  const upload = y.drive.upload.bind(y.drive);
  y.drive.upload = async (...a) => {
    went.push(a[0]);
    return upload(...a);
  };
  put(MINE, 'a\nb\n');
  const yours = [...YOURS, 'zoo.101/product/z.md'];
  for (const p of yours) put(p, p);
  await y.run();
  assert.deepEqual(
    went.toSorted(),
    [...yours, MINE].map(p => `T/${p}`).toSorted(),
  );
  assert.equal(went.at(-1), `T/${MINE}`);
  const cloud = sure(y.cloud);
  const hash = cloud.hash.bind(cloud);
  cloud.hash = async (...a) => {
    if (a[0] === MINE) throw Object.assign(new Error('held'), {code: 'EBUSY'});
    return hash(...a);
  };
  put(MINE, 'a\nb\nc\n');
  await y.run();
  assert.equal(y.status().waits, 0);
  assert.equal(there()['my.pc/2027.01.txt'], 'a\nb\n');
});

// A device's log as it syncs (apps/windows/device.log.ts): this computer's goes
// up, the tablet's comes, and a sync that fails doesn't bring the next one.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {DeviceLog} from '../../../apps/windows/device.log.ts';
import {Syncing} from '../../../apps/windows/syncing/syncing.ts';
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
    rules: {its: p => p.startsWith(`${LOGS}/my.pc/`)},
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
    rules: {its: p => p.startsWith(`${LOGS}/my.pc/`) || p === YOURS[2]},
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

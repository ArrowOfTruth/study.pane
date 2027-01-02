// A device's log as it syncs (apps/windows/device.log.ts): this computer's goes
// up, the tablet's comes, and a sync that fails doesn't bring the next one.
import test from 'node:test';
import {DeviceLog} from '../../../apps/windows/device.log.ts';
import {Syncing} from '../../../apps/windows/syncing/syncing.ts';
import {Drive} from '../../../apps/windows/syncing/onedrive.ts';
import {Trouble} from '../../../apps/windows/syncing/cloud.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import {server} from './computer/server.ts';

const LOGS = 'study.pane/cloud.sync/logs';
const TABLET = `${LOGS}/sm.x910/2027.01.txt`;

void test("this computer's log goes up, the tablet's comes here, and a failed sync is a line in it, with no other sync after it", async t => {
  const d = folder(t);
  const mine = path.join(d, 'mine');
  fs.mkdirSync(mine);
  const s = await server();
  s.fake.put('T/kite.101/agent/course/course.json', Buffer.from('{}'), 1.7e12);
  s.fake.put(`T/${TABLET}`, Buffer.from('a line\n'), 1.7e12);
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
  y.start();
  await y.going;
  // it hears of what y does, and after it, since it began to listen later
  const heard = Promise.withResolvers<null>();
  const ear = fs.watch(mine, {recursive: true}, (_, name) => {
    if (name?.includes('my.pc')) heard.resolve(null);
  });
  t.after(() => {
    ear.close();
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
  await heard.promise;
  assert.equal(y.next, null, 'a line in the log brings another sync');
  assert.equal(y.changed, false, 'the log shows as something that waits');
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

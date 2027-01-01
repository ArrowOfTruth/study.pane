// The nightly backup beside the real syncing, with a OneDrive in memory: what a
// sync removes here is still in the last night, and no night is ever sent.
import crypto from 'node:crypto';
import test from 'node:test';
import type {TestContext} from 'node:test';
import {Backup} from '../../../apps/windows/backup.ts';
import {Cloud} from '../../../apps/windows/syncing/cloud.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import type {Memory} from '../../helpers/unit.kit.ts';
import {Fake} from './computer/fuzz.ts';

const T = 'T'; // the courses' folder there
const WKSHT = 'kite.101/product/wkshts/lec/ch.18/kite.101.ch.18.hale.wksht.pdf';
const DONE = 'study.pane/cloud.sync/progress/kite.101.one.json';

void test('a wksht that a sync removes is still in the last night, and no night goes to OneDrive', async t => {
  const own = folder(t);
  const home = path.join(own, 'courses');
  fs.mkdirSync(home);
  const drive: Memory = new Fake(() => 0.9);
  const all = [WKSHT, DONE, 'kite.101/agent/course/course.json'];
  for (const p of all) drive.put(`${T}/${p}`, Buffer.from(p), 1.7e12);
  const c = new Cloud({
    root: home,
    keep: path.join(own, 'keep'),
    drive,
    where: T,
  });
  c.quick = true;
  const names = () => [...drive.files(T).keys()].toSorted();
  await c.run();
  const b = new Backup({home, own});
  const {night} = await b.run();
  await c.run();
  assert.deepEqual(names(), all.toSorted());

  drive.del(`${T}/${WKSHT}`);
  await c.run();
  assert.ok(!fs.existsSync(path.join(home, WKSHT)), 'the sync removed it');
  assert.equal(fs.readFileSync(path.join(b.at, night, WKSHT), 'utf8'), WKSHT);
  assert.deepEqual(names(), all.filter(p => p !== WKSHT).toSorted());
});

/**
 * A wksht of its own. Not one letter over and over: OneDrive's check value is
 * the same for all of those.
 */
const wksht = (version: string) =>
  Buffer.concat([Buffer.from(version), crypto.randomBytes(200_000)]);
/** A round of syncing that brings 100 wkshts, and how long it took. */
async function brings(t: TestContext, beside: (home: string) => unknown) {
  const own = folder(t);
  const home = path.join(own, 'courses');
  const drive: Memory = new Fake(() => 0.9);
  const at = (n: number) => `kite.101/product/wkshts/lec/ch.18/${n}.wksht.pdf`;
  const each = Array.from({length: 100}, (_, n) => n);
  for (const n of each) {
    drive.put(`${T}/${at(n)}`, wksht('a'), 1.7e12);
  }
  const keep = path.join(own, 'keep');
  fs.mkdirSync(home);
  const c = new Cloud({root: home, keep, drive, where: T});
  c.quick = true;
  await c.run();
  for (const n of each) {
    drive.put(`${T}/${at(n)}`, wksht('b'), 1.8e12);
  }
  const going = beside(home);
  const began = performance.now();
  const r = await c.run();
  const ms = performance.now() - began;
  await going;
  for (const n of each) {
    assert.equal(fs.readFileSync(path.join(home, at(n)), 'latin1')[0], 'b');
  }
  return {ms, waits: r.waits};
}

/** Night after night, so that one is made for as long as it syncs. */
async function nights(home: string) {
  for (let day = 1; day < 3; day += 1) {
    const now = () => new Date(2027, 0, day, 3).getTime();
    await new Backup({home, own: path.dirname(home), now, pause: 1}).run();
  }
}

void test('a sync that brings 100 wkshts while each is being copied leaves none waiting, and is as quick as alone', async t => {
  // the better of two, by turns: whatever else the computer does isn't counted
  const alone: number[] = [];
  const beside: number[] = [];
  for (let n = 0; n < 2; n += 1) {
    alone.push((await brings(t, () => null)).ms);
    const {ms, waits} = await brings(t, nights);
    assert.deepEqual(waits, []);
    beside.push(ms);
  }
  const [a, b] = [Math.min(...alone), Math.min(...beside)];
  const both = `alone ${Math.round(a)} ms, beside ${Math.round(b)} ms`;
  t.diagnostic(both);
  // a copy that holds the program up 200 ms for each file takes 7 seconds more
  assert.ok(b < 2 * a + 2000, both);
});

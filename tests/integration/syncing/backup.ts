// The nightly backup beside the real syncing, with a OneDrive in memory: what a
// sync removes here is still in the last night, and no night is ever sent.
import test from 'node:test';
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

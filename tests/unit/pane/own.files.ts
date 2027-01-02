// Which files only this computer writes (apps/windows/progress.ts, isOwn): what
// Progress really writes, by the name that it gives the computer's folder.
import test from 'node:test';
import {isOwn} from '../../../apps/windows/progress.ts';
import {C, Progress, assert, folder, fs, path} from '../../helpers/unit.kit.ts';

const AT = 'study.pane/cloud.sync/progress';
const NOTE = {html: 'a', at: 1, saw: {}};

void test('each file the pane writes is its own, whatever the computer is called, and no other one is', t => {
  // Windows gives most computers a name like the first
  for (const [name, called] of Object.entries({
    'DESKTOP-4KITE7': 'desktop.4kite7',
    'My_PC (2)': 'my.pc.2',
    pc: 'pc',
  })) {
    const d = folder(t);
    const p = new Progress(path.join(d, AT), name);
    p.record(C, {id: 'a', start: '2027-02-02', seconds: 60});
    void p.kept.cards.keep(C, ['ch.18:CP-01', 3, 1.8e12]);
    void p.kept.notes.keep(C, {key: 'lec/2027-02-02', note: NOTE});
    void p.kept.colors.keep('all', {list: 'courses', is: null, at: 1});
    assert.deepEqual(p.saveNow(), []);
    const its = isOwn(name);
    const wrote = fs
      .readdirSync(d, {recursive: true, encoding: 'utf8'})
      .map(f => f.replaceAll('\\', '/'))
      .filter(f => f.endsWith('.json'));
    assert.equal(wrote.length, 4, name);
    assert.deepEqual(
      wrote.filter(f => !its(f) || !f.startsWith(`${AT}/devices/${called}/`)),
      [],
      name,
    );
    const mine = `${AT}/devices/${called}`;
    for (const other of [
      `${AT}/${C}.json`, // from before each device had its own
      `${AT}/devices/tablet/${C}.json`,
      `${AT}/devices/${called}.2/${C}.json`,
      `${mine}/${C}.copy.2.json`, // a second copy, which nobody writes again
      `${mine}/${C}.notes.copy.12.json`,
      `${mine}/deeper/${C}.json`,
      `${mine}/${C}.json.part`,
      `elsewhere/${mine}/${C}.json`,
      'study.pane/cloud.sync/tablet/snapshot.json',
      `${C}/product/wkshts/lec/ch.18/w.wksht.pdf`,
    ]) {
      assert.equal(its(other), false, `${name}: ${other}`);
    }
  }
});

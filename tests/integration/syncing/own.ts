// What only this computer writes: its own progress, answers, notes, and colors
// (apps/windows/progress.ts). Whatever becomes of those files in OneDrive, what
// was done here stays. With the real syncing and the real Progress, and a
// OneDrive in memory. computer/own.ts does it at random.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import {
  AT,
  COURSE,
  Computer,
  OneDrive,
  T,
  TWINS,
  round,
} from './computer/own.ts';

const ME = 'MY-PC';
const MINE = `${AT}/devices/my.pc/${COURSE}.json`;
const OTHER = `${AT}/devices/tablet/${COURSE}.json`;

/** A computer that did a and then b, and OneDrive, which has both. */
async function two(t: TestContext) {
  const drive = new OneDrive(() => 0.9);
  drive.put(`${T}/${OTHER}`, Buffer.from('{"items":{},"log":[]}'), 1.7e12);
  const pc = new Computer(folder(t), ME, drive);
  await pc.sync();
  await pc.does('a');
  await pc.sync();
  const before = drive.text(MINE);
  await pc.does('b');
  await pc.sync();
  assert.deepEqual(pc.did(), ['a', 'b']);
  assert.deepEqual(drive.did(MINE), ['a', 'b']);
  return {drive, pc, before, now: drive.text(MINE)};
}

void test('its own file is gone in OneDrive, alone or with its folder: it goes up again, and nothing here changes', async t => {
  for (const gone of [[MINE], [MINE, OTHER]]) {
    const {drive, pc, now} = await two(t);
    for (const p of gone) drive.del(`${T}/${p}`);
    if (gone.length > 1) drive.del(`${T}/${AT}/devices`);
    await pc.sync();
    assert.equal(drive.text(MINE), now);
    assert.equal(pc.text(MINE), now);
    assert.deepEqual(pc.did(), ['a', 'b']);
    // and then it rests
    assert.deepEqual(await pc.sync(), {came: 0, went: 0, asks: []});
    // another device's follows OneDrive, as before: that one puts it back
    const isOther = gone.includes(OTHER);
    assert.equal(fs.existsSync(pc.at(OTHER)), !isOther);
    assert.deepEqual(
      pc.cloud.copies().map(c => c.path),
      isOther ? [OTHER] : [],
    );
  }
});

void test('an older one of its own is back in OneDrive: the one here goes up over it', async t => {
  for (const more of [false, true]) {
    const {drive, pc, before} = await two(t);
    drive.put(`${T}/${MINE}`, Buffer.from(before), 1.8e12);
    if (more) await pc.does('c'); // both changed since
    const r = await pc.sync();
    assert.deepEqual(r, {came: 0, went: 1, asks: []});
    const all = more ? ['a', 'b', 'c'] : ['a', 'b'];
    assert.deepEqual(pc.did(), all);
    assert.deepEqual(drive.did(MINE), all);
    assert.deepEqual(await pc.sync(), {came: 0, went: 0, asks: []});
  }
});

void test('one that was taken away here is taken away in OneDrive too, as any other file', async t => {
  const {drive, pc, now} = await two(t);
  fs.rmSync(pc.at(MINE));
  await pc.sync();
  assert.equal(drive.look(`${T}/${MINE}`), null);
  assert.equal(String(drive.bin.at(-1)), now, "it's in OneDrive's recycle bin");
});

void test('set up again: what the computer did before comes back first, and counts from then on', async t => {
  const {drive, pc, now} = await two(t);
  pc.wipe();
  await pc.sync();
  assert.equal(pc.text(MINE), now);
  assert.equal(drive.text(MINE), now);
  await pc.does('c');
  await pc.sync();
  assert.deepEqual(drive.did(MINE), ['a', 'b', 'c']);
  drive.del(`${T}/${MINE}`);
  await pc.sync();
  assert.deepEqual(drive.did(MINE), ['a', 'b', 'c']);
});

void test('set up again over a folder with an older one of its own: the newer one comes, and a copy of the other stays', async t => {
  const {drive, pc, before, now} = await two(t);
  // stopped halfway, when OneDrive still had the one before
  pc.wipe();
  drive.put(`${T}/${MINE}`, Buffer.from(before), 1.8e12);
  await pc.sync({isFilling: true});
  assert.equal(pc.text(MINE), before);
  drive.put(`${T}/${MINE}`, Buffer.from(now), 1.8e12);
  await pc.sync({isFilling: true});
  assert.equal(pc.text(MINE), now);
  assert.equal(drive.text(MINE), now);
  assert.deepEqual(
    pc.cloud.copies().map(c => fs.readFileSync(c.file, 'utf8')),
    [before],
  );
});

void test('a new one with next to nothing in it never goes over a full one in OneDrive: both count', async t => {
  const {drive, pc} = await two(t);
  // what was known is gone, and so was the file when the pane wrote the next
  const isNew = async (id?: string) => {
    fs.rmSync(pc.at(MINE));
    fs.rmSync(path.join(pc.dir, 'keep'), {recursive: true});
    pc.starts();
    if (id) await pc.does(id);
  };
  await isNew('c');
  const only = pc.text(MINE);
  assert.deepEqual(await pc.sync(), {came: 1, went: 1, asks: []});
  assert.deepEqual(pc.did(), ['a', 'b', 'c']);
  assert.deepEqual(drive.did(MINE), ['a', 'b', 'c']);
  assert.deepEqual(
    pc.cloud.copies().map(c => fs.readFileSync(c.file, 'utf8')),
    [only],
    'a copy of what was here stays',
  );
  // and one with nothing in it at all is the full one right after
  await isNew();
  const {items: _, log: __, ...none} = readOwn<Record<string, unknown>>(only);
  fs.writeFileSync(pc.at(MINE), JSON.stringify({...none, items: {}, log: []}));
  assert.deepEqual(await pc.sync(), {came: 1, went: 0, asks: []});
  assert.deepEqual(pc.did(), ['a', 'b', 'c']);
});

void test("one in OneDrive that can't be read never takes the place of the one here, nor goes unasked", async t => {
  for (const bad of [
    '',
    '{"items":{"a',
    '{"version":99,"items":{},"log":[]}',
  ]) {
    const {drive, pc, now} = await two(t);
    drive.put(`${T}/${MINE}`, Buffer.from(bad), 1.8e12);
    for (let n = 0; n < 2; n++) {
      assert.deepEqual(await pc.sync(), {came: 0, went: 0, asks: [MINE]});
      assert.equal(pc.text(MINE), now);
      assert.equal(drive.text(MINE), bad);
    }
    const q = sure(pc.cloud.state.asks[MINE]);
    assert.ok(pc.cloud.choose(MINE, 'mine', q.here, q.there));
    await pc.sync();
    assert.equal(drive.text(MINE), now);
  }
});

/** Two computers of one name that both did something since they were the same. */
async function twins(t: TestContext) {
  const {drive, pc} = await two(t);
  const other = new Computer(folder(t), ME, drive);
  await other.sync();
  await other.does('o');
  await other.sync();
  await pc.does('p');
  return {drive, pc, other};
}
const ALL = ['a', 'b', 'o', 'p'];

void test('two computers of one name: each gets what the other did, and then they rest', async t => {
  const {drive, pc, other} = await twins(t);
  const was = drive.ups;
  for (let n = 0; n < 4; n++) {
    await pc.sync();
    await other.sync();
  }
  for (const c of [pc, other]) assert.deepEqual(c.did(), ALL);
  assert.deepEqual(drive.did(MINE), ALL);
  assert.equal(drive.ups - was, 1);
});

void test('the pane is ended at any step between fetching, putting together, and sending: nothing is lost', async t => {
  const names = ['copyFileSync', 'renameSync', 'writeFileSync'] as const;
  for (const isAfter of [false, true]) {
    for (let at = 1; ; at++) {
      const {drive, pc, other} = await twins(t);
      let n = 0;
      const step = () => {
        if (++n === at) throw new Error('ended');
      };
      for (const name of names) {
        const real = fs[name];
        t.mock.method(fs, name, (...a: unknown[]) => {
          if (!isAfter) step();
          const its: unknown = Reflect.apply(real, fs, a);
          if (isAfter) step();
          return its;
        });
      }
      // oxlint-disable-next-line typescript/require-await -- it stands for one that waits
      t.mock.method(drive, 'turn', async () => {
        step();
      });
      let isEnded = false;
      try {
        await pc.sync();
      } catch (e) {
        isEnded = String(e).includes('ended');
      }
      t.mock.restoreAll();
      pc.starts();
      // whatever it had got to, each has all of its own, and OneDrive the rest
      assert.ok(
        ['a', 'b', 'p'].every(id => pc.did().includes(id)),
        `${at}`,
      );
      assert.ok(['a', 'b', 'o'].every(id => drive.did(MINE).includes(id)));
      for (const c of [pc, other, pc, other]) await c.sync();
      for (const c of [pc, other]) assert.deepEqual(c.did(), ALL, `${at}`);
      assert.deepEqual(drive.did(MINE), ALL, `${at}`);
      if (!isEnded && n < at) {
        assert.ok(at > 8, `there were only ${n} steps`);
        break;
      }
    }
  }
});

void test('only what was compared goes over the one in OneDrive: another one that is here right after is compared first', async t => {
  const {drive, pc, before} = await two(t);
  drive.put(`${T}/${MINE}`, Buffer.from(before), 1.8e12);
  const real = sure(pc.cloud.weigh);
  let n = 0;
  const weigh: typeof real = (...a) => {
    const its = real(...a);
    if (n++ === 0) {
      assert.equal(its, 'here');
      fs.writeFileSync(pc.at(MINE), '{"cut of');
    }
    return its;
  };
  Object.assign(pc.cloud, {weigh});
  assert.deepEqual((await pc.sync()).asks, [MINE]);
  assert.equal(n, 2);
  assert.equal(drive.text(MINE), before);
});

void test('what is saved in between goes up with the rest, at any moment', async t => {
  // asked for in OneDrive, one after the other, before and after each answer
  for (let at = 1; at <= 12; at++) {
    const {drive, pc, other} = await twins(t);
    let n = 0;
    const going: Array<Promise<void>> = [];
    // oxlint-disable-next-line typescript/require-await -- it stands for one that waits
    t.mock.method(drive, 'turn', async () => {
      if (++n === at) going.push(pc.does('q'));
    });
    await pc.sync();
    if (n < at) going.push(pc.does('q'));
    await Promise.all(going);
    t.mock.restoreAll();
    for (const c of [pc, other, pc, other]) await c.sync();
    const all = [...ALL, 'q'];
    for (const c of [pc, other]) assert.deepEqual(c.did(), all, `${at}`);
    assert.deepEqual(drive.did(MINE), all, `${at}`);
  }
});

void test("the connection is cut while its own file is fetched: it's tried again, and the rest goes on", async t => {
  for (const times of [1, Infinity]) {
    const {drive, pc, before, now} = await two(t);
    drive.put(`${T}/${MINE}`, Buffer.from(before), 1.8e12);
    drive.put(`${T}/${COURSE}/new.md`, Buffer.from('new'), 1.8e12);
    fs.writeFileSync(pc.at(`${COURSE}/mine.md`), 'mine');
    const {id} = sure(drive.look(`${T}/${MINE}`));
    const real = drive.download.bind(drive);
    let n = 0;
    t.mock.method(drive, 'download', async (...a: Parameters<typeof real>) => {
      if (a[0] === id && n++ < times) throw new TypeError('terminated');
      return real(...a);
    });
    const its = pc.sync();
    await (times === 1 ? its : assert.rejects(its, /terminated/));
    assert.equal(pc.text(`${COURSE}/new.md`), 'new');
    assert.equal(drive.text(`${COURSE}/mine.md`), 'mine');
    assert.equal(pc.text(MINE), now);
    assert.equal(drive.text(MINE), times === 1 ? now : before);
  }
});

void test("a second copy by OneDrive's own program in its folder isn't its own: taken away in OneDrive, it stays away", async t => {
  const {drive, pc, now} = await two(t);
  const copy = MINE.replace('.json', `-${ME}.json`);
  fs.writeFileSync(pc.at(copy), now);
  await pc.sync();
  assert.equal(drive.text(copy), now);
  drive.del(`${T}/${copy}`);
  await pc.sync();
  assert.ok(!fs.existsSync(pc.at(copy)));
  assert.equal(drive.look(`${T}/${copy}`), null);
});

void test('at random: several computers, whose files go in OneDrive, or are older ones again, and some are set up anew', async () => {
  for (let i = 0; i < 12; i++) await round((Date.now() % 1e6) + i);
});

void test('at random: two of them have one name. They rest, and everything that either did is everywhere', async () => {
  for (let i = 0; i < 12; i++) await round((Date.now() % 1e6) + i, TWINS);
});

// What only this computer writes: its own progress, answers, notes, and colors
// (apps/windows/progress.ts). Whatever becomes of those files in OneDrive, what
// was done here stays. With the real syncing and the real Progress, and a
// OneDrive in memory. computer/own.ts does it at random.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import {AT, COURSE, Computer, OneDrive, T, round} from './computer/own.ts';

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

void test('a new one with next to nothing in it never goes over a full one in OneDrive: you are asked', async t => {
  const {drive, pc, now} = await two(t);
  // what was known is gone, and so was the file when the pane wrote the next
  fs.rmSync(pc.at(MINE));
  fs.rmSync(path.join(pc.dir, 'keep'), {recursive: true});
  pc.starts();
  await pc.does('c');
  for (let n = 0; n < 2; n++) {
    assert.deepEqual(await pc.sync(), {came: 0, went: 0, asks: [MINE]});
    assert.equal(drive.text(MINE), now);
    assert.deepEqual(pc.did(), ['c']);
  }
});

void test('at random: several computers, whose files go in OneDrive, or are older ones again, and some are set up anew', async () => {
  for (let i = 0; i < 12; i++) await round((Date.now() % 1e6) + i);
});

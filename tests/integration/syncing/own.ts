// What only this computer writes: its own progress, answers, notes, and colors
// (apps/windows/progress.ts). Whatever becomes of those files in OneDrive, what
// was done here stays. With the real syncing and the real Progress, and a
// OneDrive in memory. computer/own.ts does it at random.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {readOwn, sure, wordsOf} from '../../../apps/shared/rules/sure.ts';
import {Trouble} from '../../../apps/windows/syncing/cloud.ts';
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
    pc.cloud
      .copies()
      .filter(c => c.from === 'here')
      .map(c => fs.readFileSync(c.file, 'utf8')),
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

const NOTES = MINE.replace('.json', '.notes.json');
const line = (x: string) => `<div>${x}</div>`;
const min = (n: number) => 1.8e12 + n * 60_000;
/** Two computers of one name, or a pane that's open on each, with no note yet. */
async function pair(t: TestContext) {
  const drive = new OneDrive(() => 0.9);
  const [a, b] = [1, 2].map(() => new Computer(folder(t), ME, drive));
  const [one, other] = [sure(a), sure(b)];
  for (const c of [one, other]) await c.sync();
  return {drive, a: one, b: other};
}
const copiesOf = (c: Computer, from: 'here' | 'onedrive') =>
  c.cloud
    .copies()
    .filter(x => x.from === from && x.path === NOTES)
    .map(x => fs.readFileSync(x.file, 'utf8'));

/** Each text in the older copies of that note, and what each has now. */
const everywhere = (...all: readonly Computer[]) =>
  all
    .flatMap(c => [
      c.note()?.html ?? '',
      ...copiesOf(c, 'here'),
      ...copiesOf(c, 'onedrive'),
    ])
    .join('');

void test('two of one name typed in the same note: both come to the same, and a text that gives way is in the older copies', async t => {
  for (const saves of [1, 2, 5]) {
    const {drive, a, b} = await pair(t);
    await b.types(min(1), () => line('B'));
    await b.sync();
    const sent = drive.text(NOTES);
    for (let n = 1; n <= saves; n++) {
      await a.types(min(1 + n), html => html + line(`A${n}`));
    }
    const was = drive.ups;
    for (const c of [a, b, a, b]) await c.sync();
    assert.equal(a.note()?.html, b.note()?.html);
    assert.equal(drive.ups - was, 1);
    assert.deepEqual(copiesOf(a, 'onedrive'), [sent]);
    for (const x of ['B', `A${saves}`]) {
      assert.ok(everywhere(a).includes(line(x)), `${saves}: ${x}`);
    }
  }
});

void test('two of one name that take turns in a note: each goes on from the other, and nothing shows twice or comes back', async t => {
  const {a, b} = await pair(t);
  let want = '';
  const turns = ['1', '2', '-1', '3', '4', '-3', '-2', '-4', '5'];
  for (const [n, what] of turns.entries()) {
    const c = n % 2 ? a : b;
    const old = line(what.slice(1));
    const change = (html: string) =>
      what.startsWith('-') ? html.replace(old, '') : html + line(what);
    want = change(want);
    await c.types(min(n), change);
    for (const x of [c, n % 2 ? b : a]) await x.sync();
    for (const x of [a, b]) assert.equal(x.note()?.html, want, `turn ${n}`);
  }
});

void test('put back to an image from before: it has the newest right away, and typed in first, nothing of either is gone', async t => {
  for (const more of [0, 1, 2]) {
    const {drive, pc} = await two(t);
    await pc.types(min(1), () => line('0'));
    await pc.sync();
    const back = pc.image();
    await pc.types(min(2), html => html + line('later'));
    await pc.does('later');
    await pc.sync();
    back();
    for (let n = 1; n <= more; n++) {
      await pc.types(min(2 + n), html => html + line(`x${n}`));
    }
    assert.deepEqual((await pc.sync()).asks, []);
    await pc.sync();
    assert.ok(pc.did().includes('later'));
    assert.equal(drive.text(NOTES), pc.text(NOTES));
    const now = pc.note()?.html ?? '';
    if (more) assert.ok(now.includes(line(`x${more}`)));
    else assert.equal(now, line('0') + line('later'));
    assert.ok(everywhere(pc).includes(line('later')), `typed ${more} times`);
  }
});

void test('a note typed on that had not gone up yet goes up as it is, once, also after the pane was ended', async t => {
  const {drive, pc} = await two(t);
  await pc.types(min(1), () => line('four pha'));
  await pc.sync();
  for (const html of ['four phas', 'four phases']) {
    await pc.types(min(2), () => line(html));
    pc.starts();
  }
  assert.deepEqual(await pc.sync(), {came: 0, went: 1, asks: []});
  assert.equal(pc.note()?.html, line('four phases'));
  // it went up, and the pane was ended before it knew
  const known = fs.readFileSync(pc.cloud.at);
  await pc.types(min(3), () => line('four phases.'));
  await pc.sync();
  fs.writeFileSync(pc.cloud.at, known);
  pc.starts();
  await pc.types(min(4), () => line('four phases. Yes'));
  assert.deepEqual((await pc.sync()).asks, []);
  assert.equal(pc.note()?.html, line('four phases. Yes'));
  assert.equal(drive.text(NOTES), pc.text(NOTES));
});

void test('older ones put back from the nightly copy stay, and go up', async t => {
  const {drive, pc} = await two(t);
  await pc.types(min(1), () => line('old'));
  await pc.sync();
  const files = [MINE, NOTES].map(p => [p, pc.text(p)] as const);
  await pc.types(min(2), () => line('new'));
  await pc.does('c');
  await pc.sync();
  for (const [p, text] of files) fs.writeFileSync(pc.at(p), text);
  pc.starts();
  for (let n = 0; n < 2; n++) await pc.sync();
  for (const [p, text] of files) {
    assert.equal(pc.text(p), text);
    assert.equal(drive.text(p), text);
  }
});

void test('an older note is back in OneDrive, whatever was typed since: it does not show here, and a copy of it stays', async t => {
  for (const more of [0, 1, 2]) {
    const {drive, pc} = await two(t);
    await pc.types(min(1), () => line('gone') + line('x'));
    await pc.sync();
    const old = drive.text(NOTES);
    await pc.types(min(2), () => line('x'));
    await pc.sync();
    drive.put(`${T}/${NOTES}`, Buffer.from(old), 1.8e12);
    for (let n = 0; n < more; n++) {
      await pc.types(min(3 + n), html => html + line(`${n}`));
    }
    const want = pc.note()?.html;
    assert.deepEqual(await pc.sync(), {came: 0, went: 1, asks: []});
    assert.equal(pc.note()?.html, want);
    assert.equal(drive.text(NOTES), pc.text(NOTES));
    assert.deepEqual(copiesOf(pc, 'onedrive'), [old]);
  }
});

void test("a page that hasn't heard what was put together, and is typed on: nothing of either is gone", async t => {
  const {a, b} = await pair(t);
  await b.types(min(1), () => line('B'));
  await b.sync();
  await a.types(min(2), () => line('A'));
  const open = sure(a.note());
  for (const c of [a, b]) await c.sync();
  await a.types(min(3), () => line('A more'), open);
  for (const c of [a, b, a, b]) await c.sync();
  for (const c of [a, b]) {
    const html = c.note()?.html ?? '';
    assert.ok(html.includes(line('A more')) && html.includes(line('B')));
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

void test('what you do goes up without fetching anything, also each time you take something out', async t => {
  const {drive, pc} = await two(t);
  let n = 0;
  const real = drive.download.bind(drive);
  t.mock.method(drive, 'download', async (...a: Parameters<typeof real>) => {
    n++;
    return real(...a);
  });
  for (const [k, html] of [line('a') + line('b'), line('b'), ''].entries()) {
    await pc.types(min(k), () => html);
    await pc.does(`n${k}`);
    assert.deepEqual(await pc.sync(), {came: 0, went: 2, asks: []});
  }
  assert.equal(n, 0);
});

void test('an older one is back in OneDrive, and nothing can go up for a while: one copy of it is kept, not one for each try', async t => {
  const {drive, pc} = await two(t);
  await pc.types(min(1), () => line('old'));
  await pc.sync();
  const old = drive.text(NOTES);
  await pc.types(min(2), () => line('new'));
  await pc.sync();
  drive.put(`${T}/${NOTES}`, Buffer.from(old), 1.8e12);
  // oxlint-disable-next-line typescript/require-await -- it stands for one that waits
  const full = t.mock.method(drive, 'upload', async () => {
    throw new Trouble('Your OneDrive is full.');
  });
  const times = new Set<number>();
  for (let n = 0; n < 5; n++) {
    await assert.rejects(pc.sync(), /is full/);
    assert.deepEqual(copiesOf(pc, 'onedrive'), [old]);
    times.add(sure(pc.cloud.copies()[0]).at);
  }
  assert.equal(times.size, 5, 'its 30 days begin again');
  assert.equal(drive.text(NOTES), old);
  full.mock.restore();
  await pc.sync();
  assert.deepEqual(copiesOf(pc, 'onedrive'), [old]);
  assert.equal(drive.text(NOTES), pc.text(NOTES));
  // another one is another copy, and nothing else is left in that folder
  drive.put(`${T}/${NOTES}`, Buffer.from(`${old} `), 1.8e12);
  await pc.sync();
  assert.deepEqual(copiesOf(pc, 'onedrive').toSorted(), [old, `${old} `]);
  const top = path.join(pc.dir, 'keep/older');
  const kept = fs.readdirSync(top).filter(d => d.endsWith('.onedrive'));
  assert.equal(kept.length, 2);
});

void test("what waited on this computer is held by a program at the start, and its own file is put together with OneDrive's meanwhile: all of it is there", async t => {
  const KEPT = 'notes.json';
  const ways = [false, true].flatMap(more =>
    ['lec/2027-02-09', 'lec/2027-02-02'].map(day => ({more, day})),
  );
  for (const {more, day} of ways) {
    const drive = new OneDrive(() => 0.9);
    const [a, b] = ['a', 'b'].map(
      d => new Computer(path.join(folder(t), d), ME, drive),
    );
    assert.ok(a && b);
    await a.sync();
    await a.types(min(1), () => line('one'));
    await a.sync();
    await b.sync();
    // typed, and the pane ended before it was in the course's file
    const starts = () => {
      a.starts();
      sure(a.progress).kept.notes.keepIn(path.join(a.dir, 'here'));
      return sure(a.progress).kept.notes;
    };
    const was = sure(a.note());
    const note = {html: line('waits'), at: min(2), saw: {'my.pc': was.at}};
    await starts().keep(COURSE, {key: day, note, last: 0});
    assert.ok(fs.existsSync(path.join(a.dir, 'here', KEPT)));
    await b.does('b');
    await b.types(min(3), h => `${h}${line('by b')}`);
    await b.sync();
    const real = fs.readFileSync;
    const held = t.mock.method(fs, 'readFileSync', (...x: unknown[]) => {
      if (path.basename(String(x[0])) === KEPT) {
        throw Object.assign(new Error('EBUSY: in use'), {code: 'EBUSY'});
      }
      return Reflect.apply(real, fs, x) as unknown;
    });
    const kept = starts();
    if (more) await a.types(min(4), h => `${h}${line('on')}`);
    await a.sync();
    held.mock.restore();
    assert.deepEqual(await sure(a.progress).save(), []);
    assert.equal(kept.isDue, false, 'nothing waits anymore');
    for (let n = 0; n < 3; n++) {
      for (const c of [a, b]) await c.sync();
    }
    for (const c of [a, b]) {
      assert.deepEqual(await c.sync(), {came: 0, went: 0, asks: []});
      const all = c.text(NOTES);
      // the note before is there too, and once for each that went on from it
      for (const x of ['waits', 'by b', ...(more ? ['on'] : [])]) {
        const times = all.split(line(x)).length - 1;
        assert.equal(times, 1, `${x}, ${more}, ${day}: ${all}`);
      }
      assert.deepEqual(c.did(), ['b']);
    }
  }
});

void test("OneDrive's list is late, once or several times in a row, and still has the version before: its own file goes on syncing", async t => {
  for (const late of [1, 2, 9]) {
    for (const more of [false, true]) {
      const {drive, pc} = await two(t);
      await pc.types(min(1), () => line('1'));
      await pc.sync();
      await pc.types(min(2), () => line('1 2'));
      await pc.sync(); // it went up, and was heard of
      if (more) await pc.types(min(3), () => line('1 2 3'));
      drive.late = late;
      for (let n = 0; drive.late; n++) {
        assert.ok(n < 9, 'it reads the list again');
        try {
          assert.deepEqual((await pc.sync()).asks, []);
        } catch (e) {
          assert.match(wordsOf(e), /kept changing meanwhile/);
        }
      }
      await pc.sync();
      const want = line(more ? '1 2 3' : '1 2');
      assert.equal(pc.note()?.html, want, `${late} times`);
      assert.equal(drive.text(NOTES), pc.text(NOTES));
      assert.deepEqual(await pc.sync(), {came: 0, went: 0, asks: []});
    }
  }
});

void test('at random: several computers, whose files go in OneDrive, or are older ones again, and some are set up anew', async () => {
  for (let i = 0; i < 12; i++) await round((Date.now() % 1e6) + i);
});

void test('at random: two of them have one name. They rest, and everything that either did is everywhere', async () => {
  for (let i = 0; i < 12; i++) await round((Date.now() % 1e6) + i, TWINS);
});

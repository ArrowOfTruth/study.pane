// The courses move to another folder on the computer
// (apps/windows/syncing/syncing.ts), and what's written in the one before
// after that. All of it in folders that are thrown away, signed out, and with a
// stand-in for Windows' recycle bin.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {Progress} from '../../../apps/windows/progress.ts';
import {Syncing} from '../../../apps/windows/syncing/syncing.ts';
import type {About} from '../../../apps/windows/syncing/syncing.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  assert,
  folder,
  fs,
  path,
  put,
  standIn,
} from '../../helpers/unit.kit.ts';

const WKSHT = 'kite.101/product/wkshts/lec/ch.03/a.wksht.pdf';
const MINE = 'study.pane/cloud.sync/progress/devices/this.pc/kite.101.json';
const LIST = 'kite.101/readme.md';
const COURSE = 'kite.101/agent/course/course.json';

/** Courses in one folder, and the pane that has them. */
function ground(t: TestContext) {
  const d = folder(t);
  const from = path.join(d, 'from');
  const to = path.join(d, 'to');
  const bin = path.join(d, 'bin');
  const make = (using: string | null) => {
    const its = new Syncing({
      drive: standIn<About['drive']>({signedIn: false}),
      live: () =>
        standIn<ReturnType<About['live']>>({start: () => {}, end: () => {}}),
      keep: path.join(d, 'keep'),
      setting: path.join(d, 'courses.folder.json'),
      using,
    });
    t.after(() => {
      its.stop();
    });
    return its;
  };
  for (const p of [COURSE, WKSHT, MINE, LIST]) {
    put(path.join(from, p), 'first');
    fs.utimesSync(path.join(from, p), 1.7e9, 1.7e9);
  }
  return {
    d,
    from,
    to,
    bin,
    make,
    // oxlint-disable-next-line typescript/require-await -- it waits for it, as for the recycle bin
    trash: async (at: string) => {
      // no rename: Windows can still hold a folder that was just in use
      fs.cpSync(at, bin, {recursive: true, preserveTimestamps: true});
      fs.rmSync(at, {recursive: true, maxRetries: 10});
    },
    here: (p: string) => fs.readFileSync(path.join(to, p), 'utf8'),
    names: (p: string) => fs.readdirSync(path.dirname(path.join(to, p))),
    before: (p: string, text: string) => {
      put(path.join(from, p), text);
    },
  };
}

void test("what's written in the folder before after the move comes along, and only then that folder goes", async t => {
  const {from, to, bin, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  // The pane saves as it starts again, and another program saves a new file
  before(MINE, 'after the move');
  before('kite.101/product/notes/lec/2027.01.19/n.notes.pdf', 'new');
  await make(to).clear(trash);
  assert.equal(here(MINE), 'after the move');
  assert.equal(
    here('kite.101/product/notes/lec/2027.01.19/n.notes.pdf'),
    'new',
  );
  assert.equal(here(LIST), 'first');
  assert.deepEqual(names(WKSHT), ['a.wksht.pdf']);
  assert.ok(!fs.existsSync(from) && fs.existsSync(bin));
});

void test('moved by a version that noted nothing, only what was written after the move comes along', async t => {
  const {from, to, d, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  fs.rmSync(path.join(d, 'keep/moved.json'));
  before(MINE, 'after the move');
  fs.rmSync(path.join(to, LIST));
  put(path.join(to, WKSHT), 'newer');
  await make(to).clear(trash);
  assert.deepEqual(names(WKSHT), ['a.wksht.pdf']);
  assert.ok(!fs.existsSync(path.join(to, LIST)), 'it was taken away here');
  assert.deepEqual(names(MINE), ['kite.101.copy.2.json', 'kite.101.json']);
  assert.equal(here(WKSHT), 'newer');
});

void test("while the new folder isn't there, the one before stays", async t => {
  const {from, to, make, trash, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  before(MINE, 'after the move');
  fs.renameSync(to, `${to}.away`);
  await make(to).clear(trash);
  assert.ok(fs.existsSync(path.join(from, MINE)) && !fs.existsSync(to));
  fs.renameSync(`${to}.away`, to);
  await make(to).clear(trash);
  assert.ok(!fs.existsSync(from));
});

void test("it never goes over what's newer in the new folder: both are there", async t => {
  const {from, to, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  before(WKSHT, 'written there');
  put(path.join(to, WKSHT), 'newer');
  put(path.join(to, LIST), 'newer');
  await make(to).clear(trash);
  assert.equal(here(WKSHT), 'newer');
  assert.deepEqual(names(WKSHT), ['a.copy.2.wksht.pdf', 'a.wksht.pdf']);
  assert.equal(
    here(WKSHT.replace('a.wksht', 'a.copy.2.wksht')),
    'written there',
  );
  assert.equal(here(LIST), 'newer');
  assert.ok(!fs.existsSync(from));
});

void test('what is written in the new folder just as something is brought over stays, and both are there', async t => {
  for (const moment of ['before it is moved', 'anew', 'by a program']) {
    const {from, to, make, trash, here, names, before} = ground(t);
    assert.equal(await make(from).move(to), '');
    before(WKSHT, 'written there');
    const file = path.join(to, WKSHT);
    const open = fs.openSync(file, 'r+');
    const {renameSync} = fs;
    let isDone = false;
    const write = (now: string) => {
      if (moment === now) put(file, 'newer');
    };
    t.mock.method(fs, 'renameSync', (a: string, b: string) => {
      const isIt = !isDone && (a === file || b === file);
      isDone ||= isIt;
      if (isIt) write('before it is moved');
      renameSync(a, b);
      if (isIt && a === file) write('anew');
      if (isIt && moment === 'by a program') fs.writeSync(open, 'newer', 0);
    });
    await make(to).clear(trash);
    t.mock.restoreAll();
    fs.closeSync(open);
    await make(to).clear(trash); // the next start
    assert.ok(isDone);
    assert.deepEqual(names(WKSHT), ['a.copy.2.wksht.pdf', 'a.wksht.pdf']);
    const both = [here(WKSHT), here(WKSHT.replace('a.w', 'a.copy.2.w'))];
    assert.deepEqual(both.toSorted(), ['newer', 'written there'], moment);
    assert.ok(!fs.existsSync(from), moment);
  }
});

void test("one that's written while it's brought over is brought over whole, the next time", async t => {
  const {from, to, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  before(WKSHT, 'written there');
  const {copyFile} = fs.promises;
  let n = 0;
  t.mock.method(fs.promises, 'copyFile', async (a: string, b: string) => {
    if (a === path.join(from, WKSHT) && n++ === 0) before(WKSHT, 'and more');
    await copyFile(a, b);
  });
  await make(to).clear(trash);
  assert.ok(n > 0);
  assert.equal(here(WKSHT), 'first');
  assert.ok(fs.existsSync(path.join(from, WKSHT)));
  t.mock.restoreAll();
  await make(to).clear(trash); // the next start
  assert.equal(here(WKSHT), 'and more');
  assert.deepEqual(names(WKSHT), ['a.wksht.pdf']);
  assert.ok(!fs.existsSync(from));
});

void test("what can't be put in the new folder just now leaves the one that's there in its place", async t => {
  const {from, to, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  before(WKSHT, 'written there');
  const {renameSync} = fs;
  t.mock.method(fs, 'linkSync', () => {
    throw Object.assign(new Error('no links'), {code: 'EPERM'});
  });
  t.mock.method(fs, 'renameSync', (a: string, b: string) => {
    if (a.endsWith('.part')) throw new Error('the disk has gone');
    renameSync(a, b);
  });
  await make(to).clear(trash);
  assert.deepEqual(names(WKSHT), ['a.wksht.pdf']);
  assert.equal(here(WKSHT), 'first');
  assert.ok(fs.existsSync(path.join(from, WKSHT)));
  t.mock.restoreAll();
  await make(to).clear(trash); // the next start
  assert.equal(here(WKSHT), 'written there');
  assert.ok(!fs.existsSync(from));
});

const DEVICES = path.posix.dirname(path.posix.dirname(MINE));
const C = 'kite.101';
/** This computer's own progress, answers, notes, and colors, in one folder. */
const yours = (at: string) =>
  new Progress(path.join(at, path.posix.dirname(DEVICES)), 'this.pc');
const day = 'lec/2027-01-19';
const typed = (p: Progress, html: string, at: number, seen?: number) =>
  p.kept.notes.keep(C, {
    key: day,
    note: {html, at, saw: seen ? {'this.pc': seen} : {}},
    ...(seen !== undefined && {last: seen}),
  });

for (const noted of [true, false]) {
  void test(`what you did in both folders is joined, as from two devices${noted ? '' : ', also when the move noted nothing'}`, async t => {
    const {d, from, to, make, trash, names} = ground(t);
    fs.rmSync(path.join(from, MINE));
    const before = yours(from);
    before.change(C, 'a', {done: '2027-01-19T10:00:00.000Z'});
    before.record(C, {id: 'v', start: '1', seconds: 5});
    before.kept.cards.keep(C, ['a', 1, 1000, 2]);
    typed(before, 'the class', 1000);
    assert.deepEqual(before.save(), []);
    assert.equal(await make(from).move(to), '');
    if (!noted) fs.rmSync(path.join(d, 'keep/moved.json'));
    for (const [p, one, at] of [
      [before, 'b', 3000],
      [yours(to), 'c', 2000],
    ] as const) {
      p.change(C, one, {done: '2027-01-20T10:00:00.000Z'});
      p.record(C, {id: 'v', start: String(at), seconds: 5});
      p.kept.cards.keep(C, [one, 1, at, 2]);
      typed(p, `the class, and ${one}`, at, 1000);
      p.kept.colors.keep('all', {
        list: 'courses',
        is: {[C]: at / 1000},
        at,
      });
      assert.deepEqual(p.save(), []);
    }
    const its = make(to);
    await its.bring();
    await its.clear(trash); // it looks once more
    assert.ok(!fs.existsSync(from));
    assert.deepEqual(names(MINE).toSorted(), [
      'all.colors.json',
      'kite.101.cards.json',
      'kite.101.json',
      'kite.101.notes.json',
    ]);
    const now = yours(to);
    for (const id of ['a', 'b', 'c']) assert.ok(now.get(C).of(id).done, id);
    assert.deepEqual(
      now.kept.progress
        .own(C)
        .log.map(x => x.start)
        .toSorted(),
      ['1', '2000', '3000'],
    );
    assert.deepEqual(
      now.kept.cards
        .own(C)
        .answers.map(l => l[0])
        .toSorted(),
      ['a', 'b', 'c'],
    );
    assert.equal(
      sure(now.kept.notes.own(C).notes[day]).html,
      'the class, and b<div><br></div>the class, and c',
    );
    assert.deepEqual(now.kept.colors.own('all').courses, {
      is: {[C]: 3},
      at: 3000,
    });
  });
}

void test("progress that can't be joined stays beside it, and the pane says so", async t => {
  const {from, to, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  const newer = '{"version": 99, "items": {}, "log": []}';
  before(MINE, newer);
  put(path.join(to, MINE), '{"items": {}, "log": []}');
  await make(to).clear(trash);
  assert.deepEqual(names(MINE), ['kite.101.copy.2.json', 'kite.101.json']);
  assert.equal(here(MINE), '{"items": {}, "log": []}');
  assert.equal(here(MINE.replace('.json', '.copy.2.json')), newer);
  assert.deepEqual(yours(to).conflicts([C]), ['this.pc/kite.101.copy.2.json']);
  assert.ok(!fs.existsSync(from));
});

void test("what can't come along keeps the folder before, the pane says so, and it's tried again", async t => {
  const {from, to, make, trash, here, names, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  before(WKSHT, 'written there');
  before(LIST, 'written there too');
  fs.rmSync(path.join(to, LIST));
  put(path.join(to, LIST, 'x'), 'a folder is in the way');
  let its = make(to);
  await its.clear(trash);
  assert.ok(fs.existsSync(path.join(from, LIST)), 'nothing goes');
  assert.equal(here(WKSHT), 'written there');
  assert.match(its.status().left, /readme\.md/);
  assert.ok(its.status().left.includes(from));
  assert.equal(its.status().trouble, '', "it isn't why a sign-in failed");
  put(path.join(to, WKSHT), 'written on here');
  fs.rmSync(path.join(to, LIST), {recursive: true});
  its = make(to);
  await its.clear(trash);
  assert.equal(its.status().left, '');
  assert.equal(here(LIST), 'written there too');
  assert.equal(here(WKSHT), 'written on here');
  assert.deepEqual(names(WKSHT), ['a.wksht.pdf'], 'it came along once');
  assert.ok(!fs.existsSync(from));
});

void test("the courses stay where they are when the new folder has something in it, or no room, or doesn't get them whole, or it can't be noted", async t => {
  const {d, from, to, make, here} = ground(t);
  const its = make(from);
  put(path.join(to, 'other.txt'), 'x');
  assert.equal(await its.move(to), 'Pick an empty folder.');
  const again = () => {
    t.mock.restoreAll();
    fs.rmSync(to, {recursive: true, force: true});
  };
  again();
  t.mock.method(fs, 'statfsSync', () => ({bavail: 1, bsize: 4096}));
  assert.match(await its.move(to), /^There isn't enough free space there for /);
  again();
  const {copyFile} = fs.promises;
  t.mock.method(fs.promises, 'copyFile', async (a: string, b: string) => {
    await copyFile(a, b);
    if (a.endsWith('.pdf')) fs.appendFileSync(b, 'cut');
  });
  assert.equal(
    await its.move(to),
    `Not everything arrived the same, so the pane stays where it is: ${WKSHT}.`,
  );
  again();
  // the very last step: the note of which folder it is
  const setting = path.join(d, 'courses.folder.json');
  const {renameSync} = fs;
  t.mock.method(fs, 'renameSync', (a: string, b: string) => {
    if (b === setting) throw new Error('the disk is full');
    renameSync(a, b);
  });
  assert.equal(
    await its.move(to),
    "It couldn't be moved, so the pane stays where it is: the disk is full",
  );
  t.mock.restoreAll();
  assert.equal(its.status().mine, from);
  assert.equal(make(null).status().mine, from, 'also after a restart');
  assert.equal(fs.readFileSync(path.join(from, WKSHT), 'utf8'), 'first');
  fs.rmSync(to, {recursive: true});
  assert.equal(await its.move(to), '');
  assert.equal(here(WKSHT), 'first');
});

void test("when the folder before can't be looked through, it says so and that one stays", async t => {
  const {from, to, make, trash, before} = ground(t);
  assert.equal(await make(from).move(to), '');
  before(MINE, 'after the move');
  const {readdirSync} = fs;
  t.mock.method(fs, 'readdirSync', (at: string, o: object) => {
    if (at === from) throw new Error('the disk is gone');
    return readdirSync(at, o);
  });
  const its = make(to);
  await its.clear(trash);
  assert.match(
    its.status().left,
    /^A file couldn't be brought over from the folder your courses were in before, so that one stays: the disk is gone\./,
  );
  t.mock.restoreAll();
  assert.ok(fs.existsSync(path.join(from, MINE)));
});

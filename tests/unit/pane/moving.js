// The courses move to another folder on the computer
// (apps/windows/syncing/syncing.js), and what's written in the one before
// after that. All of it in folders that are thrown away, signed out, and with a
// stand-in for Windows' recycle bin.
import test from 'node:test';
import {Syncing} from '../../../apps/windows/syncing/syncing.js';
import {assert, folder, fs, path, put} from '../../helpers/unit.kit.js';

const WKSHT = 'kite.101/product/wkshts/lec/ch.03/a.wksht.pdf';
const MINE = 'study.pane/cloud.sync/progress/devices/this.pc/kite.101.json';
const LIST = 'kite.101/readme.md';
const COURSE = 'kite.101/agent/course/course.json';

/** Courses in one folder, and the pane that has them. */
function ground(t) {
  const d = folder(t);
  const [from, to, bin] = ['from', 'to', 'bin'].map(x => path.join(d, x));
  const make = using => {
    const its = new Syncing({
      drive: {signedIn: false},
      live: () => ({start: () => {}, end: () => {}}),
      keep: path.join(d, 'keep'),
      setting: path.join(d, 'courses.folder.json'),
      using,
    });
    t.after(() => its.stop());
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
    trash: async at => fs.renameSync(at, bin),
    here: p => fs.readFileSync(path.join(to, p), 'utf8'),
    names: p => fs.readdirSync(path.dirname(path.join(to, p))),
    before: (p, text) => put(path.join(from, p), text),
  };
}

test("what's written in the folder before after the move comes along, and only then that folder goes", async t => {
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

test('moved by a version that noted nothing, only what was written after the move comes along', async t => {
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

test("while the new folder isn't there, the one before stays", async t => {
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

test("it never goes over what's newer in the new folder: both are there", async t => {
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

test("what can't come along keeps the folder before, the pane says so, and it's tried again", async t => {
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
  assert.match(its.status().trouble, /readme\.md/);
  assert.ok(its.status().trouble.includes(from));
  put(path.join(to, WKSHT), 'written on here');
  fs.rmSync(path.join(to, LIST), {recursive: true});
  its = make(to);
  await its.clear(trash);
  assert.equal(its.status().trouble, '');
  assert.equal(here(LIST), 'written there too');
  assert.equal(here(WKSHT), 'written on here');
  assert.deepEqual(names(WKSHT), ['a.wksht.pdf'], 'it came along once');
  assert.ok(!fs.existsSync(from));
});

// A file that's empty, cut short, or full of zeros never takes the place of a
// good one, on either side, until you choose (apps/windows/syncing/cloud.ts and
// damaged.ts). With a OneDrive in memory.
import test from 'node:test';
import type {TestContext} from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {Cloud} from '../../../apps/windows/syncing/cloud.ts';
import {faultOf} from '../../../apps/windows/syncing/damaged.ts';
import type {Choice, Rules} from '../../../apps/windows/syncing/cloud.ts';
import {assert, folder, fs, path} from '../../helpers/unit.kit.ts';
import type {Memory} from '../../helpers/unit.kit.ts';
import {Fake} from './computer/fuzz.ts';

const T = 'T'; // the courses' folder there
const PDF = 'k/a.pdf';
const JSONS = 'k/a.json';
const NOTE = 'k/a.md';
const pdf = (what: string) =>
  `%PDF-1.7\n${what}\n${'x'.repeat(3000)}\nstartxref\n9\n%%EOF\n`;
const cut = pdf('cut').slice(0, 1500);
const zeros = '\0'.repeat(pdf('one').length);
const first: Record<string, string> = {
  [PDF]: pdf('one'),
  [JSONS]: '{"items": {"a": 1}}',
  [NOTE]: 'words',
};

/** Both sides with a PDF, a JSON file, and a note, synced once. */
async function same(t: TestContext, more: Partial<Rules> = {}) {
  const d = folder(t);
  const root = path.join(d, 'r');
  fs.mkdirSync(root);
  const drive: Memory = new Fake(() => 0.9);
  for (const [p, text] of Object.entries(first)) {
    drive.put(`${T}/${p}`, Buffer.from(text), 1.7e12);
  }
  let clock = Date.now();
  const c = new Cloud({
    root,
    keep: path.join(d, 'k'),
    drive,
    where: T,
    now: () => clock,
    ...more,
  });
  c.quick = true;
  await c.run();
  const at = (p: string) => path.join(root, ...p.split('/'));
  return {
    c,
    drive,
    at,
    here: (p: string) => fs.readFileSync(at(p), 'utf8'),
    there: (p: string) => String(drive.files(T).get(p)),
    /** Written here a while ago, so no program is just saving it. */
    writes: (p: string, text: string) => {
      fs.writeFileSync(at(p), text);
      clock = Date.now() + 60_000;
    },
    puts: (p: string, text: string) => {
      drive.put(`${T}/${p}`, Buffer.from(text), 1.71e12);
    },
    picks: async (p: string, pick: Choice) => {
      const q = sure(c.state.asks[p], 'the question');
      assert.ok(c.choose(p, pick, q.here, q.there));
      await c.run();
      assert.deepEqual(c.state.asks, {});
    },
  };
}

void test('what counts as damaged: nothing in it, or a PDF or JSON file that nothing can read', async t => {
  const f = path.join(folder(t), 'f');
  const of = async (p: string, text: string) => {
    fs.writeFileSync(f, text);
    return faultOf(f, p);
  };
  for (const p of [PDF, JSONS, NOTE]) {
    assert.equal(await of(p, ''), 'empty');
    assert.equal(await of(p, sure(first[p])), null);
  }
  assert.equal(await of(PDF, cut), 'unread');
  assert.equal(await of(PDF, zeros), 'unread');
  assert.equal(await of('k/A.PDF', cut), 'unread');
  assert.equal(await of(PDF, '%PDF-1.7 a small one %%EOF'), null);
  assert.equal(await of(JSONS, '{"items": {"a"'), 'unread');
  assert.equal(await of(JSONS, '\0\0\0'), 'unread');
  assert.equal(await of(JSONS, '\uFEFF{}'), null);
  // a crash can leave one of the right size, with nothing but zeros
  assert.equal(await of(NOTE, '\0\0\0'), 'unread');
  assert.equal(await of('k/a.png', '\0'.repeat(200_000)), 'unread');
  assert.equal(await of('k/a.png', `${'\0'.repeat(200_000)}a`), null);
});

for (const [name, p, text, fault] of [
  ['an empty PDF', PDF, '', 'empty'],
  ['a PDF cut short', PDF, cut, 'unread'],
  ['a PDF of zeros', PDF, zeros, 'unread'],
  ['an empty JSON file', JSONS, '', 'empty'],
  ['a JSON file cut short', JSONS, '{"items": {"a"', 'unread'],
  ['an empty note', NOTE, '', 'empty'],
  ['a note of zeros', NOTE, '\0\0\0', 'unread'],
] as const) {
  void test(`${name} here never goes up over a good one: you get that one back, or send it`, async t => {
    for (const pick of ['theirs', 'mine'] as const) {
      const x = await same(t);
      const good = sure(first[p]);
      x.writes(p, text);
      for (let n = 0; n < 2; n++) {
        const {asks} = await x.c.run();
        assert.deepEqual(asks[p]?.damaged, {side: 'here', fault});
        assert.equal(x.there(p), good);
        assert.equal(x.here(p), text);
      }
      await x.picks(p, pick);
      const all = pick === 'mine' ? text : good;
      assert.equal(x.there(p), all);
      assert.equal(x.here(p), all);
      // a wrong choice can be undone
      const kept = x.c.copies().map(k => fs.readFileSync(k.file, 'utf8'));
      assert.deepEqual(kept, [pick === 'mine' ? good : text]);
    }
  });

  void test(`${name} in OneDrive never replaces a good one here: you send that one, or take it`, async t => {
    for (const pick of ['mine', 'theirs'] as const) {
      const x = await same(t);
      const good = sure(first[p]);
      x.puts(p, text);
      for (let n = 0; n < 2; n++) {
        const {asks} = await x.c.run();
        assert.deepEqual(asks[p]?.damaged, {side: 'there', fault});
        assert.equal(x.there(p), text);
        assert.equal(x.here(p), good);
      }
      await x.picks(p, pick);
      const all = pick === 'theirs' ? text : good;
      assert.equal(x.there(p), all);
      assert.equal(x.here(p), all);
      // whichever was replaced is kept for a while
      assert.equal(x.c.copies()[0]?.path, p);
    }
  });
}

void test('a damaged one is asked for once: written whole again, it goes up by itself', async t => {
  const x = await same(t);
  x.writes(PDF, cut);
  await x.c.run();
  x.writes(PDF, pdf('two'));
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.there(PDF), pdf('two'));
  // and a good one in OneDrive comes by itself
  x.puts(PDF, cut);
  await x.c.run();
  x.puts(PDF, pdf('three'));
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.here(PDF), pdf('three'));
});

void test('one that a program is just saving waits, and nothing is asked', async t => {
  const x = await same(t);
  fs.writeFileSync(x.at(PDF), cut);
  const r = await x.c.run();
  assert.deepEqual([r.asks, r.waits], [{}, [PDF]]);
  assert.equal(x.there(PDF), first[PDF]);
  x.writes(PDF, pdf('two'));
  await x.c.run();
  assert.equal(x.there(PDF), pdf('two'));
});

void test('a .pdf that never was one is asked for once, and goes up from then on', async t => {
  const x = await same(t);
  x.writes('k/new.pdf', 'no pdf');
  const {asks} = await x.c.run();
  const q = sure(asks['k/new.pdf']);
  assert.deepEqual([q.there, q.damaged?.side], ['', 'here']);
  // there's none to get back
  assert.ok(!x.c.choose('k/new.pdf', 'theirs', q.here, q.there));
  assert.ok(!x.c.choose('k/new.pdf', 'both', q.here, q.there));
  await x.picks('k/new.pdf', 'mine');
  x.writes('k/new.pdf', 'other words');
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.there('k/new.pdf'), 'other words');
  // moved, it's still the one OneDrive has
  fs.renameSync(x.at('k/new.pdf'), x.at('k/moved.pdf'));
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.there('k/moved.pdf'), 'other words');
  // empty, it's asked for all the same
  x.writes('k/moved.pdf', '');
  assert.ok((await x.c.run()).asks['k/moved.pdf']);
});

void test('nothing good to lose: an empty new file goes up, a damaged one comes to where there is none, and a good one replaces it', async t => {
  const x = await same(t);
  x.writes('k/new.md', '');
  x.puts('k/there.pdf', cut);
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.there('k/new.md'), '');
  assert.equal(x.here('k/there.pdf'), cut);
  x.puts('k/there.pdf', pdf('whole'));
  assert.deepEqual((await x.c.run()).asks, {});
  assert.equal(x.here('k/there.pdf'), pdf('whole'));
  // gone there, a damaged one goes here too
  x.puts('k/gone.pdf', cut);
  await x.c.run();
  x.drive.del(`${T}/k/gone.pdf`);
  assert.deepEqual((await x.c.run()).asks, {});
  assert.ok(!fs.existsSync(x.at('k/gone.pdf')));
});

void test('changed on both sides, and one of them damaged: it says which, whoever wrote it', async t => {
  for (const more of [{}, {its: () => true}, {made: () => true}]) {
    const x = await same(t, more);
    x.writes(PDF, cut);
    x.puts(PDF, pdf('there'));
    const {asks} = await x.c.run();
    assert.equal(asks[PDF]?.damaged?.side, 'here');
    await x.picks(PDF, 'theirs');
    assert.equal(x.here(PDF), pdf('there'));
  }
  const x = await same(t);
  x.puts(PDF, cut);
  await x.c.run();
  x.writes(PDF, pdf('here')); // you go on writing meanwhile
  const {asks} = await x.c.run();
  assert.equal(asks[PDF]?.damaged?.side, 'there');
  await x.picks(PDF, 'mine');
  assert.equal(x.there(PDF), pdf('here'));
});

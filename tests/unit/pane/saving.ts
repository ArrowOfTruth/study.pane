// What's yours (apps/shared/rules/yours.ts, progress.ts): kept at once, saved
// to this device's own files, put together from every device, and never written
// over.
import test from 'node:test';
import type {ProgressFile} from '../../../apps/shared/rules/rules.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  C,
  Progress,
  R,
  V,
  WAS,
  YOURS,
  assert,
  cards,
  done,
  folder,
  fs,
  key,
  mark,
  notes,
  os,
  path,
  put,
  rules,
} from '../../helpers/unit.kit.ts';

void test('two computers and a tablet: everything done counts, the newest wins, and no file is written by two devices', t => {
  const d = folder(t);
  const pc = new Progress(d, 'THIS-PC');
  const laptop = new Progress(d, 'OTHER-PC');
  mark(pc, 'a', true);
  mark(laptop, 'b', true);
  assert.ok(done(pc, 'a') && done(pc, 'b') && done(laptop, 'a'));
  mark(laptop, 'a', false);
  assert.ok(!done(pc, 'a'), 'undone on the laptop');
  mark(pc, 'a', true);
  assert.ok(done(laptop, 'a'), 'done again on the PC');
  put(path.join(d, 'devices/sm.x910', `${C}.json`), {
    version: 2,
    course: C,
    log: [],
    items: {a: {done: null, set: {done: Date.now() + 3_600_000}}},
  });
  assert.ok(
    !done(pc, 'a'),
    'undone on the tablet, whose clock is an hour ahead',
  );
  mark(pc, 'a', true);
  assert.ok(
    done(pc, 'a') && done(laptop, 'a'),
    'marking it done after seeing that still wins',
  );
  assert.deepEqual(fs.readdirSync(path.join(d, 'devices')).toSorted(), [
    'other.pc',
    'sm.x910',
    'this.pc',
  ]);
  assert.deepEqual(
    Object.keys(
      readOwn<ProgressFile>(fs.readFileSync(pc.file(C), 'utf8')).items,
    ),
    ['a'],
  );
});

void test('a vid watched in two places adds up, and picks up where it was last', async t => {
  const d = folder(t);
  const pc = new Progress(d, 'pc');
  const lp = new Progress(d, 'lp');
  pc.change(C, V, {at: 60, length: 200, watched: [[0, 60]]});
  pc.save();
  await new Promise(resolve => {
    setTimeout(resolve, 5);
  });
  lp.change(C, V, {at: 100, length: 200, watched: [[50, 100]]});
  lp.save();
  const s = pc.get(C).of(V);
  assert.equal(s.at, 100);
  assert.equal(rules.share(s), 0.5);
});

void test('progress from before device files still counts, and that file never changes', t => {
  const d = folder(t);
  const f = path.join(d, `${C}.json`);
  const old = JSON.stringify({
    version: 1,
    course: C,
    log: [],
    items: {
      [WAS]: {done: '2026-12-01T00:00:00.000Z', due: null, planned: null},
      [V]: {done: null, at: 154, length: 4289, watched: [[0, 100]]},
    },
  });
  put(f, old);
  const p = new Progress(d, 'pc');
  assert.ok(done(p, R, WAS), 'under the id it had before');
  assert.equal(p.get(C).of(V).at, 154);
  mark(p, R, false, WAS);
  assert.ok(!done(p, R, WAS), 'undoing it wins over the old file');
  mark(p, R, true, WAS);
  assert.ok(done(p, R, WAS));
  p.change(C, V, {at: 200, length: 4289, watched: [[100, 200]]});
  p.save();
  assert.deepEqual(p.get(C).of(V).watched, [[0, 200]]);
  assert.equal(fs.readFileSync(f, 'utf8'), old);
});

void test('a damaged or newer file is reported, never written over, and hides only itself', t => {
  const d = folder(t);
  const pc = new Progress(d, 'pc');
  const other = path.join(d, 'devices/tab', `${C}.json`);
  mark(pc, 'a', true);
  for (const bad of [
    '{"items": {"x',
    '{"version":99,"items":{},"log":[]}',
    '[]',
  ]) {
    put(other, bad);
    const got = pc.get(C);
    assert.equal(got.problems.length, 1);
    assert.ok(got.of('a').done);
  }
  put(pc.file(C), '{"items": {"x');
  pc.change(C, 'b', {done: new Date().toISOString()});
  assert.equal(pc.save().length, 1);
  assert.equal(fs.readFileSync(pc.file(C), 'utf8'), '{"items": {"x');
  assert.ok(done(pc, 'b'), 'the change is kept for the next try');
  fs.rmSync(pc.file(C));
  assert.deepEqual(pc.save(), []);
  assert.ok(done(pc, 'b'));
});

void test("values that make no sense in another device's file are left out", () => {
  const d = rules.parse(
    '{"items":{"a":{"done":"soon","at":-5,"watched":[[1,"x"],[0,5]],"set":{"done":"x","at":3}},"b":7},"log":[]}',
  );
  assert.deepEqual(d.items, {a: {watched: [[0, 5]], set: {at: 3}}});
});

void test("OneDrive's second copies are named, in every folder", t => {
  const d = folder(t);
  const p = new Progress(d, 'pc');
  put(path.join(d, `${C}-OTHER-PC.json`), '{}');
  put(path.join(d, 'devices/tab', `${C}-OTHER-PC.json`), '{}');
  assert.deepEqual(p.conflicts([C]).toSorted(), [
    `${C}-OTHER-PC.json`,
    `tab/${C}-OTHER-PC.json`,
  ]);
});

void test('an old progress folder that comes back is read, and never written', t => {
  const d = folder(t);
  const now = path.join(d, 'cloud.sync/progress');
  const old = path.join(d, 'progress');
  const p = new Progress(now, 'pc', old);
  mark(p, 'a', true);
  assert.ok(!fs.existsSync(old), 'not made when it is not there');
  const base = JSON.stringify({
    version: 1,
    course: C,
    log: [],
    items: {
      b: {done: '2026-12-22T00:00:00.000Z'},
      [V]: {done: null, at: 154, length: 200, watched: [[0, 50]]},
    },
  });
  put(path.join(now, `${C}.json`), base);
  put(path.join(old, `${C}.json`), base);
  assert.equal(
    rules.share(p.get(C).of(V)),
    0.25,
    'the same thing in both counts once',
  );
  const newer = base.replace('154', '300');
  put(path.join(old, `${C}.json`), newer);
  fs.utimesSync(
    path.join(old, `${C}.json`),
    new Date(),
    new Date(Date.now() + 5000),
  );
  assert.equal(p.get(C).of(V).at, 300, 'the newer file has the place');
  const lap = JSON.stringify({
    version: 2,
    course: C,
    log: [],
    items: {a: {done: null, set: {done: Date.now() + 1000}}},
  });
  put(path.join(old, 'devices/lp', `${C}.json`), lap);
  assert.ok(!done(p, 'a'), 'a later change there wins');
  mark(p, 'a', true);
  mark(p, 'b', false);
  assert.ok(done(p, 'a') && !done(p, 'b'));
  assert.equal(fs.readFileSync(path.join(old, `${C}.json`), 'utf8'), newer);
  assert.equal(
    fs.readFileSync(path.join(old, 'devices/lp', `${C}.json`), 'utf8'),
    lap,
  );
  put(path.join(old, `${C}-OTHER-PC.json`), '{}');
  put(path.join(old, 'devices/lp/tide.102.json'), '{"x');
  assert.deepEqual(p.conflicts([C]), [
    `old progress folder: ${C}-OTHER-PC.json`,
  ]);
  assert.match(
    sure(p.get('tide.102').problems[0]),
    /^old progress folder: lp\/tide\.102\.json/,
  );
});

void test('the day you put something on: the newest change on any device wins, and one that makes no sense is left out', t => {
  const d = folder(t);
  const a = new Progress(d, 'pc');
  const b = new Progress(d, 'laptop');
  a.change(C, R, {planned: '2027-02-04'});
  a.save();
  b.change(C, R, {planned: '2027-02-05'});
  b.save();
  assert.equal(a.get(C).of(R).planned, '2027-02-05');
  a.change(C, R, {planned: null});
  a.save();
  assert.equal(b.get(C).of(R).planned, null, 'taken off');
  assert.equal(a.get(C).of(R).done, undefined, 'and nothing else changed');
  assert.equal(
    sure(
      rules.parse(JSON.stringify({items: {x: {planned: 'soon'}}, log: []}))
        .items['x'],
    ).planned,
    undefined,
  );
});

void test("answers are kept on this computer at once, saved to this device's own file, and put together with the others'", t => {
  const d = folder(t);
  const a = new Progress(d, 'pc');
  const b = new Progress(d, 'laptop');
  const journal = path.join(d, 'answers.jsonl');
  const lines = (p: Progress) => cards.gather(p.kept.cards.all(C).files).lines;
  const file = path.join(d, 'devices/pc', `${C}.cards.json`);
  a.kept.cards.keepIn(d);
  a.kept.cards.keep(C, [key(1), 3, 1000, 5]);
  a.kept.cards.keep(C, [key(1), 7, 1000, 5]);
  assert.ok(!fs.existsSync(file), 'not in OneDrive yet');
  // it stopped before saving
  const again = new Progress(d, 'pc');
  again.kept.cards.keepIn(d);
  assert.deepEqual(lines(again), [[key(1), 3, 1000, 5]]);
  assert.deepEqual(again.kept.cards.save(), []);
  assert.deepEqual(a.kept.cards.save(), []);
  b.kept.cards.keep(C, [key(2), 1, 2000, 5]);
  b.kept.cards.save();
  assert.deepEqual(
    lines(a)
      .map(l => l[0])
      .toSorted(),
    [key(1), key(2)],
    'once each',
  );
  assert.ok(!fs.existsSync(journal));
  assert.deepEqual(a.conflicts([C]), []);
  put(path.join(d, 'devices/pc', `${C}.cards-LAPTOP.json`), '{}');
  assert.equal(a.conflicts([C]).length, 1);
  put(file, '{"answers": [');
  a.kept.cards.keep(C, [key(3), 3, 3000, 5]);
  assert.equal(
    a.kept.cards.save().length,
    1,
    "it can't be read, so it isn't written over",
  );
  assert.equal(fs.readFileSync(file, 'utf8'), '{"answers": [');
  assert.equal(cards.gather(a.kept.cards.all(C).files).problems.length, 1);
  assert.deepEqual(a.get(C).problems, [], 'and progress is a file of its own');
  fs.rmSync(file);
  assert.deepEqual(a.kept.cards.save(), []);
  assert.equal(lines(a).length, 2);
});

void test('notes are kept on this computer as you type, then in its own file, and a file that cannot be read is never written over', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.'));
  t.after(() => fs.rmSync(dir, {recursive: true}));
  const K = 'lec/2027-01-19';
  const make = () => {
    const p = new Progress(dir, 'PC');
    p.kept.notes.keepIn(dir);
    return p;
  };
  const mine = path.join(dir, 'devices/pc', `${C}.notes.json`);
  const text = (p: Progress) =>
    notes.gather(p.kept.notes.all(C).files).notes[K]?.html;
  let p = make();
  assert.equal(
    p.kept.notes.keep(C, {key: K, note: {html: 'a', at: 5, saw: {}}, last: 0}),
    '',
  );
  assert.equal(
    p.kept.notes.keep(C, {key: K, note: {html: 'ab', at: 6, saw: {}}, last: 5}),
    '',
  );
  assert.ok(!fs.existsSync(mine));
  p = make();
  assert.equal(text(p), 'ab', 'the pane stopped before it was saved');
  assert.deepEqual(p.kept.notes.save(), []);
  assert.equal(text(make()), 'ab');
  assert.ok(!fs.existsSync(path.join(dir, 'notes.json')));
  p.kept.notes.keep(C, {key: K, note: {html: 'abc', at: 7, saw: {}}, last: 6});
  p.kept.notes.save();
  assert.equal(text(p), 'abc', 'the version before gives way');
  p.kept.notes.keep(C, {
    key: K,
    note: {html: 'other', at: 9, saw: {}},
    last: 6,
  });
  p.kept.notes.save();
  assert.match(sure(text(p)), /other.*abc/, 'one it had not seen stays');
  assert.notEqual(
    p.kept.notes.keep(C, {
      key: '../../x',
      note: {html: '', at: 1, saw: {}},
      last: 0,
    }),
    '',
  );
  fs.writeFileSync(mine, '{half');
  p.kept.notes.keep(C, {key: K, note: {html: 'new', at: 12, saw: {}}, last: 9});
  assert.equal(p.kept.notes.save().length, 1);
  assert.equal(fs.readFileSync(mine, 'utf8'), '{half');
  assert.deepEqual(new Progress(dir, 'PC').conflicts([C]), []);
});

void test('every kind of what is yours is kept at once, saved in a file of its own, read back the same, and never written over', t => {
  const change: Record<string, unknown> = {
    progress: {id: V, patch: {at: 9}, now: 5},
    cards: [key(1), 3, 1000, 5],
    notes: {key: 'lec/2027-01-19', note: {html: 'a', at: 5, saw: {}}, last: 0},
    colors: {list: 'items', is: [2, 1, 3, 4, 5, 6], at: 5},
  };
  assert.deepEqual(
    Object.keys(change).toSorted(),
    Object.keys(YOURS).toSorted(),
    'a new kind needs a change here',
  );
  assert.equal(
    new Set(Object.values(YOURS).map(k => k.ext)).size,
    Object.keys(YOURS).length,
    'each has its own file',
  );
  for (const [name, kind] of Object.entries(YOURS)) {
    for (const f of [
      'blank',
      'parse',
      'fits',
      'add',
      'join',
      'mark',
    ] satisfies Array<keyof typeof kind>) {
      assert.equal(typeof kind[f], 'function', `${name}: ${f}`);
    }
    const d = folder(t);
    const p = new Progress(d, 'pc');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the two lists have the same names: it's checked above
    const yours = name as keyof typeof p.kept;
    const its = p.kept[yours];
    const file = path.join(d, 'devices/pc', `${C}${kind.ext}.json`);
    const waits = kind.safe && path.join(d, kind.safe);
    const has = (x: unknown) => JSON.stringify(kind.mark(x));
    its.keepIn(d);
    for (const x of [null, {}, [], 'x']) {
      assert.notEqual(its.keep(C, x), '', `${name}: not a change`);
    }
    assert.ok(!its.busy);
    assert.equal(its.keep(C, change[name]), '');
    assert.ok(
      its.busy && !fs.existsSync(file) && (!waits || fs.existsSync(waits)),
    );
    if (waits) {
      const again = new Progress(d, 'pc').kept[yours];
      again.keepIn(d);
      assert.deepEqual(
        again.waits,
        its.waits,
        `${name}: it stopped before saving`,
      );
    }
    const now = has(its.own(C));
    assert.notEqual(now, has(kind.blank(C)));
    assert.deepEqual(its.save(), []);
    assert.ok(!its.busy && (!waits || !fs.existsSync(waits)));
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(
      has(kind.parse(text)),
      now,
      `${name}: the same when it's read back`,
    );
    its.keep(C, change[name]);
    its.save();
    assert.equal(has(its.own(C)), now, `${name}: twice is the same as once`);
    for (const broken of [
      '{half',
      '{}',
      JSON.stringify({...readOwn<object>(text), version: 99}),
    ]) {
      fs.writeFileSync(file, broken);
      its.keep(C, change[name]);
      assert.equal(its.save().length, 1, `${name}: ${broken.slice(0, 20)}`);
      assert.equal(fs.readFileSync(file, 'utf8'), broken);
      const got = its.all(C).files.map(f => f.text);
      assert.ok(
        got.includes('') && got.some(x => x && has(kind.parse(x)) === now),
        `${name}: what waits still counts, and the broken one is told`,
      );
    }
    fs.rmSync(file);
    assert.deepEqual(its.save(), []);
    assert.equal(has(its.own(C)), now);
  }
});

void test('answers that waited in the older way are taken up, also when the last line was cut off', t => {
  for (const [text, n] of [
    [`${JSON.stringify({course: C, line: [key(1), 3, 1000, 5]})}\n`, 1],
    [
      `${[1, 2].map(k => JSON.stringify({course: C, line: [key(k), 3, 1000, 5]})).join('\n')}\n{"cour`,
      2,
    ],
  ]) {
    const d = folder(t);
    const its = new Progress(d, 'pc').kept.cards;
    put(path.join(d, 'answers.jsonl'), text);
    its.keepIn(d);
    assert.equal(sure(its.waits[C]).length, n);
  }
});

void test('a save gets through also while something holds the file, and leaves nothing half made', t => {
  const d = folder(t);
  const pc = new Progress(d, 'pc');
  mark(pc, 'a', true);
  t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('held'), {code: 'EPERM'});
  });
  mark(pc, 'b', true);
  t.mock.restoreAll();
  const later = new Progress(d, 'pc');
  assert.ok(done(later, 'a') && done(later, 'b'));
  assert.deepEqual(fs.readdirSync(path.dirname(pc.file(C))), [`${C}.json`]);
});

void test("progress that can't be read just now is never taken for none: it's said, and nothing is written over it", t => {
  const d = folder(t);
  const pc = new Progress(d, 'pc');
  mark(pc, 'a', true);
  const was = fs.readFileSync(pc.file(C), 'utf8');
  const busy = () => {
    throw Object.assign(new Error('busy'), {code: 'EBUSY'});
  };
  const {readFileSync, readdirSync} = fs;
  t.mock.method(fs, 'readFileSync', (f: string, o: 'utf8') =>
    f === pc.file(C) ? busy() : readFileSync(f, o),
  );
  assert.equal(pc.get(C).problems.length, 1);
  pc.change(C, 'b', {done: new Date().toISOString()});
  assert.equal(pc.save().length, 1);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(pc.file(C), 'utf8'), was);
  // nor is a folder of devices that can't be looked through taken for an empty one
  t.mock.method(fs, 'readdirSync', (f: string, o: {withFileTypes: true}) =>
    f === path.join(d, 'devices') ? busy() : readdirSync(f, o),
  );
  assert.throws(() => pc.get(C), /busy/);
});

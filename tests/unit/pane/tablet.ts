// The Android app's side of the main screen (apps/android/page/).
import test from 'node:test';
import type {AppItem, TabletDevice} from '../../../apps/android/page/device.ts';
import type {Piece} from '../../../apps/shared/rules/list.ts';
import type {ProgressFile} from '../../../apps/shared/rules/rules.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {
  C,
  Progress,
  R,
  V,
  YOURS,
  assert,
  cards,
  deck,
  folder,
  fs,
  key,
  mark,
  notes,
  path,
  put,
  rules,
  snapshot,
  standIn,
  tablet,
} from '../../helpers/unit.kit.ts';
import type {Part, Tab} from '../../helpers/unit.kit.ts';

void test('something done on the tablet shows there at once, and reaches the computer', async t => {
  const tab = tablet(snapshot({}));
  const d = folder(t);
  const pc = new Progress(d, 'pc');
  await tab.item();
  tab.pane.mark(`${C}|${R}`, true);
  assert.ok((await tab.item()).done);
  assert.match(
    tab.pane.status().more,
    /Progress on 1 item here isn't in the computer's list yet/,
  );
  put(path.join(d, 'devices/tab', `${C}.json`), tab.files[C]); // the sync
  const s = pc.get(C).of(R);
  assert.ok(s.done);
  tab.snap = snapshot({done: s.done, set: s.set.done}); // and back
  assert.ok((await tab.item()).done);
  assert.doesNotMatch(tab.pane.status().more, /isn't in/);
  assert.equal(tab.pane.status().asOf, tab.snap.saved);
  mark(pc, R, false);
  const u = pc.get(C).of(R);
  tab.snap = snapshot({done: u.done, set: u.set.done});
  assert.equal(
    (await tab.item()).done,
    null,
    "the computer's later change wins",
  );
  tab.pane.mark(`${C}|${R}`, true);
  assert.ok(
    (await tab.item()).done,
    'and a later one on the tablet wins again',
  );
});

void test('a wksht marked done on its own screen is written down once, at the time it was marked, and only when it can be', async () => {
  const tab = tablet(snapshot({}));
  const item = `${C}|${R}`;
  tab.full = true;
  tab.marked[item] = `1 ${Date.now() - 5000}`;
  await tab.item();
  assert.ok(tab.marked[item], 'it waits');
  tab.full = false;
  await tab.item();
  const e = sure(readOwn<ProgressFile>(sure(tab.files[C])).items[R]);
  assert.ok(
    e.done &&
      Date.now() - sure(e.set?.done) >= 5000 &&
      Date.now() - Date.parse(e.done) >= 5000,
  );
  assert.deepEqual(tab.marked, {});
  tab.marked['kite.101|gone'] = '1 5';
  await tab.item();
  assert.deepEqual(
    tab.marked,
    {},
    "one whose item isn't there anymore doesn't stay forever",
  );
});

void test("the tablet never writes over a file it can't read, and says so when it can't save", async () => {
  const tab = tablet(snapshot({}));
  tab.files[C] = '{"items": {"x';
  await tab.item();
  tab.pane.mark(`${C}|${R}`, true);
  assert.equal(tab.files[C], '{"items": {"x');
  assert.equal(tab.said.length, 1);
  delete tab.files[C];
  tab.full = true;
  tab.pane.mark(`${C}|${R}`, true);
  assert.equal(tab.said.length, 2);
  assert.ok((await tab.item()).done, 'it waits, and shows (unsaved.ts)');
  assert.equal(tab.files[C], undefined);
});

void test('the tablet offers an update, and asks for one when the list is too new for it', async () => {
  const tab = tablet(snapshot({}));
  await tab.item();
  assert.equal(tab.offered, 0);
  tab.newer = '2026.12.23 10:00';
  tab.snap = snapshot({done: 'x'}, {format: rules.SNAPSHOT + 1});
  assert.equal(
    (await tab.item()).done,
    null,
    'the last list it could read stays',
  );
  assert.equal(tab.offered, 1);
  assert.match(tab.bar.lines.join(','), /too old.*Update it/);
});

void test('how far you got in a vid on the tablet is written down once, adds to what is there, and the wksht screen is told', async () => {
  const tab = tablet(snapshot({id: V, type: 'vid', title: 'A', share: 0}));
  const item = `${C}|${V}`;
  const spot = (at: number, pieces: Piece[], when: number) =>
    JSON.stringify({at, length: 100, pieces, when});
  await tab.item();
  const now = Date.now();
  tab.spots[item] = spot(30, [[0, 30]], now - 2000);
  const i = await tab.item();
  assert.deepEqual(
    [
      i.at,
      i.share,
      tab.spots,
      sure(tab.vids?.[item]).at,
      sure(tab.vids?.[item]).done,
    ],
    [30, 0.3, {}, 30, false],
  );
  tab.spots[item] = spot(60, [[50, 60]], now - 1000);
  await tab.item();
  const e = sure(readOwn<ProgressFile>(sure(tab.files[C])).items[V]);
  assert.deepEqual(
    [e.at, e.watched],
    [
      60,
      [
        [0, 30],
        [50, 60],
      ],
    ],
  );
  tab.full = true;
  tab.spots[item] = spot(70, [[60, 70]], now);
  await tab.item();
  assert.ok(tab.spots[item], 'it waits when it cannot be written');
});

void test('what the tablet says about syncing', async () => {
  const tab = tablet(snapshot({}));
  const says = async (s: Partial<Tab['sync']>) => {
    Object.assign(tab.sync, s);
    await tab.pane.view();
    return [...tab.bar.lines, tab.pane.status().more].join('\n');
  };
  assert.match(await says({waiting: 1}), /1 file waits to go to OneDrive/);
  assert.match(await says({trouble: 'No Wi-Fi.'}), /Not synced: No Wi-Fi/);
  assert.match(
    await says({trouble: '', waiting: 0, last: Date.now()}),
    /Synced \d+:\d\d [AP]M today\./,
  );
  assert.match(
    await says({trouble: '', waiting: 0, asks: 2}),
    /2 wkshts changed both here and in OneDrive.*until you choose/,
  );
  assert.match(
    await says({on: false, asks: 0}),
    /signed out.*stays here until you sign in again/,
  );
});

void test('a file that changed in two places waits for your choice, and not to go to OneDrive', async () => {
  const tab = tablet(snapshot({}));
  await tab.pane.view();
  const says = (s: Partial<Tab['sync']>) => {
    Object.assign(tab.sync, s);
    const {state, how, more, asks, n} = tab.pane.status();
    return {state, how, more, asks, n};
  };
  const one = '1 file waits for your choice.';
  const its = says({waiting: 0, asks: 1, last: Date.now()});
  assert.deepEqual(its, {state: 'asks', how: one, more: one, asks: 1, n: 0});
  const two = says({asks: 2});
  assert.equal(two.more, '2 files wait for your choice.');
  // each on a line of its own, and what went wrong comes first
  const all = says({asks: 1, waiting: 2, trouble: 'No Wi-Fi.'});
  assert.deepEqual(
    [all.state, all.more],
    [
      'trouble',
      `Not synced: No Wi-Fi.\n${one}\n2 files wait to go to OneDrive.`,
    ],
  );
  const goes = says({doing: 'Uploading: 1 of 2.', trouble: ''});
  assert.deepEqual(
    [goes.state, goes.more],
    ['busy', `Uploading: 1 of 2.\n${one}`],
  );
  const out = says({on: false, doing: ''});
  assert.deepEqual([out.state, out.more.includes(one)], ['off', false]);
  tab.pane.choose();
  assert.equal(tab.asked, true, 'and it asks when you press Choose');
});

void test("a section's Wksht and Answers on the tablet open its book's wksht there, and your place in a book is written down once", async () => {
  const section: Part<AppItem> = {
    type: 'reading',
    book: 'hale',
    section: '18-1',
    title: 'One',
    first: 3,
    last: 8,
    printed: '3-8',
    part: 4,
  };
  const snap = snapshot(section);
  const item = `${C}|${R}`;
  sure(snap.courses[0]?.groups[0]?.units[0]).items.push(
    standIn<AppItem>({
      id: 'wksht:ch.18:hale',
      type: 'wksht',
      book: 'hale',
      title: 'Wksht',
      file: 'w.pdf',
      done: null,
      set: 0,
    }),
  );
  const tab = tablet(snap);
  const asked: unknown[] = [];
  Object.assign(tab.device, {
    read: (...a) => {
      asked.push(['read', ...a.slice(0, 2)]);
    },
    answers: f => f.replace('.pdf', '.answers.pdf'),
  } satisfies Partial<TabletDevice>);
  await tab.item();
  tab.pane.open(item, {part: 'wksht'});
  assert.deepEqual(tab.said, [`w.pdf ${C}|wksht:ch.18:hale false false 4`]);
  tab.pane.open(item, {part: 'answers'});
  tab.pane.open(item);
  tab.spots[item] = JSON.stringify({at: 5, when: Date.now() - 1000});
  assert.equal((await tab.item()).at, 5);
  assert.deepEqual(
    [sure(readOwn<ProgressFile>(sure(tab.files[C])).items[R]).at, tab.spots],
    [5, {}],
  );
  tab.pane.open(item);
  assert.deepEqual(asked, [
    ['read', 'w.answers.pdf', 4],
    ['read', 'x.pdf', 3],
    ['read', 'x.pdf', 5],
  ]);
});

void test('a day picked on the tablet shows there at once, reaches the computer, and gives way to a later one from there', async t => {
  const tab = tablet(snapshot({}));
  const d = folder(t);
  const pc = new Progress(d, 'pc');
  const item = `${C}|${R}`;
  await tab.item();
  await tab.pane.plan(item, '2027-02-04');
  assert.equal((await tab.item()).planned, '2027-02-04');
  put(path.join(d, 'devices/tab', `${C}.json`), tab.files[C]);
  assert.equal(pc.get(C).of(R).planned, '2027-02-04');
  pc.change(C, R, {planned: '2027-02-06'});
  await pc.save();
  const s = pc.get(C).of(R);
  tab.snap = snapshot({planned: s.planned, plannedSet: s.set.planned});
  assert.equal((await tab.item()).planned, '2027-02-06');
  await tab.pane.plan(item, null);
  assert.equal((await tab.item()).planned, null, 'and off again');
});

void test('what is typed on the tablet is kept at once in its own file, goes up when you pause, and never over a file that cannot be read', async () => {
  const tab = tablet(snapshot({}));
  const {sent} = tab;
  const K = 'lec/2027-01-19';
  const name = `${C}.notes`;
  const note = async (
    html: string,
    at: number,
    saw: Record<string, number>,
    last: number,
  ) => tab.pane.keep('notes', C, {key: K, note: {html, at, saw}, last});
  tab.others = [
    {
      device: 'pc',
      text: JSON.stringify({
        version: 1,
        notes: {[K]: {html: '<div>pc</div>', at: 4, saw: {}}},
      }),
    },
  ];
  Object.assign(tab.device, {
    written: f =>
      JSON.stringify([
        `product/notes/lec/2027.01.19/${f}.lec.2027.01.19.notes.pdf`,
      ]),
    pen: (...a) => {
      sent.push(a.join(','));
    },
  } satisfies Partial<TabletDevice>);
  await tab.item();
  assert.equal(await note('<div>a</div>', 9, {pc: 4}, 0), '');
  assert.deepEqual(sent, []);
  const got = sure(await tab.pane.yours('notes', ''));
  assert.deepEqual(
    [
      sure(notes.gather(sure(got.files[C])).notes[K]).html,
      sure(got.written?.[C]).length,
      await tab.pane.yours('notes', got.stamp),
    ],
    ['<div>a</div>', 1, null],
  );
  await tab.pane.stopped('notes');
  await tab.pane.stopped('notes');
  tab.pane.write(C, 'product/notes/x', 'head');
  assert.deepEqual(sent, [name, `${C}/product/notes/x,head`]);
  tab.files[name] = '{half';
  assert.notEqual(await note('b', 10, {}, 9), '');
  assert.equal(tab.files[name], '{half');
});

void test('answers on the tablet are kept at once and go up when you stop', async () => {
  const tab = tablet(snapshot({}));
  const {sent} = tab;
  tab.others = [
    {device: 'pc', text: JSON.stringify({answers: [[key(1), 3, 5, 5]]})},
    {device: 'old', text: 'broken'},
  ];
  tab.device.text = () => JSON.stringify(deck(2));
  await tab.item();
  await tab.pane.keep('cards', C, [key(0), 3, 9, 5]);
  await tab.pane.keep('cards', C, [key(0), 0, 10, 9]);
  assert.deepEqual(
    [sent.length, cards.parse(sure(tab.files[`${C}.cards`])).answers.length],
    [0, 2],
  );
  const got = sure(await tab.pane.yours('cards', ''));
  const its = cards.gather(sure(got.files[C]));
  assert.deepEqual(
    [
      its.lines.length,
      its.problems.length,
      Object.keys(sure(got.list).courses).length,
      await tab.pane.yours('cards', got.stamp),
    ],
    [3, 1, 1, null],
  );
  await tab.pane.stopped('cards');
  await tab.pane.stopped('cards');
  assert.deepEqual(sent, [`${C}.cards`]);
});

void test('a list of flashcards that is damaged or empty is told, and none at all is not', async () => {
  const tab = tablet(snapshot({}));
  await tab.item();
  const told = async (text: string, stamp: string) => {
    Object.assign(tab.device, {
      text: () => text,
      cardStamp: () => stamp,
    } satisfies Partial<TabletDevice>);
    return sure(await tab.pane.yours('cards', '')).problems;
  };
  assert.deepEqual(await told('', ''), [], 'none has synced yet');
  assert.deepEqual(await told(JSON.stringify(deck(2)), '9,90'), []);
  for (const text of ['{"format":1,"cour', '']) {
    const [is = '', ...more] = await told(text, '9,17');
    assert.match(is, /^The list of flashcards can't be read \(.+\)\.$/);
    assert.equal(more.length, 0);
  }
});

void test('each kind of what is yours is kept the same way on the tablet as on a computer', async t => {
  const change: Record<string, unknown> = {
    progress: {id: R, patch: {at: 9}, now: 5},
    cards: [key(1), 3, 1000, 5],
    notes: {key: 'lec/2027-01-19', note: {html: 'a', at: 5, saw: {}}, last: 0},
    colors: {list: 'items', is: [2, 1, 3, 4, 5, 6], at: 5},
  };
  for (const [name, kind] of Object.entries(YOURS)) {
    const tab = tablet(snapshot({}));
    const d = folder(t);
    const pc = new Progress(d, 'tab');
    await tab.item();
    assert.equal(await tab.pane.keep(name, C, change[name]), '');
    const its: Record<
      string,
      Pick<Progress['kept']['progress'], 'keep'>
    > = pc.kept;
    await sure(its[name]).keep(C, change[name]);
    await pc.save();
    assert.equal(
      tab.files[C + kind.ext],
      fs.readFileSync(
        path.join(d, 'devices/tab', `${C}${kind.ext}.json`),
        'utf8',
      ),
      name,
    );
    assert.notEqual(
      await tab.pane.keep(name, C, {}),
      '',
      `${name}: not a change`,
    );
  }
});

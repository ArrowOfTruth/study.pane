// What the tablet or phone couldn't write, of anything that's yours: it waits,
// and is tried again until it is (apps/android/page/kept.ts).
import test from 'node:test';
import vm from 'node:vm';
import {
  C,
  R,
  V,
  assert,
  bundle,
  cards,
  colors,
  notes,
  rules,
  snapshot,
  tablet,
} from '../../helpers/unit.kit.ts';

const DAY = 'lec/2027-01-19';
const FAILED = "the file can't be written";

/** The app's files and what it holds, and whether it can write. */
function standIn() {
  const its = {files: {}, waiting: {}, sent: [], full: false, others: []};
  its.device = {
    name: () => 'tab',
    mine: course => its.files[course] || '',
    keep: (course, text) => {
      if (!its.full) its.files[course] = text;
      return !its.full;
    },
    send: course => its.sent.push(course),
    held: kind => its.waiting[kind] || '',
    hold: (kind, changes) => (its.waiting[kind] = changes),
    files: (course, ext) =>
      JSON.stringify([
        ...(its.files[course + ext]
          ? [{device: 'tab', text: its.files[course + ext]}]
          : []),
        ...its.others,
      ]),
    say: () => {},
  };
  // one page of the app's. A new one has nothing of the one before
  its.page = () => {
    const code = bundle(
      [
        ...['rules', 'cards', 'notebook', 'palette'].map(
          n => `import './apps/shared/rules/${n}.ts';`,
        ),
        "export * from './apps/android/page/kept.ts';",
      ].join(''),
    );
    return vm.runInNewContext(`${code};its`, {device: its.device}).keptHere;
  };
  /** What this device's file has of the note. */
  its.written = () =>
    its.files[`${C}.notes`]
      ? JSON.parse(its.files[`${C}.notes`]).notes[DAY]?.html
      : undefined;
  return its;
}
const change = (html, at, last = 0, saw = {}) => ({
  key: DAY,
  note: {html, at, saw},
  last,
});
/** How often this is in it. */
const times = (text, what) => text.split(what).length - 1;

test("a note that can't be written is said so at every stop, and written once it can be", () => {
  const t = standIn();
  const page = t.page();
  t.full = true;
  assert.equal(page.keep('notes', C, change('<div>one</div>', 10)), FAILED);
  assert.equal(page.stopped('notes'), FAILED, 'a pause says it too');
  assert.equal(page.stopped('notes'), FAILED, 'and leaving');
  assert.deepEqual([t.written(), t.sent], [undefined, []]);
  t.full = false;
  assert.equal(page.stopped('notes'), '');
  assert.equal(t.written(), '<div>one</div>');
  assert.deepEqual(t.sent, [`${C}.notes`], 'sent once, when it was written');
  assert.equal(page.stopped('notes'), '');
  assert.deepEqual(t.sent, [`${C}.notes`]);
  assert.equal(page.waits('notes'), '');
});

test('what was typed on while it could not be written is there once, the newest', () => {
  const t = standIn();
  const page = t.page();
  assert.equal(page.keep('notes', C, change('<div>a</div>', 10)), '');
  t.full = true;
  page.keep('notes', C, change('<div>ab</div>', 20, 10));
  page.keep('notes', C, change('<div>abc</div>', 30, 20));
  assert.equal(
    JSON.parse(page.waits('notes'))[C].length,
    1,
    "they don't pile up",
  );
  t.full = false;
  assert.equal(page.keep('notes', C, change('<div>abcd</div>', 40, 30)), '');
  assert.equal(t.written(), '<div>abcd</div>');
});

test("closing its page doesn't drop it, and it shows when the note is opened again", () => {
  const t = standIn();
  t.full = true;
  t.page().keep('notes', C, change('<div>kept late</div>', 10));
  const next = t.page();
  const [mine] = next.files('notes', C);
  assert.equal(notes.parse(mine.text).notes[DAY].html, '<div>kept late</div>');
  t.full = false;
  assert.equal(next.stopped('notes'), '');
  assert.equal(t.written(), '<div>kept late</div>');
});

test('an older try never goes over a newer one', () => {
  const t = standIn();
  const [main, beside] = [t.page(), t.page()];
  t.full = true;
  main.keep('notes', C, change('<div>first</div>', 10));
  // another page of this device's, meanwhile
  beside.keep('notes', C, change('<div>second</div>', 20));
  main.keep('notes', C, change('<div>first, on</div>', 30, 10));
  t.full = false;
  assert.equal(main.stopped('notes'), '');
  const html = t.written();
  assert.ok(html.startsWith('<div>first, on</div>'), html);
  assert.deepEqual([times(html, 'first'), times(html, 'second')], [1, 1], html);
  assert.equal(JSON.parse(t.files[`${C}.notes`]).notes[DAY].at, 30);
});

test("one kept late doesn't go over another device's newer one", () => {
  const t = standIn();
  const page = t.page();
  t.full = true;
  page.keep('notes', C, change('<div>here</div>', 10));
  // the other device typed later, without having seen it
  const other = {version: 1, course: C, notes: {}};
  other.notes[DAY] = {html: '<div>there</div>', at: 50, saw: {}};
  t.others = [{device: 'other', text: JSON.stringify(other)}];
  t.full = false;
  assert.equal(page.stopped('notes'), '');
  const both = notes.gather(page.files('notes', C)).notes[DAY];
  assert.ok(both.both && both.html.startsWith('<div>there</div>'), both.html);
  assert.ok(both.html.includes('here'), both.html);
});

/** A checkmark, or whatever else of an item's, as the app keeps it. */
const patch = (what, now) => ({id: V, patch: what, now, newest: 0});
const DONE = '2027-01-19T10:00:00.000Z';

test("a checkmark that can't be written stays, and is written and sent once it can be", () => {
  const t = standIn();
  const page = t.page();
  t.full = true;
  assert.equal(page.keep('progress', C, patch({done: DONE}, 100)), FAILED);
  assert.equal(page.own('progress', C).items[V].done, DONE, 'it shows');
  assert.equal(page.stopped('progress'), FAILED);
  assert.deepEqual([t.files[C], t.sent], [undefined, []], 'nothing is sent');
  t.full = false;
  assert.equal(page.stopped('progress'), '');
  assert.equal(JSON.parse(t.files[C]).items[V].done, DONE);
  assert.equal(page.stopped('progress'), '');
  assert.deepEqual([t.sent, page.waits('progress')], [[C], '']);
});

test('progress that waits never goes over something newer', () => {
  const t = standIn();
  const [main, beside] = [t.page(), t.page()];
  t.full = true;
  main.keep('progress', C, patch({done: DONE}, 100));
  beside.keep('progress', C, patch({done: null}, 200));
  assert.equal(main.own('progress', C).items[V].done, null);
  // this device's file got something newer still, meanwhile
  t.files[C] = JSON.stringify({
    version: 2,
    course: C,
    items: {[V]: {done: DONE, set: {done: 300}}},
    log: [],
  });
  t.full = false;
  assert.equal(main.stopped('progress'), '');
  const mine = JSON.parse(t.files[C]).items[V];
  assert.deepEqual([mine.done, mine.set.done], [DONE, 300]);
  // and another device's newer one counts over one that was kept late
  const theirs = {done: null, set: {done: 400}};
  assert.equal(rules.merge([mine, theirs]).done, null);
});

test("flashcard answers that can't be written count, and each is written once", () => {
  const t = standIn();
  const page = t.page();
  const [a, b, c] = [1, 2, 3].map(n => [`C-${n}`, 3, n, 5]);
  t.full = true;
  assert.equal(page.keep('cards', C, a), FAILED);
  assert.equal(page.keep('cards', C, b), FAILED);
  const lines = () => cards.gather(t.page().files('cards', C)).lines;
  assert.deepEqual(lines(), [a, b], 'they count, also on another page');
  for (let n = 0; n < 3; n++) assert.equal(page.stopped('cards'), FAILED);
  assert.deepEqual([t.files[`${C}.cards`], t.sent], [undefined, []]);
  t.full = false;
  assert.equal(page.keep('cards', C, c), '');
  assert.equal(page.stopped('cards'), '');
  assert.deepEqual(cards.parse(t.files[`${C}.cards`]).answers, [a, b, c]);
  assert.deepEqual([lines(), t.sent], [[a, b, c], [`${C}.cards`]]);
});

test("colors that can't be written show, and never go over a newer choice", () => {
  const t = standIn();
  const page = t.page();
  const order = [2, 1, 3, 4, 5, 6];
  const chosen = () => colors.gather(page.files('colors', 'all'));
  t.full = true;
  const choice = {list: 'items', is: order, at: 100};
  assert.equal(page.keep('colors', 'all', choice), FAILED);
  assert.deepEqual(chosen().items.is, order);
  assert.equal(page.stopped('colors'), FAILED);
  assert.deepEqual(t.sent, []);
  // another device chose later
  const later = {version: 1, items: {is: null, at: 900}};
  t.others = [{device: 'pc', text: JSON.stringify(later)}];
  assert.equal(chosen().items.at, 900);
  // and this device's file got a newer one meanwhile
  t.files['all.colors'] = JSON.stringify({
    version: 1,
    items: {is: [1, 2, 3, 4, 6, 5], at: 500},
  });
  t.full = false;
  assert.equal(page.stopped('colors'), '');
  assert.equal(JSON.parse(t.files['all.colors']).items.at, 500);
  assert.equal(chosen().items.at, 900);
});

test('on the main screen, a checkmark and a day that wait show at once, and are said once each', async () => {
  const tab = tablet(snapshot({}));
  const item = `${C}|${R}`;
  await tab.item();
  tab.full = true;
  tab.pane.mark(item, true);
  await tab.pane.plan(item, '2027-02-06');
  assert.equal(tab.said.length, 2);
  const i = await tab.item();
  assert.deepEqual([!!i.done, i.planned], [true, '2027-02-06']);
  await tab.pane.stopped('progress');
  await tab.pane.stopped('progress');
  assert.equal(tab.said.length, 2, 'not at each try');
  assert.equal(tab.files[C], undefined);
  tab.full = false;
  await tab.pane.stopped('progress');
  const e = JSON.parse(tab.files[C]).items[R];
  assert.deepEqual([!!e.done, e.planned], [true, '2027-02-06']);
});

test('a mark from the wksht screen that waits shows, and never goes over a newer one', async () => {
  const item = `${C}|${R}`;
  // the newer one is made while both wait, or once the mark is written
  for (const written of [false, true]) {
    const tab = tablet(snapshot({}));
    await tab.item();
    tab.full = true;
    tab.marked[item] = `1 ${Date.now() - 5000}`;
    assert.ok((await tab.item()).done, 'it shows');
    assert.ok(tab.marked[item], 'the app has it until it is written');
    if (written) {
      tab.full = false;
      await tab.pane.stopped('progress');
    }
    tab.pane.mark(item, false);
    assert.equal((await tab.item()).done, null);
    tab.full = false;
    await tab.pane.stopped('progress');
    assert.equal((await tab.item()).done, null);
    assert.equal(JSON.parse(tab.files[C]).items[R].done, null);
    assert.deepEqual(tab.marked, {});
  }
});

test('how far you got in a vid shows while it waits, and is written once it can be', async () => {
  const tab = tablet(snapshot({id: V, type: 'vid', title: 'A', share: 0}));
  const item = `${C}|${V}`;
  await tab.item();
  tab.full = true;
  const when = Date.now() - 1000;
  tab.spots[item] = JSON.stringify({
    at: 30,
    length: 100,
    pieces: [[0, 30]],
    when,
  });
  for (let n = 0; n < 2; n++) {
    const i = await tab.item();
    assert.deepEqual([i.at, i.share], [30, 0.3]);
  }
  assert.ok(tab.spots[item], 'the app has it until it is written');
  tab.full = false;
  await tab.pane.stopped('progress');
  await tab.item();
  const e = JSON.parse(tab.files[C]).items[V];
  assert.deepEqual([e.at, e.watched, tab.spots], [30, [[0, 30]], {}]);
});

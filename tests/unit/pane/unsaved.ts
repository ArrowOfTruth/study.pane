// What the tablet or phone couldn't write, of anything that's yours: it waits,
// and is tried again until it is (apps/android/page/kept.ts).
import test from 'node:test';
import type {keptHere} from '../../../apps/android/page/kept.ts';
import type {Answer} from '../../../apps/shared/rules/cards.ts';
import type {
  Note,
  NotesChange,
  NotesFile,
} from '../../../apps/shared/rules/notebook.ts';
import type {
  ColorsChange,
  ColorsFile,
} from '../../../apps/shared/rules/palette.ts';
import type {
  Merged,
  Progress,
  ProgressFile,
} from '../../../apps/shared/rules/rules.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {DAY, app} from '../../helpers/kept.app.ts';
import {
  C,
  R,
  V,
  assert,
  cards,
  colors,
  notes,
  rules,
  snapshot,
  tablet,
} from '../../helpers/unit.kit.ts';

const FAILED = "the file can't be written";

const change = (
  html: string,
  at: number,
  last = 0,
  saw: Note['saw'] = {},
): NotesChange => ({
  key: DAY,
  note: {html, at, saw},
  last,
});
/** How often this is in it. */
const times = (text: string, what: string) => text.split(what).length - 1;

void test("a note that can't be written is said so at every stop, and written once it can be", () => {
  const t = app();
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

void test('what was typed on while it could not be written is there once, the newest', () => {
  const t = app();
  const page = t.page();
  assert.equal(page.keep('notes', C, change('<div>a</div>', 10)), '');
  t.full = true;
  page.keep('notes', C, change('<div>ab</div>', 20, 10));
  page.keep('notes', C, change('<div>abc</div>', 30, 20));
  assert.equal(
    readOwn<unknown[]>(
      sure(readOwn<Record<string, string>>(page.waits('notes'))[C]),
    ).length,
    1,
    "they don't pile up",
  );
  t.full = false;
  assert.equal(page.keep('notes', C, change('<div>abcd</div>', 40, 30)), '');
  assert.equal(t.written(), '<div>abcd</div>');
});

void test("closing its page doesn't drop it, and it shows when the note is opened again", () => {
  const t = app();
  t.full = true;
  t.page().keep('notes', C, change('<div>kept late</div>', 10));
  const next = t.page();
  const [mine] = next.files('notes', C);
  assert.equal(
    notes.parse(sure(mine).text).notes[DAY]?.html,
    '<div>kept late</div>',
  );
  t.full = false;
  assert.equal(next.stopped('notes'), '');
  assert.equal(t.written(), '<div>kept late</div>');
});

void test("a note opened on the tablet while this device's file can't be read takes nothing away that it didn't show", () => {
  const t = app();
  const page = t.page();
  assert.equal(page.keep('notes', C, change('<div>before</div>', 10)), '');
  const open = () => notes.gather(page.files('notes', C)).notes[DAY];
  t.shut = true;
  assert.equal(open(), undefined, "it can't be shown");
  page.keep('notes', C, change('<div>since</div>', 20));
  const given = open();
  page.keep(
    'notes',
    C,
    change('<div>and on</div>', 30, given?.at ?? 0, given?.saw ?? {}),
  );
  t.shut = false;
  assert.equal(page.stopped('notes'), '');
  const html = sure(t.written());
  assert.deepEqual(
    ['before', 'since', 'and on'].map(x => times(html, x)),
    [1, 1, 1],
    html,
  );
});

void test('an older try never goes over a newer one', () => {
  const t = app();
  const [main, beside] = [t.page(), t.page()];
  t.full = true;
  main.keep('notes', C, change('<div>first</div>', 10));
  // another page of this device's, meanwhile
  beside.keep('notes', C, change('<div>second</div>', 20));
  main.keep('notes', C, change('<div>first, on</div>', 30, 10));
  t.full = false;
  assert.equal(main.stopped('notes'), '');
  const html = sure(t.written());
  assert.ok(html.startsWith('<div>first, on</div>'), html);
  assert.deepEqual([times(html, 'first'), times(html, 'second')], [1, 1], html);
  assert.equal(
    readOwn<NotesFile>(sure(t.files[`${C}.notes`])).notes[DAY]?.at,
    30,
  );
});

void test('what was written just before the app ended is not written twice, after 3 starts either', () => {
  // one alone, and after another page's in the same note
  for (const two of [false, true]) {
    const t = app();
    t.full = true;
    const was = t.page();
    if (two) was.keep('notes', C, change('<div>first</div>', 10));
    t.page().keep('notes', C, change('<div>second</div>', 20));
    const waits = was.waits('notes');
    t.full = false;
    assert.equal(was.stopped('notes'), '');
    const once = sure(t.written());
    for (let n = 0; n < 3; n++) {
      t.waiting['notes'] = waits; // it ended before it let go of it
      const next = t.page();
      const [mine] = next.files('notes', C);
      assert.equal(notes.parse(sure(mine).text).notes[DAY]?.html, once);
      assert.equal(next.stopped('notes'), '');
      assert.deepEqual([t.written(), next.waits('notes')], [once, '']);
    }
    // and what's typed on from there takes its place
    t.waiting['notes'] = waits;
    const saw = {tab: 20};
    t.page().keep('notes', C, change(`${once}<div>on</div>`, 30, 20, saw));
    assert.equal(t.written(), `${once}<div>on</div>`);
  }
});

void test('what was typed on as there was room again is there once, when the app ended before it let go of the older', () => {
  const t = app();
  t.full = true;
  const was = t.page();
  was.keep('notes', C, change('<div>ab</div>', 20));
  t.full = false;
  // as it is on the disk when the file gets there
  let waits = '';
  const {files} = t;
  t.files = new Proxy(files, {
    set(all, name: string, text: string) {
      all[name] = text;
      waits = was.waits('notes');
      return true;
    },
  });
  was.keep('notes', C, change('<div>abc</div>', 30, 20));
  t.files = files;
  t.waiting['notes'] = waits;
  assert.equal(t.page().stopped('notes'), '');
  assert.equal(t.written(), '<div>abc</div>');
  assert.equal(
    readOwn<NotesFile>(sure(files[`${C}.notes`])).notes[DAY]?.at,
    30,
  );
});

void test('what was called failed though it got there, and was typed on, is there once', () => {
  for (const more of [0, 1, 3]) {
    const t = app();
    const page = t.page();
    page.keep('notes', C, change('<div>a</div>', 10));
    t.unsure = true;
    page.keep('notes', C, change('<div>ab</div>', 20, 10));
    // typed on with no room at all, so the file still has that one
    Object.assign(t, {unsure: false, full: true});
    for (let n = 0; n < more; n++) {
      page.keep('notes', C, change(`<div>ab${n}</div>`, 21 + n, 20 + n));
    }
    t.full = false;
    page.keep('notes', C, change('<div>abc</div>', 30, 20 + more));
    assert.equal(t.written(), '<div>abc</div>');
  }
  // but not what another page's text is under: that one stays
  const t = app();
  const [page, other] = [t.page(), t.page()];
  t.full = true;
  other.keep('notes', C, change('<div>other</div>', 10));
  Object.assign(t, {unsure: true, full: false});
  page.keep('notes', C, change('<div>ab</div>', 20));
  t.unsure = false;
  page.keep('notes', C, change('<div>abc</div>', 30, 20));
  assert.ok(sure(t.written()).includes('other'), t.written());
});

/** What ends the app, in the test below. */
class Ended extends Error {}
/**
 * One page that types, tries again, and runs out of room, while the app ends
 * now and then before or after anything that's written. Gives what it typed,
 * and what's in the file in the end.
 */
function ends(seed: number) {
  const t = app();
  let now = seed;
  const any = (n: number) => (now = (now * 48_271) % 2_147_483_647) % n;
  // how many steps until it ends: one before each write, and one after
  let left = Infinity;
  const step = () => {
    if (left-- <= 0) throw new Ended();
  };
  const slow = (all: Record<string, string>) =>
    new Proxy(all, {
      set(its, name: string, text: string) {
        step();
        its[name] = text;
        step();
        return true;
      },
    });
  Object.assign(t, {files: slow(t.files), waiting: slow(t.waiting)});
  const open = () => {
    const page = t.page();
    const note = notes.gather(page.files('notes', C)).notes[DAY];
    return {page, html: '', at: 0, saw: {}, ...note};
  };
  const typed: string[] = [];
  let its = open();
  for (let n = 0; n < 14; n++) {
    if (!any(6)) left = any(8);
    try {
      const what = any(10);
      if (what < 2) {
        t.full = !t.full;
      } else if (what < 3) {
        t.unsure = !t.unsure;
      } else if (what < 5) {
        its.page.stopped('notes');
      } else {
        const last = its.at;
        its.html += `w${n}w`;
        its.at = 100 + n;
        its.page.keep('notes', C, change(its.html, its.at, last, its.saw));
        if (left >= 0) typed.push(`w${n}w`);
      }
    } catch (e) {
      if (left >= 0) throw e;
    }
    if (left < 0) {
      left = Infinity;
      its = open();
    }
  }
  Object.assign(t, {full: false, unsure: false});
  left = Infinity;
  t.page().stopped('notes');
  return {typed, end: t.written() ?? ''};
}

void test('wherever the app ends, each text is in the note once', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const {typed, end} = ends(seed);
    for (const x of typed) assert.equal(times(end, x), 1, `${seed}: ${end}`);
  }
});

void test('what waits goes under no other text only because it has the same time', () => {
  const t = app();
  t.full = true;
  t.page().keep('notes', C, change('<div>here</div>', 10));
  const other: NotesFile = {version: 1, course: C, notes: {}};
  other.notes[DAY] = {html: '<div>hers</div>', at: 10, saw: {}};
  t.files[`${C}.notes`] = JSON.stringify(other);
  t.full = false;
  assert.equal(t.page().stopped('notes'), '');
  assert.ok(sure(t.written()).includes('here'), t.written());
  assert.ok(sure(t.written()).includes('hers'), t.written());
});

void test('what waited when the app ended is written as soon as it starts', () => {
  const was = app();
  was.full = true;
  was.page().keep('progress', C, patch({done: DONE}, 100));
  const tab = tablet(snapshot({}), was.waiting);
  assert.equal(itemOf(tab.files[C], V).done, DONE);
  assert.deepEqual([tab.sent, tab.waiting['progress']], [[C], '']);
});

void test('so is every other kind, also when one of them is damaged', () => {
  const was = app();
  was.full = true;
  const page = was.page();
  const answer: Answer = ['C-1', 3, 1, 5];
  const order = [2, 1, 3, 4, 5, 6];
  const choice: ColorsChange = {list: 'items', is: order, at: 100};
  page.keep('progress', C, patch({done: DONE}, 100));
  page.keep('cards', C, answer);
  page.keep('notes', C, change('<div>late</div>', 10));
  page.keep('colors', 'all', choice);
  const all = {...was.waiting};
  for (const bad of ['', 'x', 'null', '5', '{}', '[{}]']) {
    for (const kind of bad ? Object.keys(all) : ['']) {
      const waiting = {...all};
      const of = kind === 'colors' ? 'all' : C;
      if (kind) waiting[kind] = JSON.stringify({[of]: bad});
      const tab = tablet(snapshot({}), waiting);
      const there = {
        progress: tab.files[C],
        cards: tab.files[`${C}.cards`],
        notes: tab.files[`${C}.notes`],
        colors: tab.files['all.colors'],
      };
      for (const [its, text] of Object.entries(there)) {
        const why = `${its}, with ${bad} for ${kind}`;
        if (its !== kind) assert.ok(text, why);
        assert.equal(tab.waiting[its] ?? '', '', why);
      }
    }
  }
});

void test('when the progress that waits is damaged, no mark counts as taken, and only then', () => {
  const taken = JSON.stringify({[`mark ${C}|a`]: '1 100'});
  for (const kind of ['progress', 'cards', 'notes']) {
    const t = app();
    Object.assign(t.waiting, {taken, [kind]: JSON.stringify({[C]: 'x'})});
    t.page().stopped(kind);
    assert.equal(t.waiting['taken'], kind === 'progress' ? '' : taken, kind);
  }
});

void test("what waits and is damaged is kept aside, and what's made after it is written", () => {
  for (const bad of ['x', 'null', '5', '{}', '[{}]']) {
    const t = app();
    t.waiting['notes'] = JSON.stringify({[C]: bad});
    const page = t.page();
    assert.equal(page.keep('notes', C, change('<div>new</div>', 10)), '');
    assert.equal(t.written(), '<div>new</div>');
    // one more doesn't take its place
    t.waiting['notes'] = JSON.stringify({[C]: 'y'});
    assert.equal(page.stopped('notes'), '');
    assert.equal(page.waits('notes'), '');
    assert.deepEqual(
      Object.values(readOwn<Record<string, string>>(page.waits('damaged'))),
      [bad, 'y'],
    );
  }
});

void test("one kept late doesn't go over another device's newer one", () => {
  const t = app();
  const page = t.page();
  t.full = true;
  page.keep('notes', C, change('<div>here</div>', 10));
  // the other device typed later, without having seen it
  const other: NotesFile = {version: 1, course: C, notes: {}};
  other.notes[DAY] = {html: '<div>there</div>', at: 50, saw: {}};
  t.others = [{device: 'other', text: JSON.stringify(other)}];
  t.full = false;
  assert.equal(page.stopped('notes'), '');
  const both = sure(notes.gather(page.files('notes', C)).notes[DAY]);
  assert.ok(both.both && both.html.startsWith('<div>there</div>'), both.html);
  assert.ok(both.html.includes('here'), both.html);
});

/** A checkmark, or whatever else of an item's, as the app keeps it. */
const patch = (what: Partial<Progress>, now: number) => ({
  id: V,
  patch: what,
  now,
  newest: 0,
});
/** An item of a progress file, from its text. */
const itemOf = (text: string | undefined, id: string) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pane wrote when each part of it changed
  sure(readOwn<ProgressFile>(sure(text)).items[id]) as Merged;
/** An item of what this device has by now, written or not. */
const ownItem = (page: typeof keptHere, id: string) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own
  (page.own('progress', C) as ProgressFile).items[id];
const DONE = '2027-01-19T10:00:00.000Z';

void test("a checkmark that can't be written stays, and is written and sent once it can be", () => {
  const t = app();
  const page = t.page();
  t.full = true;
  assert.equal(page.keep('progress', C, patch({done: DONE}, 100)), FAILED);
  assert.equal(ownItem(page, V)?.done, DONE, 'it shows');
  assert.equal(page.stopped('progress'), FAILED);
  assert.deepEqual([t.files[C], t.sent], [undefined, []], 'nothing is sent');
  t.full = false;
  assert.equal(page.stopped('progress'), '');
  assert.equal(itemOf(t.files[C], V).done, DONE);
  assert.equal(page.stopped('progress'), '');
  assert.deepEqual([t.sent, page.waits('progress')], [[C], '']);
});

void test('progress that waits never goes over something newer', () => {
  const t = app();
  const [main, beside] = [t.page(), t.page()];
  t.full = true;
  main.keep('progress', C, patch({done: DONE}, 100));
  beside.keep('progress', C, patch({done: null}, 200));
  assert.equal(ownItem(main, V)?.done, null);
  // this device's file got something newer still, meanwhile
  t.files[C] = JSON.stringify({
    version: 2,
    course: C,
    items: {[V]: {done: DONE, set: {done: 300}}},
    log: [],
  });
  t.full = false;
  assert.equal(main.stopped('progress'), '');
  const mine = itemOf(t.files[C], V);
  assert.deepEqual([mine.done, mine.set.done], [DONE, 300]);
  // and another device's newer one counts over one that was kept late
  const theirs = {done: null, set: {done: 400}};
  assert.equal(rules.merge([mine, theirs]).done, null);
});

void test("flashcard answers that can't be written count, and each is written once", () => {
  const t = app();
  const page = t.page();
  const [a, b, c] = ([1, 2, 3] as const).map((n): Answer => [
    `C-${n}`,
    3,
    n,
    5,
  ]);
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
  assert.deepEqual(cards.parse(sure(t.files[`${C}.cards`])).answers, [a, b, c]);
  assert.deepEqual([lines(), t.sent], [[a, b, c], [`${C}.cards`]]);
});

void test("colors that can't be written show, and never go over a newer choice", () => {
  const t = app();
  const page = t.page();
  const order = [2, 1, 3, 4, 5, 6];
  const chosen = () => colors.gather(page.files('colors', 'all'));
  t.full = true;
  const choice: ColorsChange = {list: 'items', is: order, at: 100};
  assert.equal(page.keep('colors', 'all', choice), FAILED);
  assert.deepEqual(chosen().items?.is, order);
  assert.equal(page.stopped('colors'), FAILED);
  assert.deepEqual(t.sent, []);
  // another device chose later
  const later = {version: 1, items: {is: null, at: 900}};
  t.others = [{device: 'pc', text: JSON.stringify(later)}];
  assert.equal(chosen().items?.at, 900);
  // and this device's file got a newer one meanwhile
  t.files['all.colors'] = JSON.stringify({
    version: 1,
    items: {is: [1, 2, 3, 4, 6, 5], at: 500},
  });
  t.full = false;
  assert.equal(page.stopped('colors'), '');
  assert.equal(readOwn<ColorsFile>(sure(t.files['all.colors'])).items?.at, 500);
  assert.equal(chosen().items?.at, 900);
});

void test('on the main screen, a checkmark and a day that wait show at once, and are said once each', async () => {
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
  const e = itemOf(tab.files[C], R);
  assert.deepEqual([!!e.done, e.planned], [true, '2027-02-06']);
});

void test('a mark from the wksht screen that waits shows, and never goes over a newer one', async () => {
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
    assert.equal(itemOf(tab.files[C], R).done, null);
    assert.deepEqual(tab.marked, {});
  }
});

void test('a mark that was in the progress that waits is written from the wksht screen once that is damaged', async () => {
  const item = `${C}|${R}`;
  for (const isRead of [false, true]) {
    const tab = tablet(snapshot({}));
    await tab.item();
    tab.full = true;
    tab.marked[item] = `1 ${Date.now() - 5000}`;
    await tab.item();
    tab.full = false;
    tab.waiting['progress'] = JSON.stringify({[C]: 'x'});
    // another page can have found it damaged first, or the mark itself does
    if (isRead) await tab.pane.stopped('progress');
    assert.ok((await tab.item()).done);
    assert.ok(itemOf(tab.files[C], R).done, 'in the file');
    assert.deepEqual([tab.marked, tab.waiting['taken']], [{}, '']);
  }
});

void test('how far you got in a vid shows while it waits, and is written once it can be', async () => {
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
  const e = itemOf(tab.files[C], V);
  assert.deepEqual([e.at, e.watched, tab.spots], [30, [[0, 30]], {}]);
});

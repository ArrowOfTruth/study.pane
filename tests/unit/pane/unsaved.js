// A typed note that the tablet or phone couldn't write: it waits, and is tried
// again until it is (apps/android/page/kept.js).
import test from 'node:test';
import vm from 'node:vm';
import {assert, bundle, notes} from '../../helpers/unit.kit.js';

const C = 'kite.101';
const DAY = 'lec/2027-01-19';
const FAILED = "the file can't be written";

/** The app's files and what it holds, and whether it can write. */
function tablet() {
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
    files: () =>
      JSON.stringify([
        ...(its.files[`${C}.notes`]
          ? [{device: 'tab', text: its.files[`${C}.notes`]}]
          : []),
        ...its.others,
      ]),
    say: () => {},
  };
  // one page of the app's. A new one has nothing of the one before
  its.page = () => {
    const code = bundle(
      "export * from './apps/android/page/kept.js'; import './apps/shared/rules/notebook.js';",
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
  const t = tablet();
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
  const t = tablet();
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
  const t = tablet();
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
  const t = tablet();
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
  const t = tablet();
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

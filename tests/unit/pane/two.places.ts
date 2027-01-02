// The same note open in several places on one device: what's typed in each is
// kept, and once. The places are pages of the Android app
// (apps/android/page/kept.ts), and what they know is in
// apps/shared/rules/notebook.ts. The editor itself is tried on a virtual tablet
// (tests/functional/android/two_places.py).
import test from 'node:test';
import type {
  Had,
  Note,
  NotesFile,
} from '../../../apps/shared/rules/notebook.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import {together} from '../../../apps/shared/rules/together.ts';
import {DAY, app} from '../../helpers/kept.app.ts';
import {C, assert, notes} from '../../helpers/unit.kit.ts';

const line = (x: string) => `<div>${x}</div>`;
const BLANK = line('<br>');
/** How often this is in it. */
const times = (text: string, what: string) => text.split(what).length - 1;
/** A note's lines, as the page has them. */
const linesOf = (html: string) =>
  html ? html.split(/(?<=<\/(?:div|ul)>)/) : [BLANK];

type App = ReturnType<typeof app>;
/**
 * A place the note is open in, which does as editor.ts does. meets: whether it
 * takes in what the others typed. Without it, only put() keeps that.
 */
function place(t: App, clock: () => number, meets = true) {
  const page = t.page();
  const on = {
    html: '',
    at: 0,
    saw: {} as Note['saw'],
    kept: 0,
    ...notes.gather(page.files('notes', C)).notes[DAY],
  };
  let here = linesOf(on.html);
  const now = () => {
    const html = here.join('');
    return notes.empty(html) ? '' : html;
  };
  const meet = () => {
    const n = page.note(C, DAY);
    const its = n && notes.news(on, n);
    if (!its) return;
    // an empty note is kept as nothing, also when it's an empty list here
    if (!on.html && !now()) here = [BLANK];
    here = together(linesOf(on.html), here, linesOf(its.now.html), {
      knew: its.knew,
    }).map(x => (typeof x === 'number' ? sure(here[x]) : x));
    Object.assign(on, its.now);
  };
  const typedOn = () => now() !== on.html;
  return {
    page,
    now,
    /** Type this at the end of a line, or on a new one. */
    type(word: string, at = 0, isNew = false) {
      const was = here[at];
      if (isNew || was === undefined) here.splice(at, 0, line(word));
      else if (was === BLANK) here[at] = line(word);
      else here[at] = was.replace(/<\/div>$/, `${word}</div>`);
    },
    /** Have these lines, whatever was done to get there. */
    write(lines: string[]) {
      here = lines;
    },
    /** It hears that the note was typed on in another place. */
    hears() {
      if (meets && !typedOn()) meet();
    },
    save() {
      if (meets && typedOn()) meet();
      if (!typedOn()) return '';
      const [last, sum] = [on.at, notes.sum(on.html)];
      on.html = now();
      on.at = Math.max(clock(), last + 1);
      on.kept = on.at;
      const note = {html: on.html, at: on.at, saw: on.saw};
      return page.keep('notes', C, {key: DAY, note, last, sum});
    },
  };
}
/** The same clock for all of them: a tick later each time. */
function ticks() {
  let now = 100;
  return Object.assign(() => (now += 10), {
    back(n: number) {
      now -= n;
    },
  });
}
/** What's in the file, as the editor of each place would have it. */
const noteIn = (t: App) =>
  sure(readOwn<NotesFile>(sure(t.files[`${C}.notes`])).notes[DAY]);

void test("a save never takes the place of another page's text, however often it saves", () => {
  for (const meets of [false, true]) {
    const t = app();
    const clock = ticks();
    const [a, b] = [place(t, clock, meets), place(t, clock, meets)];
    a.type('one ');
    a.save();
    b.type('two ');
    for (const word of ['', 'three ', 'four ']) {
      if (word) b.type(word);
      assert.equal(b.save(), '');
      const html = sure(t.written());
      for (const x of ['one', 'two']) assert.equal(times(html, x), 1, html);
    }
    // and back again
    a.type('five ');
    a.save();
    a.type('six ');
    a.save();
    b.type('seven ');
    b.save();
    const html = sure(t.written());
    for (const x of 'one two three four five six seven'.split(' ')) {
      assert.equal(times(html, x), 1, html);
    }
  }
});

void test('the place that typed shows what was typed in the other, and both end up the same', () => {
  const t = app();
  const clock = ticks();
  const [a, b] = [place(t, clock), place(t, clock)];
  a.type('base ');
  a.save();
  b.hears();
  b.type('beside ', 1, true);
  a.type('main ');
  a.save();
  b.save(); // typed at the same time as the other
  a.hears();
  const want = `${line('base main ')}${line('beside ')}`;
  assert.deepEqual([t.written(), a.now(), b.now()], [want, want, want]);
});

void test('what was typed in the same line at once is under it, without what both had', () => {
  const t = app();
  const clock = ticks();
  const a = place(t, clock);
  a.type('base ');
  a.save();
  const b = place(t, clock);
  a.type('main ');
  b.type('beside ');
  a.save();
  b.save();
  a.hears();
  const want = `${line('base beside ')}${line('main ')}`;
  assert.deepEqual([t.written(), a.now()], [want, want]);
});

void test('what one place took out stays out, unless it was typed on in the other', () => {
  const t = app();
  const clock = ticks();
  const a = place(t, clock);
  for (const [n, x] of ['one', 'two', 'three'].entries()) a.type(x, n, n > 0);
  a.save();
  const b = place(t, clock);
  // the second line goes here, and the third is typed on there
  const c = place(t, clock);
  c.type('!', 2);
  c.save();
  a.hears();
  assert.equal(a.now(), b.now().replace('three', 'three!'));
});

void test('a note typed in two places at once is said for the log, once, and no other', () => {
  const t = app();
  const clock = ticks();
  const a = place(t, clock, false);
  a.type('alpha');
  a.save();
  const b = place(t, clock, false);
  b.type(' bravo');
  b.save();
  assert.deepEqual(t.both, []); // made from the other
  a.type('charlie', 1);
  a.save();
  assert.deepEqual(t.both, [`${C} ${DAY}`]);
  a.page.keep('notes', C); // nothing new
  assert.deepEqual(t.both, [`${C} ${DAY}`]);
});

void test('what is taken out or put right in one place stays so, when only that one is typed in', () => {
  const t = app();
  const clock = ticks();
  const a = place(t, clock);
  a.type('alpha');
  a.save();
  const b = place(t, clock);
  // the other place was typed in once, and is only open since
  b.type(' bravo');
  b.save();
  a.hears();
  for (const lines of [
    ['alpha bravo charlie'],
    ['alpha bravo cha'],
    ['alpha bravo cha', 'delta', 'echo'],
    ['alpha bravo cha', 'echo'],
    ['ALPHA', 'echo'],
    ['echo'],
  ]) {
    a.write(lines.map(x => line(x)));
    a.save();
    b.hears();
    const want = lines.map(x => line(x)).join('');
    assert.deepEqual([t.written(), b.now(), b.save()], [want, want, '']);
    a.hears();
    assert.equal(t.written(), want);
  }
});

void test("while it can't be written, a place takes what the other one made of it", () => {
  const t = app();
  const clock = ticks();
  const a = place(t, clock);
  a.type('alpha');
  a.save();
  const b = place(t, clock);
  t.full = true;
  // it's typed in before it hears of that
  a.type(' bravo');
  a.save();
  b.type(' charlie');
  b.save();
  const want = `${line('alpha charlie')}${line('bravo')}`;
  assert.equal(b.now(), want);
  a.hears();
  assert.equal(a.now(), want, 'and not also what it had itself');
  a.write([line('alpha charlie'), line('bravo delta')]);
  a.save();
  t.full = false;
  assert.equal(a.page.stopped('notes'), '');
  assert.equal(t.written(), a.now());
  assert.equal(t.written(), `${line('alpha charlie')}${line('bravo delta')}`);
});
void test("what the other place was told of before it's written isn't written, and is there after a start", () => {
  /** One place's text waits, and the other one was told. */
  const begun = () => {
    const t = app();
    const clock = ticks();
    const a = place(t, clock);
    a.type('alpha');
    a.save();
    const b = place(t, clock);
    a.page.stopped('notes');
    t.sent = [];
    t.full = true;
    a.type(' bravo');
    a.save();
    b.hears();
    assert.equal(b.now(), line('alpha bravo'));
    assert.deepEqual([t.written(), t.sent], [line('alpha'), []]);
    return {t, clock, a, b};
  };
  const ends = (t: App, clock: () => number, want: string) => {
    t.full = false;
    const on = place(t, clock);
    assert.equal(on.now(), want);
    assert.equal(on.page.stopped('notes'), '');
    assert.deepEqual([t.written(), t.sent], [want, [`${C}.notes`]]);
    assert.equal(t.waiting['notes'], '');
  };
  // the app ends right after it was told, or once it was typed on there
  const one = begun();
  ends(one.t, one.clock, line('alpha bravo'));
  const two = begun();
  two.b.type(' charlie');
  two.b.save();
  ends(two.t, two.clock, line('alpha bravo charlie'));
  // it's taken back where it was typed, so the other one has it no more
  const back = begun();
  back.a.write([line('alpha')]);
  back.a.save();
  back.b.hears();
  assert.equal(back.b.now(), line('alpha'));
  ends(back.t, back.clock, line('alpha'));
});

void test("another device's text stays when the note was typed on in both places while it waited", () => {
  const t = app();
  const clock = ticks();
  const a = place(t, clock);
  a.type('alpha');
  a.save();
  const b = place(t, clock);
  t.full = true;
  a.type(' bravo');
  a.save();
  b.hears();
  // it was typed on from what had been written here, and has seen no more
  const pc: Note = {
    html: line('alpha echo'),
    at: clock(),
    saw: {tab: noteIn(t).at},
  };
  t.others = [
    {
      device: 'pc',
      text: JSON.stringify({version: 1, course: C, notes: {[DAY]: pc}}),
    },
  ];
  b.type(' charlie');
  b.save();
  a.hears();
  t.full = false;
  assert.equal(a.page.stopped('notes'), '');
  assert.equal(t.written(), line('alpha bravo charlie'));
  const shown = sure(notes.gather(a.page.files('notes', C)).notes[DAY]);
  assert.equal(shown.both, true);
  for (const x of ['bravo', 'charlie', 'echo']) {
    assert.equal(times(shown.html, x), 1, shown.html);
  }
});

void test('whatever one person does in two or three places, each shows what the last one did', () => {
  const list = (items: string[]) =>
    `<ul>${items.map(x => `<li>${x}</li>`).join('')}</ul>`;
  const itemsOf = (x: string) =>
    x.match(/(?<=<li>)[^]*?(?=<\/li>)|(?<=<div>)[^]*(?=<\/div>)/g) ?? [];
  for (let seed = 1; seed <= 1500; seed++) {
    const t = app();
    const clock = ticks();
    let now = seed;
    const any = (n: number) => (now = (now * 48_271) % 2_147_483_647) % n;
    const all = Array.from({length: 2 + (seed % 2)}, () => place(t, clock));
    let at = 0;
    // what you see, and what you saw before each step
    let lines = [BLANK];
    const before: string[][] = [];
    const said: string[] = [];
    for (let n = 0; n < 25; n++) {
      const what = any(12);
      const k = any(lines.length);
      const its = itemsOf(sure(lines[k])).filter(x => x !== '<br>');
      const isList = lines[k]?.startsWith('<ul>');
      const put = (items: string[]) =>
        !items.length ? BLANK : isList ? list(items) : line(items.join(' '));
      const words = its.join(' ').split(' ').filter(Boolean);
      const word = telling(n);
      const made = [...lines];
      if (what < 3) made[k] = put([...its, word]);
      else if (what < 4) made.splice(any(lines.length + 1), 0, line(word));
      else if (what < 5) made.splice(k, 1);
      else if (what < 6) made[k] = put(words.slice(0, -1));
      else if (what < 7) {
        words.splice(any(words.length + 1), 1, word);
        made[k] = put(words);
      } else if (what < 8) made[k] = line(word);
      else if (what < 9) {
        made[k] = isList
          ? line(words.join(' '))
          : list(its.length ? words : ['<br>']);
      } else if (what < 10) lines = before.pop() ?? lines;
      if (what < 9) {
        before.push(lines);
        lines = made.length ? made : [BLANK];
      }
      said.push(`${at} ${what}`);
      sure(all[at]).write(lines);
      if (what < 10 && any(2)) continue;
      // now and then nothing can be written for a while
      if (!any(5)) {
        t.full = !t.full;
        said.push(t.full ? 'full' : 'not full');
      }
      // you pause, or go to another one, which has it then
      sure(all[at]).save();
      const want = notes.empty(lines.join('')) ? '' : lines.join('');
      for (const x of all) x.hears();
      const shown = all.map(x => x.now());
      const wrong = `${seed}: ${said.join(', ')}`;
      assert.deepEqual(
        shown,
        all.map(() => want),
        wrong,
      );
      if (!t.full) {
        // what waited is tried again, as each time you stop
        sure(all[at]).page.stopped('notes');
        assert.equal(t.written() ?? '', want, wrong);
      }
      if (any(2)) at = any(all.length);
      lines = linesOf(want);
    }
  }
});

void test('the very same text typed in two places is there once', () => {
  const t = app();
  const clock = ticks();
  const all = [place(t, clock, false), place(t, clock, false)];
  for (const x of all) {
    x.type('the same');
    x.save();
  }
  assert.equal(t.written(), line('the same'));
});

void test('a page knows whether the other one had seen all that it has', () => {
  const on = {html: 'a', at: 20, saw: {tab: 10, pc: 5}, kept: 20};
  const ways: ReadonlyArray<readonly [saw: Note['saw'], knew: boolean]> = [
    [{tab: 20, pc: 5}, true],
    [{tab: 30, pc: 9}, true],
    [{tab: 19, pc: 5}, false], // not what was last put there
    [{tab: 20, pc: 4}, false], // not what came from the computer
    [{tab: 20}, false],
    [{}, false],
  ];
  for (const [saw, knew] of ways) {
    const its = notes.news(on, {html: 'b', at: 40, saw, device: 'tab'});
    assert.equal(its?.knew, knew, JSON.stringify(saw));
  }
});

void test("what waits and isn't a note is kept aside, and never in the file", () => {
  for (const note of [{html: 5, at: 1, saw: {}}, {html: 'x'}, null]) {
    const t = app();
    const waits = JSON.stringify([{key: DAY, note, last: 0}]);
    t.waiting['notes'] = JSON.stringify({[C]: waits});
    const clock = ticks();
    const a = place(t, clock);
    a.type('fine');
    assert.equal(a.save(), '');
    assert.equal(t.written(), line('fine'));
    assert.ok(t.waiting['damaged']?.includes(JSON.stringify(waits)));
    assert.equal(t.waiting['notes'], '');
  }
});

void test('the computer says it has only seen what was in the file', () => {
  const {add, join} = notes.KIND;
  const change = (html: string, at: number, last: number) => ({
    key: DAY,
    note: {html: line(html), at, saw: {}},
    last,
    sum: notes.sum(last ? line('a') : ''),
  });
  // something got in the file while two saves waited: neither knew it
  const waits = add(
    add(undefined, change('a', 10, 0), 'pc'),
    change('ab', 20, 10),
    'pc',
  );
  const d: NotesFile = {notes: {[DAY]: {html: line('other'), at: 5, saw: {}}}};
  join(d, waits, 'pc');
  assert.equal(d.notes[DAY]?.html, [line('ab'), line('other')].join(BLANK));
});

void test("two copies of this device's file keep both texts, also when a page that had one types on", () => {
  const d: NotesFile = {notes: {}};
  for (const [x, at] of [
    ['one', 40],
    ['two', 70],
  ] as const) {
    notes.put(d, DAY, {html: line(x), at, saw: {}}, 'tab');
  }
  const older = {html: line('older'), at: 60, saw: {}};
  notes.KIND.both(d, {notes: {[DAY]: older}}, 'tab');
  const had: Had[] = [[60, notes.sum(line('older'))]];
  const note = {html: line('older on'), at: 80, saw: {tab: 60}};
  notes.put(d, DAY, note, 'tab', had);
  const want = ['older on', 'two', 'one'].map(x => line(x)).join(BLANK);
  assert.equal(d.notes[DAY]?.html, want);
});

void test('a page that read the whole note takes the place of all of it', () => {
  const d: NotesFile = {notes: {}};
  const note = (html: string, at: number, saw: Note['saw'] = {}): Note => ({
    html,
    at,
    saw,
  });
  const put = (n: Note, ...had: Had[]) => {
    notes.put(d, DAY, n, 'tab', had);
    return sure(d.notes[DAY]);
  };
  put(note(line('a'), 10));
  put(note(line('b'), 20));
  const both = put(note(line('cc'), 20));
  assert.equal(both.html, [line('cc'), line('b'), line('a')].join(BLANK));
  assert.equal(
    both.at,
    21,
    'later than what was there, whatever the clock says',
  );
  // its own goes, and no other that was typed at the very same time
  const on = put(note(line('cc on'), 30), [20, notes.sum(line('cc'))]);
  assert.equal(on.html, [line('cc on'), line('b'), line('a')].join(BLANK));
  // twice is the same as once
  assert.deepEqual(put(note(line('cc on'), 30)), on);
  // what an older version of the pane made of it is one text
  const old = {...on, html: `${line('older')}${BLANK}${on.html}`, at: 40};
  assert.deepEqual(notes.pieces(old), [{html: old.html, at: 40, since: 40}]);
  for (const parts of ['"x"', '[[1]]', '[[1, 2, "x"]]', '{}']) {
    const odd = readOwn<Pick<Note, 'parts'>>(`{"parts": ${parts}}`);
    assert.equal(notes.pieces({...on, ...odd}).length, 1);
  }
  const all = put(note(line('all'), 50, {tab: on.at}));
  assert.deepEqual(all, {html: line('all'), at: 50, saw: {tab: on.at}});
});

void test('what waits on the computer keeps what another page put there', () => {
  const change = (html: string, at: number, last: number, sum?: number) => ({
    key: DAY,
    note: {html: line(html), at, saw: {}},
    last,
    sum,
  });
  const {add, join} = notes.KIND;
  let waits = add(undefined, change('a', 10, 0), 'pc');
  waits = add(waits, change('b', 20, 0), 'pc');
  waits = add(waits, change('bb', 30, 20, notes.sum(line('b'))), 'pc');
  assert.equal(waits[DAY]?.[0].html, [line('bb'), line('a')].join(BLANK));
  const d: NotesFile = {notes: {}};
  for (let n = 0; n < 2; n++) {
    join(d, readOwn(JSON.stringify(waits)), 'pc');
    assert.equal(d.notes[DAY]?.html, [line('bb'), line('a')].join(BLANK));
  }
});
void test('two that waited one after the other are there once, also when both already were', () => {
  const change = (html: string, at: number, last: number) =>
    notes.KIND.add(
      undefined,
      {
        key: DAY,
        note: {html: line(html), at, saw: {}},
        last,
        sum: notes.sum(last ? line('a') : ''),
      },
      'pc',
    );
  const d: NotesFile = {notes: {}};
  for (let n = 0; n < 3; n++) {
    for (const waits of [change('a', 10, 0), change('ab', 20, 10)]) {
      notes.KIND.join(d, waits, 'pc');
    }
    assert.equal(d.notes[DAY]?.html, line('ab'));
  }
});

/**
 * A word that's long enough to know a line by (together.ts, FEW), and like no
 * other one.
 */
const telling = (n: number) =>
  Array.from({length: 12}, (_, k) =>
    String.fromCodePoint(97 + ((n * 7 + k * ((n % 11) + 2)) % 26)),
  ).join('') + String(n);
/** What ends the app, in the rounds below. */
class Ended extends Error {}
/**
 * Places that type, save, and hear of each other at any time, while the app
 * runs out of room, can't read its file, or ends before or after anything that's
 * written. Gives what was typed and kept, and what's in the file in the end.
 */
function round(seed: number, count: number, meets: boolean) {
  const t = app();
  const clock = ticks();
  let now = seed;
  const any = (n: number) => (now = (now * 48_271) % 2_147_483_647) % n;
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
  const open = () => place(t, clock, meets);
  let all = Array.from({length: count}, open);
  const kept = new Set<string>();
  const said: string[] = [];
  /** What was typed in each place and isn't saved yet. */
  let typed = all.map((): string[] => []);
  for (let n = 0; n < 30; n++) {
    const k = any(count);
    const its = sure(all[k]);
    const mine = sure(typed[k]);
    if (!any(12)) left = any(8);
    try {
      const what = any(14);
      if (what < 1) {
        t.full = !t.full;
      } else if (what < 2) {
        t.unsure = !t.unsure;
      } else if (what < 3) {
        its.page.stopped('notes');
      } else if (what < 4) {
        clock.back(any(40));
      } else if (what < 5) {
        // closed, which saves, and opened again
        its.save();
        for (const x of mine.splice(0)) kept.add(x);
        all[k] = open();
      } else if (what < 9) {
        const word = `${telling(n)} `;
        its.type(word, any(5), !any(2));
        mine.push(word.trim());
      } else {
        its.save();
        for (const x of mine.splice(0)) kept.add(x);
        for (const x of all) if (any(3)) x.hears();
      }
      said.push(`${k} ${what}`);
    } catch (e) {
      if (!(e instanceof Ended)) throw e;
    }
    if (left < 0) {
      left = Infinity;
      all = Array.from({length: count}, open);
      typed = all.map(() => []);
      said.push('ended');
    }
  }
  Object.assign(t, {full: false, unsure: false});
  left = Infinity;
  for (const [k, x] of all.entries()) {
    x.save();
    for (const word of sure(typed[k])) kept.add(word);
  }
  open().page.stopped('notes');
  return {kept, end: t.written() ?? '', said: said.join(', ')};
}

void test('whatever two or three places do, and wherever the app ends, each text is in the note once', () => {
  for (const [count, rounds] of [
    [2, 1500],
    [3, 500],
  ] as const) {
    for (let seed = 1; seed <= rounds; seed++) {
      const {kept, end, said} = round(seed, count, true);
      for (const x of kept) {
        assert.equal(
          times(end, x),
          1,
          `${count}, ${seed}, ${x}: ${end} ${said}`,
        );
      }
    }
  }
});

void test('and nothing is lost when none of them takes in what the others typed', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const {kept, end, said} = round(seed, 2, false);
    for (const x of kept) {
      assert.ok(end.includes(x), `${seed}, ${x}: ${end} ${said}`);
    }
  }
});

void test('the note has no more in it than an older version of the pane can read', () => {
  const t = app();
  const clock = ticks();
  const [a, b] = [place(t, clock, false), place(t, clock, false)];
  a.type('one');
  a.save();
  b.type('two');
  b.save();
  const {html, at, saw, parts} = noteIn(t);
  assert.equal(html, [line('two'), line('one')].join(BLANK));
  assert.deepEqual([typeof at, saw], ['number', {}]);
  assert.equal(sure(parts).length, 2);
});

// Three years of studying: as much as the pane could ever hold, read and worked
// out in a moment. The limits are many times what it takes now, so only
// something that grows out of hand goes over them.
'use strict';
const test = require('node:test');
const {
  assert,
  fs,
  path,
  Progress,
  cards,
  dates,
  C,
  folder,
  put,
  DAY,
  NOON,
  deck,
  unitOf,
} = require('../runners/unit.kit.js');
const took = f => {
  const t = process.hrtime.bigint();
  const v = f();
  return [Number(process.hrtime.bigint() - t) / 1e6, v];
};

test('60,000 answers to 2,000 flashcards are worked out in under 2 seconds', () => {
  const lines = Array.from({length: 60000}, (_, n) => [
    `ch.18:C-${n % 2000}`,
    1 + ((n * 7) % 4),
    NOON - 1000 * DAY + n * 14e5,
    5,
  ]);
  const [ms, all] = took(() =>
    cards.all(
      deck(2000),
      [unitOf('2027-02-17')],
      {[C]: cards.replay(lines)},
      NOON,
    ),
  );
  assert.equal(all.length, 2000);
  assert.ok(ms < 2000, `${Math.round(ms)} ms`);
  const [ready] = took(() => cards.ready(all, NOON));
  assert.ok(ready < 500, `what is ready: ${Math.round(ready)} ms`);
});

test('three devices with 5,000 things done on each are put together in under 2 seconds, and one more is saved in under 1', t => {
  const dir = folder(t);
  const at = Date.now() - DAY;
  for (const [d, dev] of ['one', 'two', 'three'].entries()) {
    put(path.join(dir, 'devices', dev, `${C}.json`), {
      version: 1,
      course: C,
      log: Array.from({length: 5000}, (_, n) => ({
        id: `vid:${n}`,
        start: new Date(at).toISOString(),
        seconds: 60,
      })),
      items: Object.fromEntries(
        Array.from({length: 5000}, (_, n) => [
          `vid:${n + d * 1000}`,
          {
            done: new Date(at).toISOString(),
            at: 5,
            length: 100,
            watched: [[0, 5 + d]],
            set: {done: at + d},
          },
        ]),
      ),
    });
  }
  const p = new Progress(dir, 'one');
  const [ms, its] = took(() => p.get(C));
  assert.deepEqual(its.problems, []);
  const [each, done] = took(
    () =>
      Array.from({length: 7000}, (_, n) => its.of(`vid:${n}`).done).filter(
        Boolean,
      ).length,
  );
  assert.equal(done, 7000);
  assert.ok(ms + each < 2000, `${Math.round(ms + each)} ms`);
  p.change(C, 'vid:1', {done: null});
  const [save, wrong] = took(() => p.save());
  assert.deepEqual(wrong, []);
  assert.ok(save < 1000, `saving: ${Math.round(save)} ms`);
  assert.ok(fs.statSync(p.file(C)).size > 5e5);
});

test('ten years of the calendar are laid out in under a second', () => {
  const [ms] = took(() => {
    for (let d = '2027-01-15', n = 0; n < 120; n++, d = dates.nextMonth(d, 1)) {
      assert.ok(dates.month(d).length >= 4);
    }
  });
  assert.ok(ms < 1000, `${Math.round(ms)} ms`);
});

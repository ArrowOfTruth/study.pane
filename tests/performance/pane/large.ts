// Three years of studying: as much as the pane could ever hold, read and worked
// out in a moment. The limits are many times what it takes now, so only
// something that grows out of hand goes over them.
import test from 'node:test';
import {
  C,
  DAY,
  NOON,
  Progress,
  assert,
  cards,
  dates,
  deck,
  folder,
  fs,
  path,
  put,
  unitOf,
} from '../../helpers/unit.kit.ts';

const took = <T>(f: () => T): [number, T] => {
  const t = process.hrtime.bigint();
  const v = f();
  return [Number(process.hrtime.bigint() - t) / 1e6, v];
};
/**
 * The longest that nothing else gets its turn until this is done: that's how
 * long the windows take no key. What the disk takes isn't in it.
 */
const held = async <T>(f: () => Promise<T>): Promise<[number, T]> => {
  let worst = 0;
  let isOver = false;
  let last = performance.now();
  const over = f().finally(() => {
    isOver = true;
  });
  const look = () => {
    worst = Math.max(worst, performance.now() - last);
    last = performance.now();
  };
  look();
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- it's over once f() is
  while (!isOver) {
    await new Promise(resolve => {
      setImmediate(resolve);
    });
    look();
  }
  return [worst, await over];
};

void test('60,000 answers to 2,000 flashcards are worked out in under 2 seconds', () => {
  const lines = Array.from({length: 60_000}, (_, n): cards.Answer => [
    `ch.18:C-${n % 2000}`,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 1 to 4: what's left of a division by 4, and one
    (1 + ((n * 7) % 4)) as cards.Grade,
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

void test('three devices with 5,000 things done on each are put together in under 2 seconds, and one more is saved while the windows are held up for under 1', async t => {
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
  // the disk has what's in it, and its name, before it's said to be saved
  let waited = 0;
  const {open} = fs.promises;
  t.mock.method(fs.promises, 'open', async (...a: Parameters<typeof open>) => {
    const file = await open(...a);
    const sync = file.sync.bind(file);
    file.sync = async () => {
      await sync();
      waited++;
    };
    return file;
  });
  const [save, [wrong, had]] = await held(async () =>
    p.save().then(no => [no, waited] as const),
  );
  assert.deepEqual(wrong, []);
  assert.ok(had >= 2, `said after ${had} waits for the disk`);
  assert.ok(save < 1000, `the windows stood still: ${Math.round(save)} ms`);
  assert.ok(fs.statSync(p.file(C)).size > 5e5);
});

void test('ten years of the calendar are laid out in under a second', () => {
  const [ms] = took(() => {
    for (let d = '2027-01-15', n = 0; n < 120; n++, d = dates.nextMonth(d, 1)) {
      assert.ok(dates.month(d).length >= 4);
    }
  });
  assert.ok(ms < 1000, `${Math.round(ms)} ms`);
});

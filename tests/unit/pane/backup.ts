// The nightly backup of what you wrote (apps/windows/backup.ts): each proof of
// it by itself, on made-up courses in a throwaway folder.
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {Backup, NIGHTS, nightOf} from '../../../apps/windows/backup.ts';
import type {About} from '../../../apps/windows/backup.ts';
import {KINDS} from '../../../apps/windows/where.ts';
import type {KindOf} from '../../../apps/windows/courses.ts';
import {readOwn} from '../../../apps/shared/rules/sure.ts';
import {PANE, assert, folder, fs, path} from '../../helpers/unit.kit.ts';

const WKSHT = 'kite.101/product/wkshts/lec/ch.18/kite.101.ch.18.hale.wksht.pdf';
const NOTES =
  'tide.102/product/notes/lec/2027.01.19/tide.102.lec.2027.01.19.notes.pdf';
const DONE = 'study.pane/cloud.sync/progress/kite.101.one.json';
const YOURS: Record<string, string> = {
  [WKSHT]: 'a wksht with writing on it',
  // what "Keep both" makes of one
  'kite.101/product/wkshts/lec/ch.18/kite.101.ch.18.hale.wksht.copy.2.pdf':
    'the other one',
  [NOTES]: 'class notes',
  [DONE]: '{"done": 1}',
};
/** What a builder makes again, what the course gives, and what never syncs. */
const OTHERS = [
  'kite.101/source/reading/hale/chapters/ch.18.long.tails.pdf',
  'kite.101/_untracked/source/vids/lec/ch.18/dr.lark/x.mp4',
  'kite.101/product/wksht.answers/lec/ch.18/x.wksht.answers.pdf',
  'kite.101/product/maps/lec/ch.18/x.concept.map.html',
  'kite.101/product/wkshts/lec/ch.18/x.wksht.pdf.tmp',
  'kite.101/agent/course/course.json',
  'study.pane/cloud.sync/tablet/link/key.json',
];
const at = (day: number, hour = 2, minute = 4) =>
  new Date(2027, 0, day, hour, minute).getTime();

/** The courses, and a backup of them whose clock the test sets. */
function made(t: TestContext, more: Partial<About> = {}) {
  const own = folder(t);
  const home = path.join(own, 'courses');
  const put = (p: string, text: string) => {
    const f = path.join(home, p);
    fs.mkdirSync(path.dirname(f), {recursive: true});
    fs.writeFileSync(f, text);
  };
  for (const [p, text] of Object.entries(YOURS)) put(p, text);
  for (const p of OTHERS) put(p, 'not yours');
  const clock = {now: at(1)};
  const about = {home, own, now: () => clock.now, pause: 1, ...more};
  const backups = path.join(own, 'backups');
  return {
    b: new Backup(about),
    about,
    own,
    home,
    put,
    clock,
    backups,
    nights: () =>
      fs
        .readdirSync(backups)
        .filter(n => n !== 'study.pane.json')
        .toSorted(),
    in: (night: string, p: string) => path.join(backups, night, p),
    read: (night: string, p: string) =>
      fs.readFileSync(path.join(backups, night, p), 'utf8'),
  };
}
type Made = ReturnType<typeof made>;
/** Everything in a night, by its path. */
const all = (m: Made, night: string) =>
  Object.fromEntries(
    fs
      .readdirSync(m.in(night, ''), {recursive: true, withFileTypes: true})
      .filter(d => d.isFile())
      .map((d): [string, string] => {
        const f = path.join(d.parentPath, d.name);
        return [
          path.relative(m.in(night, ''), f).replaceAll('\\', '/'),
          fs.readFileSync(f, 'utf8'),
        ];
      }),
  );
const ino = (f: string) => fs.statSync(f, {bigint: true}).ino;
/** An error as the system gives it. */
const failed = (code: string) => Object.assign(new Error(code), {code});

void test('only kinds of products are marked as yours: wkshts and class notes', () => {
  const {kinds} = readOwn<{kinds: KindOf[]}>(fs.readFileSync(KINDS, 'utf8'));
  assert.deepEqual(
    kinds.filter(k => k.yours).map(k => [k.id, k.level, k.folder]),
    [
      ['wksht', 'product', 'wkshts'],
      ['vid.wksht', 'product', 'wkshts'],
      ['notes', 'product', 'notes'],
    ],
  );
});

void test('a night has every file of yours byte for byte, at the same path, and nothing else', async t => {
  const m = made(t);
  const big = 'x'.repeat(3_000_000);
  m.put(WKSHT, big); // more than is read at once
  assert.equal(await m.b.stands(), null);
  assert.equal(await m.b.due(), true);
  assert.deepEqual(await m.b.run(), {
    night: '2027.01.01',
    files: 4,
    missed: [],
  });
  assert.deepEqual(all(m, '2027.01.01'), {...YOURS, [WKSHT]: big});
  assert.deepEqual(m.nights(), ['2027.01.01']);
  assert.equal(await m.b.due(), false);
  assert.equal((await m.b.stands())?.made, m.clock.now);
});

void test('the next night takes no room for what is the same, and has what changed anew', async t => {
  const m = made(t);
  await m.b.run();
  const first = await m.b.stands();
  m.clock.now = at(2);
  await m.b.run();
  assert.equal((await m.b.stands())?.size, first?.size);
  const same = (p: string, a: string, b: string) =>
    ino(m.in(a, p)) === ino(m.in(b, p));
  for (const p of Object.keys(YOURS)) {
    assert.ok(same(p, '2027.01.01', '2027.01.02'), p);
  }
  // as long as before, and with the same time: only its bytes say it's another
  const was = fs.statSync(path.join(m.home, WKSHT));
  const other = YOURS[WKSHT]?.replace('a', 'A') ?? '';
  m.put(WKSHT, other);
  fs.utimesSync(path.join(m.home, WKSHT), was.atime, was.mtime);
  m.clock.now = at(3);
  await m.b.run();
  assert.equal(m.read('2027.01.03', WKSHT), other);
  assert.equal(m.read('2027.01.02', WKSHT), YOURS[WKSHT]);
  assert.ok(same(NOTES, '2027.01.02', '2027.01.03'));
  assert.equal(
    (await m.b.stands())?.size,
    Number(first?.size) + other.length,
    'only the one that changed takes room',
  );
});

void test('a program that writes a file where it is, or removes it, changes no night', async t => {
  const m = made(t);
  await m.b.run();
  const f = path.join(m.home, WKSHT);
  assert.notEqual(ino(f), ino(m.in('2027.01.01', WKSHT)));
  fs.writeFileSync(f, ''); // the same file, emptied
  fs.rmSync(path.join(m.home, NOTES));
  assert.deepEqual(all(m, '2027.01.01'), YOURS);
});

void test('ended in the middle: no half night counts, and the next one is whole', async t => {
  const m = made(t);
  await m.b.run();
  const code = `import {Backup} from '${pathToFileURL(path.join(PANE, 'apps/windows/backup.ts')).href}';
import fs from 'node:fs';
const [home, own] = process.argv.slice(1);
let n = 0;
await new Backup({home, own, now: () => ${at(2)}, copy: async (from, to) => {
  await fs.promises.copyFile(from, to);
  if (++n === 2) { fs.truncateSync(to, 3); process.kill(process.pid, 'SIGKILL'); }
}}).run();`;
  for (const p of Object.keys(YOURS)) m.put(p, `${p}, written on again`);
  const p = cp.spawnSync(
    process.execPath,
    ['--input-type=module', '-e', code, m.home, m.own],
    {encoding: 'utf8', timeout: 60_000},
  );
  assert.equal(p.stderr, '');
  assert.deepEqual(m.nights(), ['2027.01.01', 'half.night']);
  assert.deepEqual(await m.b.nights(), ['2027.01.01']);
  m.clock.now = at(2);
  assert.equal(await m.b.due(), true);
  await m.b.run();
  assert.deepEqual(m.nights(), ['2027.01.01', '2027.01.02']);
  assert.equal(m.read('2027.01.02', WKSHT), `${WKSHT}, written on again`);
  assert.deepEqual(all(m, '2027.01.01'), YOURS);
});

void test('night 31 removes night 1: what only that one had is gone, and what others share stays', async t => {
  const m = made(t);
  const only = 'kite.101/product/notes/lec/2027.01.01/only.notes.md';
  m.put(only, 'only in the first night');
  await m.b.run();
  fs.rmSync(path.join(m.home, only));
  m.clock.now = at(2);
  await m.b.run();
  // the nights between, only as folders: each real one takes its time
  for (let day = 3; day <= NIGHTS; day++) {
    const night = nightOf(at(day));
    fs.mkdirSync(path.dirname(m.in(night, NOTES)), {recursive: true});
    fs.linkSync(m.in('2027.01.02', NOTES), m.in(night, NOTES));
  }
  assert.equal(m.nights().length, 30);
  assert.equal(m.read('2027.01.01', only), 'only in the first night');
  m.clock.now = at(31);
  await m.b.run();
  assert.equal(m.nights().length, 30);
  assert.equal(m.nights()[0], '2027.01.02');
  assert.deepEqual(all(m, '2027.01.02'), YOURS);
  assert.deepEqual(all(m, '2027.01.31'), YOURS);
  // a clock that was wrong, years ahead: the night just made is never removed
  m.clock.now = new Date(2020, 0, 1, 3).getTime();
  await m.b.run();
  assert.ok(m.nights().includes('2020.01.01'));
  assert.equal(m.nights().length, 30);
});

void test('a file that is written meanwhile is copied again, until it is whole', async t => {
  let n = 0;
  const m = made(t, {
    copy: async (from, to) => {
      await fs.promises.copyFile(from, to);
      if (!from.endsWith('ch.18.hale.wksht.pdf')) return;
      n += 1;
      if (n < 3) {
        fs.truncateSync(to, 2); // it got only as far as it was written
        fs.appendFileSync(from, '+');
      }
    },
  });
  assert.deepEqual((await m.b.run()).missed, []);
  assert.equal(n, 3);
  assert.equal(m.read('2027.01.01', WKSHT), `${YOURS[WKSHT]}++`);
});

void test('a file that stays locked is there as it was the night before, and is told', async t => {
  let locked = '';
  const m = made(t, {
    copy: async (from, to) => {
      if (locked && from.endsWith(path.basename(locked))) throw failed('EBUSY');
      await fs.promises.copyFile(from, to);
    },
  });
  await m.b.run();
  locked = WKSHT;
  m.put(WKSHT, 'newer');
  m.put(NOTES, 'newer notes');
  m.clock.now = at(2);
  assert.deepEqual((await m.b.run()).missed, [WKSHT]);
  assert.equal(m.read('2027.01.02', WKSHT), YOURS[WKSHT]);
  assert.equal(m.read('2027.01.02', NOTES), 'newer notes');
  locked = '';
  m.clock.now = at(3);
  await m.b.run();
  assert.equal(m.read('2027.01.03', WKSHT), 'newer');
});

void test('a file that is removed meanwhile is left out', async t => {
  const m = made(t, {
    copy: async (from, to) => {
      if (from.endsWith('notes.pdf')) fs.rmSync(from, {force: true});
      await fs.promises.copyFile(from, to);
    },
  });
  const {files, missed} = await m.b.run();
  assert.deepEqual([files, missed], [3, []]);
  assert.ok(!fs.existsSync(m.in('2027.01.01', NOTES)));
});

void test('a disk without links has a full copy each night, and the room says so', async t => {
  const m = made(t, {
    link: async () => {
      await Promise.reject(failed('EISDIR'));
    },
  });
  await m.b.run();
  const one = Number((await m.b.stands())?.size);
  m.clock.now = at(2);
  await m.b.run();
  assert.deepEqual(all(m, '2027.01.02'), YOURS);
  assert.notEqual(
    ino(m.in('2027.01.01', WKSHT)),
    ino(m.in('2027.01.02', WKSHT)),
  );
  assert.equal((await m.b.stands())?.size, 2 * one);
});

void test('too little room, or nothing to copy: no night, and the ones there stay', async t => {
  let free = 5e9;
  const m = made(t, {
    free: async () => {
      await Promise.resolve();
      return free;
    },
  });
  await m.b.run();
  free = 1e9;
  m.put(WKSHT, 'newer');
  m.clock.now = at(2);
  await assert.rejects(m.b.run(), /enough free space/);
  assert.deepEqual(m.nights(), ['2027.01.01']);
  free = 5e9;
  fs.renameSync(m.home, `${m.home}.away`);
  await assert.rejects(m.b.run(), /nothing of yours/);
  assert.deepEqual(m.nights(), ['2027.01.01']);
  assert.equal(await m.b.due(), true);
});

void test('a night begins at 2:00, and one that was missed is made at the next start', async t => {
  assert.equal(nightOf(at(2, 1, 59)), '2027.01.01');
  assert.equal(nightOf(at(2, 2, 0)), '2027.01.02');
  assert.equal(nightOf(new Date(2027, 0, 1, 1).getTime()), '2026.12.31');
  const m = made(t);
  await m.b.run();
  for (const [day, hour, is] of [
    [1, 23, false],
    [2, 1, false],
    [2, 2, true],
    [2, 15, true],
    [4, 1, true],
  ] as const) {
    m.clock.now = at(day, hour);
    assert.equal(await m.b.due(), is, `${day}, ${hour}:00`);
  }
});

void test('asked twice at once, one night is made', async t => {
  const m = made(t);
  const [a, b] = await Promise.all([m.b.run(), m.b.run()]);
  assert.equal(a, b);
  assert.deepEqual(m.nights(), ['2027.01.01']);
});

void test('a folder called backups that is someone else’s is left alone', async t => {
  const m = made(t);
  const theirs = path.join(m.backups, '2020.01.01', 'x.txt');
  fs.mkdirSync(path.dirname(theirs), {recursive: true});
  fs.writeFileSync(theirs, 'x');
  await m.b.run();
  assert.equal(m.b.at, path.join(m.own, 'study.pane.backups'));
  assert.deepEqual(m.nights(), ['2020.01.01']);
  assert.deepEqual(await m.b.nights(), ['2027.01.01']);
});

void test('the nights are beside the courses, and never in their folder', t => {
  const m = made(t);
  assert.equal(m.b.at, m.backups);
  // the courses are all of a disk: there's no place beside them
  const top = path.parse(m.home).root;
  assert.equal(new Backup({...m.about, home: top}).at, m.backups);
});

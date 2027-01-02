// The nightly backup of what you wrote (apps/windows/backup.ts): each proof of
// it by itself, on made-up courses in a throwaway folder.
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {
  AGAIN,
  Backup,
  NIGHTS,
  Nightly,
  nightOf,
} from '../../../apps/windows/backup.ts';
import type {About} from '../../../apps/windows/backup.ts';
import {KINDS} from '../../../apps/windows/where.ts';
import {settled, whole} from '../../../apps/windows/whole.ts';
import type {KindOf} from '../../../apps/windows/courses.ts';
import {readOwn} from '../../../apps/shared/rules/sure.ts';
import {
  PANE,
  Progress,
  assert,
  folder,
  fs,
  path,
} from '../../helpers/unit.kit.ts';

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
/** How many files and folders Settings is told are missed. */
const counted = (n: Nightly) =>
  n.copies === 'nowhere' ? undefined : [n.copies?.missed, n.copies?.folders];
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

void test('a file dragged out of a night is never one with a night that is made after', async t => {
  const to = 'kite.101/product/wkshts/lec/ch.18/put.back.wksht.pdf';
  for (const back of [WKSHT, to, '../elsewhere.pdf']) {
    const m = made(t);
    await m.b.run();
    m.clock.now = at(2);
    await m.b.run();
    // as Explorer does on one disk: the file itself moves
    const f = path.join(m.home, back);
    fs.rmSync(f, {force: true});
    fs.renameSync(m.in('2027.01.01', WKSHT), f);
    for (const day of [3, 4]) {
      m.clock.now = at(day);
      await m.b.run();
    }
    fs.writeFileSync(f, ''); // a program saves it where it is
    for (const night of ['2027.01.03', '2027.01.04']) {
      assert.equal(m.read(night, WKSHT), YOURS[WKSHT], `${back}, ${night}`);
    }
    assert.equal(
      ino(m.in('2027.01.03', WKSHT)),
      ino(m.in('2027.01.04', WKSHT)),
      'from then on they share again',
    );
  }
});

void test('ended in the middle: no half night counts, and the next one is whole', async t => {
  const m = made(t);
  await m.b.run();
  const code = `import {Backup} from '${pathToFileURL(path.join(PANE, 'apps/windows/backup.ts')).href}';
import fs from 'node:fs';
const [home, own] = process.argv.slice(1);
let n = 0;
await new Backup({home, own, now: () => ${at(2)}, read: f => {
  if (++n === 3) process.kill(process.pid, 'SIGKILL'); // two are there
  return fs.readFileSync(f);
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

void test('what one that was cut off left is in no night', async t => {
  const m = made(t);
  await m.b.run();
  const left = m.in('half.night', 'kite.101/product/notes/old.notes.md');
  fs.mkdirSync(path.dirname(left), {recursive: true});
  fs.writeFileSync(left, 'from a night that was cut off');
  m.clock.now = at(2);
  await m.b.run();
  assert.deepEqual(all(m, '2027.01.02'), YOURS);
});

void test('a night gets its name only once the disk has each new file in it', async t => {
  const on: string[] = [];
  const m: Made = made(t, {
    settle: async f => {
      await settled(f);
      assert.deepEqual(m.nights(), ['half.night']);
      assert.ok(fs.statSync(f).size > 0);
      on.push(path.relative(m.in('half.night', ''), f).replaceAll('\\', '/'));
    },
  });
  await m.b.run();
  assert.deepEqual(on.toSorted(), Object.keys(YOURS).toSorted());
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
  // a clock that was wrong, years ahead: the night just made is never removed,
  // and neither are those that are later than it
  m.clock.now = new Date(2020, 0, 1, 3).getTime();
  await m.b.run();
  assert.ok(m.nights().includes('2020.01.01'));
  assert.equal(m.nights().length, 31);
});

void test('a file that is written meanwhile is copied again, until it is whole', async t => {
  let n = 0;
  const m = made(t, {
    read: from => {
      const data = fs.readFileSync(from);
      if (!from.endsWith('ch.18.hale.wksht.pdf')) return data;
      n += 1;
      if (n >= 3) return data;
      fs.appendFileSync(from, '+');
      return data.subarray(0, 2); // it got only as far as it was written
    },
  });
  assert.deepEqual((await m.b.run()).missed, []);
  assert.equal(n, 3);
  assert.equal(m.read('2027.01.01', WKSHT), `${YOURS[WKSHT]}++`);
});

void test('a file that stays locked is there as it was the night before, and is told', async t => {
  let locked = '';
  const m = made(t, {
    read: from => {
      if (locked && from.endsWith(path.basename(locked))) throw failed('EBUSY');
      return fs.readFileSync(from);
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
    read: from => {
      if (from.endsWith('notes.pdf')) fs.rmSync(from, {force: true});
      return fs.readFileSync(from);
    },
  });
  const {files, missed} = await m.b.run();
  assert.deepEqual([files, missed], [3, []]);
  assert.ok(!fs.existsSync(m.in('2027.01.01', NOTES)));
});

void test('the courses’ folder, or one course, goes away meanwhile: no night is made of what is left', async t => {
  for (const gone of ['', 'kite.101', 'tide.102', 'study.pane']) {
    for (const after of [1, 2, 3, 4]) {
      let n = 0;
      const m: Made = made(t, {
        read: from => {
          const data = fs.readFileSync(from);
          n += 1;
          if (n === after) {
            fs.renameSync(path.join(m.home, gone), path.join(m.own, 'away'));
          }
          return data;
        },
      });
      await assert.rejects(m.b.run(), /gone/, `${gone} after ${after}`);
      assert.deepEqual(m.nights(), [], `${gone} after ${after}`);
    }
  }
});

void test('a file or a folder that can not be read is missed at once, and all else is in the night', async t => {
  let n = 0;
  let broken = false;
  const m = made(t, {
    read: from => {
      if (broken && from.endsWith(path.basename(WKSHT))) {
        n += 1;
        throw failed('UNKNOWN'); // as from a disk that's damaged
      }
      return fs.readFileSync(from);
    },
  });
  await m.b.run();
  broken = true;
  m.put(DONE, 'newer');
  const closed = path.join(m.home, 'tide.102/product/notes/lec');
  const {readdir} = fs.promises;
  t.mock.method(fs.promises, 'readdir', async (...a: unknown[]) => {
    if (a[0] === closed) throw failed('EPERM');
    return (await Reflect.apply(readdir, fs.promises, a)) as unknown;
  });
  m.clock.now = at(2);
  assert.deepEqual((await m.b.run()).missed.toSorted(), [
    WKSHT,
    'tide.102/product/notes/lec/',
  ]);
  assert.equal(n, 1);
  assert.deepEqual(all(m, '2027.01.02'), {...YOURS, [DONE]: 'newer'});
});

void test('what goes wrong in the night itself ends it', async t => {
  const m = made(t, {
    free: async () => {
      await Promise.resolve();
      throw failed('EIO');
    },
  });
  await assert.rejects(m.b.run(), /EIO/);
  assert.deepEqual(m.nights(), []);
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

void test('the folder that has the nights stays theirs, whatever is free beside it', async t => {
  const m = made(t);
  const theirs = path.join(m.backups, 'x.txt');
  fs.mkdirSync(m.backups);
  fs.writeFileSync(theirs, 'x');
  await m.b.run();
  fs.rmSync(m.backups, {recursive: true});
  const next = new Backup(m.about); // as the pane starts again
  assert.equal(next.at, path.join(m.own, 'study.pane.backups'));
  assert.deepEqual(await next.nights(), ['2027.01.01']);
});

void test('with the courses in the folder of OneDrive’s own program, the nights are in the pane’s own', async t => {
  const m = made(t);
  const own = folder(t); // the pane's own, which isn't in it
  // on Windows that's the same folder
  const cloud = process.platform === 'win32' ? m.own.toUpperCase() : m.own;
  const b = new Backup({...m.about, own, onedrive: [cloud]});
  assert.equal(b.at, path.join(own, 'backups'));
  await b.run();
  assert.deepEqual(await b.nights(), ['2027.01.01']);
  assert.equal(
    fs.readFileSync(path.join(b.at, '2027.01.01', WKSHT), 'utf8'),
    YOURS[WKSHT],
  );
  assert.ok(!fs.existsSync(m.backups), 'nothing is beside the courses');
  const beside = new Backup({...m.about, onedrive: [`${m.own}.2`, m.home]});
  assert.equal(beside.at, m.backups, 'a folder beside it, or in it, is fine');
  // the pane's own folder is in it too: then there's none, and the pane knows why
  const n = new Nightly(
    new Backup({...m.about, onedrive: [cloud]}),
    path.join(own, 'failed.json'),
    () => {},
  );
  await n.look();
  assert.match(n.trouble, /OneDrive/);
  assert.equal(n.copies, 'nowhere', 'and Settings is told that');
  assert.ok(!fs.existsSync(m.backups));
});

void test('the nights are beside the courses, and never in their folder', t => {
  const m = made(t);
  assert.equal(m.b.at, m.backups);
  // the courses are all of a disk: there's no place beside them
  const top = path.parse(m.home).root;
  assert.equal(new Backup({...m.about, home: top}).at, m.backups);
});

// ---- when

void test('it is made at the start when one is due, and then once a night', async t => {
  const m = made(t);
  let told = 0;
  const n = new Nightly(m.b, path.join(m.own, 'failed.json'), () => {
    told += 1;
  });
  assert.equal(n.stands, undefined);
  await n.look();
  assert.deepEqual(await m.b.nights(), ['2027.01.01']);
  assert.equal(n.stands?.made, at(1));
  assert.equal(told, 2, 'that there was none, and that there is one');
  for (const [hour, minute] of [
    [3, 0],
    [23, 59],
    [25, 59],
  ] as const) {
    m.clock.now = at(1, hour, minute);
    await n.look();
  }
  assert.deepEqual(await m.b.nights(), ['2027.01.01']);
  assert.equal(told, 2);
  m.clock.now = at(2, 2, 0);
  await n.look();
  assert.deepEqual(await m.b.nights(), ['2027.01.01', '2027.01.02']);
  assert.equal(n.stands?.made, at(2, 2, 0));
});

void test('after one that failed it waits an hour, and says what went wrong', async t => {
  let tries = 0;
  let free = 0;
  const m = made(t, {
    free: async () => {
      await Promise.resolve();
      tries += 1;
      return free;
    },
  });
  const keep = path.join(m.own, 'failed.json');
  const n = new Nightly(m.b, keep, () => {});
  await n.look();
  assert.equal(tries, 1);
  assert.match(n.trouble, /enough free space/);
  assert.equal(n.stands, null);
  assert.equal(n.copies, null, 'there is a place, and none in it yet');
  const full = new Nightly(m.b, m.home, () => {}); // a folder: it can't be written
  await full.look();
  await full.look();
  assert.equal(tries, 2, 'also where that it failed can not be written down');
  tries = 1;
  free = 5e9;
  m.clock.now += AGAIN - 1;
  await n.look();
  assert.equal(tries, 1, 'not within the hour');
  await new Nightly(m.b, keep, () => {}).look();
  assert.equal(tries, 1, 'nor by a pane that is started again meanwhile');
  m.clock.now += 1;
  await n.look();
  assert.deepEqual(await m.b.nights(), ['2027.01.01']);
  assert.equal(n.trouble, '');
});

void test("the device's log hears of one that failed, what one missed, and that it works again", async t => {
  let free = 0;
  let locked = [WKSHT];
  const m = made(t, {
    free: async () => {
      await Promise.resolve();
      return free;
    },
    read: from => {
      if (locked.some(p => from.endsWith(path.basename(p)))) {
        throw failed('EBUSY');
      }
      return fs.readFileSync(from);
    },
  });
  const heard: string[][] = [];
  const n = new Nightly(m.b, path.join(m.own, 'failed.json'), () => {}, {
    failed: (what, reason) => {
      heard.push([what, reason]);
    },
    worked: what => {
      heard.push([what]);
    },
  });
  await n.look();
  assert.match(String(heard[0]), /^nightly copy,.*enough free space/);
  free = 5e9;
  m.clock.now += AGAIN;
  await n.look();
  assert.deepEqual(heard[1], ['nightly copy', `missed 1: ${WKSHT}`]);
  locked = [];
  m.clock.now += AGAIN;
  await n.look();
  assert.deepEqual(heard.slice(2), [['nightly copy']]);
});

void test('what was missed is told, and filled in an hour later: no second night, and no older one goes', async t => {
  let locked = [WKSHT];
  const m = made(t, {
    read: from => {
      if (locked.some(p => from.endsWith(path.basename(p)))) {
        throw failed('EBUSY');
      }
      return fs.readFileSync(from);
    },
  });
  const keep = path.join(m.own, 'failed.json');
  const says: Array<number | undefined> = [];
  const pane = () => {
    const its: Nightly = new Nightly(m.b, keep, () => {
      says.push(its.copies === 'nowhere' ? undefined : its.copies?.missed);
    });
    return its;
  };
  locked = [];
  await pane().look();
  locked = [WKSHT, NOTES];
  m.put(WKSHT, 'newer');
  m.put(NOTES, 'newer notes');
  m.clock.now = at(2);
  const n = pane();
  await n.look();
  assert.deepEqual(n.missed.toSorted(), [WKSHT, NOTES]);
  assert.deepEqual(counted(n), [2, 0]);
  assert.match(n.trouble, /2 /);
  assert.equal(m.read('2027.01.02', WKSHT), YOURS[WKSHT]);
  locked = [NOTES];
  m.clock.now += AGAIN - 1;
  await n.look();
  assert.equal(m.read('2027.01.02', WKSHT), YOURS[WKSHT], 'not yet');
  m.clock.now += 1;
  const again = pane(); // closing the window started the pane again
  await again.look();
  assert.equal(m.read('2027.01.02', WKSHT), 'newer');
  assert.equal(m.read('2027.01.02', NOTES), YOURS[NOTES]);
  assert.equal(m.read('2027.01.01', WKSHT), YOURS[WKSHT], 'the one before');
  assert.deepEqual(again.missed, [NOTES]);
  locked = [];
  m.clock.now += AGAIN;
  await again.look();
  assert.equal(m.read('2027.01.02', NOTES), 'newer notes');
  assert.deepEqual([again.missed, again.trouble], [[], '']);
  const changes = says.filter((x, i) => x !== says[i - 1]);
  assert.deepEqual(changes, [0, 2, 1, 0], 'Settings is told each time');
  assert.deepEqual(m.nights(), ['2027.01.01', '2027.01.02']);
  assert.equal((await m.b.stands())?.made, at(2), 'made when it was made');
  const was = ino(m.in('2027.01.02', NOTES));
  m.put(NOTES, 'the next day');
  m.clock.now += AGAIN;
  await again.look();
  assert.equal(
    ino(m.in('2027.01.02', NOTES)),
    was,
    'nothing is missed anymore',
  );
});

void test('filling in goes on past a file that a program has open in the night', async t => {
  let isLocked = true;
  const m = made(t, {
    read: from => {
      if (isLocked && from.endsWith('.pdf')) throw failed('EBUSY');
      return fs.readFileSync(from);
    },
  });
  isLocked = false;
  await m.b.run();
  isLocked = true;
  m.put(WKSHT, 'newer');
  m.put(NOTES, 'newer notes');
  m.clock.now = at(2);
  assert.equal((await m.b.run()).missed.length, 3);
  isLocked = false;
  // Windows refuses to replace a file that's open
  let open = m.in('2027.01.02', WKSHT);
  const {rename} = fs.promises;
  t.mock.method(fs.promises, 'rename', async (from: string, to: string) => {
    if (to === open) throw failed('EPERM');
    await rename(from, to);
  });
  assert.deepEqual((await m.b.fill()).missed, [WKSHT]);
  assert.deepEqual(await m.b.missed(), [WKSHT], 'it is written down');
  assert.equal(m.read('2027.01.02', NOTES), 'newer notes');
  assert.equal(m.read('2027.01.02', WKSHT), YOURS[WKSHT]);
  open = '';
  assert.deepEqual((await m.b.fill()).missed, []);
  assert.equal(m.read('2027.01.02', WKSHT), 'newer');
  assert.deepEqual(m.nights(), ['2027.01.01', '2027.01.02']);
});

void test('a folder that was missed is filled in too', async t => {
  const m = made(t);
  const folderOf = 'tide.102/product/notes/';
  let isClosed = true;
  const {readdir} = fs.promises;
  t.mock.method(fs.promises, 'readdir', async (...a: unknown[]) => {
    if (isClosed && a[0] === path.join(m.home, folderOf.slice(0, -1))) {
      throw failed('EPERM');
    }
    return (await Reflect.apply(readdir, fs.promises, a)) as unknown;
  });
  const n = new Nightly(m.b, path.join(m.own, 'failed.json'), () => {});
  await n.look();
  assert.deepEqual(n.missed, [folderOf]);
  assert.deepEqual(counted(n), [0, 1], 'a folder, and no file');
  assert.ok(!fs.existsSync(m.in('2027.01.01', NOTES)));
  isClosed = false;
  const course = path.join(m.home, 'tide.102');
  fs.renameSync(course, `${m.own}/away`);
  m.clock.now += AGAIN;
  await n.look();
  assert.deepEqual(n.missed, [folderOf], 'not while its course is gone');
  fs.renameSync(`${m.own}/away`, course);
  m.clock.now += AGAIN;
  await n.look();
  assert.deepEqual(n.missed, []);
  assert.deepEqual(all(m, '2027.01.01'), YOURS);
});

void test('when a night was made is what the pane wrote down, and one that is later than tonight says nothing', async t => {
  const m = made(t);
  m.clock.now = new Date(2031, 5, 1, 3).getTime(); // a clock that was ahead
  await m.b.run();
  m.clock.now = at(1);
  assert.equal(await m.b.stands(), null);
  await m.b.run();
  const late = m.in('2031.06.01', WKSHT);
  assert.notEqual(ino(m.in('2027.01.01', WKSHT)), ino(late), 'nor is it used');
  fs.writeFileSync(m.in('2027.01.01', 'put.in.by.someone.txt'), 'x');
  fs.utimesSync(m.in('2027.01.01', ''), at(20) / 1000, at(20) / 1000);
  assert.equal((await m.b.stands())?.made, at(1));
  m.clock.now = at(2);
  await m.b.run();
  assert.equal((await m.b.stands())?.made, at(2));
  assert.ok(m.nights().includes('2031.06.01'), 'it is not removed either');
});

void test('a clock that is behind for once changes no night', async t => {
  const only = 'kite.101/product/notes/lec/2027.01.03/only.notes.md';
  for (const behind of [
    new Date(2020, 0, 1, 3).getTime(), // as from an empty battery
    at(2, 23), // three hours to the west, when it's 2:00 here
  ]) {
    const m = made(t);
    m.put(only, 'only in the nights');
    const look = async (now: number) => {
      m.clock.now = now;
      // as the pane starts again
      await new Nightly(m.b, path.join(m.own, 'failed.json'), () => {}).look();
    };
    for (const day of [1, 2, 3]) await look(at(day));
    const nights = ['2027.01.01', '2027.01.02', '2027.01.03'];
    const were = nights.map(night => all(m, night));
    fs.rmSync(path.join(m.home, only)); // the nights have it, and nothing else
    m.put(WKSHT, 'newer');
    await look(behind);
    await look(at(3, 5));
    assert.deepEqual(
      nights.map(night => all(m, night)),
      were,
      new Date(behind).toString(),
    );
  }
});

void test('what the pane saves while it is being copied is saved: the copy never has it open then', async t => {
  const m = made(t);
  const f = path.join(m.home, WKSHT);
  fs.writeFileSync(f, Buffer.alloc(3e6, 'x')); // so that reading it takes a while
  let going = true;
  let saved = 0;
  // as the pane does, at each turn it gets. whole() throws if it can't
  const saves = (async () => {
    // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- it's over once the nights are made
    while (going) {
      whole(f, Buffer.alloc(3e6, String(saved % 10)));
      saved += 1;
      await new Promise<void>(resolve => {
        setImmediate(resolve);
      });
    }
  })();
  try {
    await m.b.run();
    m.clock.now = at(2);
    await m.b.run(); // and where each is compared with the last night's
  } finally {
    going = false;
    await saves;
  }
  assert.ok(saved > 5, String(saved));
  for (const night of await m.b.nights()) {
    const copy = fs.readFileSync(path.join(m.b.at, night, WKSHT));
    assert.equal(copy.length, 3e6);
    assert.ok(copy.equals(Buffer.alloc(3e6, copy.subarray(0, 1))), 'whole');
  }
});

/** Your progress in the courses' folder, and a disk that waits this long. */
function saving(t: TestContext, m: Made, wait: (f: string) => Promise<void>) {
  const top = path.join(m.home, 'study.pane/cloud.sync/progress');
  const {open} = fs.promises;
  t.mock.method(fs.promises, 'open', async (...a: Parameters<typeof open>) => {
    const file = await open(...a);
    const sync = file.sync.bind(file);
    file.sync = async () => {
      await wait(String(a[0]));
      await sync();
    };
    return file;
  });
  const its = 'study.pane/cloud.sync/progress/devices/pc/kite.101.json';
  return {
    p: new Progress(top, 'pc'),
    its,
    /** The newest vid in this night's copy. It throws when that's half a file. */
    last: (night: string) => {
      const text = m.read(night, its);
      const {items} = readOwn<{items: object}>(text);
      return Math.max(...Object.keys(items).map(k => Number(k.slice(4))));
    },
  };
}

void test('a night made while the disk takes what the pane saves has it whole: as before, or as it is now', async t => {
  const m = made(t);
  const waits: Array<[file: string, go: () => void]> = [];
  let isHeld = false;
  const {p, its, last} = saving(t, m, async f => {
    if (!isHeld || !f.startsWith(path.join(m.home, its))) return;
    await new Promise<void>(resolve => {
      waits.push([f, resolve]);
    });
  });
  const next = async () => {
    while (!waits.length) {
      await new Promise<void>(resolve => {
        setImmediate(resolve);
      });
    }
    return waits.splice(0)[0] ?? assert.fail();
  };
  p.change('kite.101', 'vid:1', {done: 'x'});
  assert.deepEqual(await p.save(), []);
  isHeld = true;
  p.change('kite.101', 'vid:2', {done: 'x'});
  let isSaid = false;
  const over = (async () => {
    await p.save();
    isSaid = true;
  })();
  const [, moves] = await next(); // what's in it is waited for
  const one = await m.b.run();
  assert.deepEqual([last(one.night), one.missed, isSaid], [1, [], false]);
  moves();
  const [, named] = await next(); // and here its name
  m.clock.now = at(2);
  const two = await m.b.run();
  assert.deepEqual([last(two.night), two.missed, isSaid], [2, [], false]);
  named();
  await over;
  for (const night of await m.b.nights()) {
    const names = Object.keys(all(m, night));
    assert.ok(!names.some(f => f.includes('.tmp')), 'nothing that is halfway');
  }
});

void test('a night never has an older one than the pane said was saved by the time that it was read', async t => {
  let said = 0;
  const least: number[] = [];
  let its = '';
  const m = made(t, {
    read: f => {
      if (its && f.endsWith(path.normalize(its))) least.push(said);
      return fs.readFileSync(f);
    },
  });
  let n = 0;
  const pane = saving(t, m, async () => {
    n += 1;
    for (let k = n % 7; k > 0; k--) {
      await new Promise<void>(resolve => {
        setImmediate(resolve);
      });
    }
  });
  ({its} = pane);
  const {p, last} = pane;
  let going = true;
  let did = 0;
  const change = async () => {
    did += 1;
    const now = did;
    p.change('kite.101', `vid:${now}`, {done: 'x'.repeat(5000)});
    assert.deepEqual(await p.save(), []);
    said = Math.max(said, now);
  };
  await change();
  const saves = (async () => {
    // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- it's over once the nights are made
    while (going) await change();
  })();
  const had: number[] = [];
  try {
    for (let day = 1; day <= 12; day++) {
      m.clock.now = at(day);
      const {night, missed} = await m.b.run();
      assert.deepEqual(missed, []);
      had.push(last(night));
    }
  } finally {
    going = false;
    await saves;
  }
  assert.equal(least.length, 12, 'each was read once');
  for (const [k, has] of had.entries()) {
    assert.ok(has >= (least[k] ?? Infinity), `${has} of ${least[k]}`);
  }
  assert.ok(said > 12, 'it saved all the while');
});

void test('what shows as saved, and only waits on this computer, is in the night, or it says that it is missed', async t => {
  const C = 'kite.101';
  let p: Progress | null = null;
  const m = made(t, {
    first: async () => {
      await p?.save();
      return p?.late(m.home) ?? [];
    },
  });
  const pane = new Progress(
    path.join(m.home, 'study.pane/cloud.sync/progress'),
    'pc',
  );
  p = pane;
  for (const k of Object.values(pane.kept)) k.keepIn(m.own);
  const note = async (html: string, n: number) =>
    pane.kept.notes.keep(C, {
      key: 'lec/2027-01-19',
      last: n - 1,
      note: {html, at: n, saw: {}},
    });
  const its = `study.pane/cloud.sync/progress/devices/pc/${C}.notes.json`;
  assert.equal(await note('one', 1), '', 'the page says Saved');
  const one = await m.b.run();
  assert.match(m.read(one.night, its), /"html": "one"/);
  assert.deepEqual(one.missed, []);
  // its file can't be written: the night has the one before, and says so
  const {renameSync} = fs;
  const locked = t.mock.method(fs, 'renameSync', (a: string, b: string) => {
    if (b.endsWith(path.normalize(its))) throw failed('EBUSY');
    renameSync(a, b);
  });
  assert.equal(await note('two', 2), '');
  m.clock.now = at(2);
  const two = await m.b.run();
  assert.match(m.read(two.night, its), /"html": "one"/);
  assert.deepEqual([two.missed, await m.b.missed()], [[its], [its]]);
  assert.deepEqual((await m.b.fill()).missed, [its], 'still');
  locked.mock.restore();
  assert.deepEqual((await m.b.fill()).missed, []);
  assert.match(m.read(two.night, its), /"html": "two"/);
  assert.match(m.read(one.night, its), /"html": "one"/);
});

void test('the files that the last copy missed are still told while tonight’s fails as a whole', async t => {
  let free = 5e9;
  let locked = '';
  const m = made(t, {
    free: async () => {
      await Promise.resolve();
      return free;
    },
    read: from => {
      if (locked && from.endsWith(locked)) throw failed('EBUSY');
      return fs.readFileSync(from);
    },
  });
  const keep = path.join(m.own, 'failed.json');
  const missed = (n: Nightly) =>
    n.copies === 'nowhere' ? undefined : n.copies?.missed;
  locked = path.basename(WKSHT);
  await new Nightly(m.b, keep, () => {}).look();
  // the next night: a new file, and no room for it
  m.clock.now = at(2);
  locked = '';
  free = 0;
  m.put(NOTES, 'newer notes');
  const n = new Nightly(m.b, keep, () => {});
  await n.look();
  assert.match(n.trouble, /enough free space/);
  assert.deepEqual(m.nights(), ['2027.01.01']);
  assert.equal(missed(n), 1);
  const again = new Nightly(m.b, keep, () => {}); // not tried again yet
  await again.look();
  assert.equal(missed(again), 1);
  free = 5e9;
  m.clock.now += AGAIN;
  await again.look();
  assert.equal(missed(again), 0, 'and no longer once one has all of them');
});

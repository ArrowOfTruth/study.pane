// This computer's log of what went wrong (apps/windows/device.log.ts): what's in
// a line and what never is, and where it goes. All in throwaway folders.
import test from 'node:test';
import type {TestContext} from 'node:test';
import cp from 'node:child_process';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {
  DeviceLog,
  MOST,
  ROOM,
  clean,
  lineOf,
  where,
  why,
} from '../../../apps/windows/device.log.ts';
import type {About} from '../../../apps/windows/device.log.ts';
import {PANE, assert, folder, fs, path} from '../../helpers/unit.kit.ts';

/** A log in a folder of its own, and what's in its files. */
function made(t: TestContext, more: Partial<About> = {}) {
  const at = folder(t);
  const logs = path.join(at, 'logs');
  const own = path.join(at, 'own');
  const about: About = {logs, own, device: 'my.pc', version: '1', ...more};
  /** The lines of this computer's months, without when they were written. */
  const lines = () => {
    const dir = path.join(logs, 'my.pc');
    return fs
      .globSync('*.txt', {cwd: dir})
      .toSorted()
      .flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n'))
      .filter(Boolean)
      .map(l => l.split(' | ').slice(2).join(' | '));
  };
  return {at, logs, own, about, lines, log: new DeviceLog(about)};
}
/** A disk with this much room. */
const full = (bytes: number) => {
  const its = fs.statfsSync(PANE);
  its.bavail = bytes;
  its.bsize = 1;
  return () => its;
};

void test('a line has when, the version, what kind it is, and its words, on one line', () => {
  const at = new Date(2027, 2, 9, 9, 24, 2);
  const its = lineOf(at, '2027.03.05', 'sync failed', 'one\r\n\ttwo');
  assert.match(
    its,
    /^2027\.03\.09 09:24:02 [+-]\d{4} \| 2027\.03\.05 \| sync failed \| one two$/,
  );
  assert.equal(lineOf(at, '1', 'x', 'a word '.repeat(1000)).length, 2000);
});

// what's made up here has the form of each of the pane's own secrets
for (const words of [
  'PUT https://up.example.com/rup/SECRET1x?tempauth=SECRET2 failed',
  'https://SECRET1x:SECRET2@example.test/drive',
  'the answer was refresh_token=SECRET1x&scope=all',
  '{"access_token":"SECRET1x"}',
  'Authorization: Bearer SECRET1x',
  'the password: SECRET1x',
  'M.C5SECRET_BAY.0.U.-CabcdEFGH1234abcdEFGH1234',
  'eyJ0eXAiOiJKV1QiLCJhSECRET1.eyJhdWQiOiIwMDAwMDAw',
  'signed in as SECRET1x@example.test',
]) {
  void test(`a key, a sign-in, or an account's name is left out: ${words}`, () => {
    assert.ok(!clean(words).includes('SECRET'), clean(words));
  });
}
void test('your own folder is left out, and a file in the courses stays', () => {
  const home = os.homedir();
  for (const x of [home, home.replaceAll('\\', '/'), home.toUpperCase()]) {
    assert.equal(
      clean(`open '${x}/study.pane/a.txt'`),
      "open '~/study.pane/a.txt'",
    );
  }
  assert.equal(
    clean(String.raw`open 'D:\Users\someone\a.txt'`),
    String.raw`open '~\a.txt'`,
  );
  const wksht =
    'kite.101/product/wkshts/lec/ch.18/kite.101.ch.18.lark.wksht.pdf';
  assert.equal(clean(wksht), wksht);
  const key = '0123456789abcdef'.repeat(4);
  assert.equal(
    clean(`the link's ${key} is old`),
    "the link's (left out) is old",
  );
});

void test("an error is told by its kind and its place, and only the system's own is quoted", () => {
  const typed = 'what I typed\n    at typed (typed.ts:1:1)';
  let json: unknown;
  try {
    JSON.parse('what I typed');
  } catch (e) {
    json = e;
  }
  for (const e of [new TypeError(typed), json]) {
    for (const its of [where(e), why(e)]) {
      assert.match(its, /^(Type|Syntax)Error at .*\(device\.log\.ts:\d+\)/);
      assert.ok(!its.includes('typed'), its);
    }
  }
  assert.equal(where('what I typed'), 'a string was thrown');
  assert.equal(why(new Error('The disk is full.'), true), 'The disk is full.');
  assert.throws(
    () => fs.readFileSync('gone.txt'),
    (e: unknown) => {
      assert.match(
        why(e),
        /^ENOENT: no such file or directory, open '.*gone\.txt'$/,
      );
      return true;
    },
  );
});

void test('what fails again and again is one line for each reason, and one when it works', async t => {
  const {log, lines} = made(t);
  log.worked('sync');
  for (const mb of [12, 13, 14]) log.failed('sync', `no room for ${mb} MB`);
  log.failed('sync', 'offline');
  log.failed('sync', 'no room for 15 MB');
  log.worked('sync');
  log.worked('sync');
  log.failed('save', 'EBUSY', 'kite.101.json');
  await log.done();
  assert.deepEqual(lines(), [
    'sync failed | no room for 12 MB',
    'sync failed | offline',
    'sync works again | after 5 that failed',
    'save failed | kite.101.json: EBUSY',
  ]);
});

void test('what ended the pane is in a file at once, and in the log after the next start', async t => {
  const {log, lines, about, own} = made(t);
  log.crashed(new RangeError('what I typed'));
  // the pane ends here: what was to come after that never does
  const text = fs.readFileSync(path.join(own, 'log.crash.txt'), 'utf8');
  assert.match(text, /\| crash \| RangeError at .*\n$/);
  await log.done();
  fs.rmSync(path.join(about.own, '..', 'logs'), {recursive: true});
  fs.writeFileSync(path.join(own, 'log.crash.txt'), text);
  const next = new DeviceLog(about);
  next.begin();
  await next.done();
  assert.match(lines().join('\n'), /^crash \| RangeError at .*$/);
  assert.deepEqual(fs.readdirSync(own), []);
});

void test('the folder for what syncs can be missing: then lines wait, and go there later', async t => {
  const {about, lines, logs} = made(t);
  const early = new DeviceLog({...about, logs: null});
  early.say('kind', 'one');
  early.crashed(new Error('two'));
  await early.done();
  assert.ok(!fs.existsSync(logs));
  const log = new DeviceLog(about);
  log.begin();
  log.begin();
  await log.done();
  assert.deepEqual(
    lines().map(l => l.split(' at ')[0]),
    ['kind | one', 'crash | Error'],
  );
  assert.deepEqual(fs.readdirSync(about.own), []);
});

/** A program that begins a log, and then has this go wrong. What it said. */
function ends(t: TestContext, wrong: string) {
  const {about, own} = made(t);
  const code = `import {DeviceLog} from ${JSON.stringify(
    pathToFileURL(path.join(PANE, 'apps/windows/device.log.ts')).href,
  )};
    new DeviceLog(${JSON.stringify({...about, logs: null})}).begin();
    setTimeout(() => { ${wrong} }, 20);`;
  const its = cp.spawnSync(
    process.execPath,
    // as Electron has it: a promise that nobody waits for is only warned of
    ['--unhandled-rejections=warn', '--input-type=module', '-e', code],
    {encoding: 'utf8'},
  );
  const read = (f: string) => {
    const at = path.join(own, `log.${f}.txt`);
    return fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : '';
  };
  return {status: its.status, said: its.stderr, crash: read('crash')};
}
void test('an error that nobody catches is in the log, and ends the program as it would', t => {
  const its = ends(t, "throw new RangeError('what I typed')");
  assert.equal(its.status, 1);
  assert.match(its.said, /RangeError: what I typed/);
  assert.match(its.crash, /\| crash \| RangeError at .*\n$/);
  assert.ok(!its.crash.includes('typed'));
});
void test('a promise that fails with nobody waiting for it is too, and ends nothing', t => {
  const its = ends(
    t,
    "Promise.reject(new TypeError('what I typed')); setTimeout(() => process.exit(7), 200);",
  );
  assert.equal(its.status, 7);
  assert.match(its.said, /what I typed/);
  assert.match(
    its.crash,
    /^[^\n]*\| crash \| TypeError, nobody waited for it, at [^\n]*\n$/,
  );
  assert.ok(!its.crash.includes('typed'));
});

void test('the same error again and again is one line', async t => {
  const {log, lines} = made(t);
  for (let n = 0; n < 5; n++) log.crashed(new Error('again'));
  await log.done();
  assert.equal(lines().length, 1);
});

void test('a line that was cut off leaves the next one whole', async t => {
  const {log, logs, lines} = made(t);
  log.say('kind', 'one');
  await log.done();
  const [f = ''] = fs.globSync(path.join(logs, 'my.pc', '*.txt'));
  fs.appendFileSync(f, '2027.03.09 09:0');
  log.say('kind', 'two');
  await log.done();
  assert.deepEqual(lines(), ['kind | one', '', 'kind | two']);
});

void test("a day's last line says that it's full", async t => {
  const {log, lines} = made(t);
  for (let n = 1; n <= MOST + 5; n++) log.say('kind', String(n));
  await log.done();
  const all = lines();
  assert.equal(all.length, MOST);
  assert.equal(all.at(-2), `kind | ${MOST - 1}`);
  assert.equal(all.at(-1), 'full | 300 lines today: no more until tomorrow');
});

void test('with little room, what you write gets all of it, and the log has its lines after', async t => {
  const {log, lines, own} = made(t);
  const room = t.mock.method(fs, 'statfsSync', full(ROOM - 1));
  log.failed('save', 'ENOSPC', 'kite.101.json');
  log.crashed(new Error('no room'));
  await log.done();
  assert.deepEqual([lines(), fs.readdirSync(own)], [[], []]);
  room.mock.mockImplementation(full(2 * ROOM));
  log.worked('save', 'kite.101.json');
  await log.done();
  assert.deepEqual(lines(), [
    'save failed | kite.101.json: ENOSPC',
    'save works again | kite.101.json: after 1 that failed',
  ]);
});

void test('a disk that takes only a part of a line has nothing of it, and all of it later', async t => {
  const {log, lines} = made(t);
  log.say('kind', 'one');
  await log.done();
  const {appendFile} = fs.promises;
  const append = t.mock.method(fs.promises, 'appendFile', async (f: string) => {
    await appendFile(f, '2027.03');
    throw Object.assign(new Error('no space'), {code: 'ENOSPC'});
  });
  t.mock.method(console, 'warn', () => {});
  log.say('kind', 'two');
  await log.done();
  assert.deepEqual(lines(), ['kind | one']);
  append.mock.restore();
  log.say('kind', 'three');
  await log.done();
  assert.deepEqual(lines(), ['kind | one', 'kind | two', 'kind | three']);
});

void test("old months go, of every device, but never one of a device's last three, or anything else", async t => {
  const {log, logs} = made(t);
  const put = (device: string, ...names: string[]) => {
    fs.mkdirSync(path.join(logs, device), {recursive: true});
    for (const n of names) fs.writeFileSync(path.join(logs, device, n), 'x\n');
  };
  put(
    'my.pc',
    '2026.11.txt',
    '2026.12.txt',
    '2027.01.txt',
    '2027.02.txt',
    '2027.03.txt',
  );
  put(
    'tab',
    '2026.01.txt',
    '2026.02.txt',
    '2026.03.txt',
    '2026.04.txt',
    '2025.notes.txt',
    '2026.04.json',
  );
  put('off.for.long', '2024.01.txt', '2024.02.txt', '2024.03.txt');
  fs.writeFileSync(path.join(logs, '2020.01.txt'), 'x\n');
  await log.clear(new Date(2027, 2, 9));
  const left = fs
    .globSync('**/*.*', {cwd: logs, withFileTypes: true})
    .filter(f => f.isFile())
    .map(f => `${path.basename(f.parentPath)}/${f.name}`)
    .toSorted();
  assert.deepEqual(left, [
    'logs/2020.01.txt',
    'my.pc/2027.01.txt',
    'my.pc/2027.02.txt',
    'my.pc/2027.03.txt',
    'off.for.long/2024.01.txt',
    'off.for.long/2024.02.txt',
    'off.for.long/2024.03.txt',
    'tab/2025.notes.txt',
    'tab/2026.02.txt',
    'tab/2026.03.txt',
    'tab/2026.04.json',
    'tab/2026.04.txt',
  ]);
  // a clock that's years ahead takes none of the last three
  await log.clear(new Date(2040, 1, 1));
  assert.equal(fs.readdirSync(path.join(logs, 'my.pc')).length, 3);
});

// The study pane's tests, on six made-up courses (made_up.py). They use
// progress folders of their own and never touch yours.
//   python tests/run.py unit
//     every part's own rules, from unit/ (a second)
//   python tests/run.py windows
//     and the pane itself, with hidden windows (about two minutes)
//   python tests/run.py windows list books
//     only these, from windows/
//   python tests/run.py windows --changed
//     only those whose own part of the pane changed since they passed last
//     (covers.py)
//   python tests/run.py windows hotkeys
//     presses a real key, so only when you name it
//   python tests/run.py windows --left
//     only those that haven't passed yet on the pane as it is: what a release
//     still asks for
// In a copy for working on the code, how each one went is written down as soon
// as it has ended: a release goes by that (tests/helpers/passed_tests.py). One that fails
// runs once more at the end, by itself. If it passes then, that counts, and
// it's named: it can be a fault that shows only now and then. Run it all after
// changing the pane, or getting another version of Electron. Pictures and logs
// go in the folder it names.
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DEV, PANE, PROGRAM} from '../../apps/windows/where.js';

const TESTS = path.resolve(import.meta.dirname, '..');
// or another one
const EXE = process.env.STUDY_PANE_EXE || path.join(PROGRAM, 'study.pane.exe');
// shown for real, but see-through: hidden windows have no place
const REAL = {places: true};
// vids don't start by themselves
const PAUSED = {
  focus: true,
  keys: true,
  places: true,
  slides: true,
  hotkeys: true,
};
// again in the same folder, as a new start
const TWICE = {places: true, setup: true, syncing: true};
// what that new start is given: here, to sync without a window
const ARGS = {syncing: ['--syncing']};
const AT_ONCE = 3;
const LONGEST = 100; // tests side by side, and seconds for one

const made = cp.spawnSync(
  'python',
  [path.join(import.meta.dirname, 'made.up/made_up.py')],
  {
    encoding: 'utf8',
  },
);
if (made.status) {
  console.log(`The made-up courses could not be made.\n${made.stderr}`);
  process.exit(1);
}
// for everything started from here
process.env.STUDY_PANE_COURSES = made.stdout.trim();

const at = process.argv.indexOf('--windows');
const tested = (a, input) =>
  cp
    .spawnSync(
      'python',
      [path.join(PANE, 'tests/helpers/passed_tests.py'), a, 'windows'],
      {
        encoding: 'utf8',
        input,
      },
    )
    .stdout.trim();
// on GitHub's computers, in a file of results
const COUNTS = DEV || process.env.PANE_RESULTS;
const start0 = COUNTS && JSON.parse(tested('before'));
const tell = went =>
  COUNTS ? tested('went', JSON.stringify({before: start0, went})) : '';
let bad = cp.spawnSync(
  process.execPath,
  [
    '--test',
    ...['unit/pane', 'integration/syncing', 'performance/pane'].flatMap(
      folder =>
        fs
          .readdirSync(path.join(TESTS, folder))
          .filter(f => f.endsWith('.js'))
          .map(f => path.join(TESTS, folder, f)),
    ),
  ],
  {stdio: 'inherit'},
).status
  ? 1
  : 0;
const units = tell({unit: !bad});
if (at === -1) process.exit(bad);

// { its name: its file }
const files = Object.fromEntries(
  ['functional', 'performance', 'end.to.end'].flatMap(type =>
    fs
      .readdirSync(path.join(TESTS, type, 'windows'))
      .map(f => [f.replace(/\.js$/, ''), path.join(TESTS, type, 'windows', f)]),
  ),
);
const all = Object.keys(files).toSorted();
const covers = (a, input) =>
  cp.spawnSync('python', [path.join(import.meta.dirname, 'covers.py'), ...a], {
    encoding: 'utf8',
    input,
  }).stdout;
const before = JSON.parse(covers(['now', 'windows']));
const went = {};
const named = process.argv.slice(at + 1);
const usual = all.filter(n => n !== 'hotkeys');
const todo =
  named[0] === '--changed'
    ? usual.filter(n => before.due.includes(n))
    : named[0] === '--left'
      ? usual.filter(n => !start0 || start0.left.includes(n))
      : named.length
        ? named
        : usual;
if (!todo.length) {
  console.log(`\nWindows: nothing is left to run. ${units}`);
  process.exit(bad);
}
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.tests.'));
console.log(`\nWindows: ${todo.join(', ')}\nLogs and pictures: ${out}`);

const start = (name, again) =>
  new Promise(resolve => {
    const dir = path.join(out, name);
    const log = path.join(dir, again ? 'log2.txt' : 'log.txt');
    for (const d of ['cloud.sync/progress', 'local']) {
      fs.mkdirSync(path.join(dir, d), {recursive: true});
    }
    const env = {
      ...process.env,
      STUDY_PANE_TEST: path.join(import.meta.dirname, 'inside.the.pane.js'),
      STUDY_PANE_PROGRESS: path.join(dir, 'cloud.sync', 'progress'),
      STUDY_PANE_LOCAL: path.join(dir, 'local'),
      STUDY_PANE_DEVICE: 'test',
      STUDY_PANE_FOLLOW: `127.0.0.1:${47_410 + all.indexOf(name)}`,
      /* each its own, or one hears the others */ PT_CASE: files[name],
      PT_LOG: log,
      PT_MAX: String((LONGEST - 10) * 1000),
      PT_REAL: REAL[name] ? '1' : '0',
      PT_PLAY: PAUSED[name] ? '0' : '1',
      PT_AGAIN: again ? '1' : '0',
    };
    const p = cp.spawn(EXE, (again && ARGS[name]) || [], {
      env,
      stdio: 'ignore',
    });
    const stop = setTimeout(() => p.kill(), LONGEST * 1000);
    p.on('exit', code => {
      clearTimeout(stop);
      const lines = fs.existsSync(log)
        ? fs.readFileSync(log, 'utf8').trim().split('\n')
        : [];
      const wrong = lines.filter(l => l.includes('s FAIL '));
      const ok = lines.length && !wrong.length && code === 0;
      went[name] = Boolean(ok) && (!again || went[name]);
      console.log(
        `${ok ? 'PASS' : 'FAIL'} ${name}${again ? ' (new start)' : ''}: ${lines.length - wrong.length} of ${lines.length}${code ? `, ended with ${code}` : ''}`,
      );
      for (const l of wrong) {
        console.log(`     ${l.slice(0, 400)}`);
      }
      resolve();
    });
  });

let says = '';
const next = async () => {
  for (let n; (n = todo.shift());) {
    await start(n);
    if (TWICE[n]) await start(n, true);
    says = tell({[n]: went[n]});
  }
};
await Promise.all(Array.from({length: AT_ONCE}, next));
const failed = Object.keys(went).filter(n => !went[n]);
if (failed.length) {
  console.log(`Once more, one at a time: ${failed.join(', ')}`);
  fs.renameSync(out, `${out}.first`);
  fs.mkdirSync(out);
  todo.push(...failed);
  await next();
}
if (Object.values(went).includes(false)) bad = 1;
covers(
  ['passed', 'windows', ...Object.keys(went).filter(n => went[n])],
  JSON.stringify(before),
);
if (says) console.log(says);
process.exit(bad);

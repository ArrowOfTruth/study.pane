// The study pane's tests in JavaScript, on six made-up courses (made_up.py).
// They use progress folders of their own and never touch yours. run.py says
// which ones to run: a folder, such as functional/windows, or one test in it,
// such as functional/windows/notes.
//   python tests/run.py unit pane
//     without a window: every part's own rules (half a minute)
//   python tests/run.py functional windows
//     the pane itself, with hidden windows (about two minutes), and first all
//     the tests without one
//   python tests/run.py functional windows list books
//     only these, and the ones without a window
//   python tests/run.py local windows --changed
//     only those whose own part of the pane changed since they passed last
//     (covers.py)
//   python tests/run.py functional windows hotkeys
//     presses a real key, so only when you name it
//   python tests/run.py local windows --left
//     only those that haven't passed yet on the pane as it is: what a release
//     still asks for
// --just leaves out the ones without a window that weren't asked for.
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
import {readOwn, sure} from '../../apps/shared/rules/sure.ts';
import {DEV, PANE, PROGRAM} from '../../apps/windows/where.ts';

const TESTS = path.resolve(import.meta.dirname, '..');
// or another one
const EXE =
  process.env['STUDY_PANE_EXE'] || path.join(PROGRAM, 'study.pane.exe');
// shown for real, but see-through: hidden windows have no place, and a PDF in
// one can't be pressed
const REAL: Record<string, boolean> = {places: true, 'shut.in': true};
// vids don't start by themselves
const PAUSED: Record<string, boolean> = {
  focus: true,
  keys: true,
  places: true,
  slides: true,
  hotkeys: true,
};
// again in the same folder, as a new start
const TWICE: Record<string, boolean> = {
  places: true,
  setup: true,
  syncing: true,
};
// what that new start is given: here, to sync without a window
const ARGS: Record<string, string[]> = {syncing: ['--syncing']};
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
process.env['STUDY_PANE_COURSES'] = made.stdout.trim();

/**
 * { a test, as run.py names it: its file }, for each in a folder. None is a
 * fault: nothing would be tried.
 */
const inside = (folder: string) => {
  const names = fs
    .readdirSync(path.join(TESTS, folder))
    .filter(f => f.endsWith('.ts'));
  if (!names.length) throw new Error(`no tests found in ${folder}`);
  return names.map((f): [string, string] => [
    `${folder}/${f.replace(/\.ts$/, '')}`,
    path.join(TESTS, folder, f),
  ]);
};
const WITHOUT = Object.fromEntries(
  ['unit/pane', 'integration/syncing', 'performance/pane'].flatMap(folder =>
    inside(folder),
  ),
);
const WINDOWS = Object.fromEntries(
  ['functional/windows', 'performance/windows', 'end.to.end/windows'].flatMap(
    folder => inside(folder),
  ),
);
const args = process.argv.slice(2);
const has = (option: string) => args.includes(option);
const asked = args.filter(a => !a.startsWith('--'));
/** Those of these tests that are asked for, by their name or by their folder. */
const among = (its: Record<string, string>) =>
  Object.keys(its).filter(
    n => asked.includes(n) || asked.includes(path.posix.dirname(n)),
  );
const nothing = asked.filter(
  a =>
    ![WITHOUT, WINDOWS].some(its =>
      Object.keys(its).some(n => n === a || path.posix.dirname(n) === a),
    ),
);
if (nothing.length || !asked.length) {
  console.log(`No such test: ${nothing.join(', ')}`);
  process.exit(1);
}
const tested = (a: string, input?: string) =>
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
const COUNTS = DEV || process.env['PANE_RESULTS'];
/** What passed_tests.py knows of the pane as it is: left, not passed on it yet. */
const start0 = COUNTS && readOwn<{left: string[]}>(tested('before'));
const tell = (went: Record<string, boolean | undefined>) =>
  COUNTS ? tested('went', JSON.stringify({before: start0, went})) : '';
const windows = among(WINDOWS);
const without =
  windows.length && !has('--just') ? Object.keys(WITHOUT) : among(WITHOUT);
let bad =
  without.length &&
  cp.spawnSync(
    process.execPath,
    ['--test', ...without.map(n => sure(WITHOUT[n]))],
    {
      stdio: 'inherit',
    },
  ).status
    ? 1
    : 0;
// a release counts all of these as one test
const units =
  without.length === Object.keys(WITHOUT).length ? tell({unit: !bad}) : '';
if (!windows.length) process.exit(bad);

const short = (n: string) => path.posix.basename(n);
const files = Object.fromEntries(
  Object.entries(WINDOWS).map(([n, f]) => [short(n), f]),
);
const all = Object.keys(files).toSorted();
const covers = (a: string[], input?: string) =>
  cp.spawnSync('python', [path.join(import.meta.dirname, 'covers.py'), ...a], {
    encoding: 'utf8',
    input,
  }).stdout;
const before = readOwn<{due: string[]}>(covers(['now', 'windows']));
/** How each test that ran went. */
const went: Record<string, boolean> = {};
const todo = windows
  .filter(n => short(n) !== 'hotkeys' || asked.includes(n))
  .map(n => short(n))
  .filter(n => !has('--changed') || before.due.includes(n))
  .filter(n => !has('--left') || !start0 || start0.left.includes(n))
  .toSorted();
if (!todo.length) {
  console.log(`\nWindows: nothing is left to run. ${units}`);
  process.exit(bad);
}
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.tests.'));
console.log(`\nWindows: ${todo.join(', ')}\nLogs and pictures: ${out}`);

// oxlint-disable-next-line typescript/promise-function-async -- it's ended by hand, when the pane ends
const start = (name: string, again?: boolean) =>
  new Promise<void>(resolve => {
    const dir = path.join(out, name);
    const log = path.join(dir, again ? 'log2.txt' : 'log.txt');
    for (const d of ['cloud.sync/progress', 'local']) {
      fs.mkdirSync(path.join(dir, d), {recursive: true});
    }
    const env = {
      ...process.env,
      STUDY_PANE_TEST: path.join(import.meta.dirname, 'inside.the.pane.ts'),
      STUDY_PANE_PROGRESS: path.join(dir, 'cloud.sync', 'progress'),
      STUDY_PANE_LOCAL: path.join(dir, 'local'),
      STUDY_PANE_DEVICE: 'test',
      STUDY_PANE_FOLLOW: `127.0.0.1:${47_410 + all.indexOf(name)}`,
      /* each its own, or one hears the others */ PT_CASE: sure(files[name]),
      PT_LOG: log,
      PT_MAX: String((LONGEST - 10) * 1000),
      PT_REAL: REAL[name] ? '1' : '0',
      PT_PLAY: PAUSED[name] ? '0' : '1',
      PT_AGAIN: again ? '1' : '0',
    };
    // its folder from the very start, not only once main.ts says so
    // (own.folder.ts)
    const own = `--user-data-dir=${env.STUDY_PANE_LOCAL}`;
    const p = cp.spawn(EXE, [own, ...((again && ARGS[name]) || [])], {
      env,
      stdio: 'ignore',
    });
    const stop = setTimeout(() => {
      p.kill();
    }, LONGEST * 1000);
    p.on('exit', code => {
      clearTimeout(stop);
      const lines = fs.existsSync(log)
        ? fs.readFileSync(log, 'utf8').trim().split('\n')
        : [];
      const wrong = lines.filter(l => l.includes('s FAIL '));
      const ok = lines.length && !wrong.length && code === 0;
      went[name] = Boolean(ok) && (!again || !!went[name]);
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

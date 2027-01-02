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
//   python tests/run.py functional windows hotkeys
//     presses a real key, so only when you name it
//   python tests/run.py local windows --left
//     only those that haven't passed yet on the pane as it is: what a release
//     still asks for
// --just leaves out the ones without a window that weren't asked for.
// In a copy for working on the code, how each one went is written down as soon
// as it has ended: a release goes by that (tests/helpers/passed_tests.py). One that fails
// runs once more at the end, by itself. If it passes then, that counts, and
// it's named: it can be a fault that shows only now and then. What a failed try
// leaves behind is kept in a folder of its own (failures.py). Run it all after
// changing the pane, or getting another version of Electron. Pictures and logs
// go in the folder it names (run.folder.ts). A test that passed leaves nothing
// there, and one that failed only what's kept of it. On GitHub's computers all
// of it stays, since the readme's pictures are picked out of it afterwards.
import cp from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {hasFields, readOwn, sure} from '../../apps/shared/rules/sure.ts';
import {DEV, PANE, PROGRAM} from '../../apps/windows/where.ts';
import {RunFolder, hasCourses, remove} from './run.folder.ts';
import {passed} from './taken.ts';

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
// seconds for one without a window. The longest took 47, with the processor full
const UNSEEN = 240;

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
 * A OneDrive that isn't there: each test's pane is signed out, wherever it runs.
 * Without it, one that's worked on (DEV) syncs nothing and says nothing of it,
 * and one on GitHub's computers says it's signed out. A test that signs in has
 * a stand-in of its own.
 */
const NOWHERE = JSON.stringify({
  login: 'http://127.0.0.1:9',
  files: 'http://127.0.0.1:9',
});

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
/** Whether what passed stays: that computer is gone after the run anyway. */
const KEEPS = !!process.env['GITHUB_ACTIONS'];
/** All that this run makes. */
const run = new RunFolder(os.tmpdir(), PANE);
for (const name of ['TMP', 'TEMP', 'TMPDIR']) process.env[name] = run.temp;
/** End, and clear up. */
const end = (code: number): never => {
  if (!KEEPS) run.end();
  process.exit(code);
};
const windows = among(WINDOWS);
const without =
  windows.length && !has('--just') ? Object.keys(WITHOUT) : among(WITHOUT);
/** Where to write down which of these ran, for every_test.py. */
const RAN = process.env['PANE_RAN'];
const reports = RAN
  ? [
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=junit',
      `--test-reporter-destination=${path.join(RAN, `pane.${process.pid}.xml`)}`,
    ]
  : [];
let bad =
  without.length &&
  cp.spawnSync(
    process.execPath,
    [
      `--import=${pathToFileURL(path.join(import.meta.dirname, 'always.ends.ts')).href}`,
      '--test',
      `--test-timeout=${UNSEEN * 1000}`,
      ...reports,
      ...without.map(n => sure(WITHOUT[n])),
    ],
    {
      stdio: 'inherit',
      env: {...process.env, PANE_TEST_LONGEST: String(UNSEEN)},
    },
  ).status
    ? 1
    : 0;
// a release counts all of these as one test
const units =
  without.length === Object.keys(WITHOUT).length ? tell({unit: !bad}) : '';
if (!windows.length) end(bad);

const short = (n: string) => path.posix.basename(n);
const files = Object.fromEntries(
  Object.entries(WINDOWS).map(([n, f]) => [short(n), f]),
);
const all = Object.keys(files).toSorted();
/** How each test that ran went. */
const went: Record<string, boolean> = {};
const todo = windows
  .filter(n => short(n) !== 'hotkeys' || asked.includes(n))
  .map(n => short(n))
  .filter(n => !has('--left') || !start0 || start0.left.includes(n))
  .toSorted();
if (!todo.length) {
  console.log(`\nWindows: nothing is left to run. ${units}`);
  end(bad);
}
/** Each test's own folder is in here. The second round has another one. */
let out = run.round();
console.log(`\nWindows: ${todo.join(', ')}\nLogs and pictures: ${out}`);

// ---- what a failed try leaves behind, a folder for each (failures.py)
const FAILED = process.env['PANE_FAILED'] || run.failed;
// The pane's own files in its folder. All else there is Chromium's: large, and
// with the key it locks its cookies with
const OWN =
  /^(?:notes|notes\.pictures|syncing|windows\.json|settings\.json|keys\.json|starts\.txt)$/;
/** Where a test has a copy of the courses for itself (cards.ts, setup.ts). */
const OWN_COURSES = ['courses', 'courses.before', 'own/courses'];
// keys and sign-ins, made up or not, never go up
const NEVER = /^(?:keys|link|local|onedrive\.sign\.in)$/;
/**
 * Copy a folder's files, those written since then. One that can't be is named.
 * A copy of the made-up courses never is: they can be made again.
 */
const copy = (from: string, to: string, since = 0, only?: RegExp) => {
  for (const e of fs.readdirSync(from, {withFileTypes: true})) {
    if (only ? !only.test(e.name) : NEVER.test(e.name)) continue;
    const a = path.join(from, e.name);
    const b = path.join(to, e.name);
    try {
      if (e.isDirectory()) {
        if (since || !hasCourses(a)) copy(a, b, since);
      } else if (!since || fs.statSync(a).mtimeMs >= since) {
        fs.mkdirSync(to, {recursive: true});
        fs.copyFileSync(a, b);
      }
    } catch (error) {
      fs.mkdirSync(to, {recursive: true});
      fs.appendFileSync(
        path.join(to, 'not.kept.txt'),
        `${e.name}: ${String(error)}\n`,
      );
    }
  }
};
/** What failures.py reads of each try. */
interface Failure {
  test: string;
  on: 'windows';
  try: number;
  why: string;
  ran_again: 'passed' | 'failed' | null;
}
const write = (folder: string, entry: Failure) => {
  fs.writeFileSync(
    path.join(folder, 'failure.json'),
    `${JSON.stringify(entry, null, 1)}\n`,
  );
};
/** Every failed try of this run, and its folder. */
const failures: Array<{folder: string; entry: Failure}> = [];
/** Keep a try that failed: its folder, and what it wrote in the courses'. */
const keep = (name: string, dir: string, why: string, since: number) => {
  fs.mkdirSync(FAILED, {recursive: true});
  let n = 1;
  let folder = '';
  for (; ; n++) {
    folder = path.join(FAILED, `${name}.try.${n}`);
    try {
      fs.mkdirSync(folder);
      break;
    } catch (e) {
      if (!hasFields(e) || e['code'] !== 'EEXIST') throw e;
    }
  }
  const entry: Failure = {
    test: name,
    on: 'windows',
    try: n,
    why,
    ran_again: null,
  };
  failures.push({folder, entry});
  fs.writeFileSync(path.join(folder, 'why.txt'), `${why}\n`);
  write(folder, entry);
  copy(dir, folder);
  copy(path.join(dir, 'local'), path.join(folder, 'local'), 0, OWN);
  copy(made.stdout.trim(), path.join(folder, 'courses.written'), since);
  for (const its of OWN_COURSES) {
    const from = path.join(dir, 'local', its);
    if (fs.existsSync(from)) {
      copy(from, path.join(folder, 'local', `${its}.written`), since);
    }
  }
};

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
      STUDY_PANE_ONEDRIVE: NOWHERE,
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
    const since = Date.now();
    // what the pane itself prints
    const printed = fs.openSync(path.join(dir, 'pane.output.txt'), 'a');
    const p = cp.spawn(EXE, [own, ...((again && ARGS[name]) || [])], {
      env,
      stdio: ['ignore', printed, printed],
    });
    const stop = setTimeout(() => {
      p.kill();
    }, LONGEST * 1000);
    p.on('exit', code => {
      clearTimeout(stop);
      fs.closeSync(printed);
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
      if (!ok) {
        const ended =
          code === null
            ? `it was ended after ${LONGEST} s`
            : `it ended with ${code}`;
        keep(
          name,
          dir,
          [...wrong, ended, lines.length ? '' : 'it wrote no log'].join('\n'),
          since,
        );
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
    if (went[n]) passed(n, path.join(out, n), KEEPS ? undefined : remove);
  }
};
await Promise.all(Array.from({length: AT_ONCE}, next));
const failed = Object.keys(went).filter(n => !went[n]);
if (failed.length) {
  console.log(`Once more, one at a time: ${failed.join(', ')}`);
  out = run.round();
  todo.push(...failed);
  const first = [...failures];
  await next();
  for (const {folder, entry} of first) {
    entry.ran_again = went[entry.test] ? 'passed' : 'failed';
    write(folder, entry);
  }
}
if (failures.length) {
  console.log(`Kept of each failed try, in ${FAILED}:`);
  for (const {folder, entry} of failures) {
    const after = entry.ran_again
      ? `ran again, and ${entry.ran_again}`
      : 'did not run again';
    console.log(
      `  ${path.basename(folder)}, ${after}: ${entry.why.replaceAll(/\s+/g, ' ').slice(0, 300)}`,
    );
  }
}
if (Object.values(went).includes(false)) bad = 1;
if (says) console.log(says);
end(bad);

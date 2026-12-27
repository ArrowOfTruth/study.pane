// The study pane's tests, on six made-up courses (made_up.py). They use progress folders of their own and never touch yours.
//   python tests/run.py                       every part's own rules, from unit/ (a second)
//   python tests/run.py windows               and the pane itself, with hidden windows (about two minutes)
//   python tests/run.py windows list books    only these, from windows/
//   python tests/run.py windows --changed     only those whose own part of the pane changed since they passed last (covers.py)
//   python tests/run.py windows hotkeys       presses a real key, so only when you name it
//   python tests/run.py windows --left        only those that haven't passed yet on the pane as it is: what a release still asks for
// In a copy for working on the code, how each one went is written down as soon as it has ended: a release goes by that (tools/tested.py).
// One that fails runs once more at the end, by itself. If it passes then, that counts, and it's named: it can be a fault that shows only now and then.
// Run it all after changing the pane, or getting another version of Electron. Pictures and logs go in the folder it names.
'use strict';
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { PANE, DEV, PROGRAM } = require('../../windows/where.js'), TESTS = path.resolve(__dirname, '..');
const EXE = process.env.STUDY_PANE_EXE || path.join(PROGRAM, 'study.pane.exe'); // or another one
const REAL = { places: true };        // shown for real, but see-through: hidden windows have no place
const PAUSED = { focus: true, keys: true, places: true, slides: true, hotkeys: true }; // vids don't start by themselves
const TWICE = { places: true, setup: true, syncing: true }; // again in the same folder, as a new start
const ARGS = { syncing: ['--syncing'] };       // what that new start is given: here, to sync without a window
const AT_ONCE = 3, LONGEST = 100;     // tests side by side, and seconds for one

const made = cp.spawnSync('python', [path.join(TESTS, 'made.up/made_up.py')], { encoding: 'utf8' });
if (made.status) { console.log(`The made-up courses could not be made.\n${made.stderr}`); process.exit(1); }
process.env.STUDY_PANE_COURSES = made.stdout.trim(); // for everything started from here

const at = process.argv.indexOf('--windows');
const tested = (a, input) => cp.spawnSync('python', [path.join(PANE, 'tools/tested.py'), a, 'windows'], { encoding: 'utf8', input }).stdout.trim();
const COUNTS = DEV || process.env.PANE_RESULTS; // on GitHub's computers, in a file of results
const start0 = COUNTS && JSON.parse(tested('before')), tell = went => COUNTS ? tested('went', JSON.stringify({ before: start0, went })) : '';
let bad = cp.spawnSync(process.execPath, ['--test', ...fs.readdirSync(path.join(TESTS, 'unit')).map(f => path.join(TESTS, 'unit', f))], { stdio: 'inherit' }).status ? 1 : 0;
const units = tell({ unit: !bad });
if (at < 0) process.exit(bad);

const all = fs.readdirSync(path.join(TESTS, 'windows')).map(f => f.replace(/\.js$/, ''));
const covers = (a, input) => cp.spawnSync('python', [path.join(__dirname, 'covers.py'), ...a], { encoding: 'utf8', input }).stdout, before = JSON.parse(covers(['now', 'windows'])), went = {};
const named = process.argv.slice(at + 1), usual = all.filter(n => n !== 'hotkeys'), todo = named[0] === '--changed' ? usual.filter(n => before.due.includes(n)) : named[0] === '--left' ? usual.filter(n => !start0 || start0.left.includes(n)) : named.length ? named : usual;
if (!todo.length) { console.log(`\nWindows: nothing is left to run. ${units}`); process.exit(bad); }
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.tests.'));
console.log(`\nWindows: ${todo.join(', ')}\nLogs and pictures: ${out}`);

const start = (name, again) => new Promise(done => {
  const dir = path.join(out, name), log = path.join(dir, again ? 'log2.txt' : 'log.txt');
  for (const d of ['cloud.sync/progress', 'local']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  const env = { ...process.env, STUDY_PANE_TEST: path.join(__dirname, 'inside.the.pane.js'), STUDY_PANE_PROGRESS: path.join(dir, 'cloud.sync', 'progress'), STUDY_PANE_LOCAL: path.join(dir, 'local'),
    STUDY_PANE_DEVICE: 'test', STUDY_PANE_FOLLOW: `127.0.0.1:${47410 + all.indexOf(name)}`, /* each its own, or one hears the others */ PT_CASE: path.join(TESTS, 'windows', `${name}.js`), PT_LOG: log, PT_MAX: String((LONGEST - 10) * 1000),
    PT_REAL: REAL[name] ? '1' : '0', PT_PLAY: PAUSED[name] ? '0' : '1', PT_AGAIN: again ? '1' : '0' };
  const p = cp.spawn(EXE, again && ARGS[name] || [], { env, stdio: 'ignore' }), stop = setTimeout(() => p.kill(), LONGEST * 1000);
  p.on('exit', code => {
    clearTimeout(stop);
    const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [], wrong = lines.filter(l => l.includes('s FAIL '));
    const ok = lines.length && !wrong.length && code === 0;
    went[name] = Boolean(ok) && (!again || went[name]);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${again ? ' (new start)' : ''}: ${lines.length - wrong.length} of ${lines.length}${code ? `, ended with ${code}` : ''}`);
    for (const l of wrong) console.log(`     ${l.slice(0, 400)}`);
    done();
  });
});

(async () => {
  let says = '';
  const next = async () => { for (let n; (n = todo.shift());) { await start(n); if (TWICE[n]) await start(n, true); says = tell({ [n]: went[n] }); } };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  const failed = Object.keys(went).filter(n => !went[n]);
  if (failed.length) { console.log(`Once more, one at a time: ${failed.join(', ')}`); fs.renameSync(out, `${out}.first`); fs.mkdirSync(out); todo.push(...failed); await next(); }
  if (Object.values(went).includes(false)) bad = 1;
  covers(['passed', 'windows', ...Object.keys(went).filter(n => went[n])], JSON.stringify(before));
  if (says) console.log(says);
  process.exit(bad);
})();

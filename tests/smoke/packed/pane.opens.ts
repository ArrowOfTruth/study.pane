// Whether the pane opens at all as it's packed, without installing it: on the
// made-up courses, with folders of its own and hidden windows, so nothing of a
// pane that's installed is touched (package.py try-packed). It starts with what
// the installer's test starts it with (tests/helpers/installed.pane.ts), so a
// fault there shows here too, on the day it comes in.
//   It fails when the pane can't be loaded, when something isn't in the package,
// such as the library its hotkeys ask Windows with, and when anything goes wrong
// in it while it opens.
//    node pane.opens.ts <the packed pane's folder>
import assert from 'node:assert';
import {spawn, spawnSync} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';

const LONGEST = 60; // seconds for each step. All of it takes about 3
// By its long name, as an installed one's is: GitHub's temporary folder is in
// RUNNER~1, and a page whose address has a ~ isn't taken for the pane's own
// (ours, in main.ts)
const pane = fs.realpathSync.native(
  sure(process.argv[2], "the packed pane's folder"),
);
const exe = path.join(pane, 'study.pane.exe');
const t = fs.realpathSync.native(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pane.packed.')),
);
const at = (...names: string[]) => path.join(t, ...names);
const made = spawnSync(
  'python',
  [path.join(import.meta.dirname, '../../helpers/made.up/made_up.py')],
  {encoding: 'utf8'},
);
assert.equal(made.status, 0, `The made-up courses: ${made.stderr}`);
const courses = at('courses');
fs.cpSync(made.stdout.trim(), courses, {recursive: true});
const sync = path.join(courses, 'study.pane/cloud.sync');
fs.mkdirSync(path.join(sync, 'progress/devices'), {recursive: true});
const list = path.join(sync, 'tablet/snapshot.json');
fs.rmSync(list, {force: true});
for (const d of ['own', 'local', 'tried']) fs.mkdirSync(at(d));
fs.writeFileSync(at('own/courses.folder.json'), JSON.stringify({courses}));
// another version was here before, so this one says what it shows
fs.writeFileSync(at('tried/version.txt'), 'another one');

const env: NodeJS.ProcessEnv = {
  STUDY_PANE_OWN: at('own'),
  STUDY_PANE_LOCAL: at('local'),
  STUDY_PANE_DEVICE: 'test',
  STUDY_PANE_FOLLOW: '127.0.0.1:47409', // no tablet hears of it
  STUDY_PANE_LATEST: 'http://127.0.0.1:9', // and there's no newer version
  STUDY_PANE_TEST: path.join(
    import.meta.dirname,
    '../../helpers/installed.pane.ts',
  ),
  PANE_TRIED: at('tried'),
  PANE_UNSEEN: '1',
};
// nothing of this computer's own pane, or of OneDrive's program
const others = Object.entries(process.env).filter(
  ([name]) => !/^(?:STUDY_PANE|ONEDRIVE)/i.test(name),
);
const its = spawn(exe, [`--user-data-dir=${at('local')}`], {
  env: {...Object.fromEntries(others), ...env},
  stdio: 'ignore',
});
const wrong = at('tried/wrong.txt');
const said = () => (fs.existsSync(wrong) ? fs.readFileSync(wrong, 'utf8') : '');
/** Wait for it, unless something went wrong or the pane ended. */
const until = async (is: () => boolean, what: string) => {
  const end = Date.now() + LONGEST * 1000;
  while (!is()) {
    const over = its.exitCode === null ? '' : `it ended with ${its.exitCode}`;
    const why = said() || over || (Date.now() > end && 'nothing says why');
    if (why) throw new Error(`never happened: ${what}\n${why}`);
    await wait(100);
  }
  console.log(`ok    ${what}`);
};
try {
  await until(() => fs.existsSync(list), 'it writes the list for the tablet');
  const after = at('tried/after.json');
  await until(() => fs.existsSync(after), 'its main screen says what it shows');
  const {shown} = readOwn<{shown: {items: unknown[]; problems: unknown[]}}>(
    fs.readFileSync(after, 'utf8'),
  );
  assert.ok(shown.items.length > 1, 'it shows the courses');
  assert.deepEqual(shown.problems, [], 'and no trouble');
  assert.deepEqual(
    readOwn(fs.readFileSync(at('tried/hotkey.json'), 'utf8')),
    {has: true, byElectron: false, trouble: ''},
    'its hotkeys have the library that they ask Windows with',
  );
  console.log('ok    its hotkeys have the library they ask Windows with');
  assert.equal(said(), '', 'nothing went wrong in it');
  console.log('ok    nothing went wrong in it');
} finally {
  if (its.exitCode === null) {
    const over = once(its, 'exit');
    its.kill();
    await over;
  }
  // its other processes end right after it, and hold its files until then
  const other = `${exe}.free`;
  for (const end = Date.now() + LONGEST * 1000; Date.now() < end;) {
    try {
      fs.renameSync(exe, other);
      fs.renameSync(other, exe);
      break;
    } catch {
      await wait(100);
    }
  }
  fs.rmSync(t, {recursive: true, force: true, maxRetries: 20});
}

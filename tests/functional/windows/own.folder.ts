// A test's pane has only the folder it's given, from the very start, and ends
// by itself: also one whose helper throws in its first line, and one that
// starts again without the test's settings. Those two get a made-up home, so
// that nothing here can reach yours, even when this fails.
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const HELPER = path.resolve(
  import.meta.dirname,
  '../../helpers/inside.the.pane.ts',
);
// each pane writes down here, in its folder, that it started
const STARTS = 'starts.txt';
// to find the one that starts again, by what it was started with
const MARK = `--again-from-own.folder-${process.pid}`;
// seconds for a pane to start and end. It takes a few
const MOST = 30;
const CASE = `export const run = ({app}) => {
  for (const k of Object.keys(process.env)) {
    if (/^(PT_|STUDY_PANE_(TEST|LOCAL|PROGRESS|DEVICE|FOLLOW))/.test(k)) {
      delete process.env[k];
    }
  }
  app.relaunch({args: ['--syncing', '${MARK}']});
  app.exit(0);
};
`;

/** What a pane writes down as it starts (own.folder.ts, in helpers/). */
interface Start {
  readonly pid: number;
  readonly folder: string;
}
/** Which panes started with this folder. */
const starts = (folder: string): Start[] => {
  const f = path.join(folder, STARTS);
  return fs.existsSync(f)
    ? fs
        .readFileSync(f, 'utf8')
        .trim()
        .split('\n')
        .map(x => readOwn<Start>(x))
    : [];
};

/** The processes of those that were started again. */
const marked = async () =>
  new Promise<number[]>((resolve, reject) => {
    cp.execFile(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='${path.basename(process.execPath)}'" | Where-Object CommandLine -like '*${MARK}*' | ForEach-Object ProcessId`,
      ],
      {encoding: 'utf8'},
      (e, out) => {
        if (e) reject(new Error('PowerShell', {cause: e}));
        else resolve(out.split(/\s+/).filter(Boolean).map(Number));
      },
    );
  });

export const run: WindowTest['run'] = async t => {
  const {app, say, until, wait} = t;
  const own = sure(process.env['STUDY_PANE_LOCAL']);
  say(
    app.commandLine.getSwitchValue('user-data-dir') === own,
    'this pane was given its own folder as it started',
    app.commandLine.getSwitchValue('user-data-dir'),
  );
  const second = t.spawn();
  await new Promise<unknown>(resolve => {
    second.on('exit', resolve);
  });
  say(
    starts(own).some(s => s.pid === second.pid),
    'and so was a second one that a test starts',
    starts(own),
  );

  /** A pane of its own, with a made-up home, until it has ended. */
  const pane = async (name: string, more: Record<string, string>) => {
    const at = path.join(path.dirname(sure(process.env['PT_LOG'])), name);
    const home = path.join(at, 'home');
    const roaming = path.join(home, 'AppData', 'Roaming');
    const folder = path.join(at, 'local');
    const progress = path.join(at, 'cloud.sync', 'progress');
    const local = path.join(home, 'AppData', 'Local');
    for (const d of [roaming, local, folder, progress]) {
      fs.mkdirSync(d, {recursive: true});
    }
    fs.writeFileSync(path.join(at, 'case.js.mjs'), CASE);
    const env = {
      ...process.env,
      USERPROFILE: home,
      APPDATA: roaming,
      LOCALAPPDATA: local,
      STUDY_PANE_OWN: path.join(home, 'study.pane'),
      STUDY_PANE_TEST: HELPER,
      STUDY_PANE_LOCAL: folder,
      STUDY_PANE_PROGRESS: progress,
      PT_CASE: path.join(at, 'case.js.mjs'),
      PT_LOG: path.join(at, 'log.txt'),
      PT_MAX: String(MOST * 1000),
      PT_REAL: '0',
      ...more,
    };
    const p = cp.spawn(process.execPath, [`--user-data-dir=${folder}`], {
      env,
      stdio: 'ignore',
    });
    const code = await Promise.race([
      new Promise<number | null>(resolve => {
        p.on('exit', resolve);
      }),
      wait(MOST * 1000).then(() => 'still running'),
    ]);
    if (code === 'still running') p.kill();
    const log = path.join(at, 'log.txt');
    return {
      code,
      folder,
      // what Chromium, or anything else, made where your folder would be
      yours: () => fs.readdirSync(roaming),
      log: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''),
    };
  };

  const threw = await pane('threw', {PT_THROWS: '1'});
  say(
    threw.code === 5 && threw.log().includes('made to throw'),
    'one whose helper throws in its first line ends by itself, and says why',
    // not the whole line: a FAIL in it would count as this test's own
    {code: threw.code, why: threw.log().split('FAIL ')[1]?.slice(0, 60)},
  );
  say(
    !threw.yours().length && starts(threw.folder).length === 1,
    'and had no folder but its own',
    {yours: threw.yours(), starts: starts(threw.folder)},
  );

  const again = await pane('again', {});
  const ended = await until(
    async () => starts(again.folder).length === 2 && !(await marked()).length,
    MOST * 1000,
  );
  const left = await marked();
  for (const pid of left) {
    process.kill(pid);
  }
  say(
    again.code === 0 && Boolean(ended),
    "one that starts again without the test's settings ends by itself",
    {code: again.code, left, starts: starts(again.folder)},
  );
  say(
    !again.yours().length &&
      starts(again.folder).filter(s => s.folder === again.folder).length === 2,
    'and neither start had a folder but its own',
    {yours: again.yours(), starts: starts(again.folder)},
  );
  app.exit(0);
};

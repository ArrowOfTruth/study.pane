// The installer, for real, on one of GitHub's Windows computers (package.py
// try-installer): an older pane is installed, finds the newer one by itself,
// updates, opens again with everything as it was, and is uninstalled. It runs
// twice: from this very code as an older version, and from the pane that's
// out. tests/helpers/installed.pane.ts is in both panes: it says yes to the
// question, has the older one save some of everything it keeps, and writes down
// what each of them shows.
//    node install.update.uninstall.ts <the older installer> <its version>
//    <a folder with the newer one and its version.json>
import assert from 'node:assert';
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';

const env = (name: string) => sure(process.env[name], name);
/** Each file in a folder, and the fingerprint of what's in it. */
const prints = (folder: string) =>
  new Map(
    fs
      .readdirSync(folder, {recursive: true, withFileTypes: true})
      .filter(f => f.isFile())
      .map(f => path.join(f.parentPath, f.name))
      .map(f => [
        path.relative(folder, f),
        createHash('sha256').update(fs.readFileSync(f)).digest('hex'),
      ]),
  );

try {
  await go();
  process.exit(0);
} catch (e) {
  console.error(e);
  process.exit(1);
}

async function go() {
  if (!process.env['GITHUB_ACTIONS']) {
    throw new Error(
      "This installs and uninstalls the pane, so it's only for GitHub's computers.",
    );
  }
  const given = process.argv.slice(2).map(f => path.resolve(f));
  const old = sure(given[0], 'the older installer');
  const had = sure(process.argv[3], "the older one's version");
  const from = sure(given[2], "the newer one's folder");
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.try.'));
  const pane = path.join(env('LOCALAPPDATA'), 'Programs', 'study.pane');
  const exe = path.join(pane, 'study.pane.exe');
  const mine = path.join(env('APPDATA'), 'Study Pane');
  // what the panes write down (installed.pane.ts), and what went wrong in them
  const tried = path.join(t, 'tried');
  fs.mkdirSync(tried);
  const wrong = path.join(tried, 'wrong.txt');
  const until = async <T>(f: () => T, what: string, seconds = 90) => {
    for (
      const end = Date.now() + seconds * 1000;
      Date.now() < end;
      await new Promise(resolve => {
        setTimeout(resolve, 500);
      })
    ) {
      let v: T | undefined;
      try {
        v = f();
      } catch {
        /* not yet */
      }
      if (v) {
        console.log(`ok    ${what}`);
        return v;
      }
    }
    const why = fs.existsSync(wrong) ? fs.readFileSync(wrong, 'utf8') : '';
    throw new Error(`never happened: ${what}\n${why}`);
  };
  const ps = (s: string) =>
    spawnSync('powershell', ['-NoProfile', '-Command', s], {
      encoding: 'utf8',
    }).stdout.trim();
  const running = () =>
    ps(
      '(Get-Process study.pane -ErrorAction SilentlyContinue | Measure-Object).Count',
    ) !== '0';
  const version = () =>
    readOwn<{version: string}>(
      fs.readFileSync(path.join(pane, 'resources/app/version.json'), 'utf8'),
    ).version;
  // what runs from the folder that a newer one is kept in
  const held = path.join(mine, 'update');
  const holds = () =>
    ps(
      `Get-Process | Where-Object { $_.Path -like '${held}\\*' } | ForEach-Object { "$($_.Name) $($_.Id) $($_.Path)" }`,
    );
  /** How Windows' own list of programs has it: none, or one. */
  const listed = () =>
    Number(
      ps(
        "@(Get-ItemProperty HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/* -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Study Pane*' }).Count",
      ),
    );
  const stop = async () => {
    ps(
      'Get-Process study.pane -ErrorAction SilentlyContinue | Stop-Process -Force',
    );
    await until(() => !running(), 'closed');
  };
  const next = readOwn<{windows: {version: string}}>(
    fs.readFileSync(path.join(from, 'version.json'), 'utf8'),
  ).windows.version;

  // the folder the pane fills, full already, with progress from another device
  const courses = path.join(t, 'courses');
  const list = path.join(courses, 'study.pane/cloud.sync/tablet/snapshot.json');
  const kept = path.join(
    courses,
    'study.pane/cloud.sync/progress/devices/another/kite.101.json',
  );
  fs.cpSync(path.resolve(env('PANE_MADE_UP')), courses, {recursive: true});
  fs.mkdirSync(path.dirname(kept), {recursive: true});
  fs.writeFileSync(kept, '{"version":1,"items":{}}');
  // nothing of the one that was tried before
  fs.rmSync(mine, {recursive: true, force: true});
  const own = path.join(os.homedir(), 'study.pane');
  const setting = path.join(own, 'courses.folder.json');
  fs.mkdirSync(own, {recursive: true});
  fs.writeFileSync(setting, JSON.stringify({courses}));
  const first = prints(courses);

  const server = http.createServer((q, r) => {
    const f = path.join(from, path.basename(sure(q.url)));
    if (!fs.existsSync(f)) {
      r.writeHead(404);
      r.end();
      return;
    }
    r.writeHead(200);
    fs.createReadStream(f).pipe(r);
  });
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });

  spawnSync(old, ['/S']);
  await until(
    () => version() === had && fs.existsSync(exe),
    'the older one is installed, without an administrator',
  );
  const shortcuts = [
    path.join(os.homedir(), 'Desktop'),
    path.join(env('APPDATA'), 'Microsoft/Windows/Start Menu/Programs'),
  ].map(at => path.join(at, 'Study Pane.lnk'));
  for (const f of shortcuts) {
    await until(
      () => fs.existsSync(f),
      `it has a shortcut in ${path.basename(path.dirname(f))}`,
      10,
    );
  }
  assert.equal(listed(), 1, "it's in Windows' list of programs");

  // what the pane has Windows do once it syncs by itself: an update keeps it,
  // and uninstalling takes it away
  const RUN = 'HKCU:/Software/Microsoft/Windows/CurrentVersion/Run';
  const BACK =
    'HKCU:/Software/Classes/msal4207a0e2-a0a3-4e2b-8bf5-628398b72dfc';
  ps(
    `Set-ItemProperty ${RUN} study.pane '"${exe}" --syncing'; New-Item ${BACK}/shell/open/command -Force -Value x`,
  );
  const told = () =>
    ps(`[bool](Get-ItemProperty ${RUN}).'study.pane'; Test-Path ${BACK}`)
      .split(/\s+/)
      .join(',');
  assert.equal(told(), 'True,True');

  const port = () => {
    const at = server.address();
    return sure(typeof at === 'object' ? at?.port : null, "the server's port");
  };
  const asked = path.join(tried, 'asked.txt');
  const open = () => {
    spawn(exe, [], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        STUDY_PANE_LATEST: `http://127.0.0.1:${port()}`,
        STUDY_PANE_TEST: path.resolve(
          import.meta.dirname,
          '../../helpers/installed.pane.ts',
        ),
        PANE_TRIED: tried,
      },
    }).unref();
  };
  const shown = (name: string) =>
    readOwn<{
      shown: {items: unknown[]; following: boolean; page: string | null};
    }>(fs.readFileSync(path.join(tried, `${name}.json`), 'utf8'));
  open();
  await until(
    () => fs.existsSync(list),
    'it opens, with the courses that are here',
  );
  await until(
    () =>
      fs
        .readFileSync(asked, 'utf8')
        .includes(
          `Update Study Pane? A newer version is here: ${next} You have: ${had}`,
        ),
    'it finds the newer one by itself, and asks',
  );
  const before = await until(
    () => shown('before'),
    'it keeps some of everything',
    30,
  );
  // so it was really kept, and there's something to compare
  assert.ok(before.shown.items.length > 1, 'it shows the courses');
  assert.deepEqual(
    [before.shown.following, before.shown.page],
    [false, 'kept by the page'],
  );
  await until(
    () => version() === next && fs.existsSync(exe),
    'the newer one is installed',
    180,
  );
  await until(running, 'and opens again by itself');
  assert.equal(told(), 'True,True', 'an update keeps what Windows was told');
  assert.equal(
    fs.readFileSync(asked, 'utf8').trim().split('\n').length,
    1,
    'it asked once',
  );
  await until(() => listed() === 1, "and it's in Windows' list once", 30);
  // where the code was until 2026.12.29: nothing of an older one stays
  for (const f of ['windows', 'shared']) {
    assert.ok(!fs.existsSync(path.join(pane, 'resources/app', f)), f);
  }

  // The installer opens the pane before it's over itself, and Windows deletes no
  // program that runs, and no folder that something, such as its virus scanner,
  // still has open. The pane clears what it can then, and the rest at a later
  // look or start (clear, in update.ts). So each start here comes once nothing
  // holds the folder: only then can it be given another name
  const free = async () => {
    const other = `${held}.free`;
    const named = (at: string, to: string) => () => {
      fs.renameSync(at, to);
      return true;
    };
    await until(named(held, other), "nothing holds the installer's folder");
    await until(named(other, held), 'and it has its name again');
  };
  const left = () =>
    fs.existsSync(held)
      ? fs
          .readdirSync(held, {recursive: true, withFileTypes: true})
          .filter(f => !f.isDirectory())
          .map(f => f.name)
      : [];
  await until(() => !holds(), 'its installer is over');
  await stop();
  if (fs.existsSync(held)) await free();
  fs.rmSync(list);
  fs.rmSync(path.join(tried, 'after.json'), {force: true});
  open();
  await until(
    () => fs.existsSync(list),
    'the newer one opens with the same courses',
  );
  assert.deepEqual(
    await until(() => shown('after'), 'and says what it has', 60),
    before,
    'what the older one kept is there, and the same',
  );
  assert.deepEqual(
    readOwn(fs.readFileSync(path.join(tried, 'hotkey.json'), 'utf8')),
    {has: true, byElectron: false, trouble: ''},
    'its hotkeys have the library that they ask Windows with',
  );
  console.log('ok    its hotkeys have the library they ask Windows with');
  try {
    await until(() => !left().length, 'and keeps no file of the installer');
  } catch (e) {
    throw new Error(
      `the folder has: ${left().join(', ')}. What runs from it: ${holds() || 'nothing'}`,
      {cause: e},
    );
  }
  await stop();
  if (fs.existsSync(held)) {
    await free();
    open();
    await until(
      () => !fs.existsSync(held),
      'and the next start takes the empty folder away',
    );
    await stop();
  }

  spawnSync(path.join(pane, 'Uninstall study.pane.exe'), ['/S']);
  await until(() => !fs.existsSync(exe), 'uninstalled');
  await until(
    () =>
      ![...shortcuts, path.join(pane, 'resources')].some(f =>
        fs.existsSync(f),
      ) && !listed(),
    'with its code, its shortcuts, and its place in the list of programs',
  );
  await until(
    () => told() === 'False,False',
    'and Windows no longer starts it',
  );
  assert.equal(fs.readFileSync(kept, 'utf8'), '{"version":1,"items":{}}');
  assert.equal(
    readOwn<{courses: string}>(fs.readFileSync(setting, 'utf8')).courses,
    courses,
  );
  // The older one's settings on this computer, and everything it was given
  for (const f of ['keys.json', 'settings.json', 'windows.json']) {
    assert.ok(fs.existsSync(path.join(mine, f)), `${f} is gone`);
  }
  const now = prints(courses);
  const changed = [...first].filter(
    ([f, was]) =>
      path.join(courses, f) !== path.normalize(list) && now.get(f) !== was,
  );
  assert.deepEqual(changed, [], 'the files that were there are as they were');
  console.log('ok    progress, courses, and settings are still there');
}

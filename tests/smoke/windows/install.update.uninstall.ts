// The installer, for real, on one of GitHub's Windows computers (package.py
// try): an older pane is installed, finds the newer one by itself, updates,
// opens again with everything as it was, and is uninstalled. In the older one,
// this same file says yes to the question whether to install (STUDY_PANE_TEST).
//    node install.update.uninstall.ts <the older installer> <a folder with the
//    newer one and its version.json>
import assert from 'node:assert';
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {BaseWindow, MessageBoxOptions} from 'electron';

const env = (name: string) => sure(process.env[name], name);

if (process.versions.electron) {
  const {dialog} = await import('electron');
  Object.assign(dialog, {
    // oxlint-disable-next-line typescript/require-await -- the pane waits for an answer, as for the real box
    showMessageBox: async (
      w: BaseWindow | MessageBoxOptions,
      o?: MessageBoxOptions,
    ) => {
      const given = o ?? w;
      const q = sure('message' in given ? given : null, 'the question');
      fs.appendFileSync(
        env('PANE_ASKED'),
        `${`${q.message} ${String(q.detail)}`.replaceAll(/\s+/g, ' ')}\n`,
      );
      return {response: 0};
    },
  });
  await import(
    pathToFileURL(path.join(process.resourcesPath, 'app/apps/windows/main.ts'))
      .href
  );
} else {
  try {
    await go();
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
}

async function go() {
  if (!process.env['GITHUB_ACTIONS']) {
    throw new Error(
      "This installs and uninstalls the pane, so it's only for GitHub's computers.",
    );
  }
  const given = process.argv.slice(2).map(f => path.resolve(f));
  const old = sure(given[0], 'the older installer');
  const from = sure(given[1], "the newer one's folder");
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.try.'));
  const pane = path.join(env('LOCALAPPDATA'), 'Programs', 'study.pane');
  const exe = path.join(pane, 'study.pane.exe');
  const mine = path.join(env('APPDATA'), 'Study Pane');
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
    throw new Error(`never happened: ${what}`);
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
  fs.mkdirSync(mine, {recursive: true});
  const own = path.join(os.homedir(), 'study.pane');
  const setting = path.join(own, 'courses.folder.json');
  fs.mkdirSync(own, {recursive: true});
  fs.writeFileSync(setting, JSON.stringify({courses}));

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
    () => version() === '2020.101.1' && fs.existsSync(exe),
    'the older one is installed, without an administrator',
  );
  for (const at of [
    path.join(os.homedir(), 'Desktop'),
    path.join(env('APPDATA'), 'Microsoft/Windows/Start Menu/Programs'),
  ]) {
    await until(
      () => fs.existsSync(path.join(at, 'Study Pane.lnk')),
      `it has a shortcut in ${path.basename(at)}`,
      10,
    );
  }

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
  const asked = path.join(t, 'asked.txt');
  spawn(exe, [], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      STUDY_PANE_LATEST: `http://127.0.0.1:${port()}`,
      STUDY_PANE_TEST: import.meta.filename,
      PANE_ASKED: asked,
    },
  }).unref();
  await until(
    () => fs.existsSync(list),
    'it opens, with the courses that are here',
  );
  await until(
    () =>
      fs
        .readFileSync(asked, 'utf8')
        .includes(
          `Update Study Pane? A newer version is here: ${next} You have: 2020.101.1`,
        ),
    'it finds the newer one by itself, and asks',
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

  // The installer opens the pane before it's over itself, and Windows deletes no
  // program that runs. So only a start after that can clear its folder, which is
  // all the pane promises (clear, in update.ts)
  await until(() => !holds(), 'its installer is over');
  ps(
    'Get-Process study.pane -ErrorAction SilentlyContinue | Stop-Process -Force',
  );
  await until(() => !running(), 'closed');
  fs.rmSync(list);
  spawn(exe, [], {detached: true, stdio: 'ignore'}).unref();
  await until(
    () => fs.existsSync(list),
    'the newer one opens with the same courses',
  );
  try {
    await until(() => !fs.existsSync(held), "and doesn't keep the installer");
  } catch (e) {
    const there = fs.readdirSync(held, {recursive: true}).join(', ');
    throw new Error(
      `the folder has: ${there || 'nothing'}. What runs from it: ${holds() || 'nothing'}`,
      {cause: e},
    );
  }
  ps(
    'Get-Process study.pane -ErrorAction SilentlyContinue | Stop-Process -Force',
  );
  await until(() => !running(), 'closed');

  spawnSync(path.join(pane, 'Uninstall study.pane.exe'), ['/S']);
  await until(() => !fs.existsSync(exe), 'uninstalled');
  await until(
    () => told() === 'False,False',
    'and Windows no longer starts it',
  );
  assert.equal(fs.readFileSync(kept, 'utf8'), '{"version":1,"items":{}}');
  assert.equal(
    readOwn<{courses: string}>(fs.readFileSync(setting, 'utf8')).courses,
    courses,
  );
  console.log('ok    progress, courses, and settings are still there');
}

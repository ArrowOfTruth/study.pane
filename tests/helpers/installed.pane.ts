// What a packed pane starts with in the installer's test
// (tests/smoke/windows/install.update.uninstall.ts), and in the one that only
// opens it (tests/smoke/packed/pane.opens.ts), by STUDY_PANE_TEST. It starts the
// pane itself, and
// - answers yes to the question whether to install a newer version. Before
//   that, the older pane saves some of everything it keeps for you, and what it
//   shows of it then is written down
// - writes down what the newer pane shows of it, once that one is open, and
//   whether its hotkeys have the library there that they ask Windows with
// - writes down what goes wrong in it (wrong.txt), also when it can't be loaded.
// The pane that's out loads this too, so it uses only what both have. Both are
// loaded as their own index.js does it (package.py), with import(): require()
// can't load a module that waits at its top, such as snapshot.ts.
//   PANE_TRIED    the folder that what's written down goes in
//   PANE_UNSEEN   its windows stay hidden
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {
  BrowserWindow,
  app,
  dialog,
  globalShortcut,
  safeStorage,
} from 'electron';
import {sure} from '../../apps/shared/rules/sure.ts';
import type {BaseWindow, MessageBoxOptions, WebContents} from 'electron';
import type {Hotkeys} from '../../apps/windows/hotkeys.ts';

const CODE = path.join(process.resourcesPath, 'app');
const TRIED = sure(process.env['PANE_TRIED'], 'PANE_TRIED');
const LOCKED = path.join(TRIED, 'locked');
const file = (name: string) => path.join(TRIED, name);

/** Run in the main screen: do some of everything that the pane keeps. */
const use = async () => {
  const {courses} = await pane.view();
  const items = courses.flatMap(c =>
    c.groups
      .flatMap(g => g.units)
      .flatMap(u =>
        u.items.map(i => ({course: c.code, key: `${c.code}|${i.id}`})),
      ),
  );
  const [first, second] = items;
  if (!first || !second) throw new Error('the made-up courses show nothing');
  const {course} = first;
  await pane.mark(first.key, true);
  await pane.plan(second.key, '2027-02-04');
  const at = Date.now();
  const said = [
    await pane.keep('cards', course, ['made.up.card', 3, at, 5]),
    await pane.keep('notes', course, {
      key: 'lec/2027-01-19',
      last: 0,
      note: {html: '<div>typed in the older one</div>', at, saw: {}},
    }),
    await pane.keep('colors', 'all', {
      list: 'items',
      is: [2, 1, 3, 4, 5, 6],
      at,
    }),
  ];
  for (const kind of ['cards', 'notes', 'colors']) {
    said.push(await pane.stopped(kind));
  }
  if (said.some(Boolean)) throw new Error(`not kept: ${said.join(', ')}`);
  await pane.following(false);
  await pane.setKeys({...(await pane.keys()), cal: ['Ctrl+Alt+J']});
  localStorage.setItem('tried', 'kept by the page');
};

/** Run in the main screen: what it shows of what's kept. */
const look = async () => {
  const {courses, problems} = await pane.view();
  const yours: Record<string, unknown> = {};
  for (const kind of ['cards', 'notes', 'colors']) {
    const files = (await pane.yours(kind, ''))?.files ?? {};
    yours[kind] = Object.entries(files).map(([course, its]) => [
      course,
      its.map(({device, text}) => ({
        device,
        says: JSON.parse(text) as unknown,
      })),
    ]);
  }
  return {
    // each item by the name its progress is kept by, so one that has another
    // name now shows here
    items: courses.flatMap(c =>
      c.groups
        .flatMap(g => g.units)
        .flatMap(u =>
          u.items.map(i => [`${c.code}|${i.id}`, i.done, i.planned ?? null]),
        ),
    ),
    problems,
    yours,
    following: await pane.following(),
    key: (await pane.keys())['cal'],
    page: localStorage.getItem('tried'),
  };
};

const version = () =>
  fs.readFileSync(path.join(CODE, 'version.json'), 'utf8').trim();

/** Write down what this pane shows. */
const write = async (name: string, contents: WebContents) => {
  const shown: unknown = await contents.executeJavaScript(
    `(${String(look)})()`,
  );
  const window = BrowserWindow.fromWebContents(contents);
  const said = {
    shown,
    place: window?.getNormalBounds(),
    // what Windows locked for the pane, as the sign-in to OneDrive is
    locked: fs.existsSync(LOCKED)
      ? // oxlint-disable-next-line typescript/no-deprecated -- as main.ts does it
        safeStorage.decryptString(fs.readFileSync(LOCKED))
      : null,
  };
  // whole at once: the test waits for the file
  fs.writeFileSync(file(`${name}.part`), JSON.stringify(said));
  fs.renameSync(file(`${name}.part`), file(`${name}.json`));
};
const wrong = (e: unknown) => {
  fs.appendFileSync(
    file('wrong.txt'),
    `${(e instanceof Error && e.stack) || String(e)}\n`,
  );
};

/** Take a hotkey for a moment, by the code and the library that are installed. */
const hotkey = async () => {
  const code = pathToFileURL(path.join(CODE, 'apps/windows/hotkeys.ts')).href;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it's that very file, where it's installed
  const its = (await import(code)) as {Hotkeys: typeof Hotkeys};
  const key = 'Ctrl+Alt+Shift+F22';
  const hotkeys = new its.Hotkeys({struck: () => {}});
  hotkeys.take([['play', key]]);
  await hotkeys.settled();
  const trouble = path.join(app.getPath('userData'), 'hotkeys.trouble.txt');
  fs.writeFileSync(
    file('hotkey.json'),
    JSON.stringify({
      has: hotkeys.has(key),
      byElectron: globalShortcut.isRegistered(key),
      trouble: fs.existsSync(trouble) ? fs.readFileSync(trouble, 'utf8') : '',
    }),
  );
  hotkeys.take([]);
};

const older = async (contents: WebContents) => {
  fs.writeFileSync(file('version.txt'), version());
  // oxlint-disable-next-line typescript/no-deprecated -- as main.ts does it
  fs.writeFileSync(LOCKED, safeStorage.encryptString('only for you'));
  BrowserWindow.fromWebContents(contents)?.setBounds({
    x: 40,
    y: 30,
    width: 900,
    height: 600,
  });
  await contents.executeJavaScript(`(${String(use)})()`);
  await write('before', contents);
};

Object.assign(dialog, {
  showMessageBox: async (
    w: BaseWindow | MessageBoxOptions,
    o?: MessageBoxOptions,
  ) => {
    const given = o ?? w;
    const q = sure('message' in given ? given : null, 'the question');
    fs.appendFileSync(
      file('asked.txt'),
      `${`${q.message} ${String(q.detail)}`.replaceAll(/\s+/g, ' ')}\n`,
    );
    if (w instanceof BrowserWindow && !fs.existsSync(file('before.json'))) {
      await older(w.webContents).catch(wrong);
    }
    return {response: 0};
  },
});

app.on('browser-window-created', (_, w) => {
  w.webContents.once('did-finish-load', () => {
    const had = file('version.txt');
    if (!fs.existsSync(had) || fs.readFileSync(had, 'utf8') === version()) {
      return; // the older one
    }
    hotkey()
      .catch(wrong)
      .then(async () => write('after', w.webContents))
      .catch(wrong);
  });
});

process.on('uncaughtException', wrong);
process.on('unhandledRejection', wrong);
app.on('web-contents-created', (_, w) => {
  w.on('preload-error', (_e, _at, e) => {
    wrong(e);
  });
  w.on('render-process-gone', (_e, {reason}) => {
    wrong(`a page's process ended: ${reason}`);
  });
  w.on('console-message', d => {
    if (d.level !== 'error') return;
    wrong(`${d.sourceId}:${d.lineNumber} ${d.message}`);
  });
});
if (process.env['PANE_UNSEEN']) {
  const nothing = () => {};
  BrowserWindow.prototype.show = nothing;
  BrowserWindow.prototype.showInactive = nothing;
  BrowserWindow.prototype.focus = nothing;
}

try {
  await import(pathToFileURL(path.join(CODE, 'apps/windows/main.ts')).href);
} catch (e) {
  wrong(e);
  app.exit(1);
}

// The study pane: one place to see and do what every one of your courses asks
// for.
// This is the part with the windows. It scans the course folders (courses.ts),
// keeps your progress (progress.ts), and is the only part that touches files:
// the pages (apps/shared/page/ and page/) name an item, and this decides what
// to open.
import {
  BrowserWindow,
  Menu,
  app,
  dialog,
  globalShortcut,
  ipcMain,
  nativeTheme,
  safeStorage,
  screen,
  session,
  shell,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  ACTIONS,
  CARD,
  GLOBAL,
  GROUPS,
  accelerator,
  actionOf,
  clean,
  keyName,
  pairs,
  single,
} from '../shared/rules/keys.ts';
import * as maps from '../shared/rules/maps.ts';
import * as notes from '../shared/rules/notebook.ts';
import * as rules from '../shared/rules/rules.ts';
import * as adding from './adding.ts';
import * as captions from './captions.ts';
import {answers, answersPdf, opens, scan, slidesPdf} from './courses.ts';
import {Follow} from './follow.ts';
import {Live} from './syncing/live.ts';
import {load as mapOf} from './maps.ts';
import {Drive, SCHEME} from './syncing/onedrive.ts';
import * as pages from './pages.ts';
import {Progress} from './progress.ts';
import * as snapshot from './snapshot.ts';
import {Syncing} from './syncing/syncing.ts';
import {REPO, Update} from './update.ts';
import {COLORS, viewer} from './viewer.ts';
import * as where from './where.ts';
import {ready as showsKeys, which} from './which.ts';

// a copy for working on the code has settings, progress, and a lock of its own
const LOCAL =
  process.env.STUDY_PANE_LOCAL ||
  (where.DEV && path.join(where.AWAY, 'pane.trial', 'local'));
if (LOCAL) app.setPath('userData', LOCAL);
// the folder with a folder for each course. None yet: the first start fills it
const ROOT = where.HOME;
// the variable is for tests
const DIR =
  process.env.STUDY_PANE_PROGRESS ||
  (ROOT && path.join(where.sync(ROOT), 'progress'));
// what was added, and what still gets made from it (adding.ts)
const ADDED = DIR && path.resolve(DIR, '..', 'added');
// what the Android app shows, next to it: the app syncs cloud.sync/
const TABLET = DIR && path.resolve(DIR, '..', 'tablet');
// where progress was until 2026.12.22. Read if it's there, never written
const OLD = DIR && path.resolve(DIR, '..', '..', 'progress');
// every page, as tools/build/build_pages.py makes them from page/ here and in
// apps/shared/
const PAGES = path.join(import.meta.dirname, '../../built/windows');
const PAGE = f => path.join(PAGES, f);
// share of a vid played before closing it asks whether it's finished
const FINISHED = 0.9;
// seconds between saves of each kind of what's yours, while there's something
// to save
const SAVE_EVERY = {progress: 10, cards: 180, notes: 60, colors: 10};
// seconds between snapshots for the Android app, at least
const TELL_TABLET = 60;

// where class notes go, in each course's product/notes/. A test, or a copy for
// working on the code, never puts one with yours
const NOTES = !ROOT ? null : LOCAL ? path.join(LOCAL, 'notes') : ROOT;

// Chrome's own PDF viewer, in a frame of our page
const VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai';
/**
 * Whether a page may do what Windows or Chrome asks leave for. None of ours
 * needs any of it. The PDF viewer fills the screen with its Present, and saves
 * a PDF you wrote on where you say.
 */
const allowed = (what, url) =>
  ['fullscreen', 'fileSystem'].includes(what) && !!url?.startsWith(VIEWER);
function guard() {
  const its = session.defaultSession;
  its.setPermissionRequestHandler((w, what, answer, d) =>
    answer(allowed(what, d.requestingUrl)),
  );
  its.setPermissionCheckHandler((w, what, from, d) =>
    allowed(what, d.requestingUrl || from),
  );
}
app
  .whenReady()
  .then(guard) // before any window is there
  .catch(failed);

const BEHIND = COLORS.bg; // what's behind a window's page, before it's there
const hasViewer = win =>
  win.webContents.mainFrame.framesInSubtree.some(f => f.url.startsWith(VIEWER));
function web(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

// ---- the computer's own syncing (syncing/)

// locked by Windows for you alone
const SIGN = path.join(app.getPath('userData'), 'onedrive.sign.in');
const kept = {
  get: () => {
    try {
      return safeStorage.decryptString(fs.readFileSync(SIGN));
    } catch {
      return null;
    }
  },
  set: t => {
    if (t === null) return fs.rmSync(SIGN, {force: true});
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Windows can't lock the sign-in, so it isn't kept.");
    }
    fs.writeFileSync(SIGN, safeStorage.encryptString(t));
  },
};
// near: the tests' stand-in. A copy for working on the code never syncs your
// files
const near = process.env.STUDY_PANE_ONEDRIVE;
const may = !where.DEV || !!near;
const me = process.env.STUDY_PANE_DEVICE || os.hostname();
const OURS = 'study.pane/cloud.sync/';
/**
 * Where OneDrive's own program may have the courses on this computer. They're
 * copied from there, when they're the same, instead of downloaded.
 */
const beside = at => {
  const top = process.env.OneDriveConsumer || process.env.OneDrive;
  return top ? path.join(top, ...at.split('/')) : null;
};
const makeSyncing = more =>
  new Syncing({
    drive: new Drive({fetch, kept, test: near ? JSON.parse(near) : null}),
    live: o => new Live(o),
    keep: path.join(app.getPath('userData'), 'syncing'),
    using: ROOT,
    near: beside,
    rules: {
      its: p => p.startsWith(`${OURS}progress/devices/${me}/`),
      made: p =>
        p.startsWith(`${OURS}tablet/`) && !p.startsWith(`${OURS}tablet/link/`),
    },
    ...more,
  });
const ours = e =>
  e.senderFrame &&
  e.senderFrame.url.startsWith(`${pathToFileURL(PAGES).href}/`);
/**
 * Tell a window that syncing went on, four times a second at most. to: which
 * windows.
 */
const teller = to => {
  let at = 0;
  let next = null;
  return () => {
    clearTimeout(next);
    next = setTimeout(
      () => {
        at = Date.now();
        for (const w of BrowserWindow.getAllWindows()) {
          if (w.kind === to) w.webContents.send('syncing');
        }
      },
      Math.max(0, at + 250 - Date.now()),
    );
  };
};
/**
 * What the first start and Settings both ask for. Gives undefined for anything
 * else.
 */
async function syncingAsked(s, e, what, a) {
  const win = BrowserWindow.fromWebContents(e.sender);
  const sure = async o =>
    (
      await dialog.showMessageBox(win, {
        type: 'question',
        title: 'Study Pane',
        cancelId: 1,
        noLink: true,
        ...o,
      })
    ).response === 0;
  switch (what) {
    case 'signIn': {
      if (!near) app.setAsDefaultProtocolClient(SCHEME);
      s.trouble = ''; // why it didn't work the last time
      /* so the browser can come back here. A test never changes that */ web(
        s.drive.signIn(),
      );
      return 'Sign in on the page that opened in your browser. It comes back here by itself.';
    }
    case 'signOut': {
      if (
        await sure({
          message: 'Sign out of OneDrive?',
          detail:
            'Nothing syncs on this computer until you sign in again. Every file stays where it is.',
          buttons: ['Sign out', 'Cancel'],
        })
      ) {
        s.signOut();
      }
      return '';
    }
    case 'pause': {
      s.pause(!!a[0]);
      return '';
    }
    case 'want': {
      Menu.buildFromTemplate(
        [
          ['books', 'Books and other source files'],
          ['vids', 'Saved vids'],
        ].map(([k, label]) => ({
          label,
          type: 'checkbox',
          checked: !s.s.off.includes(k),
          click: i => s.want(k, i.checked),
        })),
      ).popup({window: win});
      return '';
    }
    default: {
      return null;
    }
  }
}

/**
 * The first start on this computer: you sign in, and the courses come. Once
 * every file is here, the pane opens by itself.
 */
function setUp() {
  if (!may) {
    dialog.showErrorBox(
      'Study Pane',
      'A copy for working on the code needs a folder with courses: STUDY_PANE_COURSES, or its places file.',
    );
    return app.quit();
  }
  let syncing = null;
  let win = null;
  let over = false;
  const tell = teller('setup');
  const told = () => {
    tell();
    if (over || syncing?.s.step !== 'on') return;
    // it's full, and written down as the one to use: the pane starts with it
    over = true;
    if (!near) {
      app.setLoginItemSettings({openAtLogin: true, args: ['--syncing']});
    }
    app.relaunch({args: []});
    app.quit();
  };
  app.setAppUserModelId('study.pane');
  app.on('second-instance', async (e, argv) => {
    const back = argv.find(x => x.startsWith(`${SCHEME}:`));
    if (back && syncing) {
      try {
        if (await syncing.drive.finish(back)) {
          syncing.trouble = '';
          syncing.start();
        }
      } catch (x) {
        syncing.trouble = x.message;
      }
      told();
    }
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.on('window-all-closed', () => app.quit());
  // it goes on from there the next time
  app.on('before-quit', () => syncing?.stop());
  ipcMain.handle('syncing', async (e, what, ...a) =>
    !ours(e)
      ? undefined
      : what === 'status'
        ? {...syncing.status(), first: true}
        : await syncingAsked(syncing, e, String(what), a),
  );
  app
    .whenReady()
    .then(() => {
      syncing = makeSyncing({told});
      win = new BrowserWindow({
        width: 760,
        height: 560,
        minWidth: 560,
        minHeight: 360,
        title: 'Study Pane',
        show: false,
        autoHideMenuBar: true,
        backgroundColor: BEHIND,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          preload: PAGE('preload.js'),
        },
      });
      win.kind = 'setup';
      win.removeMenu();
      win.once('ready-to-show', () => win.show());
      win.loadFile(PAGE('setup.html'));
      syncing.start();
    })
    .catch(failed);
}

/** A fault at the start is Electron's to report. */
function failed(e) {
  throw e;
}

function onScreen(b) {
  return (
    b &&
    screen
      .getAllDisplays()
      .some(
        ({workArea: a}) =>
          b.x < a.x + a.width - 80 &&
          b.x + b.width > a.x + 80 &&
          b.y >= a.y - 10 &&
          b.y < a.y + a.height - 80,
      )
  );
}

/** Full screen on or off. A PDF needs more than this: fullPdf(). */
function fill(win, on = !win.isFullScreen()) {
  if (on) win.wasMax = win.isMaximized();
  win.setFullScreen(on);
}

/** Everything in it is saved, and it's known where you are in it. */
async function leftPart(win) {
  if (win.left || win.isDestroyed()) return;
  const w = await Promise.race([
    win.webContents.executeJavaScript('apart.leaving()').catch(() => ''),
    new Promise(resolve => {
      setTimeout(resolve, 1500, '');
    }),
  ]);
  try {
    win.left = JSON.parse(w || '{}');
  } catch {
    win.left = {};
  }
}

/**
 * The first time: the answers on the other screen, or the two next to each
 * other if there's only one.
 */
function besides(vid, win) {
  const here = screen.getDisplayMatching(vid.getBounds());
  const other = screen.getAllDisplays().find(d => d.id !== here.id);
  if (other) {
    const a = other.workArea;
    const width = Math.min(1400, a.width);
    const height = Math.min(900, a.height);
    win.setBounds({
      x: a.x + Math.round((a.width - width) / 2),
      y: a.y + Math.round((a.height - height) / 2),
      width,
      height,
    });
    return;
  }
  const a = here.workArea;
  const left = Math.round(a.width * 0.5);
  if (vid.isFullScreen()) return;
  if (vid.isMaximized()) vid.unmaximize();
  const height = Math.min(a.height, 900);
  const y = a.y + Math.round((a.height - height) / 2);
  vid.setBounds({x: a.x, y, width: left, height});
  win.setBounds({x: a.x + left, y, width: a.width - left, height});
}

/**
 * Run a function in a window's PDF viewer. False if the viewer isn't there or
 * doesn't work this way.
 */
async function inViewer(win, f, ...args) {
  for (const frame of win.webContents.mainFrame.framesInSubtree.filter(x =>
    x.url.startsWith('chrome-extension:'),
  )) {
    // the answers and the slides have a viewer each: the first one this works
    // in is the one
    try {
      const there = await frame.executeJavaScript(
        `(${f})(...${JSON.stringify(args)})`,
        true,
      );
      if (there !== false) return there;
    } catch {
      /* try the next one */
    }
  }
  return false;
}

/**
 * Drawn off the screen: a hidden window's own picture may never come. It's
 * there once the page itself is, which is white, and not only the viewer's
 * dark ground.
 */
function firstPage(file) {
  const win = new BrowserWindow({
    show: false,
    width: 425,
    height: 550,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen: true,
    },
  });
  return new Promise(resolve => {
    let dark = false;
    let last = null;
    const late = setTimeout(() => resolve(last), 8000);
    win.webContents.on('paint', (e, part, p) => {
      const {width, height} = p.getSize();
      const bits = p.toBitmap();
      const at = (x, y) =>
        bits[4 * (Math.round(y * height) * width + Math.round(x * width))];
      const white = [
        [0.2, 0.3],
        [0.5, 0.3],
        [0.8, 0.3],
        [0.2, 0.6],
        [0.5, 0.6],
        [0.8, 0.6],
        [0.5, 0.85],
      ].filter(([x, y]) => at(x, y) > 245).length;
      if (white < 2) {
        dark = true;
      } else if (dark) {
        last = p;
      }
      // and what's drawn right after it
      if (dark && white > 4) {
        clearTimeout(late);
        setTimeout(() => resolve(last), 150);
      }
    });
    win
      .loadURL(`${pathToFileURL(file).href}#toolbar=0&navpanes=0&view=Fit`)
      .catch(() => resolve(null));
  })
    .then(p => p && p.resize({width: 360}).toJPEG(80))
    .finally(() => win.destroy());
}

/**
 * The words in a PDF, from Electron's own viewer: a window nobody sees opens
 * it.
 */
async function pdfWords(file) {
  const w = new BrowserWindow({
    show: false,
    webPreferences: {
      plugins: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    w.loadURL(pathToFileURL(file).href).catch(() => {});
    for (
      const end = Date.now() + 15_000;
      Date.now() < end && !w.isDestroyed();
    ) {
      const there = await inViewer(w, async () => {
        const v = document.querySelector('pdf-viewer');
        if (!v || v.loadState_ !== 'success') return false;
        // a whole book: its name says enough
        if (v.documentDimensions.pageDimensions.length > 150) {
          return {text: ''};
        }
        const p = v.pluginController_ || v.pluginController;
        p.selectAll();
        return {text: (await p.getSelectedText()).selectedText || ''};
      });
      if (there) return there.text;
      await new Promise(resolve => {
        setTimeout(resolve, 60);
      });
    }
    return '';
  } finally {
    if (!w.isDestroyed()) w.destroy();
  }
}

function start() {
  app.setAppUserModelId('study.pane'); // one taskbar button for all its windows
  const progress = new Progress(
    DIR,
    process.env.STUDY_PANE_DEVICE || os.hostname(),
    OLD,
  );
  for (const k of Object.values(progress.kept)) {
    k.keepIn(app.getPath('userData'));
  }
  let courses = [];
  let missing = []; // what the scan couldn't find, in plain words
  let main = null;
  let quitting = false;
  // newer versions, where the pane was installed
  const update = new Update(path.join(app.getPath('userData'), 'update'));
  let offered = '';
  let installing = false;
  // key -> window: a vid, a book section's chapter, a map, a wksht
  const windows = new Map();
  // webContents id -> { course, item, start, seconds }
  const playing = new Map();
  // "kite.101|vid:madeup01801" -> { course, unit, item }
  const index = new Map();

  // ---- what there is to do

  let syncing = null;
  let fresh = null;
  const tellSettings = teller('settings');
  async function startSyncing() {
    if (!may) return;
    syncing = makeSyncing({
      told: tellSettings,
      came: () => {
        if (!shown) return;
        clearTimeout(fresh);
        fresh = setTimeout(() => {
          rescan();
          tellAll();
        }, 300);
      },
    });
    if (syncing.s.was) {
      // Before anything here is read: what was saved last may still be there
      await syncing.bring();
      syncing.clear(f => shell.trashItem(f)).catch(() => {});
    }
    syncing.start();
  }
  /** The browser came back from Microsoft's page. */
  async function signedIn(address) {
    try {
      if (!(await syncing?.drive.finish(address))) return;
      syncing.trouble = '';
      syncing.start();
    } catch (e) {
      if (syncing) syncing.trouble = e.message;
    }
    openSettings();
    tellSettings();
  }
  /** A file that may be only in OneDrive, to open it now. */
  const got = async f => {
    if (!f || fs.existsSync(f) || !syncing?.away().has(f)) return f;
    try {
      return await syncing.lend(f);
    } catch (e) {
      dialog.showMessageBox(main, {
        type: 'info',
        title: 'Study Pane',
        message: "It couldn't be fetched from OneDrive.",
        detail: e.message,
      });
      return null;
    }
  };
  const again = () => {
    anew = true;
    app.relaunch();
    app.quit();
  };
  let anew = false; // it starts again by itself
  // With the pane closed it goes on syncing, as OneDrive's own program does: as
  // it closes, it starts again with ONLY_SYNC, which shows no window and only
  // syncs. Windows starts it that way too. Opening the pane is then that same
  // one, which opens its windows (second-instance).
  const ONLY_SYNC = '--syncing';
  // shown: it has its windows. wanted: you opened it again while it was closing
  let shown = false;
  let wanted = false;
  const syncs = () => !!syncing?.goesOn;
  // only when you say so in Settings, so what you turn off in Windows' own list
  // stays off
  const withWindows = on =>
    near
      ? app.emit('with-windows', on)
      : app.setLoginItemSettings({openAtLogin: on, args: [ONLY_SYNC]});
  let scanned = 0;
  function rescan() {
    scanned = Date.now();
    ({courses, problems: missing} = scan(ROOT, syncing?.away()));
    index.clear();
    for (const c of courses) {
      for (const g of c.groups) {
        for (const u of g.units) {
          for (const i of u.items) {
            index.set(`${c.code}|${i.id}`, {course: c.code, unit: u, item: i});
          }
        }
      }
    }
  }

  function view() {
    const v = snapshot.view(ROOT, {courses, problems: missing}, progress);
    return {
      ...v,
      adds: adding.waiting(ADDED).length,
      problems: [...v.problems, ...Object.values(unsaved).flat()],
    };
  }

  // The Android app shows this same list, from a snapshot that the app gets
  // from OneDrive (apps/android/).
  let sentAt = 0;
  let sending = null;
  function tellTablet(now) {
    clearTimeout(sending);
    sending = null;
    const rest = sentAt + TELL_TABLET * 1000 - Date.now();
    if (!now && rest > 0) {
      sending = setTimeout(tellTablet, rest);
      return;
    }
    try {
      if (
        snapshot.write(
          ROOT,
          path.join(TABLET, 'snapshot.json'),
          progress,
          unsaved.progress,
        )
      ) {
        sentAt = Date.now();
      }
    } catch {
      /* the tablet keeps the last one; the next save tries again */
    }
  }

  /**
   * What's yours (apps/shared/rules/yours.ts) is kept on this computer at once,
   * and put in OneDrive when you stop, or after a while. `name`: only this kind
   * of it. Gives what couldn't be saved.
   */
  const unsaved = {}; // for each kind, what went wrong the last time
  function save(name) {
    const now = Object.entries(progress.kept).filter(
      ([k, x]) => (!name || k === name) && x.busy,
    );
    for (const [k, x] of now) {
      unsaved[k] = x
        .save()
        .map(
          p =>
            `Couldn't save your ${x.kind.what} (${p}). ${x.safe ? "They're kept on this computer, and the pane" : 'The pane'} will try again.`,
        );
    }
    if (now.length) tellAll();
    return now.flatMap(([k]) => unsaved[k]);
  }

  /** Each typed note is a page to read too, in the course's product/notes/. */
  const noteFile = (c, key, ext) =>
    path.join(NOTES, c.folder, `${notes.place(c.code, key)}.${ext}`);
  const paged = {};
  function writePages() {
    for (const c of courses) {
      try {
        const {files, stamp} = progress.kept.notes.all(c.code);
        if (paged[c.code] === stamp) continue;
        for (const [key, n] of Object.entries(notes.gather(files).notes)) {
          const to = noteFile(c, key, 'md');
          const [side, day] = key.split('/');
          const there = fs.existsSync(to);
          if (notes.empty(n.html) && !there) continue;
          const text = `# ${c.name} ${side.toUpperCase()}, ${day.replaceAll('-', '.')}: typed notes\n\n${notes.markdown(n.html)}\n`;
          if (there && fs.readFileSync(to, 'utf8') === text) continue;
          fs.mkdirSync(path.dirname(to), {recursive: true});
          fs.writeFileSync(to, text);
        }
        paged[c.code] = stamp;
      } catch {
        /* the notes themselves are safe: the next change tries again */
      }
    }
  }
  /** What's written with the pen: each file's place in the course's folder. */
  const written = c => pages.written(path.join(NOTES, c.folder));
  /**
   * Every class has its pages for writing on ahead of time. Notes that can't be
   * read count as typed, so their pages stay.
   */
  function readyPages() {
    for (const c of courses) {
      try {
        const {notes: its, problems} = notes.gather(
          progress.kept.notes.all(c.code).files,
        );
        pages.ready(
          path.join(NOTES, c.folder),
          c,
          key =>
            problems.length > 0 || (its[key] && !notes.empty(its[key].html)),
        );
      } catch {
        /*
         * the next time the courses are read tries again, and opening one makes
         * it too
         */
      }
    }
  }

  function tellAll() {
    writePages();
    tellTablet();
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('changed');
    }
  }

  // ---- windows

  // sizes and places, kept per computer
  const boundsFile = path.join(app.getPath('userData'), 'windows.json');
  const bounds = (() => {
    try {
      return JSON.parse(fs.readFileSync(boundsFile, 'utf8'));
    } catch {
      return {};
    }
  })();

  // the keys you changed, kept per computer too
  const keysFile = path.join(app.getPath('userData'), 'keys.json');
  let keys = clean(
    (() => {
      try {
        return JSON.parse(fs.readFileSync(keysFile, 'utf8'));
      } catch {
        return null;
      }
    })(),
  );

  // the other settings, kept per computer as well
  const ownFile = path.join(app.getPath('userData'), 'settings.json');
  let own = {follow: true};
  try {
    own = {...own, ...JSON.parse(fs.readFileSync(ownFile, 'utf8'))};
  } catch {
    /* none changed yet */
  }
  const saveOwn = () => {
    try {
      fs.writeFileSync(ownFile, JSON.stringify(own, null, 1));
    } catch {
      /* it still counts until the pane closes */
    }
  };

  // the one theme there is, for title bars, menus, and Chrome's PDF viewer too
  nativeTheme.themeSource = 'light';

  /**
   * Where a kind of window was when it last closed, and whether it filled the
   * screen. A second one of the kind goes a
   *  little below the first. Nothing if it was on a screen that isn't there
   *  now.
   */
  function placeFor(place, kind) {
    const s = bounds[place] || bounds[kind];
    if (!onScreen(s)) return {};
    const {x, y, width, height, max, full} = s;
    const n = [...windows.values()].filter(w => w.place === place).length;
    if (!n) return {b: {x, y, width, height}, max, full};
    const b = {x: x + 32 * n, y: y + 32 * n, width, height};
    return {b: onScreen(b) ? b : {x, y, width, height}};
  }

  /**
   * Save where a window is now: its size and place when it doesn't fill the
   * screen, and whether it does.
   */
  function remember(win) {
    // still on its way to where it was
    if (win.isDestroyed() || !win.settled) return;
    const full = win.isFullScreen();
    const small = win.isMinimized();
    const max = full || small ? !!win.wasMax : win.isMaximized();
    let b = win.getNormalBounds();
    // that place can be on another screen than the one it fills
    if ((full || max) && !small) {
      const here = screen.getDisplayMatching(win.getBounds()).workArea;
      const there = screen.getDisplayMatching(b).workArea;
      if (here.x !== there.x || here.y !== there.y) {
        b = {...b, x: b.x - there.x + here.x, y: b.y - there.y + here.y};
      }
    }
    bounds[win.place] = {...b, max, full};
    try {
      fs.writeFileSync(boundsFile, JSON.stringify(bounds));
    } catch {
      /* only the window's place is lost */
    }
  }

  function open(key, kind, size, title, prefs = {}, place = kind) {
    const old = windows.get(key);
    if (old) {
      if (old.isMinimized()) old.restore();
      if (!old.isVisible()) old.show();
      old.focus();
      return {win: old, isNew: false};
    }
    const {b, max, full} = placeFor(place, kind);
    const win = new BrowserWindow({
      ...size,
      ...b,
      title,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: BEHIND,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        ...prefs,
      },
    });
    win.kind = kind;
    win.key = key;
    viewer(win.webContents);
    win.place = place;
    win.toFull = kind === 'pages' && full; // a PDF has to load first
    win.removeMenu();
    windows.set(key, win);
    win.once('ready-to-show', () => {
      const before = win.quietly && BrowserWindow.getFocusedWindow();
      if (win.quietly) {
        win.showInactive();
      } else {
        win.show();
      }
      if (max) {
        win.maximize();
        win.wasMax = true;
      }
      if (full && !win.toFull) fill(win, true);
      // filling the screen takes the keyboard
      if (before && !before.isDestroyed()) before.focus();
      win.settled = !win.toFull;
    });
    const tellFull = () => {
      if (!win.isDestroyed()) win.webContents.send('full', win.isFullScreen());
    };
    for (const e of ['enter-full-screen', 'leave-full-screen']) {
      win.on(e, tellFull);
    }
    // in full screen the page has to know when the mouse moves, and a PDF
    // doesn't tell it (sheet.ts)
    if (['vid', 'pages', 'answers'].includes(kind)) {
      let mouse = null;
      let was = '';
      const over = () => {
        const {x, y} = screen.getCursorScreenPoint();
        const box = win.getBounds();
        const now = `${x} ${y}`;
        if (
          now !== was &&
          was &&
          x >= box.x &&
          x < box.x + box.width &&
          y >= box.y &&
          y < box.y + box.height
        ) {
          win.webContents.send('mouse');
        }
        was = now;
      };
      const stop = () => {
        clearInterval(mouse);
        was = '';
      };
      win.on('enter-full-screen', () => {
        stop();
        mouse = setInterval(over, 200);
      });
      win.on('leave-full-screen', stop);
      win.on('closed', stop);
    }
    win.webContents.on('did-finish-load', tellFull);
    // two fingers on the touchpad: a PDF's pages zoom, in the viewer's own way
    if (['main', 'part', 'settings', 'vid'].includes(kind)) {
      win.webContents.on('did-finish-load', () =>
        win.webContents.setVisualZoomLevelLimits(1, 1),
      );
    }
    win.on('maximize', () => {
      win.wasMax = true;
    });
    // going to full screen or the taskbar can say this too
    win.on('unmaximize', () =>
      setTimeout(() => {
        if (!win.isDestroyed() && !win.isFullScreen() && !win.isMinimized()) {
          win.wasMax = win.isMaximized();
        }
      }, 300),
    );
    let soon = null;
    for (const e of [
      'move',
      'resize',
      'maximize',
      'unmaximize',
      'enter-full-screen',
      'leave-full-screen',
    ]) {
      // in case the computer stops
      win.on(e, () => {
        clearTimeout(soon);
        soon = setTimeout(remember, 500, win);
      });
    }
    listen(win);
    showsKeys(win);
    win.on('page-title-updated', e => e.preventDefault());
    win.on('closed', () => windows.delete(key));
    win.on('close', () => {
      clearTimeout(soon);
      remember(win);
    });
    // A page of the web opens only when you press a link to it, once for each
    // press. A map tells which one that was (typing.ts)
    let link = ''; // the one the mouse or the keyboard is on
    let pressed = 0;
    const press = () => {
      pressed = Date.now();
    };
    win.webContents.on('update-target-url', (e, url) => {
      link = url;
    });
    win.webContents.on('before-mouse-event', (e, m) => {
      if (m.type === 'mouseDown' || m.type === 'mouseUp') press();
    });
    win.webContents.on('before-input-event', (e, k) => {
      if (k.type === 'keyDown' && k.key === 'Enter') press();
    });
    const goTo = (url, sure = false) => {
      const its = url === link && Date.now() - pressed < 5000;
      pressed = 0;
      if (kind !== 'map' && (its || sure)) web(url);
    };
    win.webContents.setWindowOpenHandler(({url}) => {
      goTo(url);
      return {action: 'deny'};
    });
    // the pages stay put; a map's links open their own way
    win.webContents.on('will-navigate', (e, url) => {
      if (url.split('#')[0] === win.webContents.getURL().split('#')[0]) return;
      e.preventDefault();
      if (/^https?:/.test(url)) {
        // a PDF's own links: its viewer opens one only when it's pressed, and
        // then no page of ours is the one that asks
        goTo(url, !e.initiator && hasViewer(win));
      } else if (/^file:.*\.html(#|$)/i.test(url)) {
        const p = fileURLToPath(url.split('#')[0]);
        if (p.startsWith(ROOT) && fs.existsSync(p)) {
          openMap(p, path.basename(p));
        }
      }
    });
    return {win, isNew: true};
  }

  /**
   * The keys, the same in every window. They're caught here first, so they work
   * with the keyboard inside a PDF too. What a window can't do itself goes to
   * where it belongs: the main window, or a vid,
   *  the window's own or the one you used last. A vid and the flashcards take
   *  what's one press by themselves.
   */
  // a part's own window does what's about that part
  const HERE = new Set(['full', 'settings', 'quit']);
  const APART = {
    calendar: ['cal', 'calview', 'calcourse'],
    cards: ['cards'],
    'class.notes': ['allnotes', 'notes'],
  };
  const ONLY = {update: 'settings', github: 'settings', marks: 'pages'};
  const VID = ['captions', 'words', 'over', 'clear', 'slides'];
  function listen(win) {
    const two = pairs();
    const its = () => win.vid && windows.get(win.vid);
    const itself = a =>
      win.part
        ? !!APART[win.part]?.includes(a) || a === `pop.${win.part}`
        : win.kind === 'vid'
          ? [...VID, 'bar'].includes(a)
          : a === 'bar'
            ? ['pages', 'answers'].includes(win.kind)
            : a === 'slides'
              ? win.kind === 'answers'
              : a === 'over'
                ? !!win.hasAnswers
                : a === 'clear' && !!win.hasAnswers && !!win.leads;
    /** Whether two letters do something here. */
    const can = a =>
      HERE.has(a) ||
      (ONLY[a]
        ? win.kind === ONLY[a]
        : a.startsWith(CARD)
          ? !!win.also?.includes(a)
          : VID.includes(a) || a === 'bar'
            ? itself(a) || (VID.includes(a) && !!(its() || latest()))
            : !!GROUPS.slice(0, 3).some(([, , ...all]) =>
                all.some(([x]) => x === a),
              ));
    const full = () => (win.kind === 'pages' ? fullPdf(win) : fill(win));
    function go(a) {
      if (a === 'quit') {
        setImmediate(() => main.close());
      } else if (a === 'full') {
        full();
      } else if (a === 'settings') {
        openSettings();
      } else if (a === 'slides' && win.kind === 'answers') {
        flip(win);
      } else if (ONLY[a] || a.startsWith(CARD) || itself(a)) {
        act(win, a);
      } else if (VID.includes(a)) {
        act(its() || latest(), a);
      } else {
        if (win !== main) {
          if (main.isMinimized()) main.restore();
          main.show();
          main.focus();
        }
        act(main, a);
      }
    }
    const letGo = () => {
      if (two.stop()) which(win);
    };
    win.on('blur', letGo);
    win.webContents.on('before-mouse-event', (e, m) => {
      if (m.type === 'mouseDown') letGo();
    });
    win.webContents.on('before-input-event', (e, k) => {
      if (
        k.type !== 'keyDown' ||
        ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(k.key)
      ) {
        return;
      }
      // you're typing, or Settings waits for a new key
      if (win.typing || win.catching) return letGo();
      const name = keyName(k);
      const began = !!two.first;
      // a letter held down is one press
      if (k.isAutoRepeat && (began || (name && !single(name)))) {
        return e.preventDefault();
      }
      const hit = two.press(keys, name, can);
      if (hit) {
        e.preventDefault();
        which(win, hit.next && hit);
        if (hit.a) go(hit.a);
        return;
      }
      const a = actionOf(keys, name);
      const mine = its();
      const once = f => {
        e.preventDefault();
        if (!k.isAutoRepeat) f();
      };
      if (win.kind === 'settings') {
        if (a && can(a)) once(() => go(a));
        return;
      }
      if (k.key === 'Escape') {
        if (win.sheet) {
          once(() => act(win, 'over'));
        } else if (win.isFullScreen()) {
          once(full);
        }
      } else if (a && can(a)) {
        once(() => go(a));
      } // F11, or a key you chose
      // with the answers over it, the PDF can have the keyboard
      else if (win.kind === 'vid') {
        if (win.sheet) toVid(win, e, k, a);
      }
      // the arrows turn a PDF's pages, and scroll the others. A space presses a
      // button, or goes down a page
      else if (
        !(k.key.startsWith('Arrow') && win.kind !== 'answers') &&
        !(k.key === ' ' && !mine) &&
        (mine || latest())
      ) {
        toVid(mine || latest(), e, k, a);
      }
    });
  }
  // true: as if you pressed it there
  const act = (win, action) =>
    win.webContents
      .executeJavaScript(`act(${JSON.stringify(action)})`, true)
      .catch(() => {});

  function openMain() {
    const {win, isNew} = open(
      'main',
      'main',
      {width: 1440, height: 960, minWidth: 720, minHeight: 480},
      'Study Pane',
      {preload: PAGE('preload.js')},
    );
    main = win;
    if (!isNew) return;
    win.loadFile(PAGE('main.html'));
    // also after it starts over
    win.webContents.on('did-finish-load', () => tellApart());
    win.on('focus', tellAll); // OneDrive may have brought newer progress
    // closing the pane closes every window, so an open vid can still ask
    win.on('close', async e => {
      if (quitting) return;
      e.preventDefault();
      for (const w of windows.values()) {
        if (w !== win && !(await finish(w))) {
          installing = false;
          return;
        }
      }
      quitting = true;
      save();
      app.quit();
    });
  }

  /**
   * A part of the panel in a window of its own: the main page again, with only
   * that part on it (apart.ts).
   */
  const PARTS = {
    'concept.map': ['Concept map', 900, 860],
    'study.guide': ['Study guide', 820, 900],
    'course.map': ['Course map', 1100, 860],
    calendar: ['Calendar', 1000, 900],
    cards: ['Flashcards', 640, 800],
    'class.notes': ['Class notes', 820, 900],
  };
  const partOf = id => windows.get(`part|${id}`);
  const tellApart = back => {
    if (!main.isDestroyed()) {
      main.webContents.send(
        'apart',
        Object.keys(PARTS).filter(x => partOf(x)),
        back,
      );
    }
  };
  function openPart(id, at) {
    const [name, width, height] = PARTS[id];
    const {win, isNew} = open(
      `part|${id}`,
      'part',
      {width, height, minWidth: 420, minHeight: 420},
      name,
      {preload: PAGE('preload.js')},
      `part.${id}`,
    );
    if (!isNew) return;
    Object.assign(win, {part: id, was: at, calls: []});
    win.loadFile(PAGE('main.html'), {query: {part: id}});
    // it says first where you are in it, so the panel goes on from there
    win.on('close', async e => {
      if (win.left || quitting) return;
      e.preventDefault();
      await leftPart(win);
      win.close();
    });
    win.on('closed', () => {
      if (!quitting) tellApart({id, where: win.left});
    });
    tellApart();
  }

  /** at: a flashcard's place in it, to look at. */
  function openVid(course, unit, item, at) {
    const {win, isNew} = open(
      `vid|${course}|${item.id}`,
      'vid',
      {width: 1280, height: 860, minWidth: 560, minHeight: 400},
      `${unit.label}: ${item.title}`,
      {
        preload: PAGE('preload.js'),
        autoplayPolicy: 'no-user-gesture-required',
        plugins: true,
      },
    );
    if (!isNew) {
      if (at != null) {
        win.webContents
          .executeJavaScript(`lookAt(${Number(at)})`)
          .catch(() => {});
      }
      return;
    }
    win.item = {course, id: item.id};
    const its = wkshtOf(`${course}|${item.id}`);
    if (its) {
      win.wksht = {
        path: path.relative(ROOT, its.file).split(path.sep).join('/'),
        title: its.title,
        pages: answers(ROOT, its.file).pages,
      };
    }
    win.time = progress.get(course).of(item.id).at || 0;
    win.leads = `${course}|${item.id}`;
    lastVid = win;
    lead(win);
    win.on('focus', () => {
      lastVid = win;
      lead(win);
    });
    takeKeys();
    win.loadFile(PAGE('vid.html'), {
      query: {
        key: `${course}|${item.id}`,
        ...(at != null && {look: String(Number(at))}),
      },
    });
    win.on('close', e => {
      if (win.asked) return;
      e.preventDefault();
      finish(win);
    });
    win.on('closed', () => {
      closeAnswers(win);
      takeKeys();
    });
  }

  /**
   * A book at one of its sections, with its wksht to go along: the tablet's and
   * the answers' pages turn with the book's, as with a vid's
   *  (2026.12.23). `aside`: opened from a vid, to look something up, so the
   *  tablet stays with the vid.
   */
  function openBook(course, unit, item, aside, page, marks) {
    const w = unit.items.find(
      i => i.type === 'wksht' && i.book === item.book && i.file,
    );
    const key = w ? `${course}|${w.id}` : '';
    const its = w && fs.existsSync(answersPdf(w.file));
    const timed = w ? answers(ROOT, w.file).pages : [];
    const {win, isNew} = openPdf(
      `book|${unit.path}|${item.doc}`,
      item.file,
      `${unit.label}: ${unit.title}${item.optional ? `, ${item.bookName}` : ''}`,
      page || item.first,
      `${course}|${item.id}`,
      'book',
      '',
      {
        lead: key,
        answers: its && answersPdf(w.file),
        quiet: aside || !timed.length,
        turned: !!page && page !== item.first,
        marks,
      },
    );
    win.leads = key;
    win.wksht = w && {
      path: path.relative(ROOT, w.file).split(path.sep).join('/'),
      title: w.title,
      pages: timed,
    };
    win.time = page || rules.startOf(timed, item.section, item.first);
    win.aside = !!aside && (isNew || win.aside);
    lead(win);
    if (!isNew) {
      passOn(win);
      return;
    }
    win.on('focus', () => lead(win));
    win.on('closed', () => closeAnswers(win));
  }

  /** The answers of a vid or book close with it. */
  function closeAnswers(win) {
    const a = win.leads && windows.get(`answers|${win.leads}`);
    if (a) {
      a.withVid = true;
      a.close();
    }
    tellFollower();
  }

  // The tablet's wksht follows the vid or book used last (follow.ts). A book
  // opened from a vid only does once no vid is open.
  let led = null;
  const lead = win => {
    if (!win.aside || !vids().length) led = win;
    tellFollower();
  };
  function leader() {
    const left = [...windows.values()].filter(w => !w.isDestroyed());
    const all = left.filter(
      w => w.kind === 'vid' || (w.leads && !(w.aside && vids().length)),
    );
    return all.includes(led) ? led : all.pop();
  }
  const pageOf = win =>
    win.wksht
      ? rules.turnTo(win.wksht.pages, win.time || 0, win.kind !== 'vid')
      : 0;
  const follow = new Follow(path.join(TABLET, 'link'), () => {
    const win = own.follow && leader();
    const f = win && win.wksht && find(win.leads);
    if (!f) return null;
    return {
      key: win.leads,
      path: win.wksht.path,
      title: win.wksht.title,
      page: pageOf(win),
      done: !!progress.get(f.course).of(f.item.id, f.item.was).done,
    };
  });
  const tellFollower = () => {
    if (own.follow || follow.timer) follow.start();
  };

  /** It moved: turn the tablet's page, and the answers'. */
  function passOn(win) {
    if (win === leader()) follow.moved(`${win.leads} ${pageOf(win)}`);
    const a = windows.get(`answers|${win.leads}`);
    if (a && !a.isDestroyed()) a.webContents.send('time', win.time);
  }

  /** The wksht of a vid, by the vid's key, or of a book, by the wksht's own. */
  function wkshtOf(key) {
    const f = find(key);
    const w =
      f &&
      (f.item.type === 'wksht'
        ? f.item
        : f.unit.items.find(i => i.type === 'vidwksht' && i.of === f.item.id));
    return w && w.file ? w : null;
  }
  /** The vid or book that's open with that key. */
  const hostOf = key =>
    [...windows.values()].find(w => w.leads === key && !w.isDestroyed());

  /**
   * The answers window of a vid or book that's open. "Quietly" leaves you in
   * it, and leaves the answers blurred: when you ask for them yourself, they're
   * there to be read.
   */
  function openAnswers(key, quietly) {
    const vid = hostOf(key);
    const w = wkshtOf(key);
    if (!vid || !w || (quietly && windows.has(`answers|${key}`))) return;
    // a book's starts out where the vid's was
    const place = vid.kind === 'vid' ? 'answers' : 'answers.book';
    const {win, isNew} = open(
      `answers|${key}`,
      'answers',
      {width: 1000, height: 720, minWidth: 420, minHeight: 320},
      `${vid.kind === 'vid' ? 'Answers and slides' : 'Answers'}: ${w.title}`,
      {preload: PAGE('preload.js'), plugins: true},
      place,
    );
    if (!quietly) setClear(key, true);
    if (!isNew) return;
    win.quietly = quietly;
    win.vid = vid.key;
    // which puts them away there: never in two places
    vid.webContents.send('answers.window', true);
    if (!onScreen(bounds[place] || bounds.answers)) besides(vid, win);
    win.loadFile(PAGE('answers.html'), {query: {key}});
    win.on('close', () => {
      if (vid.isDestroyed()) return;
      vid.webContents.send('answers.window', false);
      if (!win.withVid && !quitting) vid.webContents.send('answers.closed');
      if (!vid.sheet) setClear(key, false);
    });
  }

  /**
   * Unblur a vid's or book's answers, in their window and over it, or blur them
   * again. They're blurred the next time they're opened.
   */
  function setClear(key, on) {
    for (const w of [hostOf(key), windows.get(`answers|${key}`)]) {
      if (w && !w.isDestroyed()) {
        w.clear = on;
        w.webContents.send('clear', on);
      }
    }
  }

  /** Switch an answers window between the answers and the slides. */
  const flip = win =>
    win.webContents.executeJavaScript('sheet.flip()').catch(() => {});

  /** Do what a key does in a vid, wherever the keyboard is. */
  function toVid(vid, e, k, action) {
    if (!action) return;
    e?.preventDefault();
    if (k.isAutoRepeat && action !== 'back' && action !== 'ahead') return;
    act(vid, action);
  }

  // Global hotkeys: they reach the vid used last from any program. They're only
  // taken from Windows while a vid is open, and not while Settings is in front,
  // where pressing one has to reach the page.
  let lastVid = null;
  const struck = {};
  const vids = () =>
    [...windows.values()].filter(w => w.kind === 'vid' && !w.isDestroyed());
  const latest = () => (vids().includes(lastVid) ? lastVid : vids().pop());
  const taking = () =>
    ACTIONS.filter(([a]) => a.startsWith(GLOBAL) && keys[a][0]).map(([a]) => [
      a,
      accelerator(keys[a][0]),
    ]);
  const take = (key, f) => {
    try {
      return globalShortcut.register(key, f);
    } catch {
      return false;
    }
  };
  function takeKeys(pause = false) {
    globalShortcut.unregisterAll();
    if (pause || !vids().length) return;
    for (const [a, key] of taking()) {
      take(key, () => strike(a.slice(GLOBAL.length)));
    }
  }
  function strike(action) {
    const vid = latest();
    const now = Date.now();
    const held = now - (struck[action] || 0) < 200;
    struck[action] = now;
    if (vid && !(held && action !== 'back' && action !== 'ahead')) {
      toVid(vid, null, {}, action);
    }
  }

  function openSettings() {
    const {win, isNew} = open(
      'settings',
      'settings',
      {width: 760, height: 860, minWidth: 560, minHeight: 360},
      'Study Pane: Settings',
      {preload: PAGE('preload.js')},
    );
    if (!isNew) return;
    win.loadFile(PAGE('settings.html'));
    win.on('focus', () => takeKeys(true));
    win.on('blur', () => takeKeys());
    win.on('closed', () => takeKeys());
  }

  /**
   * A PDF in a window of its own: a book with two pages side by side, anything
   * else one page at a time.
   */
  function openPdf(
    key,
    file,
    title,
    page,
    item,
    place,
    by,
    {answers: itsAnswers, vid, lead: leads, quiet, turned, marks} = {},
  ) {
    // two pages, or one wide wksht page, need the width
    const room = screen.getPrimaryDisplay().workAreaSize;
    const {win, isNew} = open(
      key,
      'pages',
      {
        width: Math.min(1500, room.width),
        height: Math.min(1000, room.height),
        minWidth: 480,
        minHeight: 400,
      },
      title,
      {preload: PAGE('preload.js'), plugins: true},
      place,
    );
    win.setTitle(title);
    // it's there: only turn to the page
    if (
      !isNew &&
      place === 'book' &&
      win.file === file &&
      !win.webContents.isLoading()
    ) {
      win.webContents.send('go', {key: item, page: page || 1, marks, turned});
      return {win, isNew};
    }
    win.file = file;
    win.vid = vid;
    win.hasAnswers = !!itsAnswers;
    win.sheet = false;
    const query = {
      file: pathToFileURL(file).href,
      page: String(page || 1),
      title,
      key: item || '',
      by: by || '',
      two: place === 'book' ? '1' : '',
      // lead: the wksht that follows a book
      answers: itsAnswers ? pathToFileURL(itsAnswers).href : '',
      lead: leads || '',
      quiet: quiet ? '1' : '',
      marks: marks === undefined ? '' : JSON.stringify(marks),
      of: vid ? vid.slice('vid|'.length) : '',
    };
    win.loadFile(PAGE('pdf.html'), {query});
    return {win, isNew};
  }

  /**
   * The session of the maps' windows. Such a page has all it needs in it, so
   * here it gets itself and nothing else: no other file, nothing from the
   * internet, no permission, and nothing is kept.
   */
  let alone = null;
  function forMaps() {
    if (alone) return alone;
    const its = session.fromPartition('maps');
    const at = file => `map|${path.resolve(file)}`.toLowerCase();
    its.webRequest.onBeforeRequest((d, answer) => {
      const win = d.webContents && BrowserWindow.fromWebContents(d.webContents);
      const isIts =
        d.resourceType === 'mainFrame' &&
        /^file:/i.test(d.url) &&
        !!win?.key.startsWith('map|') &&
        at(win.key.slice('map|'.length)) === at(fileURLToPath(d.url));
      answer({cancel: !isIts});
    });
    its.setPermissionRequestHandler((w, what, answer) => answer(false));
    its.setPermissionCheckHandler(() => false);
    its.on('will-download', e => e.preventDefault());
    // what isn't a request, such as a call, finds nobody at this address
    const ready = its.setProxy({
      mode: 'fixed_servers',
      proxyRules: 'http://127.0.0.1:9',
      proxyBypassRules: '<-loopback>',
    });
    alone = {its, ready};
    return alone;
  }

  function openMap(file, title) {
    const {its, ready} = forMaps();
    // the course map has a place of its own
    const ofCourse = courses.some(c => c.links.some(l => l.file === file));
    const {win, isNew} = open(
      `map|${file}`,
      'map',
      {width: 1200, height: 900},
      title,
      {preload: PAGE('typing.js'), session: its},
      ofCourse ? 'map.course' : 'map',
    );
    if (!isNew) return;
    win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    ready
      .then(() => {
        if (!win.isDestroyed()) win.loadFile(file);
      })
      .catch(failed);
  }

  // ---- the PDF viewer

  // Electron's PDF viewer has no setting for two pages, so these use its own
  // commands. It sits in a frame inside pdf.html that only this part of the
  // pane can reach. Its insides can change with a new Electron: then these
  // return false, and the PDF still opens, one page at a time.

  /**
   * One page or two, fitted to the window, with this page showing. Waits for
   * the PDF to load: the one with this number in its address.
   */
  async function showSpread(win, page, load, two) {
    for (let i = 0; i < 300 && !win.isDestroyed(); i++) {
      const ready = await inViewer(
        win,
        async (toPage, nth, spread) => {
          const v = document.querySelector('pdf-viewer');
          if (
            !v ||
            v.loadState_ !== 'success' ||
            !String(v.originalUrl).includes(`?${nth}#`)
          ) {
            return false;
          }
          const n = v.documentDimensions.pageDimensions.length;
          const until = async (f, ms) => {
            for (let t = 0; t < ms && !f(); t += 20) {
              await new Promise(resolve => {
                setTimeout(resolve, 20);
              });
            }
            return f();
          };
          window.wanted = Math.min(toPage, n) - 1;
          const fit = () => v.viewport.fitToPage({page: window.wanted});
          if (spread && n > 1 && !v.viewport.twoUpViewEnabled()) {
            // Up to a second after the change, the viewer calls this once to go
            // to a page it works out, often the wrong one.
            const stop = () => {
              delete v.viewport.goToPage;
            };
            v.viewport.goToPage = () => {
              stop();
              fit();
            };
            setTimeout(stop, 5000);
            v.shadowRoot
              .querySelector('#toolbar')
              .shadowRoot.querySelector('#twoPageViewButton')
              .click();
            if (!(await until(() => v.viewport.twoUpViewEnabled(), 3000))) {
              stop();
              return false;
            }
          }
          fit();
          // the viewer's own Fit button now offers the other choice
          v.forceFit('fit-to-page');
          v.shadowRoot.querySelector('#plugin').focus();
          return true;
        },
        page,
        load,
        two,
      );
      if (ready) {
        // opened again in full screen
        if (!win.isDestroyed() && win.isFullScreen()) {
          await dress(win, true, page - 1);
        }
        return true;
      }
      await new Promise(resolve => {
        setTimeout(resolve, 100);
      });
    }
    return false;
  }

  /**
   * Go to a page in the PDF that's open, and leave the view as it is. With
   * several open: the one with `load` in its address.
   */
  const showPage = (win, page, load) =>
    inViewer(
      win,
      (toPage, nth) => {
        const v = document.querySelector('pdf-viewer');
        if (!v || (nth && !String(v.originalUrl).includes(`?${nth}#`))) {
          return false;
        }
        // so pdf.ts loads it again
        if (v.loadState_ !== 'success' || v.showErrorDialog) return false;
        // only once it has loaded: there's none before that
        const viewport = v.viewport;
        toPage = Math.min(toPage, v.documentDimensions.pageDimensions.length);
        window.wanted = toPage - 1;
        if (viewport.fittingType === 'fit-to-page') {
          viewport.fitToPage({page: toPage - 1});
        } else {
          viewport.goToPage(toPage - 1);
        }
        return true;
      },
      page,
      load,
    );

  /**
   * Boxes over a page, so what you came for stands out: [[left, top, right,
   * bottom], ...], as parts of the page. None takes them away. They stay on
   *  their page however it's scrolled and zoomed, and are only drawn over it:
   *  the PDF isn't touched.
   */
  const markPdf = (win, load, page, marks, colors) =>
    inViewer(
      win,
      (nth, toPage, boxesOf, [inside, edge]) => {
        const v = document.querySelector('pdf-viewer');
        if (
          !v ||
          !String(v.originalUrl).includes(`?${nth}#`) ||
          v.loadState_ !== 'success'
        ) {
          return false;
        }
        const port = v.viewport;
        const over = v.shadowRoot.querySelector('#main');
        window.spots?.away();
        if (
          !boxesOf.length ||
          toPage > v.documentDimensions.pageDimensions.length
        ) {
          return true;
        }
        const boxes = boxesOf.map(() =>
          Object.assign(document.createElement('div'), {className: 'spot'}),
        );
        for (const b of boxes) {
          b.style.cssText = `position:fixed;pointer-events:none;box-sizing:border-box;mix-blend-mode:multiply;background:${inside};border-radius:3px;outline:1.5px solid ${edge}`;
        }
        let zoom = port.getZoom();
        let wait = 0;
        const draw = () => {
          const r = port.getPageScreenRect(toPage - 1);
          for (const [n, [a, b, c, d]] of boxesOf.entries()) {
            Object.assign(boxes[n].style, {
              left: `${r.x + a * r.width - 2}px`,
              top: `${r.y + b * r.height - 1}px`,
              width: `${(c - a) * r.width + 4}px`,
              height: `${(d - b) * r.height + 2}px`,
              visibility: wait ? 'hidden' : '',
            });
          }
        };
        const was = port.viewportChangedCallback_;
        const mine = (...a) => {
          was?.(...a);
          // the page is drawn at its new size a moment later: away until then
          if (port.getZoom() !== zoom) {
            zoom = port.getZoom();
            clearTimeout(wait);
            wait = setTimeout(() => {
              wait = 0;
              draw();
            }, 250);
          }
          draw();
        };
        port.viewportChangedCallback_ = mine;
        addEventListener('resize', draw);
        window.spots = {
          away() {
            for (const b of boxes) {
              b.remove();
            }
            clearTimeout(wait);
            removeEventListener('resize', draw);
            if (port.viewportChangedCallback_ === mine) {
              port.viewportChangedCallback_ = was;
            }
            window.spots = null;
          },
        };
        over.append(...boxes);
        // zoomed in, the page can be there and the spot not
        const r = port.getPageScreenRect(toPage - 1);
        const top = r.y + boxesOf[0][1] * r.height;
        const left = r.x + boxesOf[0][0] * r.width;
        if (
          port.fittingType !== 'fit-to-page' &&
          (top < 80 ||
            top > innerHeight - 120 ||
            left < 0 ||
            left > innerWidth - 120)
        ) {
          const z = port.getZoom();
          const p = v.documentDimensions.pageDimensions[toPage - 1];
          port.goToPageAndXy(
            toPage - 1,
            Math.max(0, boxesOf[0][0] * p.width - 30 / z),
            Math.max(0, boxesOf[0][1] * p.height - innerHeight / 4 / z),
          );
        }
        draw();
        return true;
      },
      load,
      page,
      marks,
      colors,
    );

  /**
   * Full screen on or off: nothing but the pages, fitted to the screen. It's
   * the window that fills the screen, never the
   *  viewer's own Present command: that one lifts the PDF out of its page and
   *  puts it back, which can start the PDF engine again with nothing left to
   *  load ("Failed to load PDF document"). Hiding the PDF with display: none
   *  always does.
   */
  async function fullPdf(win) {
    const on = !win.isFullScreen();
    const page = await inViewer(win, () => {
      const v = document.querySelector('pdf-viewer');
      return v.loadState_ === 'success' && v.viewport.getMostVisiblePage();
    });
    fill(win, on);
    if (page !== false) await dress(win, on, page);
  }

  /**
   * The viewer for full screen: its bars hidden, the pages fitted, and the
   * wheel and arrow keys turning them. Or as it was.
   */
  const dress = (win, on, page) =>
    inViewer(
      win,
      async (isOn, toPage) => {
        const v = document.querySelector('pdf-viewer');
        if (v.loadState_ !== 'success' || v.showErrorDialog) return false;
        const port = v.viewport;
        if (isOn && port.savedZoom_ === null) port.saveZoomState();
        for (const id of ['toolbar', 'sidenav-container']) {
          v.shadowRoot.querySelector(`#${id}`).style.display = isOn
            ? 'none'
            : '';
        }
        // the wheel turns pages
        port.gestureDetector_.setPresentationMode(isOn);
        v.pluginController_.setPresentationMode(isOn);
        if (isOn) {
          port.arrowUpDownHandler_ = (e, typing) => {
            if (typing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
              return;
            }
            if (e.key === 'ArrowDown') {
              port.goToNextPage();
            } else {
              port.goToPreviousPage();
            }
            e.preventDefault();
          };
        } else {
          delete port.arrowUpDownHandler_;
        }
        // until the window has its new size
        for (let same = 0, was = '', n = 0; same < 4 && n < 60; n++) {
          await new Promise(resolve => {
            setTimeout(resolve, 25);
          });
          const now = `${innerWidth} ${innerHeight}`;
          same = now === was ? same + 1 : 0;
          was = now;
        }
        if (!isOn && port.savedZoom_ !== null) port.restoreZoomState();
        if (isOn || port.fittingType === 'fit-to-page') {
          port.fitToPage({page: toPage});
        } else {
          port.goToPage(toPage);
        }
        // so the arrow keys turn the pages
        v.shadowRoot.querySelector('#plugin').focus();
        return true;
      },
      on,
      page,
    );

  // ---- closing a vid

  /**
   * Save a window's vid, ask about finishing it, and close it. False if you
   * went back to the vid.
   */
  async function finish(win) {
    if (win.isDestroyed()) return true;
    if (win.part) await leftPart(win);
    if (win.item) {
      if (win.asking) return false;
      // the window can be gone after the wait, as when the whole pane closes:
      // what you did is still saved
      const {course, id} = win.item;
      const page = win.webContents.id;
      await Promise.race([
        win.webContents.executeJavaScript('pauseAndReport()').catch(() => {}),
        new Promise(resolve => {
          setTimeout(resolve, 1000);
        }),
      ]);
      const s = progress.get(course).of(id);
      if (!s.done && rules.share(s) >= FINISHED && !win.isDestroyed()) {
        win.asking = true;
        if (win.isMinimized()) win.restore();
        const {response} = await dialog.showMessageBox(win, {
          type: 'question',
          title: 'Study Pane',
          message: 'Mark this vid completed?',
          detail: `${win.getTitle()}\nYou've watched ${Math.floor(rules.share(s) * 100)}% of it.`,
          buttons: ['Mark completed', 'Not yet', 'Keep watching'],
          defaultId: 0,
          cancelId: 2,
          noLink: true,
        });
        win.asking = false;
        if (response === 2) return false;
        if (response === 0) {
          progress.change(course, id, {done: new Date().toISOString()});
        }
      }
      const p = playing.get(page);
      if (p && p.seconds >= 5) {
        progress.record(course, {
          id,
          start: p.start,
          seconds: Math.round(p.seconds),
        });
      }
      playing.delete(page);
      const its = windows.get(`answers|${course}|${id}`);
      if (its) its.withVid = true; // closing with the vid isn't you closing it
      win.asked = true;
      save('progress');
    }
    if (!win.isDestroyed()) {
      win.destroyOnClose = true;
      win.close();
    }
    return true;
  }

  // ---- what the pages can ask for

  const find = key => index.get(String(key));
  const unitAt = (course, at) =>
    (courses.find(c => c.code === course)?.groups || [])
      .flatMap(g => g.units)
      .find(u => u.path === at);
  const handle = (name, f) =>
    ipcMain.handle(name, (e, ...a) => {
      if (ours(e)) return f(e, ...a);
    });

  handle('view', (e, afresh) => {
    if (afresh) {
      rescan();
      readyPages();
    }
    return view();
  });

  // Files you add to your courses (adding.ts). A page has a number for each,
  // and never where it is
  const added = new Map(); // number -> { file, stem }
  let nth = 0;
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
      .map(n => String(n).padStart(2, '0'))
      .join('-');
  };
  const taken = paths =>
    adding.all(paths).map(file => {
      const has = [...added].find(([, x]) => x.file === file);
      if (has) return has[0];
      added.set(++nth, {file});
      return nth;
    });
  const addLines = ids => ({
    places: adding.places(courses),
    rows: ids
      .filter(id => added.has(id))
      .map(id => {
        const {file} = added.get(id);
        return {
          id,
          name: path.basename(file),
          from: file.startsWith(ADDED) ? 'From your tablet or phone' : '',
          choices: adding.choices(file, courses),
        };
      }),
  });
  const pickFiles = async (e, more) =>
    taken(
      (
        await dialog.showOpenDialog(from(e), {
          title: 'Files for your courses',
          ...more,
        })
      ).filePaths,
    );
  const ADD = {
    choose: async e =>
      addLines(
        await pickFiles(e, {properties: ['openFile', 'multiSelections']}),
      ),
    dropped: (e, ids) => addLines(ids),
    waiting: () => addLines(taken(adding.waiting(ADDED))),
    async guess(e, id) {
      const a = added.get(id);
      if (!a) return {};
      const g = adding.guess(
        a.file,
        await adding.words(a.file, pdfWords),
        courses,
        today(),
      );
      a.stem = g.stem;
      if (!g.sure) return g;
      const t = await adding.target(
        ROOT,
        a.file,
        g.what,
        g.where,
        courses,
        g.stem,
      );
      return {...g, there: !!t.there, wrong: t.wrong || ''};
    },
    /**
     * One file for a line that says it's missing: "kite.101/lec/ch.18|slides".
     */
    async one(e, at, ids) {
      const [unit, what] = String(at).split('|');
      const c = courses.find(x => unit.startsWith(`${x.folder}/`));
      const place = c && `${c.code}|${unit.slice(c.folder.length + 1)}`;
      if (!c || !unitAt(c.code, unit)) return null;
      const its =
        ids ||
        (await pickFiles(e, {
          properties: ['openFile'],
          filters: [
            {
              name: 'What it can be',
              extensions: adding.extsFor(what, place.split('|')[1]),
            },
          ],
        }));
      if (!its.length) return null;
      const file =
        its.length > 1
          ? null
          : (await ADD.put(e, [{id: its[0], what, where: place}]))[0];
      if (file && file.ok) return file;
      const l = addLines(its);
      return {
        ...l,
        rows: l.rows.map(r => ({
          ...r,
          what,
          where: place,
          on: !file,
          looked: true,
          wrong: file ? file.wrong : '',
        })),
      };
    },
    async put(e, rows) {
      const filed = await adding.put(
        ROOT,
        ADDED,
        rows
          .filter(r => added.has(r.id))
          .map(r => ({
            ...added.get(r.id),
            id: r.id,
            what: String(r.what),
            where: String(r.where),
          })),
        courses,
        process.env.STUDY_PANE_DEVICE || os.hostname(),
      );
      for (const x of filed) {
        if (x.ok) added.delete(x.id);
      }
      rescan();
      tellAll();
      return filed;
    },
    clear: (e, ids) => {
      for (const id of ids) {
        added.delete(id);
      }
    },
  };
  handle('add', (e, what, ...a) =>
    Object.hasOwn(ADD, what) ? ADD[what](e, ...a) : null,
  );
  handle('add.these', (e, paths) => taken(paths.map(String)));

  handle('mark', (e, key, done) => {
    const f = find(key);
    if (!f) return;
    progress.change(
      f.course,
      f.item.id,
      {done: done ? new Date().toISOString() : null},
      f.item.was,
    );
    save();
  });

  // put it on a day of the calendar, or take it off
  handle('plan', (e, key, day) => {
    const f = find(key);
    if (!f) return;
    progress.change(
      f.course,
      f.item.id,
      {planned: /^\d{4}-\d\d-\d\d$/.test(day) ? day : null},
      f.item.was,
    );
    save();
  });

  /**
   * Open an item where you left off. `page`: at this page of its PDF, where
   * `marks` stand out (null: there are none, and it says so). `part`: not a
   * section of a book but its part of the wksht, or of the wksht's answers.
   */
  handle('open', async (e, key, {page, part, marks, at} = {}) => {
    const f = find(key);
    if (!f) return;
    const {course, unit, item} = f;
    if (part && item.type === 'reading') {
      const w = unit.items.find(
        i => i.type === 'wksht' && i.book === item.book && i.file,
      );
      const its = w && answersPdf(w.file);
      const times =
        (w && rules.partOf(answers(ROOT, w.file).pages, item.section)) || 1;
      if (!w) return;
      if (part === 'answers') {
        if (fs.existsSync(its)) {
          openPdf(
            `file|${its}`,
            its,
            `${unit.label}: ${w.title}, answers`,
            times,
            '',
            undefined,
            w.by,
          );
        }
        return;
      }
      openPdf(
        `wksht|${course}|${w.id}`,
        w.file,
        `${unit.label}: ${w.title}`,
        times,
        '',
        'wksht',
        w.by,
        {answers: fs.existsSync(its) && its},
      );
      return;
    }
    if (item.type === 'vid') {
      if (item.file) {
        const file = await got(item.file);
        if (file) openVid(course, unit, {...item, file}, at > 0 ? at : null);
      } else {
        web(rules.watchUrl({...item, ...progress.get(course).of(item.id)}, at));
      }
    } else if (item.file && item.type === 'reading') {
      const file = await got(item.file);
      if (file) {
        openBook(
          course,
          unit,
          {...item, file},
          from(e).kind === 'vid',
          Number(page) ||
            rules.pageOf({
              ...item,
              ...progress.get(course).of(item.id, item.was),
            }),
          marks,
        );
      }
    } else if (item.file && /\.pdf$/i.test(item.file)) {
      const its = answersPdf(item.file);
      openPdf(
        `wksht|${course}|${item.id}`,
        item.file,
        `${unit.label}: ${item.title}`,
        1,
        '',
        'wksht',
        item.by,
        {
          answers: fs.existsSync(its) && its,
          vid: item.of && `vid|${course}|${item.of}`,
        },
      );
    } else if (item.file) {
      await openFile(item.file, `${unit.label}: ${item.title}`, item.title);
    }
  });

  /**
   * Open a file the way its kind opens: a map or a PDF in the pane, a Word file
   * in its own program. One of a kind that kinds.json doesn't have isn't opened.
   */
  async function openFile(file, title, name, by, page = 1) {
    if (/\.html$/i.test(file)) return openMap(file, title);
    if (/\.pdf$/i.test(file)) {
      return openPdf(`file|${file}`, file, title, page, '', undefined, by);
    }
    const problem = opens(file)
      ? await shell.openPath(file)
      : "The pane doesn't open that kind of file.";
    if (problem) {
      dialog.showMessageBox(main, {
        type: 'warning',
        title: 'Study Pane',
        message: `Couldn't open the ${name.toLowerCase()}.`,
        detail: problem,
      });
    }
  }

  // at: a unit's path, an exam's or practical's id, or nothing for the course
  handle('link', async (e, course, at, n, besideIt, page) => {
    const c = courses.find(x => x.code === course);
    const from =
      !c || !at
        ? c
        : c.groups.find(g => g.id === at) ||
          c.groups.flatMap(g => g.units).find(u => u.path === at);
    const l = from && from.links[n];
    const file = l && (await got(l.file));
    if (file) {
      await openFile(
        file,
        `${at ? from.label : c.name}: ${l.label}`,
        l.label,
        l.by,
        page > 0 ? Number(page) : 1,
      );
    }
  });

  // a chapter's whole concept map, for the main screen to draw
  handle('map', (e, course, at) => {
    const u = unitAt(course, at);
    const l = u && u.links.find(x => x.kind === 'concept.map');
    return l
      ? maps.whole(
          mapOf(l.file),
          u.items.filter(i => i.type === 'reading' && !i.optional),
        )
      : null;
  });
  handle('courseMap', (e, course) => {
    const l = (courses.find(c => c.code === course) || {links: []}).links.find(
      x => x.kind === 'course.map',
    );
    return l ? maps.course(fs.readFileSync(l.file, 'utf8')) : null;
  });
  handle('syncing', async (e, what, ...a) => {
    const s = syncing;
    if (!s) {
      return what === 'status'
        ? {step: 'none', asks: [], many: null, off: []}
        : '';
    }
    const title = p => {
      const f = path.join(ROOT, ...p.split('/'));
      const i = [...index.values()].find(x => x.item.file === f);
      return i ? `${i.unit.label}: ${i.item.title}` : p;
    };
    switch (what) {
      case 'status': {
        const t = s.status();
        const its = t.many?.files || [];
        const c = courses.find(
          x => its.length && its.every(p => p.startsWith(`${x.folder}/`)),
        );
        const u =
          c &&
          c.groups
            .flatMap(g => g.units)
            .find(x =>
              its.every(p =>
                p.includes(`/${x.path.split('/').slice(1).join('/')}/`),
              ),
            );
        return {
          ...t,
          asks: t.asks.map(q => ({...q, title: title(q.path)})),
          many: t.many && {
            ...t.many,
            of: c ? `${c.name}${u ? `, ${u.label}` : ''}` : '',
          },
        };
      }
      case 'closed': {
        s.whileClosed(!!a[0]);
        withWindows(s.goesOn);
        return '';
      }
      case 'open': {
        shell.openPath(s.s.mine);
        return '';
      }
      case 'move': {
        const {
          filePaths: [at],
        } = await dialog.showOpenDialog(
          BrowserWindow.fromWebContents(e.sender),
          {
            title: 'An empty folder for your courses',
            properties: ['openDirectory', 'createDirectory'],
          },
        );
        if (!at) return '';
        const no = await s.move(at);
        if (!no) again();
        return no;
      }
      case 'older': {
        const f = path.join(s.keep, 'older');
        fs.mkdirSync(f, {recursive: true});
        shell.openPath(f);
        return '';
      }
      case 'choose': {
        return s.choose(...a.map(String))
          ? ''
          : 'It changed again meanwhile. Look at it once more.';
      }
      case 'compare': {
        const [p] = a.map(String);
        const q = s.status().asks.find(x => x.path === p);
        if (!q) return '';
        const mine = path.join(ROOT, ...p.split('/'));
        const theirs = await s.cloud.lend(p, path.join(s.keep, 'lent'));
        await openFile(mine, `This computer: ${title(p)}`, title(p));
        await openFile(theirs, `OneDrive: ${title(p)}`, title(p));
        return '';
      }
      case 'many': {
        s.chooseMany(a[0] === 'yes' ? 'yes' : 'no');
        return '';
      }
      case 'many.show': {
        const m = s.status().many;
        if (m) {
          await dialog.showMessageBox(BrowserWindow.fromWebContents(e.sender), {
            type: 'info',
            title: 'Study Pane',
            message: `${m.files.length} files`,
            detail:
              m.files.slice(0, 40).join('\n') +
              (m.files.length > 40 ? `\nand ${m.files.length - 40} more` : ''),
            buttons: ['OK'],
          });
        }
        return '';
      }
      default: {
        return (await syncingAsked(s, e, String(what), a)) ?? '';
      }
    }
  });

  // this gives it everything there is, and reads what came
  handle('sync', () => {
    rescan();
    save();
    tellAll();
    tellTablet(true);
    syncing?.soon(0);
    return Object.values(unsaved).flat().length ? 'Not saved' : 'Saved';
  });
  handle('asOf', () => scanned);
  handle('guide', (e, course, at) => {
    // its study guide's page
    const u = unitAt(course, at);
    const l = u && u.links.find(x => x.kind === 'study.guide');
    return l ? {html: fs.readFileSync(l.file, 'utf8')} : null;
  });

  const DECK = path.join(TABLET, 'cards'); // made by cards.py
  /**
   * What the pane itself has to go with a kind of what's yours. `stamp` changes
   * when it does.
   */
  const WITH = {
    cards: () => {
      // the list of them
      let list = {courses: {}};
      let stamp = '';
      const problems = [];
      try {
        stamp = fs.statSync(path.join(DECK, 'cards.json')).mtimeMs;
      } catch {
        /* none made yet */
      }
      return {
        stamp,
        read: () => {
          if (stamp) {
            try {
              list = JSON.parse(
                fs.readFileSync(path.join(DECK, 'cards.json'), 'utf8'),
              );
            } catch (x) {
              problems.push(
                `The list of flashcards can't be read (${x.message}).`,
              );
            }
          }
          return {list, problems};
        },
      };
    },
    // which classes have something written with the pen
    notes: () => {
      const its = Object.fromEntries(courses.map(c => [c.code, written(c)]));
      return {stamp: its, read: () => ({written: its})};
    },
  };
  // what there's a file for: each course, or all of them together
  const about = kind =>
    progress.kept[kind].kind.whole
      ? [progress.kept[kind].kind.whole]
      : courses.map(c => c.code);
  handle('yours', (e, kind, stamp) => {
    // one kind of it, from every device
    if (!Object.hasOwn(progress.kept, kind)) return null;
    const its = about(kind).map(c => [c, progress.kept[kind].all(c)]);
    const more = WITH[kind]?.();
    const now = JSON.stringify([more?.stamp, its.map(([, x]) => x.stamp)]);
    return now === stamp
      ? null
      : {
          stamp: now,
          files: Object.fromEntries(its.map(([c, x]) => [c, x.files])),
          problems: [],
          ...more?.read(),
        };
  });
  handle('keep', (e, kind, course, change) =>
    Object.hasOwn(progress.kept, kind) && about(kind).includes(course)
      ? progress.kept[kind].keep(course, change)
      : 'no such course',
  );
  handle('stopped', (e, kind) =>
    Object.hasOwn(progress.kept, kind) ? save(kind)[0] || '' : '',
  );
  handle('picture', (e, name) =>
    /^[\w.-]+\.jpg$/.test(name)
      ? pathToFileURL(path.join(DECK, name)).href
      : '',
  );
  handle('write', (e, course, at) => {
    // to read here: there's no pen
    const c = courses.find(x => x.code === course);
    const [, , side, day] = c ? String(at).split('/') : [];
    const key = `${side}/${String(day).replaceAll('.', '-')}`;
    if (!c || !notes.KEY.test(key)) return;
    const dir = path.join(NOTES, c.folder);
    if (at === `${notes.place(c.code, key)}.pdf`) pages.make(dir, c, key);
    if (pages.all(dir).includes(at)) {
      openPdf(
        `file|${path.join(dir, at)}`,
        path.join(dir, at),
        `${c.name} ${side.toUpperCase()}, ${day}: notes`,
        1,
      );
    }
  });

  /**
   * A small picture of the first page of what's written in a class: its
   * address, or nothing. The PDF viewer draws it in a window that never shows,
   * once for each time the file changes, one at a time.
   */
  const PICTURES = path.join(app.getPath('userData'), 'notes.pictures');
  let drawn = Promise.resolve();
  handle('note', (e, course, at) => {
    const c = courses.find(x => x.code === course);
    if (!c || !written(c).includes(at)) return '';
    const file = path.join(NOTES, c.folder, at);
    const s = fs.statSync(file);
    const name = path.basename(at);
    const to = path.join(
      PICTURES,
      `${name}.${Math.round(s.mtimeMs)}.${s.size}.jpg`,
    );
    return (drawn = drawn
      .then(async () => {
        if (!fs.existsSync(to)) {
          const picture = await firstPage(file);
          if (!picture) return '';
          fs.mkdirSync(PICTURES, {recursive: true});
          for (const old of fs.readdirSync(PICTURES)) {
            if (old.startsWith(`${name}.`)) {
              fs.rmSync(path.join(PICTURES, old), {force: true});
            }
          }
          fs.writeFileSync(to, picture);
        }
        return pathToFileURL(to).href;
      })
      .catch(() => ''));
  });

  handle('vid', (e, key) => {
    const f = find(key);
    if (!f || !f.item.file) return null;
    const s = progress.get(f.course).of(f.item.id);
    const w = wkshtOf(key);
    return {
      wksht: w && (answers(ROOT, w.file).pages.length ? 'timed' : 'untimed'),
      src: pathToFileURL(f.item.file).href,
      title: f.item.title,
      unit: `${f.unit.label} ${f.unit.title}`,
      unitPath: f.unit.path,
      course: f.course,
      at: s.at || 0,
      done: s.done || null,
      watched: s.watched || [],
      by: f.item.by,
      links: f.unit.links.map(l => l.label),
      captions: f.item.words ? captions.read(f.item.words) : [],
      bookKey:
        (f.unit.items.find(i => i.type === 'reading' && i.file) || {}).id ||
        null,
    };
  });

  handle('answers.open', (e, key, quietly) => {
    openAnswers(String(key), !!quietly);
  });
  // whether the answers are over the vid or wksht in this window
  handle('sheet', (e, on) => {
    const win = from(e);
    win.sheet = !!on;
    // you asked for them, so they can be read
    if (win.leads && (on || !windows.has(`answers|${win.leads}`))) {
      setClear(win.leads, win.sheet);
    }
  });
  handle('answers.window', (e, key) => windows.has(`answers|${key}`));
  handle('unblur', (e, key) => {
    const vid = hostOf(key);
    if (!vid) return;
    const isOpen = vid.sheet || windows.has(`answers|${key}`);
    if (!isOpen) openAnswers(String(key), true);
    setClear(String(key), !isOpen || !vid.clear);
    return isOpen ? 'changed' : 'opened';
  });
  // from the main screen's search box, or a map's
  ipcMain.on('typing', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.typing = !!on;
  });
  // a link to a page of the web that you pressed in a map (typing.ts)
  ipcMain.on('web', (e, url) => {
    if (BrowserWindow.fromWebContents(e.sender)?.kind === 'map') {
      web(String(url));
    }
  });
  // Settings waits for a new key: none of them is one of the pane's
  ipcMain.on('catching', (e, on) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.catching = !!on;
  });
  // the keys that work only with what shows there now, as a flashcard's
  ipcMain.on('also', (e, all) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.also = Array.isArray(all) ? all.map(String) : [];
  });
  handle('settings', () => openSettings());
  handle('github', () => web(REPO));
  handle('following', (e, on) => {
    if (typeof on === 'boolean' && on !== own.follow) {
      own.follow = on;
      saveOwn();
      follow.start(); // with it off, this says nothing is open, and stops
    }
    return own.follow;
  });
  handle('keys', () => keys);
  handle('keys.set', (e, k) => {
    keys = clean(k);
    try {
      fs.writeFileSync(keysFile, JSON.stringify(keys, null, 1));
    } catch {
      /* they still work until the pane closes */
    }
    takeKeys(BrowserWindow.getFocusedWindow()?.kind === 'settings');
    tellAll();
    return keys;
  });
  // tried for a moment, since Windows has no other way to tell
  handle('keys.taken', () =>
    taking()
      .filter(([, key]) => {
        if (globalShortcut.isRegistered(key)) return false;
        const free = take(key, () => {});
        if (free) globalShortcut.unregister(key);
        return !free;
      })
      .map(([a]) => a),
  );
  handle('answers', (e, key) => {
    const w = wkshtOf(key);
    if (!w) return null;
    const vid = hostOf(key);
    const file = answersPdf(w.file);
    const slides = slidesPdf(w.file);
    if (!fs.existsSync(file)) return null;
    return {
      ...answers(ROOT, w.file),
      src: pathToFileURL(file).href,
      slidesSrc: fs.existsSync(slides) ? pathToFileURL(slides).href : null,
      title: w.title,
      by: w.by,
      of: w.type === 'wksht' ? 'book' : 'vid',
      at: (vid && vid.time) || 0,
      clear: !!(vid && vid.clear),
    };
  });
  handle('jump', (e, key, t) => {
    // a slide clicked in the answers window
    const vid = windows.get(`vid|${key}`);
    if (vid && !vid.isDestroyed()) {
      vid.webContents
        .executeJavaScript(`jump(${Number(t) || 0})`, true)
        .catch(() => {});
    }
  });
  handle('flip', (e, key) => {
    const a = windows.get(`answers|${key}`);
    if (a && !a.isDestroyed()) flip(a);
  });
  handle('time', (e, key, t) => {
    const vid = from(e);
    vid.time = Number(t) || 0;
    passOn(vid);
  });
  // a book went to a section (no page), or was turned to a page of the section
  // it says
  handle('place', (e, page, section, turned) => {
    const win = from(e);
    const its = section && find(section);
    const f = !turned && its;
    // where you are in it, to go on from
    if (
      turned &&
      its?.item.type === 'reading' &&
      page >= its.item.first &&
      page <= its.item.last &&
      progress.get(its.course).of(its.item.id, its.item.was).at !== Number(page)
    ) {
      progress.change(
        its.course,
        its.item.id,
        {at: Number(page)},
        its.item.was,
      );
    }
    if (!win.leads) return Number(page) || 1;
    win.time = f
      ? rules.startOf(win.wksht.pages, f.item.section, f.item.first)
      : Number(page) || 1;
    passOn(win);
    return win.time;
  });

  handle('watched', (e, key, r) => {
    const f = find(key);
    if (!f || !(r.length > 0) || !(r.at >= 0)) return;
    const pieces = (r.pieces || []).filter(
      p => p[0] >= 0 && p[1] > p[0] && p[1] <= r.length + 1,
    );
    progress.change(f.course, f.item.id, {
      at: Math.round(r.at * 10) / 10,
      length: Math.round(r.length * 10) / 10,
      watched: pieces,
    });
    const id = e.sender.id;
    if (!playing.has(id)) {
      playing.set(id, {start: new Date().toISOString(), seconds: 0});
    }
    playing.get(id).seconds += pieces.reduce((n, [a, b]) => n + b - a, 0);
  });

  // when its newest file was put there
  handle('version', () =>
    Math.max(
      ...[
        import.meta.dirname,
        path.join(import.meta.dirname, 'syncing'),
        path.join(import.meta.dirname, '../shared/rules'),
        PAGES,
      ].flatMap(d =>
        fs
          .readdirSync(d)
          .filter(f => /\.(js|ts|html|css)$/.test(f))
          .map(f => Math.round(fs.statSync(path.join(d, f)).mtimeMs)),
      ),
    ),
  );
  handle('fullscreen', e => fill(from(e)));
  handle('part.open', (e, id, at) => {
    if (Object.hasOwn(PARTS, id)) openPart(id, at);
  });
  handle('part.shut', (e, id) => {
    partOf(id)?.close();
  });
  handle('part.mine', e => {
    const w = from(e);
    const was = w.was;
    w.was = null;
    return was || null;
  });
  handle('part.tell', (e, id, what, args, at) => {
    const win = id ? partOf(id) : main;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    const call = [String(what), Array.isArray(args) ? args : [], at];
    if (win.calls) {
      win.calls.push(call);
    } else {
      win.webContents.send('call', ...call);
    }
  });
  ipcMain.on('part.began', e => {
    const w = from(e);
    const all = w.calls || [];
    w.calls = null;
    for (const x of all) {
      w.webContents.send('call', ...x);
    }
  });
  ipcMain.on('part.at', (e, at) => {
    if (from(e) === main) {
      for (const id of Object.keys(PARTS)) {
        partOf(id)?.webContents.send('at', at);
      }
    }
  });

  const from = e => BrowserWindow.fromWebContents(e.sender);
  handle('pdf.spread', async (e, page, load, two) => {
    const win = from(e);
    const done = await showSpread(win, Number(page) || 1, Number(load), !!two);
    if (win.isDestroyed()) return done;
    // it was in full screen when it closed
    if (win.toFull) {
      win.toFull = false;
      await fullPdf(win);
    }
    win.settled = true;
    return done;
  });
  handle('pdf.page', (e, page, load) =>
    showPage(from(e), Number(page) || 1, Number(load) || 0),
  );
  handle('pdf.marks', (e, load, page, marks, colors) =>
    markPdf(
      from(e),
      Number(load) || 0,
      Number(page) || 0,
      Array.isArray(marks) ? marks : [],
      colors,
    ),
  );
  handle('quit', () => {
    setImmediate(() => main.close());
  });
  handle('pdf.full', e => fullPdf(from(e)));
  // the page showing, from 1, in the PDF with this number in its address
  handle('pdf.now', (e, load) =>
    inViewer(
      from(e),
      stamp => {
        const v = document.querySelector('pdf-viewer');
        return (
          v &&
          v.loadState_ === 'success' &&
          String(v.originalUrl).includes(`?${stamp}#`) &&
          v.viewport.getMostVisiblePage() + 1
        );
      },
      Number(load) || 0,
    ),
  );

  // ---- newer versions (update.ts)

  /**
   * Ask whether to install a newer version, as the Android app does. The pane
   * closes for it, and opens again by itself. When it hasn't all come yet, the
   * title says how far it is.
   */
  async function install(n = update.newer) {
    if (!n) return;
    offered = n.version;
    const {response} = await dialog.showMessageBox(main, {
      type: 'question',
      title: 'Study Pane',
      message: 'Update Study Pane?',
      buttons: ['Install', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      detail: `A newer version is here: ${n.version}\nYou have: ${update.mine.version}\n\nThe pane closes for it, and opens again by itself. Your progress stays.`,
    });
    if (response !== 0) return;
    const warn = (message, detail) =>
      dialog.showMessageBox(main, {
        type: 'warning',
        title: 'Study Pane',
        message,
        detail,
        buttons: ['OK'],
      });
    if (update.newer?.version !== n.version) {
      const say = () => {
        if (main.isDestroyed()) return;
        main.setTitle(
          `Study Pane: getting the update, ${Math.floor(100 * update.got)}%`,
        );
        main.setProgressBar(update.got);
      };
      const going = setInterval(say, 500);
      say();
      try {
        await update.look();
      } catch (x) {
        return warn("The update didn't come.", x.message);
      } finally {
        clearInterval(going);
        if (!main.isDestroyed()) {
          main.setTitle('Study Pane');
          main.setProgressBar(-1);
        }
      }
    }
    if (!update.whole()) {
      return warn(
        "The newer version can't be used.",
        'Its file changed since it came. Check for update gets it again.',
      );
    }
    installing = true;
    main.close();
  }

  /**
   * By itself, first thing as the pane opens and once an hour: look, and ask
   * once for each newer version as soon as it's known, only while nothing else
   * is open. When looking doesn't work, nothing is said.
   */
  async function lookForUpdate() {
    const ask = n => {
      if (
        n &&
        offered !== n.version &&
        [...windows.values()].every(w => w === main)
      ) {
        install(n);
      }
    };
    try {
      await update.look(ask);
    } catch {
      /* the next look tries again */
    }
    ask(update.newer);
  }

  /**
   * For Settings: which version this is, and whether a newer one is here. go:
   * look for one now, or install the one that's here.
   */
  handle('update', async (e, go) => {
    let said = '';
    if (go && update.newer) {
      install();
    } else if (go) {
      try {
        await update.look();
        said = update.newer ? '' : 'You have the newest version.';
      } catch (x) {
        said = x.message;
      }
    }
    return (
      update.mine && {
        version: update.mine.version,
        newer: update.newer && update.newer.version,
        said,
      }
    );
  });

  // ---- start and stop

  app.on('second-instance', (e, argv) => {
    if (quitting) {
      wanted = true;
      return;
    }
    if (!shown) return begun.then(show);
    const back = argv.find(a => a.startsWith(`${SCHEME}:`));
    if (back) signedIn(back);
    if (!main || main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => globalShortcut.unregisterAll());
  let ended = false;
  app.on('before-quit', e => {
    if (shown) {
      progress.save();
      writePages();
      tellTablet(true);
    }
    if (!syncing || ended || anew || installing) return syncing?.stop();
    // what you did last goes up first, for a few seconds. The one that starts
    // after it takes up the rest
    e.preventDefault();
    quitting = true;
    for (const w of BrowserWindow.getAllWindows()) {
      w.hide();
    }
    syncing
      .end(3000)
      .catch(() => {})
      .finally(() => {
        ended = true;
        if (wanted || (shown && syncs())) {
          app.relaunch({args: wanted ? [] : [ONLY_SYNC]});
        }
        app.quit();
      })
      .catch(failed);
  });
  // everything is saved and closed by now
  app.on('quit', () => {
    if (installing) update.install();
  });

  const begun = app.whenReady().then(startSyncing);
  begun
    .then(() => {
      if (!process.argv.includes(ONLY_SYNC)) {
        show();
      } else if (!syncs()) {
        app.quit();
      } // you signed out, or turned it off
    })
    .catch(failed);
  /** The pane itself, once. */
  function show() {
    if (shown) return;
    shown = true;
    rescan();
    openMain();
    tellTablet();
    // Windows is shutting down
    main.on('session-end', () => {
      progress.save();
    });
    // in case the page couldn't say that you stopped
    for (const [k, seconds] of Object.entries(SAVE_EVERY)) {
      setInterval(save, seconds * 1000, k);
    }
    save(); // what was kept last, if the computer stopped then
    writePages();
    readyPages();
    if (update.mine) {
      main.webContents.once('did-finish-load', lookForUpdate);
      setInterval(lookForUpdate, 3_600_000);
    }
    let soon = null;
    // OneDrive brought newer progress, from the other computer or the tablet
    fs.watch(DIR, {recursive: true}, (_, f) => {
      if (!f || !f.endsWith('.json')) return;
      clearTimeout(soon);
      soon = setTimeout(tellAll, 500);
    });
  }
}

// One pane per computer: the lock is Windows' own, not a synced file, so the
// other computer is never locked out.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else if (ROOT) {
  start();
} else {
  setUp();
}

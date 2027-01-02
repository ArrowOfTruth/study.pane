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
import {pathToFileURL} from 'node:url';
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
import {damage} from '../shared/rules/damaged.ts';
import * as maps from '../shared/rules/maps.ts';
import * as notes from '../shared/rules/notebook.ts';
import * as rules from '../shared/rules/rules.ts';
import {hasFields, readOwn, sure, wordsOf} from '../shared/rules/sure.ts';
import * as adding from './adding.ts';
import {Backup, Nightly} from './backup.ts';
import * as captions from './captions.ts';
import {answers, answersPdf, opens, scan, slidesPdf} from './courses.ts';
import {Follow} from './follow.ts';
import {Hotkeys, isFree} from './hotkeys.ts';
import {Live} from './syncing/live.ts';
import {load as mapOf} from './maps.ts';
import {fileOf, isInside, isOwnPage, pageAddress} from './own.page.ts';
import {Drive, SCHEME} from './syncing/onedrive.ts';
import * as pages from './pages.ts';
import {REPEATS} from './presses.ts';
import {isOwn, weigh} from './syncing/own.ts';
import {DeviceLog} from './device.log.ts';
import {Progress, folderName} from './progress.ts';
import * as snapshot from './snapshot.ts';
import {Syncing} from './syncing/syncing.ts';
import {REPO, Update, mineNow} from './update.ts';
import {COLORS, viewer} from './viewer.ts';
import * as where from './where.ts';
import {ready as showsKeys, which} from './which.ts';
import type {Call, Found, FoundUnit, Kind, Place, WithFile} from './window.ts';
import type {
  BrowserWindowConstructorOptions,
  IpcMainEvent,
  IpcMainInvokeEvent,
  MessageBoxOptions,
  NativeImage,
  OpenDialogOptions,
  Rectangle,
  WebPreferences,
} from 'electron';
import type {
  Adding,
  AnswersInfo,
  Calls,
  CameBack,
  Shown,
  Syncs,
  SyncsNot,
  ToAddTo,
  VidInfo,
  Wanted,
  Where,
  Yours,
} from '../shared/page/pane.ts';
import type {DeckList, Mark} from '../shared/rules/deck.ts';
import type {FoundCourse, FoundItem, Piece} from '../shared/rules/list.ts';
import type {Choice} from './syncing/cloud.ts';
import type {Open} from './follow.ts';
import type {Hotkey} from './presses.ts';
import type {Status} from './syncing/syncing.ts';
import type {Version} from './update.ts';
import {allNow, away, clearIn, wholeLater} from './whole.ts';

// a copy for working on the code has settings, progress, and a lock of its own
const LOCAL =
  process.env['STUDY_PANE_LOCAL'] ||
  (where.DEV && path.join(where.AWAY, 'pane.trial', 'local'));
if (LOCAL) app.setPath('userData', LOCAL);
// the folder with a folder for each course. None yet: the first start fills it
const ROOT = where.HOME ?? '';
// the variable is for tests
const DIR =
  process.env['STUDY_PANE_PROGRESS'] ||
  (ROOT ? path.join(where.sync(ROOT), 'progress') : '');
// what was added, and what still gets made from it (adding.ts)
const ADDED = DIR && path.resolve(DIR, '..', 'added');
// what the Android app shows, next to it: the app syncs cloud.sync/
const TABLET = DIR && path.resolve(DIR, '..', 'tablet');
// where progress was until 2026.12.22. Read if it's there, never written
const OLD = DIR && path.resolve(DIR, '..', '..', 'progress');
// every page, as tools/build/build_pages.py makes them from page/ here and in
// apps/shared/
const PAGES = path.join(import.meta.dirname, '../../built/windows');
const PAGE = (f: string) => path.join(PAGES, f);
// share of a vid played before closing it asks whether it's finished
const FINISHED = 0.9;
// seconds between saves of each kind of what's yours, while there's something
// to save
const SAVE_EVERY = {progress: 10, cards: 180, notes: 60, colors: 10};
// seconds between snapshots for the Android app, at least
const TELL_TABLET = 60;

// where class notes go, in each course's product/notes/. A test, or a copy for
// working on the code, never puts one with yours
const NOTES = !ROOT ? '' : LOCAL ? path.join(LOCAL, 'notes') : ROOT;

// Chrome's own PDF viewer, in a frame of our page
const VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai';
/**
 * Whether a page may do what Windows or Chrome asks leave for. None of ours
 * needs any of it. The PDF viewer fills the screen with its Present, and saves
 * a PDF you wrote on where you say.
 */
const allowed = (what: string, url: string | undefined) =>
  ['fullscreen', 'fileSystem'].includes(what) && !!url?.startsWith(VIEWER);
function guard() {
  const its = session.defaultSession;
  its.setPermissionRequestHandler((_w, what, answer, d) => {
    answer(allowed(what, d.requestingUrl));
  });
  its.setPermissionCheckHandler((_w, what, from, d) =>
    allowed(what, d.requestingUrl || from),
  );
}
app
  .whenReady()
  .then(guard) // before any window is there
  .catch(failed);

const BEHIND = COLORS.bg; // what's behind a window's page, before it's there
const hasViewer = (win: BrowserWindow) =>
  win.webContents.mainFrame.framesInSubtree.some(f => f.url.startsWith(VIEWER));
function web(url: string) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
}

// ---- the computer's own syncing (syncing/)

// locked by Windows for you alone
const SIGN = path.join(app.getPath('userData'), 'onedrive.sign.in');
let sign: Buffer | null = null; // the newest one, until the disk has it
const kept = {
  get: () => {
    try {
      // oxlint-disable-next-line typescript/no-deprecated -- the newer way is later work
      return safeStorage.decryptString(fs.readFileSync(SIGN));
    } catch {
      return null;
    }
  },
  drop: () => {
    away(SIGN);
    sign = null;
  },
  set: async (t: string) => {
    // oxlint-disable-next-line typescript/no-deprecated -- the newer way is later work
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Windows can't lock the sign-in, so it isn't kept.");
    }
    // oxlint-disable-next-line typescript/no-deprecated -- the newer way is later work
    sign = safeStorage.encryptString(t);
    await wholeLater(SIGN, () => sign);
  },
};
// near: the tests' stand-in. A copy for working on the code never syncs your
// files
const near = process.env['STUDY_PANE_ONEDRIVE'];
const may = !where.DEV || !!near;
const me = process.env['STUDY_PANE_DEVICE'] || os.hostname();
const OURS = 'study.pane/cloud.sync/';
/** What went wrong here, for whoever looks into it later. */
const log = new DeviceLog({
  logs: DIR ? path.resolve(DIR, '..', 'logs') : null,
  device: folderName(me),
  own: app.getPath('userData'),
  version: mineNow(),
});
/**
 * Where OneDrive's own program may have the courses on this computer. They're
 * copied from there, when they're the same, instead of downloaded.
 */
const beside = (at: string) => {
  const top = process.env['OneDriveConsumer'] || process.env['OneDrive'];
  return top ? path.join(top, ...at.split('/')) : null;
};
/** Whether there's a course with this name. */
const isCourse = (code: string) =>
  !!where.its(path.join(where.HOME ?? '', code), 'course.json');
const makeSyncing = (
  more: Pick<ConstructorParameters<typeof Syncing>[0], 'came' | 'told'>,
) =>
  new Syncing({
    drive: new Drive({fetch, kept, test: near ? readOwn(near) : null}),
    live: o => new Live(o),
    keep: path.join(app.getPath('userData'), 'syncing'),
    using: where.HOME,
    near: beside,
    rules: {
      its: isOwn(me, isCourse),
      weigh,
      made: p =>
        p.startsWith(`${OURS}tablet/`) && !p.startsWith(`${OURS}tablet/link/`),
    },
    log,
    ...more,
  });
const ours = (e: IpcMainInvokeEvent) =>
  !!e.senderFrame && isOwnPage(e.senderFrame.url, PAGES);
/** The window a page asks from. */
const from = (e: IpcMainEvent | IpcMainInvokeEvent): BrowserWindow =>
  // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- the same one comes back
  sure(BrowserWindow.fromWebContents(e.sender), 'the window');
/**
 * Tell a window that syncing went on, four times a second at most. to: which
 * windows. its: what they show of it. With that, they're told only when that
 * changed.
 */
const teller = (to: Kind, its?: () => unknown) => {
  let at = 0;
  let was = '';
  let next: NodeJS.Timeout | undefined;
  return () => {
    clearTimeout(next);
    next = setTimeout(
      () => {
        at = Date.now();
        const now = its ? JSON.stringify(its()) : '';
        if (its && now === was) return;
        was = now;
        for (const w of BrowserWindow.getAllWindows()) {
          if (w.kind === to) w.webContents.send('syncing');
        }
      },
      Math.max(0, at + 250 - Date.now()),
    );
  };
};
/**
 * What a page sends. It can be anything when it comes, whatever pane.ts says a
 * page may send: the types are gone by then. So each is turned into what it has
 * to be before it's used, as it can go into code that runs in a window, or into
 * a file.
 */
type Sent<A extends unknown[]> = {[I in keyof A]: unknown};
/** Answer what a page can ask for, by its name, and only a page of ours. */
const handle = <K extends keyof Calls>(
  name: K,
  f: (
    e: IpcMainInvokeEvent,
    ...a: Sent<Parameters<Calls[K]>>
  ) => Awaited<ReturnType<Calls[K]>> | Promise<Awaited<ReturnType<Calls[K]>>>,
) => {
  ipcMain.handle(name, async (e, ...a: Sent<Parameters<Calls[K]>>) =>
    ours(e) ? f(e, ...a) : undefined,
  );
};
/** What was sent as a list, or an empty one. */
const listOf = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
/** The numbers of files to add. */
const idsOf = (x: unknown) => listOf(x).map(Number);
/** Places on a page: the four sides of each. */
const marksOf = (x: unknown) =>
  listOf(x).map((m): Mark => {
    const [left, top, right, bottom] = listOf(m).map(Number);
    return [left || 0, top || 0, right || 0, bottom || 0];
  });
/** Where you were in a part. It only goes on to another page, as it is. */
const isWhere = (x: unknown): x is Where => hasFields(x);
/** Whether an item has a file. */
const hasFile = <I extends FoundItem>(i: I): i is I & {file: string} =>
  !!i.file;
/** Who an item is from, if it isn't the course's own. */
const byOf = (i: FoundItem) => ('by' in i ? i.by : '');
const isChoice = (x: unknown): x is Choice =>
  x === 'mine' || x === 'theirs' || x === 'both';
/**
 * How syncing stands, for a page: with what to call each file that changed in
 * two places.
 */
const withTitles = (s: Status, titleOf = (p: string) => p): Syncs => ({
  ...s,
  asks: s.asks.map(q => ({...q, title: titleOf(q.path)})),
});
/**
 * What the first start and Settings both ask for. Gives undefined for anything
 * else.
 */
async function syncingAsked(
  s: Syncing,
  e: IpcMainInvokeEvent,
  what: string,
  a: readonly unknown[],
) {
  const win = from(e);
  const agreed = async (
    o: Pick<MessageBoxOptions, 'buttons' | 'detail' | 'message'>,
  ) =>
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
      // so the browser can come back here. A test never changes that
      if (!near) app.setAsDefaultProtocolClient(SCHEME);
      s.trouble = ''; // why it didn't work the last time
      try {
        await shell.openExternal(s.drive.signIn());
      } catch (x) {
        s.trouble = `The page to sign in on can't be opened: ${wordsOf(x)}`;
        s.told();
        return '';
      }
      return 'Sign in on the page that opened in your browser. It comes back here by itself.';
    }
    case 'signOut': {
      if (
        await agreed({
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
      await s.pause(!!a[0]);
      return '';
    }
    case 'want': {
      const all: Array<[Wanted, string]> = [
        ['books', 'Books and other source files'],
        ['vids', 'Saved vids'],
      ];
      Menu.buildFromTemplate(
        all.map(([k, label]) => ({
          label,
          type: 'checkbox',
          checked: !s.s.off.includes(k),
          click: i => {
            s.want(k, i.checked).catch(() => {
              /* it still counts until the pane closes */
            });
          },
        })),
      ).popup({window: win});
      return '';
    }
    default: {
      return '';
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
    app.quit();
    return;
  }
  let syncing: Syncing | null = null;
  let win: BrowserWindow | null = null;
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
  const signedIn = async (back: string, s: Syncing) => {
    try {
      if (await s.drive.finish(back)) {
        s.trouble = '';
        s.start();
      }
    } catch (x) {
      s.trouble = wordsOf(x);
    }
    told();
  };
  const come = async (argv: readonly string[]) => {
    const back = argv.find(x => x.startsWith(`${SCHEME}:`));
    if (back && syncing) await signedIn(back, syncing);
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  };
  app.on('second-instance', (_, argv) => {
    void come(argv);
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  // it goes on from there the next time
  app.on('before-quit', () => {
    syncing?.stop();
    allNow(); // what was chosen, and a sign-in
  });
  handle('syncs', () => ({...withTitles(sure(syncing).status()), first: true}));
  handle('syncing', async (e, what, ...a) =>
    syncingAsked(sure(syncing), e, String(what), a),
  );
  app
    .whenReady()
    .then(() => {
      const s = makeSyncing({told});
      const w = new BrowserWindow({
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
      syncing = s;
      win = w;
      w.kind = 'setup';
      w.removeMenu();
      w.once('ready-to-show', () => {
        w.show();
      });
      void w.loadURL(pageAddress(PAGE('setup.html')));
      s.start();
    })
    .catch(failed);
}

/** A fault at the start is Electron's to report. */
function failed(e: unknown): never {
  throw e;
}

function onScreen(b?: Rectangle) {
  return (
    !!b &&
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
function fill(win: BrowserWindow, on = !win.isFullScreen()) {
  if (on) win.wasMax = win.isMaximized();
  win.setFullScreen(on);
}

/** Everything in it is saved, and it's known where you are in it. */
async function leftPart(win: BrowserWindow) {
  if (win.left || win.isDestroyed()) return;
  const w: unknown = await Promise.race([
    win.webContents.executeJavaScript('apart.leaving()').catch(() => ''),
    new Promise(resolve => {
      setTimeout(resolve, 1500, '');
    }),
  ]);
  try {
    win.left = readOwn<Where>(typeof w === 'string' && w ? w : '{}');
  } catch {
    win.left = {};
  }
}

/**
 * The first time: the answers on the other screen, or the two next to each
 * other if there's only one.
 */
function besides(vid: BrowserWindow, win: BrowserWindow) {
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
 * How long a PDF viewer has for an answer, in ms. The longest it needs by
 * itself is 3 s, to put two pages side by side.
 */
const VIEWER_ANSWERS = 15_000;

/**
 * Run a function in a window's PDF viewer. False if the viewer isn't there or
 * doesn't work this way, and when it never answers: one that's replaced or
 * taken away meanwhile doesn't, and Electron says nothing about it. Whoever
 * asked would wait for good.
 */
async function inViewer<A extends unknown[], R>(
  win: BrowserWindow,
  f: (...a: A) => Promise<R> | R,
  ...args: A
): Promise<R | false> {
  for (const frame of win.webContents.mainFrame.framesInSubtree.filter(x =>
    x.url.startsWith('chrome-extension:'),
  )) {
    // the answers and the slides have a viewer each: the first one this works
    // in is the one
    let late: NodeJS.Timeout | undefined;
    try {
      const there: unknown = await Promise.race([
        frame.executeJavaScript(
          `(${String(f)})(...${JSON.stringify(args)})`,
          true,
        ),
        new Promise(resolve => {
          late = setTimeout(resolve, VIEWER_ANSWERS, false);
        }),
      ]);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- f gave it
      if (there !== false) return there as R;
    } catch {
      /* try the next one */
    } finally {
      clearTimeout(late);
    }
  }
  return false;
}

/**
 * Drawn off the screen: a hidden window's own picture may never come. It's
 * there once the page itself is, which is white, and not only the viewer's
 * dark ground.
 */
async function firstPage(file: string) {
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
  return new Promise<NativeImage | null>(resolve => {
    let dark = false;
    let last: NativeImage | null = null;
    const late = setTimeout(() => {
      resolve(last);
    }, 8000);
    win.webContents.on('paint', (_, _part, p) => {
      const {width, height} = p.getSize();
      const bits = p.toBitmap();
      const at = (x: number, y: number) =>
        bits[4 * (Math.round(y * height) * width + Math.round(x * width))] ?? 0;
      const spots: Array<[number, number]> = [
        [0.2, 0.3],
        [0.5, 0.3],
        [0.8, 0.3],
        [0.2, 0.6],
        [0.5, 0.6],
        [0.8, 0.6],
        [0.5, 0.85],
      ];
      const white = spots.filter(([x, y]) => at(x, y) > 245).length;
      if (white < 2) {
        dark = true;
      } else if (dark) {
        last = p;
      }
      // and what's drawn right after it
      if (dark && white > 4) {
        clearTimeout(late);
        setTimeout(() => {
          resolve(last);
        }, 150);
      }
    });
    win
      .loadURL(`${pathToFileURL(file).href}#toolbar=0&navpanes=0&view=Fit`)
      .catch(() => {
        resolve(null);
      });
  })
    .then(p => p && p.resize({width: 360}).toJPEG(80))
    .finally(() => {
      win.destroy();
    });
}

/**
 * The words in a PDF, from Electron's own viewer: a window nobody sees opens
 * it.
 */
async function pdfWords(file: string) {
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
        const p = v.pluginController_ ?? v.pluginController;
        if (!p) return false;
        p.selectAll();
        return {text: (await p.getSelectedText()).selectedText ?? ''};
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
    process.env['STUDY_PANE_DEVICE'] || os.hostname(),
    OLD,
  );
  for (const k of Object.values(progress.kept)) {
    k.keepIn(app.getPath('userData'));
  }
  // what a crash left half written. In the courses' folder the syncing looks
  for (const d of [app.getPath('userData'), where.OWN]) {
    clearIn(d, Date.now());
  }
  let courses: FoundCourse[] = [];
  let missing: string[] = []; // what the scan couldn't find, in plain words
  let main: BrowserWindow; // it's there once the pane shows
  let quitting = false;
  // newer versions, where the pane was installed
  const update = new Update(path.join(app.getPath('userData'), 'update'));
  let offered = '';
  let installing = false;
  // key -> window: a vid, a book section's chapter, a map, a wksht
  const windows = new Map<string, BrowserWindow>();
  // by its webContents' id: since when each vid is open, and how much of it
  // was played
  const playing = new Map<number, {start: string; seconds: number}>();
  // by its key: "kite.101|vid:madeup01801"
  const index = new Map<string, Found>();

  // ---- what there is to do

  let syncing: Syncing | null = null;
  let fresh: NodeJS.Timeout | undefined;
  const tellSettings = teller('settings');
  // the main window's Sync button (status in preload.ts)
  const tellButton = teller('main', () => {
    if (!syncing) return null;
    const s = syncing.status();
    return [s.signedIn, s.running && s.doing, s.trouble, s.left, s.asks.length];
  });
  progress.told = tellSettings;
  // before Windows tells of it, or it'd look done until then
  progress.wrote = () => syncing?.saw();
  // what you wrote, copied each night to where no syncing reaches it
  const nightly = ROOT
    ? new Nightly(
        new Backup({
          home: ROOT,
          own: where.OWN,
          onedrive: ['OneDriveConsumer', 'OneDrive', 'OneDriveCommercial']
            .map(name => process.env[name] ?? '')
            .filter(Boolean),
          // a test's own: many of them share the courses
          at: near && path.join(app.getPath('userData'), 'backups'),
          // what shows as saved can still wait on this computer only
          first: async () => {
            await save();
            return progress.late(ROOT);
          },
        }),
        path.join(app.getPath('userData'), 'backup.failed.json'),
        tellSettings,
        log,
      )
    : null;
  async function startSyncing() {
    if (!may) return;
    syncing = makeSyncing({
      told: () => {
        tellSettings();
        tellButton();
      },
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
      syncing.clear(async f => shell.trashItem(f)).catch(() => {});
    }
    syncing.start();
    nightly?.start();
  }
  /** The browser came back from Microsoft's page. */
  async function signedIn(address: string) {
    if (!syncing) return;
    try {
      if (!(await syncing.drive.finish(address))) return;
      syncing.trouble = '';
      syncing.start();
    } catch (e) {
      syncing.trouble = wordsOf(e);
    }
    openSettings();
    tellSettings();
    tellButton();
  }
  /** A file that may be only in OneDrive, to open it now. */
  const got = async (f: string) => {
    if (fs.existsSync(f) || !syncing?.away().has(f)) return f;
    try {
      return await syncing.lend(f);
    } catch (e) {
      void dialog.showMessageBox(main, {
        type: 'info',
        title: 'Study Pane',
        message: "It couldn't be fetched from OneDrive.",
        detail: wordsOf(e),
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
  const withWindows = (on: boolean) => {
    if (near) {
      app.emit('with-windows', on);
    } else {
      app.setLoginItemSettings({openAtLogin: on, args: [ONLY_SYNC]});
    }
  };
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

  function view(): Shown {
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
  let sending: NodeJS.Timeout | undefined;
  async function tellTablet(now?: boolean) {
    clearTimeout(sending);
    const rest = sentAt + TELL_TABLET * 1000 - Date.now();
    if (!now && rest > 0) {
      sending = setTimeout(() => {
        void tellTablet();
      }, rest);
      return;
    }
    try {
      if (
        await snapshot.write(
          ROOT,
          path.join(TABLET, 'snapshot.json'),
          progress,
          unsaved['progress'],
        )
      ) {
        sentAt = Date.now();
      }
    } catch {
      // the tablet keeps the last one. A program can have it open for a moment
      clearTimeout(sending);
      sending = setTimeout(() => {
        void tellTablet();
      }, TELL_TABLET * 1000);
    }
  }

  /**
   * What's yours (apps/shared/rules/yours.ts) is kept on this computer at once,
   * and put in OneDrive when you stop, or after a while. `name`: only this kind
   * of it. What you did shows at once, and the disk takes it in the back. Gives
   * what couldn't be saved.
   */
  const unsaved: Record<string, string[]> = {}; // for each kind, what went wrong the last time
  async function save(name?: string) {
    const its = Object.entries(progress.kept).filter(
      ([k]) => !name || k === name,
    );
    const now = its.filter(([, x]) => x.busy);
    await Promise.all(its.map(async ([k, x]) => tidy(k, x)));
    if (!now.length) return [];
    const over = Promise.all(
      now.map(async ([k, x]) => {
        unsaved[k] = (await x.save()).map(p => couldNot(x, p));
      }),
    );
    const before = problemsNow();
    tellAll();
    await over;
    tellSettings();
    if (problemsNow() !== before) tellAll();
    return now.flatMap(([k]) => unsaved[k] ?? []);
  }
  /**
   * Nothing new waits, and only a file that kept something on this computer is
   * still there, since a program holds it. No window has to know of a try.
   */
  async function tidy(
    k: string,
    x: Unsaved & {tidy: () => Promise<string[] | null>},
  ) {
    const wrong = await x.tidy();
    if (!wrong) return;
    const before = problemsNow();
    unsaved[k] = wrong.map(p => couldNot(x, p));
    if (problemsNow() !== before) tellAll();
  }
  interface Unsaved {
    readonly kind: {readonly what: string};
    readonly isAlways: boolean;
  }
  const couldNot = ({kind, isAlways}: Unsaved, problem: string) =>
    `Couldn't save your ${kind.what} (${problem}). ${isAlways ? "They're kept on this computer, and the pane" : 'The pane'} will try again.`;
  const problemsNow = () => JSON.stringify(Object.values(unsaved).flat());

  /** Each typed note is a page to read too, in the course's product/notes/. */
  const noteFile = (c: FoundCourse, key: string, ext: string) =>
    path.join(NOTES, c.folder, `${notes.place(c.code, key)}.${ext}`);
  const paged: Record<string, string> = {};
  let pageAgain: NodeJS.Timeout | undefined;
  function writePages() {
    const later = () => {
      // the notes themselves are safe. A program can have the page open
      clearTimeout(pageAgain);
      pageAgain = setTimeout(writePages, 60_000);
    };
    for (const c of courses) {
      try {
        const {files, stamp} = progress.kept.notes.all(c.code);
        if (paged[c.code] === stamp) continue;
        for (const [key, its] of Object.entries(notes.gather(files).notes)) {
          const n = sure(its, key);
          const to = noteFile(c, key, 'md');
          const [side = '', day = ''] = key.split('/');
          if (notes.empty(n.html) && !fs.existsSync(to)) continue;
          const text = `# ${c.name} ${side.toUpperCase()}, ${day.replaceAll('-', '.')}: typed notes\n\n${notes.markdown(n.html)}\n`;
          const isThere = () =>
            fs.existsSync(to) && fs.readFileSync(to, 'utf8') === text;
          wholeLater(to, () => (isThere() ? null : text)).catch(() => {
            delete paged[c.code];
            later();
          });
        }
        paged[c.code] = stamp;
      } catch {
        later();
      }
    }
  }
  /** What's written with the pen: each file's place in the course's folder. */
  const written = (c: FoundCourse) => pages.written(path.join(NOTES, c.folder));
  /**
   * Every class has its pages for writing on ahead of time. Notes that can't be
   * read count as typed, so their pages stay.
   */
  function readyPages() {
    const nextTime = () => {
      /*
       * the next time the courses are read tries again, and opening one makes it
       * too
       */
    };
    for (const c of courses) {
      try {
        const {notes: its, problems} = notes.gather(
          progress.kept.notes.all(c.code).files,
        );
        pages
          .ready(path.join(NOTES, c.folder), c, key => {
            const n = its[key];
            return problems.length > 0 || (!!n && !notes.empty(n.html));
          })
          .catch(nextTime);
      } catch {
        nextTime();
      }
    }
  }

  function tellAll() {
    writePages();
    void tellTablet();
    for (const w of BrowserWindow.getAllWindows()) {
      w.webContents.send('changed');
    }
  }

  // ---- windows

  // sizes and places, kept per computer
  const boundsFile = path.join(app.getPath('userData'), 'windows.json');
  const bounds = ((): Record<string, Place> => {
    try {
      return readOwn(fs.readFileSync(boundsFile, 'utf8'));
    } catch {
      return {};
    }
  })();

  // the keys you changed, kept per computer too
  const keysFile = path.join(app.getPath('userData'), 'keys.json');
  let keys = clean(
    ((): unknown => {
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
    own = {
      ...own,
      ...readOwn<Partial<typeof own>>(fs.readFileSync(ownFile, 'utf8')),
    };
  } catch {
    /* none changed yet */
  }
  const saveOwn = () => {
    wholeLater(ownFile, () => JSON.stringify(own, null, 1)).catch(() => {
      /* it still counts until the pane closes */
    });
  };

  // the one theme there is, for title bars, menus, and Chrome's PDF viewer too
  nativeTheme.themeSource = 'light';

  /**
   * Where a kind of window was when it last closed, and whether it filled the
   * screen. A second one of the kind goes a
   *  little below the first. Nothing if it was on a screen that isn't there
   *  now.
   */
  function placeFor(
    place: string,
    kind: Kind,
  ): {b?: Rectangle; max?: boolean; full?: boolean} {
    const s = bounds[place] ?? bounds[kind];
    if (!s || !onScreen(s)) return {};
    const {x, y, width, height, max = false, full = false} = s;
    const n = [...windows.values()].filter(w => w.place === place).length;
    if (!n) return {b: {x, y, width, height}, max, full};
    const b = {x: x + 32 * n, y: y + 32 * n, width, height};
    return {b: onScreen(b) ? b : {x, y, width, height}};
  }

  /**
   * Save where a window is now: its size and place when it doesn't fill the
   * screen, and whether it does.
   */
  function remember(win: BrowserWindow) {
    // still on its way to where it was
    if (win.isDestroyed() || !win.settled || !win.place) return;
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
    wholeLater(boundsFile, () => JSON.stringify(bounds)).catch(() => {
      /* only the window's place is lost */
    });
  }

  function open(
    key: string,
    kind: Kind,
    size: BrowserWindowConstructorOptions,
    title: string,
    prefs: WebPreferences = {},
    place: string = kind,
  ) {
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
    viewer(win);
    win.place = place;
    win.toFull = kind === 'pages' && !!full; // a PDF has to load first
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
    win.on('enter-full-screen', tellFull);
    win.on('leave-full-screen', tellFull);
    // in full screen the page has to know when the mouse moves, and a PDF
    // doesn't tell it (sheet.ts)
    if (['vid', 'pages', 'answers'].includes(kind)) {
      let mouse: NodeJS.Timeout | undefined;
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
      win.webContents.on('did-finish-load', () => {
        void win.webContents.setVisualZoomLevelLimits(1, 1);
      });
    }
    win.on('maximize', () => {
      win.wasMax = true;
    });
    // going to full screen or the taskbar can say this too
    win.on('unmaximize', () => {
      setTimeout(() => {
        if (!win.isDestroyed() && !win.isFullScreen() && !win.isMinimized()) {
          win.wasMax = win.isMaximized();
        }
      }, 300);
    });
    let soon: NodeJS.Timeout | undefined;
    // in case the computer stops
    const moved = () => {
      clearTimeout(soon);
      soon = setTimeout(remember, 500, win);
    };
    win.on('move', moved);
    win.on('resize', moved);
    win.on('maximize', moved);
    win.on('unmaximize', moved);
    win.on('enter-full-screen', moved);
    win.on('leave-full-screen', moved);
    listen(win);
    showsKeys(win);
    win.on('page-title-updated', e => {
      e.preventDefault();
    });
    win.on('closed', () => {
      windows.delete(key);
    });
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
    win.webContents.on('update-target-url', (_, url) => {
      link = url;
    });
    win.webContents.on('before-mouse-event', (_, m) => {
      if (m.type === 'mouseDown' || m.type === 'mouseUp') press();
    });
    win.webContents.on('before-input-event', (_, k) => {
      if (k.type === 'keyDown' && k.key === 'Enter') press();
    });
    const goTo = (url: string, known = false) => {
      const its = url === link && Date.now() - pressed < 5000;
      pressed = 0;
      if (kind !== 'map' && (its || known)) web(url);
    };
    win.webContents.setWindowOpenHandler(({url}) => {
      goTo(url);
      return {action: 'deny'};
    });
    // the pages stay put; a map's links open their own way
    win.webContents.on('will-navigate', e => {
      const {url} = e;
      const file = url.replace(/#.*/s, '');
      if (file === win.webContents.getURL().replace(/#.*/s, '')) return;
      e.preventDefault();
      if (/^https?:/.test(url)) {
        // a PDF's own links: its viewer opens one only when it's pressed, and
        // then no page of ours is the one that asks
        goTo(url, !e.initiator && hasViewer(win));
      } else if (/^file:.*\.html(#|$)/i.test(url)) {
        const p = fileOf(file);
        if (p && isInside(p, ROOT) && fs.existsSync(p)) {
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
  const APART: Partial<Record<string, string[]>> = {
    calendar: ['cal', 'calview', 'calcourse'],
    cards: ['cards'],
    'class.notes': ['allnotes', 'notes'],
  };
  const ONLY: Partial<Record<string, Kind>> = {
    update: 'settings',
    github: 'settings',
    marks: 'pages',
  };
  const VID = ['captions', 'words', 'over', 'clear', 'slides'];
  function listen(win: BrowserWindow) {
    const two = pairs();
    const its = () => (win.vid ? windows.get(win.vid) : undefined);
    const itself = (a: string) =>
      win.part
        ? !!APART[win.part]?.includes(a) || a === `pop.${win.part}`
        : win.kind === 'vid'
          ? [...VID, 'bar'].includes(a)
          : a === 'bar'
            ? win.kind === 'pages' || win.kind === 'answers'
            : a === 'slides'
              ? win.kind === 'answers'
              : a === 'over'
                ? !!win.hasAnswers
                : a === 'clear' && !!win.hasAnswers && !!win.leads;
    /** Whether two letters do something here. */
    const can = (a: string) =>
      HERE.has(a) ||
      (ONLY[a]
        ? win.kind === ONLY[a]
        : a.startsWith(CARD)
          ? !!win.also?.includes(a)
          : VID.includes(a) || a === 'bar'
            ? itself(a) || (VID.includes(a) && !!(its() ?? latest()))
            : GROUPS.slice(0, 3).some(([, , ...all]) =>
                all.some(([x]) => x === a),
              ));
    const full = () => {
      if (win.kind === 'pages') {
        void fullPdf(win);
      } else {
        fill(win);
      }
    };
    function go(a: string) {
      if (a === 'quit') {
        setImmediate(() => {
          main.close();
        });
      } else if (a === 'full') {
        full();
      } else if (a === 'settings') {
        openSettings();
      } else if (a === 'slides' && win.kind === 'answers') {
        flip(win);
      } else if (ONLY[a] || a.startsWith(CARD) || itself(a)) {
        act(win, a);
      } else if (VID.includes(a)) {
        const vid = its() ?? latest();
        if (vid) act(vid, a);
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
    win.webContents.on('before-mouse-event', (_, m) => {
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
      if (win.typing || win.catching) {
        letGo();
        return;
      }
      const name = keyName(k);
      const began = !!two.first;
      // a letter held down is one press
      if (k.isAutoRepeat && (began || (name && !single(name)))) {
        e.preventDefault();
        return;
      }
      const hit = two.press(keys, name, can);
      if (hit) {
        e.preventDefault();
        which(win, hit);
        if ('a' in hit) go(hit.a);
        return;
      }
      const a = actionOf(keys, name);
      const mine = its();
      const once = (f: () => void) => {
        e.preventDefault();
        if (!k.isAutoRepeat) f();
      };
      if (win.kind === 'settings') {
        if (a && can(a)) {
          once(() => {
            go(a);
          });
        }
        return;
      }
      if (k.key === 'Escape') {
        if (win.sheet) {
          once(() => {
            act(win, 'over');
          });
        } else if (win.isFullScreen()) {
          once(full);
        }
      } else if (a && can(a)) {
        once(() => {
          go(a);
        });
      } // F11, or a key you chose
      // with the answers over it, the PDF can have the keyboard
      else if (win.kind === 'vid') {
        if (win.sheet) toVid(win, e, k, a);
      }
      // the arrows turn a PDF's pages, and scroll the others. A space presses a
      // button, or goes down a page
      else if (
        !(k.key.startsWith('Arrow') && win.kind !== 'answers') &&
        !(k.key === ' ' && !mine)
      ) {
        toVid(mine ?? latest(), e, k, a);
      }
    });
  }
  // true: as if you pressed it there
  const act = (win: BrowserWindow, action: string) => {
    win.webContents
      .executeJavaScript(`act(${JSON.stringify(action)})`, true)
      .catch(() => {});
  };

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
    void win.loadURL(pageAddress(PAGE('main.html')));
    // also after it starts over
    win.webContents.on('did-finish-load', () => {
      tellApart();
    });
    win.on('focus', tellAll); // OneDrive may have brought newer progress
    // closing the pane closes every window, so an open vid can still ask
    win.on('close', e => {
      if (quitting) return;
      e.preventDefault();
      void closeAll();
    });
  }
  /** Close every window, unless you go back to a vid. */
  async function closeAll() {
    for (const w of windows.values()) {
      if (w !== main && !(await finish(w))) {
        installing = false;
        return;
      }
    }
    quitting = true;
    app.quit(); // it saves everything before it closes (before-quit)
  }

  /**
   * A part of the panel in a window of its own: the main page again, with only
   * that part on it (apart.ts).
   */
  const PARTS = new Map<string, [name: string, width: number, height: number]>([
    ['concept.map', ['Concept map', 900, 860]],
    ['study.guide', ['Study guide', 820, 900]],
    ['course.map', ['Course map', 1100, 860]],
    ['calendar', ['Calendar', 1000, 900]],
    ['cards', ['Flashcards', 640, 800]],
    ['class.notes', ['Class notes', 820, 900]],
  ]);
  const partOf = (id: string) => windows.get(`part|${id}`);
  const tellApart = (back?: CameBack) => {
    if (!main.isDestroyed()) {
      main.webContents.send(
        'apart',
        [...PARTS.keys()].filter(x => partOf(x)),
        back,
      );
    }
  };
  function openPart(id: string, at?: Where) {
    const part = PARTS.get(id);
    if (!part) return;
    const [name, width, height] = part;
    const {win, isNew} = open(
      `part|${id}`,
      'part',
      {width, height, minWidth: 420, minHeight: 420},
      name,
      {preload: PAGE('preload.js')},
      `part.${id}`,
    );
    if (!isNew) return;
    win.part = id;
    win.was = at;
    win.calls = [];
    void win.loadURL(pageAddress(PAGE('main.html'), {part: id}));
    // it says first where you are in it, so the panel goes on from there
    const leave = async () => {
      await leftPart(win);
      win.close();
    };
    win.on('close', e => {
      if (win.left || quitting) return;
      e.preventDefault();
      void leave();
    });
    win.on('closed', () => {
      if (!quitting) tellApart({id, where: win.left ?? null});
    });
    tellApart();
  }

  /** at: a flashcard's place in it, to look at. */
  function openVid(
    course: string,
    unit: FoundUnit,
    item: FoundItem,
    at: number | null,
  ) {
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
      if (at !== null) {
        win.webContents.executeJavaScript(`lookAt(${at})`).catch(() => {});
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
    void win.loadURL(
      pageAddress(PAGE('vid.html'), {
        key: `${course}|${item.id}`,
        ...(at !== null && {look: String(at)}),
      }),
    );
    win.on('close', e => {
      if (win.asked) return;
      e.preventDefault();
      void finish(win);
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
  function openBook(
    course: string,
    unit: FoundUnit,
    item: WithFile<Extract<FoundItem, {type: 'reading'}>>,
    aside: boolean,
    page: number,
    marks?: Mark[] | null,
  ) {
    const w = wkshtOfBook(unit, item.book);
    const key = w ? `${course}|${w.id}` : '';
    const its = w ? answersPdf(w.file) : '';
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
        answers: fs.existsSync(its) ? its : '',
        quiet: aside || !timed.length,
        turned: !!page && page !== item.first,
        marks,
      },
    );
    win.leads = key;
    win.wksht = w
      ? {
          path: path.relative(ROOT, w.file).split(path.sep).join('/'),
          title: w.title,
          pages: timed,
        }
      : undefined;
    win.time = page || rules.startOf(timed, item.section, item.first);
    win.aside = aside && (isNew || !!win.aside);
    lead(win);
    if (!isNew) {
      passOn(win);
      return;
    }
    win.on('focus', () => {
      lead(win);
    });
    win.on('closed', () => {
      closeAnswers(win);
    });
  }

  /** The answers of a vid or book close with it. */
  function closeAnswers(win: BrowserWindow) {
    const a = windows.get(`answers|${win.leads ?? ''}`);
    if (a) {
      a.withVid = true;
      a.close();
    }
    tellFollower();
  }

  // The tablet's wksht follows the vid or book used last (follow.ts). A book
  // opened from a vid only does once no vid is open.
  let led: BrowserWindow | null = null;
  const lead = (win: BrowserWindow) => {
    if (!win.aside || !vids().length) led = win;
    tellFollower();
  };
  function leader() {
    const left = [...windows.values()].filter(w => !w.isDestroyed());
    const all = left.filter(
      w => w.kind === 'vid' || (w.leads && !(w.aside && vids().length)),
    );
    return led && all.includes(led) ? led : all.pop();
  }
  const pageOf = (win: BrowserWindow) =>
    win.wksht
      ? rules.turnTo(win.wksht.pages, win.time || 0, win.kind !== 'vid')
      : 0;
  const follow = new Follow(path.join(TABLET, 'link'), (): Open | null => {
    const win = own.follow ? leader() : undefined;
    if (!win?.wksht || !win.leads) return null;
    const f = find(win.leads);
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
  function passOn(win: BrowserWindow) {
    const key = win.leads ?? '';
    if (win === leader()) follow.moved(`${key} ${pageOf(win)}`);
    const a = windows.get(`answers|${key}`);
    if (a && !a.isDestroyed()) a.webContents.send('time', win.time);
  }

  /** The wksht of a vid, by the vid's key, or of a book, by the wksht's own. */
  function wkshtOf(key: unknown) {
    const f = find(key);
    const w =
      f?.item.type === 'wksht'
        ? f.item
        : f?.unit.items.find(i => i.type === 'vidwksht' && i.of === f.item.id);
    return w && hasFile(w) ? w : null;
  }
  /** A book's own wksht, in a chapter or an exercise. */
  const wkshtOfBook = (unit: FoundUnit, book: string) =>
    unit.items
      .filter(i => hasFile(i))
      .find(i => i.type === 'wksht' && i.book === book);
  /** The vid or book that's open with that key. */
  const hostOf = (key: unknown) =>
    [...windows.values()].find(w => w.leads === key && !w.isDestroyed());

  /**
   * The answers window of a vid or book that's open. "Quietly" leaves you in
   * it, and leaves the answers blurred: when you ask for them yourself, they're
   * there to be read.
   */
  function openAnswers(key: string, quietly = false) {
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
    if (!onScreen(bounds[place] ?? bounds['answers'])) besides(vid, win);
    void win.loadURL(pageAddress(PAGE('answers.html'), {key}));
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
  function setClear(key: string, on: boolean) {
    for (const w of [hostOf(key), windows.get(`answers|${key}`)]) {
      if (w && !w.isDestroyed()) {
        w.clear = on;
        w.webContents.send('clear', on);
      }
    }
  }

  /** Switch an answers window between the answers and the slides. */
  const flip = (win: BrowserWindow) => {
    win.webContents.executeJavaScript('sheet.flip()').catch(() => {});
  };

  /** Do what a key does in a vid, wherever the keyboard is. */
  function toVid(
    vid: BrowserWindow | undefined,
    e: {readonly preventDefault: () => void} | null,
    k: {readonly isAutoRepeat?: boolean},
    action: string | null,
  ) {
    if (!action || !vid) return;
    e?.preventDefault();
    if (k.isAutoRepeat && !REPEATS.has(action)) return;
    act(vid, action);
  }

  // Global hotkeys (hotkeys.ts): they reach the vid used last from any program.
  // They're only taken from Windows while a vid is open, and not while Settings
  // is in front, where pressing one has to reach the page.
  let lastVid: BrowserWindow | null = null;
  const vids = () =>
    [...windows.values()].filter(w => w.kind === 'vid' && !w.isDestroyed());
  const latest = () =>
    lastVid && vids().includes(lastVid) ? lastVid : vids().pop();
  const taking = () =>
    ACTIONS.flatMap(([a]): Hotkey[] => {
      const k = a.startsWith(GLOBAL) ? keys[a]?.[0] : '';
      return k ? [[a.slice(GLOBAL.length), accelerator(k)]] : [];
    });
  const hotkeys = new Hotkeys({
    struck(action, isHeld) {
      toVid(latest(), null, {isAutoRepeat: isHeld}, action);
    },
  });
  function takeKeys(pause = false) {
    hotkeys.take(pause || !vids().length ? [] : taking());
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
    void win.loadURL(pageAddress(PAGE('settings.html')));
    win.on('focus', () => {
      takeKeys(true);
    });
    win.on('blur', () => {
      takeKeys();
    });
    win.on('closed', () => {
      takeKeys();
    });
  }

  /**
   * A PDF in a window of its own: a book with two pages side by side, anything
   * else one page at a time.
   */
  function openPdf(
    key: string,
    file: string,
    title: string,
    page: number,
    item = '',
    place?: string,
    by = '',
    {
      answers: itsAnswers = '',
      vid = '',
      lead: leads = '',
      quiet,
      turned,
      marks,
    }: {
      /** The PDF with its answers. */
      readonly answers?: string;
      /** The key of the vid it belongs to. */
      readonly vid?: string;
      /** The wksht that follows a book. */
      readonly lead?: string;
      readonly quiet?: boolean;
      readonly turned?: boolean;
      readonly marks?: Mark[] | null | undefined;
    } = {},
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
      key: item,
      by,
      two: place === 'book' ? '1' : '',
      answers: itsAnswers ? pathToFileURL(itsAnswers).href : '',
      lead: leads,
      quiet: quiet ? '1' : '',
      marks: marks === undefined ? '' : JSON.stringify(marks),
      of: vid.slice('vid|'.length),
    };
    void win.loadURL(pageAddress(PAGE('pdf.html'), query));
    return {win, isNew};
  }

  /**
   * The session of the maps' windows. Such a page has all it needs in it, so
   * here it gets itself and nothing else: no other file, nothing from the
   * internet, no permission, and nothing is kept.
   */
  let alone: {
    readonly its: Electron.Session;
    readonly ready: Promise<void>;
  } | null = null;
  function forMaps() {
    if (alone) return alone;
    const its = session.fromPartition('maps');
    const at = (file: string) => `map|${path.resolve(file)}`.toLowerCase();
    its.webRequest.onBeforeRequest((d, answer) => {
      const win = d.webContents && BrowserWindow.fromWebContents(d.webContents);
      const file = fileOf(d.url);
      const isIts =
        d.resourceType === 'mainFrame' &&
        file !== null &&
        !!win?.key?.startsWith('map|') &&
        at(win.key.slice('map|'.length)) === at(file);
      answer({cancel: !isIts});
    });
    its.setPermissionRequestHandler((_w, _what, answer) => {
      answer(false);
    });
    its.setPermissionCheckHandler(() => false);
    its.on('will-download', e => {
      e.preventDefault();
    });
    // what isn't a request, such as a call, finds nobody at this address
    const ready = its.setProxy({
      mode: 'fixed_servers',
      proxyRules: 'http://127.0.0.1:9',
      proxyBypassRules: '<-loopback>',
    });
    alone = {its, ready};
    return alone;
  }

  function openMap(file: string, title: string) {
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
        if (!win.isDestroyed()) void win.loadURL(pageAddress(file));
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
  async function showSpread(
    win: BrowserWindow,
    page: number,
    load: number,
    two: boolean,
  ) {
    const end = Date.now() + 8 * VIEWER_ANSWERS; // however slowly it answers
    for (let i = 0; i < 300 && Date.now() < end && !win.isDestroyed(); i++) {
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
          const until = async (f: () => boolean, ms: number) => {
            for (let t = 0; t < ms && !f(); t += 20) {
              await new Promise(resolve => {
                setTimeout(resolve, 20);
              });
            }
            return f();
          };
          const goal = Math.min(toPage, n) - 1;
          window.wanted = goal;
          const fit = () => {
            v.viewport.fitToPage({page: window.wanted ?? goal});
          };
          if (spread && n > 1 && !v.viewport.twoUpViewEnabled()) {
            // Up to a second after the change, the viewer calls this once to go
            // to a page it works out, often the wrong one.
            const stop = () => {
              Reflect.deleteProperty(v.viewport, 'goToPage');
            };
            v.viewport.goToPage = () => {
              stop();
              fit();
            };
            setTimeout(stop, 5000);
            v.shadowRoot
              ?.querySelector('#toolbar')
              ?.shadowRoot?.querySelector<HTMLElement>('#twoPageViewButton')
              ?.click();
            if (!(await until(() => v.viewport.twoUpViewEnabled(), 3000))) {
              stop();
              return false;
            }
          }
          fit();
          // the viewer's own Fit button now offers the other choice
          v.forceFit('fit-to-page');
          v.shadowRoot?.querySelector<HTMLElement>('#plugin')?.focus();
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
  const showPage = async (win: BrowserWindow, page: number, load: number) =>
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
        const goal =
          Math.min(toPage, v.documentDimensions.pageDimensions.length) - 1;
        window.wanted = goal;
        if (viewport.fittingType === 'fit-to-page') {
          viewport.fitToPage({page: goal});
        } else {
          viewport.goToPage(goal);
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
  const markPdf = async (
    win: BrowserWindow,
    load: number,
    page: number,
    marks: Mark[],
    [inside = '', edge = '']: string[],
  ) =>
    inViewer(
      win,
      (nth, toPage, boxesOf, fill1, edge1) => {
        const v = document.querySelector('pdf-viewer');
        if (
          !v ||
          !String(v.originalUrl).includes(`?${nth}#`) ||
          v.loadState_ !== 'success'
        ) {
          return false;
        }
        const port = v.viewport;
        const over = v.shadowRoot?.querySelector('#main');
        window.spots?.away();
        const [first] = boxesOf;
        const size = v.documentDimensions.pageDimensions[toPage - 1];
        if (!first || !size) return true;
        if (!over) return false;
        const boxes = boxesOf.map(at => {
          const box = document.createElement('div');
          box.className = 'spot';
          box.style.cssText = `position:fixed;pointer-events:none;box-sizing:border-box;mix-blend-mode:multiply;background:${fill1};border-radius:3px;outline:1.5px solid ${edge1}`;
          return {box, at};
        });
        let zoom = port.getZoom();
        let wait = 0;
        const draw = () => {
          const r = port.getPageScreenRect(toPage - 1);
          for (const {
            box,
            at: [a, b, c, d],
          } of boxes) {
            Object.assign(box.style, {
              left: `${r.x + a * r.width - 2}px`,
              top: `${r.y + b * r.height - 1}px`,
              width: `${(c - a) * r.width + 4}px`,
              height: `${(d - b) * r.height + 2}px`,
              visibility: wait ? 'hidden' : '',
            });
          }
        };
        const was = port.viewportChangedCallback_;
        const mine = (...a: unknown[]) => {
          was?.(...a);
          // the page is drawn at its new size a moment later: away until then
          if (port.getZoom() !== zoom) {
            zoom = port.getZoom();
            clearTimeout(wait);
            wait = window.setTimeout(() => {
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
            for (const {box} of boxes) {
              box.remove();
            }
            clearTimeout(wait);
            removeEventListener('resize', draw);
            if (port.viewportChangedCallback_ === mine) {
              port.viewportChangedCallback_ = was ?? null;
            }
            window.spots = null;
          },
        };
        over.append(...boxes.map(x => x.box));
        // zoomed in, the page can be there and the spot not
        const r = port.getPageScreenRect(toPage - 1);
        const top = r.y + first[1] * r.height;
        const left = r.x + first[0] * r.width;
        if (
          port.fittingType !== 'fit-to-page' &&
          (top < 80 ||
            top > innerHeight - 120 ||
            left < 0 ||
            left > innerWidth - 120)
        ) {
          const z = port.getZoom();
          port.goToPageAndXy(
            toPage - 1,
            Math.max(0, first[0] * size.width - 30 / z),
            Math.max(0, first[1] * size.height - innerHeight / 4 / z),
          );
        }
        draw();
        return true;
      },
      load,
      page,
      marks,
      inside,
      edge,
    );

  /**
   * Full screen on or off: nothing but the pages, fitted to the screen. It's
   * the window that fills the screen, never the
   *  viewer's own Present command: that one lifts the PDF out of its page and
   *  puts it back, which can start the PDF engine again with nothing left to
   *  load ("Failed to load PDF document"). Hiding the PDF with display: none
   *  always does.
   */
  async function fullPdf(win: BrowserWindow) {
    const on = !win.isFullScreen();
    // the viewer's own Present puts everything back by itself
    if (win.presents && !on) {
      fill(win, false);
      return;
    }
    const page = await inViewer(win, () => {
      const v = document.querySelector('pdf-viewer');
      return v?.loadState_ === 'success' && v.viewport.getMostVisiblePage();
    });
    fill(win, on);
    if (page !== false) await dress(win, on, page);
  }

  /**
   * The viewer for full screen: its bars hidden, the pages fitted, and the
   * wheel and arrow keys turning them. Or as it was.
   */
  const dress = async (win: BrowserWindow, on: boolean, page: number) =>
    inViewer(
      win,
      async (isOn, toPage) => {
        const v = document.querySelector('pdf-viewer');
        const engine = v?.pluginController_;
        if (v?.loadState_ !== 'success' || v.showErrorDialog || !engine) {
          return false;
        }
        const port = v.viewport;
        if (isOn && port.savedZoom_ === null) port.saveZoomState();
        for (const id of ['toolbar', 'sidenav-container']) {
          const part = v.shadowRoot?.querySelector<HTMLElement>(`#${id}`);
          if (part) part.style.display = isOn ? 'none' : '';
        }
        // the wheel turns pages
        port.gestureDetector_.setPresentationMode(isOn);
        engine.setPresentationMode(isOn);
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
        v.shadowRoot?.querySelector<HTMLElement>('#plugin')?.focus();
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
  async function finish(win: BrowserWindow) {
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
      void save('progress');
    }
    if (!win.isDestroyed()) {
      win.destroyOnClose = true;
      win.close();
    }
    return true;
  }

  // ---- what the pages can ask for

  const find = (key: unknown) => index.get(String(key));
  const unitAt = (course: unknown, at: unknown) =>
    courses
      .find(c => c.code === course)
      ?.groups.flatMap(g => g.units)
      .find(u => u.path === at);

  handle('view', (_, afresh) => {
    if (afresh) {
      rescan();
      readyPages();
    }
    return view();
  });

  // Files you add to your courses (adding.ts). A page has a number for each,
  // and never where it is
  const added = new Map<
    number,
    {readonly file: string; stem?: string | null}
  >();
  let nth = 0;
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
      .map(n => String(n).padStart(2, '0'))
      .join('-');
  };
  const taken = (paths: readonly string[]) =>
    adding.all(paths).map(file => {
      const has = [...added].find(([, x]) => x.file === file);
      if (has) return has[0];
      added.set(++nth, {file});
      return nth;
    });
  const addLines = (ids: readonly number[]): ToAddTo => ({
    places: adding.places(courses),
    rows: ids.flatMap(id => {
      const file = added.get(id)?.file;
      if (!file) return [];
      return [
        {
          id,
          name: path.basename(file),
          from: file.startsWith(ADDED) ? 'From your tablet or phone' : '',
          choices: adding.choices(file, courses),
        },
      ];
    }),
  });
  const pickFiles = async (e: IpcMainInvokeEvent, more: OpenDialogOptions) =>
    taken(
      (
        await dialog.showOpenDialog(from(e), {
          title: 'Files for your courses',
          ...more,
        })
      ).filePaths,
    );
  const ADD: {
    [K in keyof Adding]: (
      e: IpcMainInvokeEvent,
      ...a: Sent<Parameters<Adding[K]>>
    ) => Promise<ReturnType<Adding[K]>> | ReturnType<Adding[K]>;
  } = {
    choose: async e =>
      addLines(
        await pickFiles(e, {properties: ['openFile', 'multiSelections']}),
      ),
    dropped: (_, ids) => addLines(idsOf(ids)),
    waiting: () => addLines(taken(adding.waiting(ADDED))),
    async guess(_, id) {
      const a = added.get(Number(id));
      if (!a) return {};
      const g = adding.guess(
        a.file,
        await adding.words(a.file, pdfWords),
        courses,
        today(),
      );
      a.stem = g.stem ?? null;
      if (!g.sure) return g;
      const t = await adding.target(
        ROOT,
        a.file,
        g.what,
        g.where,
        courses,
        g.stem,
      );
      return {...g, there: 'there' in t, wrong: 'wrong' in t ? t.wrong : ''};
    },
    /**
     * One file for a line that says it's missing: "kite.101/lec/ch.18|slides".
     */
    async one(e, at, ids) {
      const [unit = '', what = ''] = String(at).split('|');
      const c = courses.find(x => unit.startsWith(`${x.folder}/`));
      if (!c || !unitAt(c.code, unit)) return null;
      const place = unit.slice(c.folder.length + 1);
      const to = `${c.code}|${place}`;
      const its = ids
        ? idsOf(ids)
        : await pickFiles(e, {
            properties: ['openFile'],
            filters: [
              {
                name: 'What it can be',
                extensions: adding.extsFor(what, place),
              },
            ],
          });
      const [first, ...more] = its;
      if (first === undefined) return null;
      const file = more.length
        ? null
        : (await ADD.put(e, [{id: first, what, where: to}]))[0];
      if (file?.ok) return file;
      const l = addLines(its);
      return {
        ...l,
        rows: l.rows.map(r => ({
          ...r,
          what,
          where: to,
          on: !file,
          looked: true,
          wrong: file ? file.wrong : '',
        })),
      };
    },
    async put(_, rows) {
      const filed = await adding.put(
        ROOT,
        ADDED,
        listOf(rows).flatMap(r => {
          if (!hasFields(r)) return [];
          const id = Number(r['id']);
          const a = added.get(id);
          return a
            ? [{...a, id, what: String(r['what']), where: String(r['where'])}]
            : [];
        }),
        courses,
        process.env['STUDY_PANE_DEVICE'] || os.hostname(),
      );
      for (const x of filed) {
        if (x.ok) added.delete(x.id);
      }
      rescan();
      tellAll();
      return filed;
    },
    clear: (_, ids) => {
      for (const id of idsOf(ids)) {
        added.delete(id);
      }
    },
  };
  ipcMain.handle(
    'add',
    async <K extends keyof Adding>(
      e: IpcMainInvokeEvent,
      what: K,
      ...a: Sent<Parameters<Adding[K]>>
    ) => (ours(e) && Object.hasOwn(ADD, what) ? ADD[what](e, ...a) : null),
  );
  handle('add.these', (_, paths) => taken(listOf(paths).map(String)));

  handle('mark', (_, key, done) => {
    const f = find(key);
    if (!f) return;
    progress.change(
      f.course,
      f.item.id,
      {done: done ? new Date().toISOString() : null},
      f.item.was,
    );
    void save();
  });

  // put it on a day of the calendar, or take it off
  handle('plan', (_, key, day) => {
    const f = find(key);
    if (!f) return;
    const isDay = typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day);
    progress.change(
      f.course,
      f.item.id,
      {planned: isDay ? day : null},
      f.item.was,
    );
    void save();
  });

  /**
   * Open an item where you left off. `page`: at this page of its PDF, where
   * `marks` stand out (null: there are none, and it says so). `part`: not a
   * section of a book but its part of the wksht, or of the wksht's answers.
   */
  handle('open', async (e, key, how) => {
    const f = find(key);
    if (!f) return;
    const {page, part, marks, at} = hasFields(how) ? how : {};
    const to = Number(at) || 0;
    const {course, unit, item} = f;
    if (part && item.type === 'reading') {
      const w = wkshtOfBook(unit, item.book);
      if (!w) return;
      const its = answersPdf(w.file);
      const times =
        rules.partOf(answers(ROOT, w.file).pages, item.section) || 1;
      if (part !== 'answers') {
        openPdf(
          `wksht|${course}|${w.id}`,
          w.file,
          `${unit.label}: ${w.title}`,
          times,
          '',
          'wksht',
          '',
          {answers: fs.existsSync(its) ? its : ''},
        );
      } else if (fs.existsSync(its)) {
        openPdf(
          `file|${its}`,
          its,
          `${unit.label}: ${w.title}, answers`,
          times,
        );
      }
      return;
    }
    if (item.type === 'vid') {
      if (item.file) {
        const file = await got(item.file);
        if (file) {
          openVid(course, unit, {...item, file}, to > 0 ? to : null);
        }
      } else {
        web(
          rules.watchUrl(
            {...item, ...progress.get(course).of(item.id)},
            at == null ? undefined : to,
          ) ?? '',
        );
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
          marks == null ? marks : marksOf(marks),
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
        byOf(item),
        {
          answers: fs.existsSync(its) ? its : '',
          vid: 'of' in item ? `vid|${course}|${item.of}` : '',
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
  async function openFile(
    file: string,
    title: string,
    name: string,
    by = '',
    page = 1,
  ) {
    if (/\.html$/i.test(file)) {
      openMap(file, title);
      return;
    }
    if (/\.pdf$/i.test(file)) {
      openPdf(`file|${file}`, file, title, page, '', undefined, by);
      return;
    }
    const problem = opens(file)
      ? await shell.openPath(file)
      : "The pane doesn't open that kind of file.";
    if (problem) {
      void dialog.showMessageBox(main, {
        type: 'warning',
        title: 'Study Pane',
        message: `Couldn't open the ${name.toLowerCase()}.`,
        detail: problem,
      });
    }
  }

  // at: a unit's path, an exam's or practical's id, or nothing for the course
  handle('link', async (_, course, at, n, _besideIt, page) => {
    const c = courses.find(x => x.code === course);
    const its = at
      ? (c?.groups.find(g => g.id === at) ?? unitAt(course, at))
      : c;
    const l = its?.links[Number(n)];
    const file = l && (await got(l.file));
    if (file) {
      await openFile(
        file,
        `${'label' in its ? its.label : its.name}: ${l.label}`,
        l.label,
        l.by,
        Number(page) > 0 ? Number(page) : 1,
      );
    }
  });

  // a chapter's whole concept map, for the main screen to draw
  handle('map', (_, course, at) => {
    const u = unitAt(course, at);
    const l = u?.links.find(x => x.kind === 'concept.map');
    if (!u || !l) return null;
    const map = mapOf(l.file);
    if (!map && fs.existsSync(l.file)) {
      return damage(fs.readFileSync(l.file, 'utf8'), 'concept map');
    }
    return maps.whole(
      map,
      u.items.filter(i => i.type === 'reading').filter(i => !i.optional),
    );
  });
  handle('courseMap', (_, course) => {
    const l = courses
      .find(c => c.code === course)
      ?.links.find(x => x.kind === 'course.map');
    if (!l) return null;
    const text = fs.readFileSync(l.file, 'utf8');
    return damage(text, 'course map') ?? maps.course(text);
  });
  const titleOf = (p: string) => {
    const f = path.join(ROOT, ...p.split('/'));
    const i = [...index.values()].find(x => x.item.file === f);
    return i ? `${i.unit.label}: ${i.item.title}` : p;
  };
  handle('syncs', (): Syncs | SyncsNot =>
    syncing
      ? {
          ...withTitles(syncing.status(), titleOf),
          // what the pane hasn't written in the folder yet waits too
          ...(progress.busy && {changed: true}),
          ...(nightly?.copies !== undefined && {copies: nightly.copies}),
        }
      : {step: 'none', asks: [], off: []},
  );
  handle('syncing', async (e, what, ...a) => {
    const s = syncing;
    if (!s) return '';
    const asked = String(what);
    switch (asked) {
      case 'closed': {
        const over = s.whileClosed(!!a[0]);
        withWindows(s.goesOn); // in the same step as the window shows it
        await over;
        return '';
      }
      case 'open': {
        void shell.openPath(s.s.mine);
        return '';
      }
      case 'move': {
        const {
          filePaths: [at],
        } = await dialog.showOpenDialog(from(e), {
          title: 'An empty folder for your courses',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (!at) return '';
        const no = await s.move(at);
        if (!no) again();
        return no;
      }
      case 'copies': {
        if (nightly) void shell.openPath(nightly.backup.at);
        return '';
      }
      case 'older': {
        const f = path.join(s.keep, 'older');
        fs.mkdirSync(f, {recursive: true});
        void shell.openPath(f);
        return '';
      }
      case 'choose': {
        const [p, pick, here, there] = a.map(String);
        return p &&
          here &&
          there &&
          isChoice(pick) &&
          s.choose(p, pick, here, there)
          ? ''
          : s.status().asks.some(x => x.path === p)
            ? 'It changed again. Choose once more.'
            : 'Already settled. Nothing was chosen.';
      }
      case 'compare': {
        const p = s.status().asks.find(x => x.path === a[0])?.path;
        if (!p) return '';
        const mine = path.join(ROOT, ...p.split('/'));
        const theirs = await sure(s.cloud).lend(p, path.join(s.keep, 'lent'));
        await openFile(mine, `This computer: ${titleOf(p)}`, titleOf(p));
        await openFile(theirs, `OneDrive: ${titleOf(p)}`, titleOf(p));
        return '';
      }
      default: {
        return syncingAsked(s, e, asked, a);
      }
    }
  });

  // this gives it everything there is, and reads what came
  handle('sync', async () => {
    rescan();
    await save();
    tellAll();
    void tellTablet(true);
    syncing?.soon(0);
    return Object.values(unsaved).flat().length ? 'Not saved' : 'Saved';
  });
  handle('asOf', () => scanned);
  handle('guide', (_, course, at) => {
    // its study guide's page
    const u = unitAt(course, at);
    const l = u?.links.find(x => x.kind === 'study.guide');
    if (!l) return null;
    const html = fs.readFileSync(l.file, 'utf8');
    return damage(html, 'study guide') ?? {html};
  });

  const DECK = path.join(TABLET, 'cards'); // made by cards.py
  /**
   * What the pane itself has to go with a kind of what's yours. `stamp` changes
   * when it does.
   */
  const WITH: Partial<
    Record<string, () => {stamp: unknown; read: () => Partial<Yours>}>
  > = {
    cards: () => {
      // the list of them
      let list: DeckList = {courses: {}};
      let stamp = 0;
      const problems: string[] = [];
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
              list = readOwn(
                fs.readFileSync(path.join(DECK, 'cards.json'), 'utf8'),
              );
            } catch (x) {
              problems.push(
                `The list of flashcards can't be read (${wordsOf(x)}).`,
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
  const about = (kind: {readonly whole?: string | undefined}) =>
    kind.whole ? [kind.whole] : courses.map(c => c.code);
  /** One kind of what's yours, by its name. */
  const keptOf = (name: string) =>
    Object.entries(progress.kept).find(([k]) => k === name)?.[1];
  handle('yours', (_, kind, stamp) => {
    // one kind of it, from every device
    const kept1 = keptOf(String(kind));
    if (!kept1) return null;
    const its = about(kept1.kind).map(c => ({c, ...kept1.all(c)}));
    const more = WITH[String(kind)]?.();
    const now = JSON.stringify([more?.stamp, its.map(x => x.stamp)]);
    return now === stamp
      ? null
      : {
          stamp: now,
          files: Object.fromEntries(its.map(({c, files}) => [c, files])),
          problems: [],
          ...more?.read(),
        };
  });
  handle('keep', async (_, kind, course, change) => {
    const its = keptOf(String(kind));
    const c = String(course);
    return its && about(its.kind).includes(c)
      ? its.keep(c, change)
      : 'no such course';
  });
  handle('stopped', async (_, kind) => {
    const its = String(kind);
    return keptOf(its) ? ((await save(its))[0] ?? '') : '';
  });
  handle('picture', (_, name) => {
    const its = String(name);
    return /^[\w.-]+\.jpg$/.test(its)
      ? pathToFileURL(path.join(DECK, its)).href
      : '';
  });
  handle('write', async (_, course, at) => {
    // to read here: there's no pen
    const c = courses.find(x => x.code === course);
    const its = String(at);
    const [, , side = '', day = ''] = its.split('/');
    const key = `${side}/${day.replaceAll('.', '-')}`;
    if (!c || !notes.KEY.test(key)) return;
    const dir = path.join(NOTES, c.folder);
    if (its === `${notes.place(c.code, key)}.pdf`) {
      await pages.make(dir, c, key);
    }
    if (pages.all(dir).includes(its)) {
      openPdf(
        `file|${path.join(dir, its)}`,
        path.join(dir, its),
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
  let drawn = Promise.resolve('');
  handle('note', async (_, course, at) => {
    const c = courses.find(x => x.code === course);
    const its = String(at);
    if (!c || !written(c).includes(its)) return '';
    const file = path.join(NOTES, c.folder, its);
    const s = fs.statSync(file);
    const name = path.basename(its);
    const to = path.join(
      PICTURES,
      `${name}.${Math.round(s.mtimeMs)}.${s.size}.jpg`,
    );
    const draw = async () => {
      if (!fs.existsSync(to)) {
        const picture = await firstPage(file);
        if (!picture) return '';
        fs.mkdirSync(PICTURES, {recursive: true});
        for (const old of fs.readdirSync(PICTURES)) {
          if (old.startsWith(`${name}.`)) {
            fs.rmSync(path.join(PICTURES, old), {force: true});
          }
        }
        await wholeLater(to, () => picture);
      }
      return pathToFileURL(to).href;
    };
    drawn = drawn.then(draw).catch(() => '');
    return drawn;
  });

  handle('vid', (_, key): VidInfo | null => {
    const f = find(key);
    if (f?.item.type !== 'vid' || !f.item.file) return null;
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
      done: s.done ?? null,
      watched: s.watched ?? [],
      by: f.item.by,
      links: f.unit.links.map(l => l.label),
      captions: f.item.words ? captions.read(f.item.words) : [],
      bookKey:
        f.unit.items.find(i => i.type === 'reading' && i.file)?.id ?? null,
    };
  });

  handle('answers.open', (_, key, quietly) => {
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
  handle('answers.window', (_, key) => windows.has(`answers|${String(key)}`));
  handle('unblur', (_, key) => {
    const vid = hostOf(key);
    if (!vid) return null;
    const its = String(key);
    const isOpen = vid.sheet || windows.has(`answers|${its}`);
    if (!isOpen) openAnswers(its, true);
    setClear(its, !isOpen || !vid.clear);
    return isOpen ? 'changed' : 'opened';
  });
  // from the main screen's search box, or a map's
  ipcMain.on('typing', (e, on: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.typing = !!on;
  });
  // a link to a page of the web that you pressed in a map (typing.ts)
  ipcMain.on('web', (e, url: unknown) => {
    if (BrowserWindow.fromWebContents(e.sender)?.kind === 'map') {
      web(String(url));
    }
  });
  // Settings waits for a new key: none of them is one of the pane's
  ipcMain.on('catching', (e, on: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.catching = !!on;
  });
  // the keys that work only with what shows there now, as a flashcard's
  ipcMain.on('also', (e, all: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) win.also = Array.isArray(all) ? all.map(String) : [];
  });
  handle('settings', () => {
    openSettings();
  });
  handle('github', () => {
    web(REPO);
  });
  handle('following', (_, on) => {
    if (typeof on === 'boolean' && on !== own.follow) {
      own.follow = on;
      saveOwn();
      follow.start(); // with it off, this says nothing is open, and stops
    }
    return own.follow;
  });
  handle('keys', () => keys);
  handle('keys.set', (_, k) => {
    keys = clean(k);
    wholeLater(keysFile, () => JSON.stringify(keys, null, 1)).catch(() => {
      /* they still work until the pane closes */
    });
    takeKeys(BrowserWindow.getFocusedWindow()?.kind === 'settings');
    tellAll();
    return keys;
  });
  // tried for a moment, since Windows has no other way to tell
  handle('keys.taken', async () => {
    await hotkeys.settled(); // or the pane's own would count as another's
    return taking()
      .filter(([, key]) => !hotkeys.has(key) && !isFree(key))
      .map(([a]) => GLOBAL + a);
  });
  handle('answers', (_, key): AnswersInfo | null => {
    const w = wkshtOf(key);
    if (!w) return null;
    const vid = hostOf(key);
    const file = answersPdf(w.file);
    const slides = slidesPdf(w.file);
    if (!fs.existsSync(file)) return null;
    const {pages: its, slides: theirs, old = false} = answers(ROOT, w.file);
    return {
      pages: its,
      slides: theirs,
      old,
      src: pathToFileURL(file).href,
      slidesSrc: fs.existsSync(slides) ? pathToFileURL(slides).href : null,
      title: w.title,
      by: byOf(w),
      of: w.type === 'wksht' ? 'book' : 'vid',
      at: vid?.time ?? 0,
      clear: !!vid?.clear,
    };
  });
  handle('jump', (_, key, t) => {
    // a slide clicked in the answers window
    const vid = windows.get(`vid|${String(key)}`);
    if (vid && !vid.isDestroyed()) {
      vid.webContents
        .executeJavaScript(`jump(${Number(t) || 0})`, true)
        .catch(() => {});
    }
  });
  handle('flip', (_, key) => {
    const a = windows.get(`answers|${String(key)}`);
    if (a && !a.isDestroyed()) flip(a);
  });
  handle('time', (e, _key, t) => {
    const vid = from(e);
    vid.time = Number(t) || 0;
    passOn(vid);
  });
  // a book went to a section (no page), or was turned to a page of the section
  // it says
  handle('place', (e, at, section, turned) => {
    const win = from(e);
    const page = Number(at) || 0;
    const its = find(section);
    const item = its?.item.type === 'reading' ? its.item : null;
    // where you are in it, to go on from
    if (
      turned &&
      its &&
      item &&
      page >= item.first &&
      page <= item.last &&
      progress.get(its.course).of(item.id, item.was).at !== page
    ) {
      progress.change(its.course, item.id, {at: page}, item.was);
    }
    if (!win.leads) return page || 1;
    win.time =
      !turned && item && win.wksht
        ? rules.startOf(win.wksht.pages, item.section, item.first)
        : page || 1;
    passOn(win);
    return win.time;
  });

  handle('watched', (e, key, r) => {
    const f = find(key);
    if (!f || !hasFields(r)) return;
    const at = Number(r['at']);
    const length = Number(r['length']);
    if (!(length > 0) || !(at >= 0)) return;
    const pieces = listOf(r['pieces']).flatMap((p): Piece[] => {
      const [a = -1, b = -1] = listOf(p).map(Number);
      return a >= 0 && b > a && b <= length + 1 ? [[a, b]] : [];
    });
    progress.change(f.course, f.item.id, {
      at: Math.round(at * 10) / 10,
      length: Math.round(length * 10) / 10,
      watched: pieces,
    });
    const id = e.sender.id;
    const now = playing.get(id) ?? {
      start: new Date().toISOString(),
      seconds: 0,
    };
    playing.set(id, now);
    now.seconds += pieces.reduce((n, [a, b]) => n + b - a, 0);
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
  handle('fullscreen', e => {
    fill(from(e));
  });
  handle('part.open', (_, id, at) => {
    openPart(String(id), isWhere(at) ? at : undefined);
  });
  handle('part.shut', (_, id) => {
    partOf(String(id))?.close();
  });
  handle('part.mine', e => {
    const w = from(e);
    const was = w.was;
    w.was = null;
    return was ?? null;
  });
  handle('part.tell', (_, id, what, args, at) => {
    const its = String(id);
    const win = id ? partOf(its) : main;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    const call: Call = [String(what), listOf(args), at];
    if (win.calls) {
      win.calls.push(call);
    } else {
      win.webContents.send('call', ...call);
    }
  });
  ipcMain.on('part.began', e => {
    const w = from(e);
    const all = w.calls ?? [];
    w.calls = null;
    for (const x of all) {
      w.webContents.send('call', ...x);
    }
  });
  ipcMain.on('part.at', (e, at: unknown) => {
    if (from(e) === main) {
      for (const id of PARTS.keys()) {
        partOf(id)?.webContents.send('at', at);
      }
    }
  });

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
  handle('pdf.page', async (e, page, load) =>
    showPage(from(e), Number(page) || 1, Number(load) || 0),
  );
  handle('pdf.marks', async (e, load, page, marks, colors) =>
    markPdf(
      from(e),
      Number(load) || 0,
      Number(page) || 0,
      marksOf(marks),
      listOf(colors).map(String),
    ),
  );
  handle('quit', () => {
    setImmediate(() => {
      main.close();
    });
  });
  handle('pdf.full', async e => {
    await fullPdf(from(e));
  });
  // the page showing, from 1, in the PDF with this number in its address
  handle(
    'pdf.now',
    async (e, load) =>
      (await inViewer(
        from(e),
        want => {
          const v = document.querySelector('pdf-viewer');
          return (
            v?.loadState_ === 'success' &&
            String(v.originalUrl).includes(`?${want}#`) &&
            v.viewport.getMostVisiblePage() + 1
          );
        },
        Number(load) || 0,
      )) || 0,
  );

  // ---- newer versions (update.ts)

  /**
   * Ask whether to install a newer version, as the Android app does. The pane
   * closes for it, and opens again by itself. When it hasn't all come yet, the
   * title says how far it is.
   */
  async function install(n: Version | null | undefined = update.newer) {
    const {mine} = update;
    if (!n || !mine) return;
    offered = n.version;
    const {response} = await dialog.showMessageBox(main, {
      type: 'question',
      title: 'Study Pane',
      message: 'Update Study Pane?',
      buttons: ['Install', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      detail: `A newer version is here: ${n.version}\nYou have: ${mine.version}\n\nThe pane closes for it, and opens again by itself. Your progress stays.`,
    });
    if (response !== 0) return;
    const warn = async (message: string, detail: string) => {
      await dialog.showMessageBox(main, {
        type: 'warning',
        title: 'Study Pane',
        message,
        detail,
        buttons: ['OK'],
      });
    };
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
        await warn("The update didn't come.", wordsOf(x));
        return;
      } finally {
        clearInterval(going);
        if (!main.isDestroyed()) {
          main.setTitle('Study Pane');
          main.setProgressBar(-1);
        }
      }
    }
    if (!update.whole()) {
      await warn(
        "The newer version can't be used.",
        'Its file changed since it came. Check for update gets it again.',
      );
      return;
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
    const ask = (n?: Version | null) => {
      if (
        n &&
        offered !== n.version &&
        [...windows.values()].every(w => w === main)
      ) {
        void install(n);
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
  handle('update', async (_, go) => {
    let said = '';
    if (go && update.newer) {
      void install();
    } else if (go) {
      try {
        await update.look();
        said = update.newer ? '' : 'You have the newest version.';
      } catch (x) {
        said = wordsOf(x);
      }
    }
    return update.mine
      ? {version: update.mine.version, newer: update.newer?.version, said}
      : null;
  });

  // ---- start and stop

  app.on('second-instance', (_, argv) => {
    if (quitting) {
      wanted = true;
      return;
    }
    if (!shown) {
      void begun.then(show);
      return;
    }
    const back = argv.find(a => a.startsWith(`${SCHEME}:`));
    if (back) void signedIn(back);
    if (main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  app.on('will-quit', () => {
    hotkeys.take([]);
    allNow(); // where the windows were as they closed
  });
  let ended = false;
  app.on('before-quit', e => {
    if (shown) {
      progress.saveNow();
      writePages();
      void tellTablet(true);
    }
    allNow(); // the settings too, and those two
    if (!syncing || ended || anew || installing) {
      syncing?.stop();
      return;
    }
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
    void tellTablet();
    // Windows is shutting down
    main.on('session-end', () => {
      progress.saveNow();
      allNow();
    });
    // in case the page couldn't say that you stopped
    for (const [k, seconds] of Object.entries(SAVE_EVERY)) {
      setInterval(() => {
        void save(k);
      }, seconds * 1000);
    }
    void save(); // what was kept last, if the computer stopped then
    writePages();
    readyPages();
    if (update.mine) {
      const look = () => {
        void lookForUpdate();
      };
      main.webContents.once('did-finish-load', look);
      setInterval(look, 3_600_000);
    }
    let soon: NodeJS.Timeout | undefined;
    // OneDrive brought newer progress, from the other computer or the tablet
    fs.watch(DIR, {recursive: true}, (_, f) => {
      if (!f?.endsWith('.json')) return;
      clearTimeout(soon);
      soon = setTimeout(tellAll, 500);
    });
  }
}

// One pane per computer: the lock is Windows' own, not a synced file, so the
// other computer is never locked out.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  log.begin();
  if (ROOT) start();
  else setUp();
}

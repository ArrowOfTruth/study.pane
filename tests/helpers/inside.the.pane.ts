// Runs the pane with its windows hidden, and one test in it.
// ../run.py and windows.ts start it: see there.
import {BrowserWindow, app, dialog, ipcMain, shell} from 'electron';
import type {MessageBoxOptions, NativeImage, WebContents} from 'electron';
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// first, so that whatever throws from here on ends the pane
import {folder, started} from './own.folder.ts';
import type {ProgressFile} from '../../apps/shared/rules/rules.ts';
import {hasFields, readOwn, sure} from '../../apps/shared/rules/sure.ts';
import {isWriting} from '../../apps/windows/whole.ts';
import type {Kind} from '../../apps/windows/window.ts';
import {isDrawn, steadied} from './steady.ts';
import type {Given, Something, WindowTest} from './window.kit.ts';

// own.folder's test: the first line throws
if (process.env['PT_THROWS']) throw new Error('made to throw');
/** What the runner (windows.ts) says it in. */
const env = (name: string) => sure(process.env[name], name);
/** Where an error was, if it says. Anything can be thrown. */
const stackOf = (e: unknown) => (hasFields(e) ? e['stack'] : undefined);

const out: string[] = [];
const T0 = Date.now();
let one: WindowTest | null = null; // the test
const nothing = () => {};
// what's kept of a test at its first FAIL (below, once it can be)
let failing = nothing;
const say = (ok: unknown, m: string, x?: unknown) => {
  const l =
    (ok ? 'PASS ' : 'FAIL ') +
    m +
    (x !== undefined ? `  ${JSON.stringify(x)}` : '');
  out.push(l);
  fs.appendFileSync(
    env('PT_LOG'),
    `${((Date.now() - T0) / 1000).toFixed(1)}s ${l}\n`,
  );
  if (!ok) failing();
};
process.on('uncaughtException', e => say(false, 'exception', e.stack));
process.on('unhandledRejection', e =>
  say(false, 'rejection', String(e && stackOf(e))),
);
// a window behind another test's keeps its timers as they are
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
for (const s of [
  'disable-backgrounding-occluded-windows',
  'disable-renderer-backgrounding',
  'disable-background-timer-throttling',
]) {
  app.commandLine.appendSwitch(s);
}
// really shown, but see-through, and never taking the mouse or the keyboard
if (process.env['PT_REAL'] === '1') {
  // oxlint-disable-next-line typescript/unbound-method -- each window calls it as its own
  BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive;
  BrowserWindow.prototype.focus = nothing;
  app.on('browser-window-created', (_e, w) => {
    w.setOpacity(0);
    w.setIgnoreMouseEvents(true);
    w.setFocusable(false);
    w.setSkipTaskbar(true);
  });
} else if (process.env['PT_VISIBLE'] !== '1') {
  BrowserWindow.prototype.show = nothing;
  BrowserWindow.prototype.showInactive = nothing;
  BrowserWindow.prototype.focus = nothing;
}
app.on('web-contents-created', (_e, w) => {
  if (process.env['PT_PLAY'] !== '0') {
    w.on('did-finish-load', () => {
      if (w.getURL().includes('vid.html')) {
        w.executeJavaScript(
          "(()=>{const v=document.querySelector('video');const p=()=>setTimeout(()=>v.play().catch(()=>{}),50);v.readyState?p():v.addEventListener('loadedmetadata',p,{once:true})})()",
          true,
        ).catch(() => {});
      }
    });
  }
  w.setBackgroundThrottling(false);
  w.on('console-message', d => {
    if (
      (d.level === 'error' || d.level === 'warning') &&
      !one?.refused?.test(d.message)
    ) {
      say(
        false,
        'page console',
        `${d.message} (${d.sourceId}:${d.lineNumber}, in ${w.getURL().slice(-60)})${d.sourceId.startsWith('chrome-extension:') ? ` ${viewerSaid}` : ''}`,
      );
    }
  });
  w.on('preload-error', (_event, _p, x) => say(false, 'preload', String(x)));
  // every line of the pages' consoles, for a test that fails
  w.on('console-message', d => {
    fs.appendFileSync(
      `${env('PT_LOG')}.console.txt`,
      `${((Date.now() - T0) / 1000).toFixed(1)}s ${d.level}: ${d.message}\n`,
    );
  });
});
// where an error in Chrome's PDF viewer comes from: said with the error too,
// since these files are cleared
let viewerSaid = '';
app.on('web-contents-created', (_e, w) => {
  w.on('frame-created', (_event, {frame}) => {
    frame?.on('dom-ready', () => {
      if (frame.url.startsWith('chrome-extension:')) {
        frame
          .executeJavaScript(
            "addEventListener('error',e=>console.info('viewer error: '+(e.error&&e.error.stack)))",
          )
          .catch(() => {});
      }
    });
  });
});
app.on('web-contents-created', (_e, w) => {
  w.on('console-message', d => {
    if (d.message.startsWith('viewer error')) {
      viewerSaid = d.message;
      fs.appendFileSync(`${env('PT_LOG')}.viewer.txt`, `${viewerSaid}\n`);
    }
  });
});
app.on('child-process-gone', (_e, d) => {
  if (!d.name || d.name !== one?.gone) say(false, 'process gone', d);
});
app.on('render-process-gone', (_e, _w, d) => say(false, 'renderer gone', d));
// no test opens a page in your browser. One that's about that has its own
// oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
shell.openExternal = async u => {
  fs.appendFileSync(`${env('PT_LOG')}.console.txt`, `would open ${u}\n`);
};
let asked: MessageBoxOptions[] = [];
let answers: number[] = [];
Object.assign(dialog, {
  // oxlint-disable-next-line typescript/require-await -- the pane waits for an answer, as for the real box
  showMessageBox: async (_w: unknown, o: MessageBoxOptions) => {
    asked.push(o);
    return {response: answers.length ? answers.shift() : 1};
  },
});
// Two capital letters as one keyCode ('FS') are pressed one after the other, as
// the pane's keys are.
app.on('web-contents-created', (_e, w) => {
  // oxlint-disable-next-line typescript/unbound-method -- called with its page, below
  const send = w.sendInputEvent;
  w.sendInputEvent = function sendInputEvent(this: WebContents, k) {
    const code = 'keyCode' in k ? k.keyCode : '';
    if (!/^[A-Z]{2}$/.test(code)) {
      send.call(this, k);
      return;
    }
    if (k.type === 'keyDown') {
      for (const keyCode of code) {
        for (const type of ['keyDown', 'keyUp'] as const) {
          send.call(this, {type, keyCode});
        }
      }
    }
  };
});
let second = 0;
app.on('second-instance', () => {
  second++;
});
// oxlint-disable-next-line typescript/promise-function-async -- the promise itself, with no step between
const wait = (ms: number) =>
  new Promise<void>(resolve => {
    setTimeout(resolve, ms);
  });
const something = <T>(v: T): v is Something<T> => !!v;
const until: Given['until'] = async <T>(f: () => T, ms = 15_000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const v = await f();
    if (something(v)) return v;
    await wait(100);
  }
  return null;
};
// calm(): until nothing in any window changes any more, and nothing the pages
// asked the pane for is still under way: also not what it still saves in the
// back, since a test reads the file next. On a slow computer that takes longer,
// on a fast one a tenth of a second. While a vid plays there is always
// something that changes, so then it's about a second. Only what has to stay
// the same for a while still takes wait(ms).
let busy = 0;
// what a test wants done before a page gets an answer, by what it asked for
const heldBack = new Map<
  string,
  (asker: WebContents, what: unknown) => unknown
>();
// oxlint-disable-next-line typescript/unbound-method -- called with ipcMain, below
const handle = ipcMain.handle;
ipcMain.handle = (n, f) => {
  handle.call(ipcMain, n, async (...a: Parameters<typeof f>) => {
    busy++;
    try {
      await heldBack.get(n)?.(a[0].sender, a[1]);
      const got: unknown = await f(...a);
      return got;
    } finally {
      busy--;
    }
  });
};
const LOOK = `new Promise(done=>{const look=()=>{const p=document.querySelector('pdf-viewer'); if(p){if(p.loadState_!=='success')return done(p.loadState_==='failed'?'failed':null);const v=p.viewport;return done([v.position?.x,v.position?.y,v.getZoom(),v.size.width,v.size.height].join())}
 if(!window.changes){window.changes={n:0};new MutationObserver(l=>{if(l.some(x=>!(x.target.closest?x.target:x.target.parentElement)?.closest('.controls,#far')))changes.n++}).observe(document,{subtree:true,childList:true,attributes:true,characterData:true})}
 done(document.readyState==='complete'?[location.href,[...document.querySelectorAll('video')].some(v=>!v.paused)?'plays':changes.n,innerWidth,innerHeight,scrollY,...[...document.querySelectorAll('iframe[srcdoc]')].map(f=>[f.contentDocument?.readyState,f.contentDocument?.scrollingElement?.scrollTop])].join():null)}; const c=new MessageChannel();c.port1.onmessage=look;c.port2.postMessage(0)})`; // behind what the page has to do already. Its timers and frames can be slowed to one a second while something covers it
// A test that gives a window another size waits here until the page has it: on
// a busy computer the page can sit still in its old size for a while first.
// What it lays out by its width (matchMedia) comes with the next frame it draws
// (2026.12.26).
const sizes = new Map<BrowserWindow, [number, number, number]>();
// oxlint-disable-next-line typescript/unbound-method -- called with its window, below
const resize = BrowserWindow.prototype.setContentSize;
BrowserWindow.prototype.setContentSize = function setContentSize(
  this: BrowserWindow,
  w: number,
  h: number,
  ...a: [animate?: boolean]
) {
  sizes.set(this, [w, h, Date.now() + 5000]);
  resize.call(this, w, h, ...a);
};
const sized = async () => {
  for (const [w, [x, y, end]] of sizes) {
    const z = w.isDestroyed() ? 0 : w.webContents.getZoomFactor();
    const v =
      z &&
      Date.now() < end &&
      (await Promise.race([
        js<[number, number]>(w, '[innerWidth,innerHeight]').catch(() => null),
        wait(500),
      ]));
    if (v && (Math.abs(v[0] * z - x) > 2 || Math.abs(v[1] * z - y) > 2)) {
      return false;
    }
    if (v) {
      await Promise.race([
        js(
          w,
          'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))',
        ).catch(() => 0),
        wait(2500),
      ]);
    }
    if (v || !z || Date.now() >= end) sizes.delete(w);
  }
  return !sizes.size;
};
const calm = async (most = 8000) => {
  const from = Date.now();
  let was = '';
  let before = '';
  let same = 0;
  while (sizes.size && Date.now() - from < most && !(await sized())) {
    await wait(40);
  }
  while (Date.now() - from < most) {
    const all = await Promise.all(
      BrowserWindow.getAllWindows().map(async w => {
        try {
          return [
            w.id,
            w.getBounds(),
            w.isFullScreen(),
            w.isMaximized(),
            ...(await Promise.all(
              w.webContents.mainFrame.framesInSubtree
                // No script may run in the study guide, and Chrome says so as an
                // error. A frame that's only just made has no address yet, or
                // about:blank: that can be the guide's, so it isn't asked. It
                // is looked at again once it has one (LOOK sees the guide from
                // the page it's in)
                .filter(f => f.url !== 'about:srcdoc')
                // oxlint-disable-next-line typescript/promise-function-async -- the promise itself, with no step between
                .map(f =>
                  f.parent && (!f.url || f.url === 'about:blank')
                    ? Promise.resolve('no address yet')
                    : Promise.race([
                        f.executeJavaScript(LOOK).catch(() => 'gone'),
                        new Promise<string>(resolve => {
                          setTimeout(resolve, 1500, 'no answer');
                        }),
                      ]),
                ),
            )),
          ];
        } catch {
          return null;
        }
      }),
    );
    const now = JSON.stringify(all);
    if (now.includes(',plays,')) most = Math.min(most, 1200);
    if (
      !busy &&
      !isWriting() &&
      now === was &&
      !all.some(w => w?.includes(null))
    ) {
      if (++same === 3) return true;
    } else {
      same = 0;
      before = was;
    }
    was = now;
    await wait(40);
  }
  if (most > 1200) {
    fs.appendFileSync(
      `${env('PT_LOG')}.calm.txt`,
      `${((Date.now() - T0) / 1000).toFixed(1)}s, never quiet: ${busy} asked\n${before}\n${was}\n\n`,
    );
  }
  return false;
};
const D = env('STUDY_PANE_PROGRESS');
const J = (c: string) => {
  try {
    return readOwn<ProgressFile>(
      fs.readFileSync(
        path.join(D, 'devices', env('STUDY_PANE_DEVICE'), `${c}.json`),
        'utf8',
      ),
    );
  } catch {
    return null;
  }
};
const wins = () => BrowserWindow.getAllWindows();
const byKind = (k: Kind) => wins().filter(w => w.kind === k);
// what the test has asked its pages, and what they said: kept when it fails
const read: string[] = [];
const noted = (code: string, got: unknown) => {
  read.push(
    `${((Date.now() - T0) / 1000).toFixed(1)}s ${code.slice(0, 1000)}\n  ${[JSON.stringify(got)].join('').slice(0, 20_000)}`,
  );
  if (read.length > 200) read.shift();
};
const js = async <T = unknown>(w: BrowserWindow, s: string): Promise<T> => {
  try {
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- the test says what the page gives
    const got: T = await w.webContents.executeJavaScript(s, true);
    noted(s, got);
    return got;
  } catch (e) {
    noted(s, String(e));
    throw e;
  }
};
// clock(window, '2027-02-02', 9, 55): the page's own clock says it's then, and
// goes on from there. clock(window): the real one again.
// oxlint-disable-next-line typescript/promise-function-async -- the promise itself, with no step between
const clock = (w: BrowserWindow, day?: string, h = 0, min = 0) =>
  js(
    w,
    day
      ? `(()=>{const D=window.realDate||=Date,[y,m,d]='${day}'.split('-').map(Number),by=new D(y,m-1,d,${h},${min})-D.now();window.Date=class extends D{constructor(...a){if(a.length)super(...a);else super(D.now()+by)}static now(){return D.now()+by}}})()`
      : 'window.Date=window.realDate||Date;0',
  );
// A hidden window can hand over the frame from before the last change, and
// draws the new one only then: so it's asked until two are the same
// (2026.12.25). A vid that plays never is.
const shot = async (w: BrowserWindow, n: string) => {
  let asItWas = async () => {};
  try {
    const steady = await steadied(w);
    ({asItWas} = steady);
    if (steady.ours.length) {
      say(false, `shot ${n} shows nothing of this computer`, steady.ours);
    }
    await calm();
    let i: NativeImage | null = null;
    let b: Buffer | null = null;
    // a window that has only just opened may have nothing to give yet: Chrome
    // says UnknownVizError then, and has a picture a moment later
    let why: unknown = null;
    const taken = async () => {
      try {
        return await w.webContents.capturePage(undefined, {stayHidden: true});
      } catch (e) {
        why = e;
        return null;
      }
    };
    const drawn = Date.now() + 5000; // a PDF with no white page is taken as it is
    for (let k = 0; k < 6; k++) {
      await steady.again();
      i = await until(taken);
      if (!i) throw why;
      const was = b;
      b = i.toBitmap();
      if (!isDrawn(w, i) && Date.now() < drawn) {
        k = 0;
      } else if (was?.equals(b)) {
        break;
      }
      await wait(60);
    }
    fs.writeFileSync(
      path.join(path.dirname(env('PT_LOG')), `${n}.png`),
      sure(i).toPNG(),
    );
  } catch (e) {
    say(false, `shot ${n}`, String(e));
  } finally {
    await asItWas().catch(nothing);
    await calm(); // drawn again, with what was read meanwhile
  }
};
// ---- what's kept of a test that fails, beside its log: windows.ts copies it all
/** What it gives, or why there's none. A window that hangs isn't waited for. */
const within = async <T>(p: Promise<T>): Promise<T | string> =>
  Promise.race([
    p.catch((e: unknown) => `nothing: ${String(e)}`),
    wait(2000).then(() => 'nothing: no answer'),
  ]);
const besideLog = (name: string) =>
  path.join(
    path.dirname(env('PT_LOG')),
    `${process.env['PT_AGAIN'] === '1' ? 'new.start.' : ''}${name}`,
  );
/** What the test had read, and every window as it is now: a picture and its text. */
const screenNow = async (when: string) => {
  fs.writeFileSync(besideLog('read.by.the.test.txt'), read.join('\n'));
  for (const w of BrowserWindow.getAllWindows()) {
    const name = `${when}.window.${w.id}`;
    try {
      const text = await within<unknown>(
        w.webContents.executeJavaScript(
          String.raw`[location.href, document.body?.innerText].join('\n')`,
        ),
      );
      fs.writeFileSync(
        besideLog(`${name}.txt`),
        `${w.getTitle()} ${JSON.stringify(w.getBounds())}\n${String(text)}`,
      );
      const picture = await within(
        w.webContents.capturePage(undefined, {stayHidden: true}),
      );
      if (typeof picture !== 'string') {
        fs.writeFileSync(besideLog(`${name}.png`), picture.toPNG());
      }
    } catch (e) {
      fs.appendFileSync(besideLog(`${name}.missing.txt`), `${String(e)}\n`);
    }
  }
};
let kept: Promise<void> | null = null;
failing = () => {
  kept ??= screenNow('at.first.fail').catch(nothing);
};
// a test that failed ends once that's done, or after 6 seconds
const exit = app.exit.bind(app);
app.exit = (code?: number) => {
  if (!kept) {
    exit(code);
    return;
  }
  const all = kept.then(async () => screenNow('at.the.end')).catch(nothing);
  void Promise.race([all, wait(6000)]).then(() => {
    exit(code);
  });
};
// what each test is given
const its: Given = {
  AT: process.env['STUDY_PANE_COURSES'] ?? '', // none in a pane that started again
  app,
  dialog,
  say,
  wait,
  calm,
  until,
  wins,
  byKind,
  js,
  clock,
  shot,
  J,
  D,
  asked: () => asked,
  clearAsked: () => {
    asked = [];
  },
  answer: (...a: number[]) => {
    answers = a;
  },
  second: () => second,
  first: (n, f) => {
    if (f) heldBack.set(n, f);
    else heldBack.delete(n);
  },
  spawn: () =>
    cp.spawn(process.execPath, [`--user-data-dir=${folder}`], {
      env: {...process.env, PT_CHILD: '1'},
      stdio: 'ignore',
    }),
};
// the pane and this listen, and so does a test that means it to. app.exit(), as
// the others end, doesn't come here
if (process.env['PT_CHILD'] !== '1') {
  app.on('will-quit', () => {
    if (app.listenerCount('will-quit') < 3) {
      say(false, 'the pane closed in the middle of the test');
    }
  });
}
if (process.env['NODE_V8_COVERAGE']) await import('./measured.ts');
// what has to be there before the pane starts
// oxlint-disable-next-line typescript/no-unsafe-assignment -- a test of our own, in the form WindowTest says
one =
  process.env['PT_CHILD'] === '1'
    ? null
    : await import(pathToFileURL(env('PT_CASE')).href);
one?.before?.(its);
await import('../../apps/windows/main.ts');
if (one) {
  const loaded = one;
  void app
    .whenReady()
    // oxlint-disable-next-line typescript/promise-function-async -- the test's own promise, with no step between
    .then(() => loaded.run(its))
    .catch((e: unknown) => {
      say(false, 'case', stackOf(sure(e)));
      app.exit(2);
    });
}
setTimeout(
  () => {
    say(false, 'timed out');
    app.exit(3);
  },
  Number(process.env['PT_MAX']) || 80_000,
);
started();

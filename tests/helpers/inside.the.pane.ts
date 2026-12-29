// Runs the pane with its windows hidden, and one test in it.
// ../run.py and windows.ts start it: see there.
import {BrowserWindow, app, dialog, ipcMain} from 'electron';
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
// first, so that whatever throws from here on ends the pane
import {folder, started} from './own.folder.ts';

// own.folder's test: the first line throws
if (process.env.PT_THROWS) throw new Error('made to throw');
const out = [];
const T0 = Date.now();
let one = null; // the test
const nothing = () => {};
const say = (ok, m, x) => {
  const l =
    (ok ? 'PASS ' : 'FAIL ') +
    m +
    (x !== undefined ? `  ${JSON.stringify(x)}` : '');
  out.push(l);
  fs.appendFileSync(
    process.env.PT_LOG,
    `${((Date.now() - T0) / 1000).toFixed(1)}s ${l}\n`,
  );
};
process.on('uncaughtException', e => say(false, 'exception', e.stack));
process.on('unhandledRejection', e =>
  say(false, 'rejection', String(e && e.stack)),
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
if (process.env.PT_REAL === '1') {
  BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive;
  BrowserWindow.prototype.focus = nothing;
  app.on('browser-window-created', (e, w) => {
    w.setOpacity(0);
    w.setIgnoreMouseEvents(true);
    w.setFocusable(false);
    w.setSkipTaskbar(true);
  });
} else if (process.env.PT_VISIBLE !== '1') {
  BrowserWindow.prototype.show = nothing;
  BrowserWindow.prototype.showInactive = nothing;
  BrowserWindow.prototype.focus = nothing;
}
app.on('web-contents-created', (e, w) => {
  if (process.env.PT_PLAY !== '0') {
    w.on('did-finish-load', () => {
      if (/vid\.html/.test(w.getURL())) {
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
      !(one?.refused && one.refused.test(d.message))
    ) {
      say(
        false,
        'page console',
        `${d.message} (${d.sourceId}:${d.lineNumber}, in ${w.getURL().slice(-60)})`,
      );
    }
  });
  w.on('preload-error', (event, p, x) => say(false, 'preload', String(x)));
});
// where an error in Chrome's PDF viewer comes from
app.on('web-contents-created', (e, w) =>
  w.on(
    'frame-created',
    (event, {frame}) =>
      frame &&
      frame.on('dom-ready', () => {
        if (frame.url.startsWith('chrome-extension:')) {
          frame
            .executeJavaScript(
              "addEventListener('error',e=>console.info('viewer error: '+(e.error&&e.error.stack)))",
            )
            .catch(() => {});
        }
      }),
  ),
);
app.on('web-contents-created', (e, w) =>
  w.on('console-message', d => {
    if (d.message.startsWith('viewer error')) {
      fs.appendFileSync(`${process.env.PT_LOG}.viewer.txt`, `${d.message}\n`);
    }
  }),
);
app.on('child-process-gone', (e, d) => say(false, 'process gone', d));
app.on('render-process-gone', (e, w, d) => say(false, 'renderer gone', d));
let asked = [];
let answers = [];
dialog.showMessageBox = async (w, o) => {
  asked.push(o);
  return {response: answers.length ? answers.shift() : 1};
};
// Two capital letters as one keyCode ('FS') are pressed one after the other, as
// the pane's keys are.
app.on('web-contents-created', (e, w) => {
  const send = w.sendInputEvent;
  w.sendInputEvent = function sendInputEvent(k) {
    if (!/^[A-Z]{2}$/.test(k.keyCode || '')) return send.call(this, k);
    if (k.type === 'keyDown') {
      for (const keyCode of k.keyCode) {
        for (const type of ['keyDown', 'keyUp']) {
          send.call(this, {type, keyCode});
        }
      }
    }
  };
});
let second = 0;
app.on('second-instance', () => second++);
const wait = ms =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });
const until = async (f, ms = 15_000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const v = await f();
    if (v) return v;
    await wait(100);
  }
  return null;
};
// calm(): until nothing in any window changes any more, and nothing the pages
// asked the pane for is still under way. On a slow computer that takes longer,
// on a fast one a tenth of a second. While a vid plays there is always
// something that changes, so then it's about a second. Only what has to stay
// the same for a while still takes wait(ms).
let busy = 0;
const handle = ipcMain.handle;
ipcMain.handle = (n, f) =>
  handle.call(ipcMain, n, async (...a) => {
    busy++;
    try {
      return await f(...a);
    } finally {
      busy--;
    }
  });
const LOOK = `new Promise(done=>{const look=()=>{const p=document.querySelector('pdf-viewer'); if(p){if(p.loadState_!=='success')return done(p.loadState_==='failed'?'failed':null);const v=p.viewport;return done([v.position?.x,v.position?.y,v.getZoom(),v.size.width,v.size.height].join())}
 if(!window.changes){window.changes={n:0};new MutationObserver(l=>{if(l.some(x=>!(x.target.closest?x.target:x.target.parentElement)?.closest('.controls,#far')))changes.n++}).observe(document,{subtree:true,childList:true,attributes:true,characterData:true})}
 done(document.readyState==='complete'?[location.href,[...document.querySelectorAll('video')].some(v=>!v.paused)?'plays':changes.n,innerWidth,innerHeight,scrollY,...[...document.querySelectorAll('iframe[srcdoc]')].map(f=>[f.contentDocument?.readyState,f.contentDocument?.scrollingElement?.scrollTop])].join():null)}; const c=new MessageChannel();c.port1.onmessage=look;c.port2.postMessage(0)})`; // behind what the page has to do already. Its timers and frames can be slowed to one a second while something covers it
// A test that gives a window another size waits here until the page has it: on
// a busy computer the page can sit still in its old size for a while first.
// What it lays out by its width (matchMedia) comes with the next frame it draws
// (2026.12.26).
const sizes = new Map();
const resize = BrowserWindow.prototype.setContentSize;
BrowserWindow.prototype.setContentSize = function setContentSize(w, h, ...a) {
  sizes.set(this, [w, h, Date.now() + 5000]);
  return resize.call(this, w, h, ...a);
};
const sized = async () => {
  for (const [w, [x, y, end]] of sizes) {
    const z = w.isDestroyed() ? 0 : w.webContents.getZoomFactor();
    const v =
      z &&
      Date.now() < end &&
      (await Promise.race([
        js(w, '[innerWidth,innerHeight]').catch(() => null),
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
                .filter(f => f.url !== 'about:srcdoc') // no script runs in it
                .map(f =>
                  Promise.race([
                    f.executeJavaScript(LOOK).catch(() => 'gone'),
                    new Promise(resolve => {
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
    if (!busy && now === was && !all.some(w => w && w.includes(null))) {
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
      `${process.env.PT_LOG}.calm.txt`,
      `${((Date.now() - T0) / 1000).toFixed(1)}s, never quiet: ${busy} asked\n${before}\n${was}\n\n`,
    );
  }
  return false;
};
const D = process.env.STUDY_PANE_PROGRESS;
const J = c => {
  try {
    return JSON.parse(
      fs.readFileSync(
        path.join(D, 'devices', process.env.STUDY_PANE_DEVICE, `${c}.json`),
        'utf8',
      ),
    );
  } catch {
    return null;
  }
};
const wins = () => BrowserWindow.getAllWindows();
const byKind = k =>
  wins().filter(w => w.kind === k || (k === 'pages' && w.kind === 'pdf'));
const js = (w, s) => w.webContents.executeJavaScript(s, true);
// clock(window, '2027-02-02', 9, 55): the page's own clock says it's then, and
// goes on from there. clock(window): the real one again.
const clock = (w, day, h = 0, min = 0) =>
  js(
    w,
    day
      ? `(()=>{const D=window.realDate||=Date,[y,m,d]='${day}'.split('-').map(Number),by=new D(y,m-1,d,${h},${min})-D.now();window.Date=class extends D{constructor(...a){if(a.length)super(...a);else super(D.now()+by)}static now(){return D.now()+by}}})()`
      : 'window.Date=window.realDate||Date;0',
  );
// A hidden window can hand over the frame from before the last change, and
// draws the new one only then: so it's asked until two are the same
// (2026.12.25). A vid that plays never is.
const shot = async (w, n) => {
  try {
    let i = null;
    let b = null;
    for (let k = 0; k < 6; k++) {
      i = await w.webContents.capturePage(undefined, {stayHidden: true});
      const was = b;
      b = i.toBitmap();
      if (was && was.equals(b)) break;
      await wait(60);
    }
    fs.writeFileSync(
      path.join(path.dirname(process.env.PT_LOG), `${n}.png`),
      i.toPNG(),
    );
  } catch (e) {
    say(false, `shot ${n}`, String(e));
  }
};
// what each test is given
const its = {
  AT: process.env.STUDY_PANE_COURSES,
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
  answer: (...a) => {
    answers = a;
  },
  second: () => second,
  spawn: () =>
    cp.spawn(process.execPath, [`--user-data-dir=${folder}`], {
      env: {...process.env, PT_CHILD: '1'},
      stdio: 'ignore',
    }),
};
// the pane and this listen, and so does a test that means it to. app.exit(), as
// the others end, doesn't come here
if (process.env.PT_CHILD !== '1') {
  app.on('will-quit', () => {
    if (app.listenerCount('will-quit') < 3) {
      say(false, 'the pane closed in the middle of the test');
    }
  });
}
if (process.env.NODE_V8_COVERAGE) await import('./measured.ts');
// what has to be there before the pane starts
one =
  process.env.PT_CHILD === '1'
    ? null
    : await import(pathToFileURL(process.env.PT_CASE));
one?.before?.(its);
await import('../../apps/windows/main.ts');
if (one) {
  app
    .whenReady()
    .then(() => one.run(its))
    .catch(e => {
      say(false, 'case', e.stack);
      app.exit(2);
    });
}
setTimeout(
  () => {
    say(false, 'timed out');
    app.exit(3);
  },
  Number(process.env.PT_MAX) || 80_000,
);
started();

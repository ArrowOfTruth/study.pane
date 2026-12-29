// what a button is about stands out in the book: a flashcard's spot
// (places.py), over its page however it's turned and zoomed, and away with H
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

type Box = [number, number, number, number];
export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const B = 'kite.101|read:ch.18:hale:18-4';
  const open = async (page: number, marks?: number[][] | null) =>
    js(m, `pane.open('${B}',${JSON.stringify({page, marks})})`);
  const vf = (w: BrowserWindow) =>
    sure(
      w.webContents.mainFrame.framesInSubtree.find(f =>
        f.url.startsWith('chrome-extension:'),
      ),
      "the viewer's frame",
    );
  const inV = async <T = unknown>(w: BrowserWindow, s: string) =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the caller says what the text in the page gives
    vf(w).executeJavaScript(
      `(()=>{const e=document.querySelector('pdf-viewer'),v=e?.viewport,b=[...(e?.shadowRoot?.querySelectorAll('.spot')||[])];${s}})()`,
    ) as Promise<T>;
  const spots = async (w: BrowserWindow) => {
    try {
      return await inV<Box[]>(
        w,
        "return b.filter(x=>x.style.visibility!=='hidden').map(x=>{const r=x.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom].map(Math.round)})",
      );
    } catch {
      return [];
    }
  };
  // where yellow is in a picture of the window, in the viewer's own pixels
  const yellow = async (w: BrowserWindow) => {
    const f = await js<[number, number]>(
      w,
      "(()=>{const r=document.querySelector('iframe').getBoundingClientRect();return [r.left,r.top]})()",
    );
    const i = await w.webContents.capturePage();
    const b = i.toBitmap();
    const z = w.getContentSize();
    const W = Math.round(Math.sqrt(((b.length / 4) * sure(z[0])) / sure(z[1])));
    const s = W / sure(z[0]);
    const H = b.length / 4 / W;
    let l = 1e9;
    let top = 1e9;
    let r = -1;
    let d = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        if (
          (b[o] ?? 255) < 130 &&
          (b[o + 1] ?? 0) > 225 &&
          (b[o + 2] ?? 0) > 225
        ) {
          l = Math.min(l, x);
          top = Math.min(top, y);
          r = Math.max(r, x);
          d = Math.max(d, y);
        }
      }
    }
    return [l / s - f[0], top / s - f[1], r / s - f[0], d / s - f[1]].map(x =>
      Math.round(x),
    );
  };
  const near = (a: Box | null, b: number[], by = 4) =>
    !!a && !!b && a.every((x, i) => Math.abs(x - (b[i] ?? Number.NaN)) <= by);
  const all = (s: Box[]): Box | null =>
    s.length
      ? [
          Math.min(...s.map(x => x[0])),
          Math.min(...s.map(x => x[1])),
          Math.max(...s.map(x => x[2])),
          Math.max(...s.map(x => x[3])),
        ]
      : null;
  const key = async (w: BrowserWindow, k: string) => {
    const d = w.webContents.debugger;
    if (!d.isAttached()) d.attach();
    for (const x of k) {
      for (const type of ['rawKeyDown', 'keyUp']) {
        await d.sendCommand('Input.dispatchKeyEvent', {
          type,
          key: x.toLowerCase(),
          code: `Key${x}`,
          windowsVirtualKeyCode: x.codePointAt(0),
          nativeVirtualKeyCode: x.codePointAt(0),
        });
      }
    }
    await calm();
  };
  const shown = async (w: BrowserWindow, id: string) =>
    js<boolean>(w, `!document.getElementById('${id}').hidden`);
  const seen = async (w: BrowserWindow, what: string, n: number) => {
    await calm();
    await w.webContents.capturePage();
    await calm();
    let s = await spots(w);
    let y = await yellow(w);
    for (let i = 0; i < 10 && !near(all(s), y); i++) {
      await calm();
      s = await spots(w);
      y = await yellow(w);
    }
    say(s.length === n && near(all(s), y), what, {s, y});
    return all(s);
  };
  await open(19, [
    [0.1, 0.3, 0.45, 0.32],
    [0.1, 0.32, 0.3, 0.34],
  ]);
  const w = sure(await until(() => byKind('pages')[0]), 'the pages window');
  w.showInactive();
  await until(async () => {
    try {
      return await vf(w).executeJavaScript(
        "document.querySelector('pdf-viewer')?.loadState_==='success'",
      );
    } catch {
      return null;
    }
  }, 20_000);
  await until(async () => (await spots(w)).length === 2 || null, 20_000);
  const a = await seen(w, 'both lines are yellow, over their page', 2);
  await shot(w, 'spot');
  say(
    (await shown(w, 'marks')) && !(await shown(w, 'unmarked')),
    'there is a button for it',
  );
  const at = await inV<[number, number]>(
    w,
    'const r=v.getPageScreenRect(18);return [r.x+.1*r.width,r.y+.3*r.height]',
  );
  say(
    Math.abs(sure(a)[0] - at[0]) < 4 && Math.abs(sure(a)[1] - at[1]) < 4,
    'at the right place on that page',
    [a, at],
  );
  await key(w, 'HH');
  say(
    !(await spots(w)).length && sure((await yellow(w))[2]) < 0,
    'HH puts it away',
    await yellow(w),
  );
  await key(w, 'HH');
  await seen(w, 'and brings it back', 2);
  await key(w, 'HH');
  await js(w, 'settle(go(30))');
  await calm();
  await key(w, 'HH');
  await seen(w, 'from another page, it goes back there too', 2);
  await inV(w, 'v.setZoom(1.4)');
  await calm();
  await seen(w, 'it stays on its lines when you zoom', 2).catch(() => {});
  const load = await js<number>(w, 'wksht');
  await open(23, [[0.55, 0.7, 0.9, 0.72]]);
  await until(async () => (await spots(w)).length === 1 || null, 8000);
  const c = await seen(
    w,
    'open already: it goes to another one, close up as you had it',
    1,
  );
  await shot(w, 'zoomed');
  say(
    load === (await js<number>(w, 'wksht')) && byKind('pages').length === 1,
    'without loading the book again',
  );
  say(
    sure(c)[1] > 40 &&
      sure(c)[3] < (await inV<number>(w, 'return innerHeight')) - 20,
    'and that spot is in view',
    c,
  );
  await open(24, null);
  await until(async () => shown(w, 'unmarked'));
  await calm();
  say(
    !(await spots(w)).length && !(await shown(w, 'marks')),
    'one with no spot says so, and nothing is marked',
  );
  await shot(w, 'none');
  await open(18);
  await calm();
  say(
    (await inV<number>(w, 'return v.getMostVisiblePage()')) >= 16,
    'a section opens as it always did',
  );
  t.app.exit(0);
};

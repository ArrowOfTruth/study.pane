// the PDF windows: two pages, fit to page, full screen
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';

import type {WindowTest} from '../../helpers/window.kit.ts';

interface Spread {
  load: string;
  err: boolean;
  fit: string;
  two: boolean;
  tb: boolean;
  page: number;
  size: {width: number; height: number};
  seen: boolean;
  fill: number;
  bar2: boolean;
  scr: [number, number];
  foc: string | null;
  full?: boolean | 'mixed';
}
// the viewer's look, as worn() reads it
interface Worn {
  around: string;
  round: string;
  title: string;
  has: number;
  still: boolean;
}

export const run: WindowTest['run'] = async t => {
  const {say, wait, calm, until, byKind, js, shot, app} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const vf = (w: BrowserWindow) =>
    sure(
      w.webContents.mainFrame.framesInSubtree.find(f =>
        f.url.startsWith('chrome-extension:'),
      ),
      "the viewer's frame",
    );
  const st = async (w: BrowserWindow) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page answers with what the text in st0 asks for
    const r = (await st0(w)) as Spread;
    r.full = w.isFullScreen() && !r.bar2;
    if (w.isFullScreen() === r.bar2) r.full = 'mixed';
    return r;
  };
  const st0 = async (w: BrowserWindow) =>
    vf(w).executeJavaScript(
      `(()=>{const e=document.querySelector('pdf-viewer'),v=e.viewport,p=v.getMostVisiblePage(),r=[p-p%2,p-p%2+1].filter(i=>i<v.pageDimensions_.length).map(i=>v.getPageScreenRect(i));return {load:e.loadState_,err:!!e.shadowRoot.querySelector('#error-dialog'),fit:v.fittingType,two:v.twoUpViewEnabled(),tb:e.twoUpViewEnabled_,page:p+1,size:v.size,seen:r.every(q=>q.x>=-1&&q.y>=-1&&q.x+q.width<=v.size.width+1&&q.y+q.height<=v.size.height+1),fill:+Math.max((r[r.length-1].x+r[r.length-1].width-r[0].x)/v.size.width,r[0].height/v.size.height).toFixed(2),bar2:getComputedStyle(e.shadowRoot.querySelector('#toolbar')).display!=='none',scr:[screen.width,screen.height],foc:e.shadowRoot.activeElement&&e.shadowRoot.activeElement.id}})()`,
    );
  const ok = (s: Spread, p: number) =>
    s.load === 'success' &&
    !s.err &&
    s.two &&
    s.fit === 'fit-to-page' &&
    s.seen &&
    s.fill > 0.93 &&
    [p, p % 2 ? p + 1 : p - 1].includes(s.page);
  const one = (s: Spread) =>
    s.load === 'success' &&
    !s.err &&
    !s.two &&
    s.fit === 'fit-to-page' &&
    s.page === 1;
  const light = async (w: BrowserWindow) => {
    const i = (await w.webContents.capturePage()).toBitmap();
    const z = w.getContentSize();
    const W = Math.round(i.length / 4 / sure(z[1]));
    let c = 0;
    let a = 0;
    for (let y = 130; y < sure(z[1]) - 50; y += 10) {
      for (let x = 60; x < sure(z[0]) - 60; x += 10) {
        a++;
        if ((i[(y * W + x) * 4] ?? 0) > 245) c++;
      }
    }
    return Math.round((100 * c) / a);
  };
  const drawn = async (w: BrowserWindow, n: string) => {
    const got = await until(
      async () => (x => x > 50 && x)(await light(w)),
      5000,
    );
    await shot(w, n);
    say(!!got, `drawn: ${n}`, got || (await light(w)));
  };
  const key = async (w: BrowserWindow, k: string, vk: number) => {
    const d = w.webContents.debugger;
    if (!d.isAttached()) d.attach();
    for (const type of ['rawKeyDown', 'keyUp']) {
      await d.sendCommand('Input.dispatchKeyEvent', {
        type,
        key: k,
        code: k,
        windowsVirtualKeyCode: vk,
        nativeVirtualKeyCode: vk,
      });
    }
    await calm();
  };
  const T = Date.now();
  await js(m, "pane.open('kite.101|read:ch.18:hale:18-4')");
  const p = sure(await until(() => byKind('pages')[0]), 'the pages window');
  p.showInactive();
  await until(async () => {
    try {
      return (
        (await js<boolean>(
          p,
          "document.querySelector('iframe').style.visibility===''",
        )) &&
        (await vf(p).executeJavaScript(
          "(()=>{const e=document.querySelector('pdf-viewer');return e?.loadState_==='success'&&e.viewport.twoUpViewEnabled()})()",
        ))
      );
    } catch {
      return false;
    }
  });
  say(true, 'ready after ms', Date.now() - T);
  await calm();
  let s = await st(p);
  say(ok(s, 18), 'opens at 18-4 (PDF p. 18), two pages, fit to page', s);
  await drawn(p, 'c1.open');
  // the viewer in the pane's look (viewer.ts): its bar is glass, with
  // everything
  // it had, it's light around the pages, and nothing slides
  const worn = async () =>
    vf(p).executeJavaScript(
      `(()=>{const r=document.querySelector('pdf-viewer').shadowRoot,t=r.querySelector('#toolbar').shadowRoot,css=(e,k)=>getComputedStyle(e)[k];return {around:(+r.querySelector('#plugin').getAttribute('background-color')).toString(16),round:css(t.querySelector('#toolbar'),'borderTopLeftRadius'),title:css(t.querySelector('#title'),'display'),has:['#sidenavToggle','#fit','#rotate','#print','#more'].filter(x=>t.querySelector(x)?.offsetWidth>0).length,still:css(r.querySelector('#sidenav-container'),'transitionDuration')==='0s'||css(r.querySelector('#sidenav-container'),'transitionProperty')==='none'}})()`,
    );
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page answers with what the text in worn asks for
  const wears = (await worn()) as Worn;
  say(
    wears.around === 'ffe3dfd4' &&
      wears.round === '99px' &&
      wears.title === 'none' &&
      wears.has === 5 &&
      wears.still,
    "the viewer has the pane's look, and all its buttons",
    wears,
  );
  const tap = async (x: string) =>
    vf(p).executeJavaScript(
      `document.querySelector('pdf-viewer').shadowRoot.querySelector('#toolbar').shadowRoot.querySelector('${x}').click()`,
    );
  await tap('#sidenavToggle');
  await calm();
  await shot(p, 'c1.side');
  await tap('#sidenavToggle');
  await tap('#more');
  await calm();
  await shot(p, 'c1.menu');
  await vf(p).executeJavaScript(
    "document.querySelector('pdf-viewer').shadowRoot.querySelector('#toolbar').shadowRoot.querySelector('#menu').close()",
  );
  await calm();
  for (const [id, pg] of [
    ['next', 23],
    ['next', 25],
    ['prev', 23],
  ] satisfies Array<[string, number]>) {
    await js(p, `document.getElementById('${id}').click()`);
    await calm();
    s = await st(p);
    say(ok(s, pg), `${id} lands on ${pg}`, s);
  }
  await drawn(p, 'c2.next');
  await js(p, "document.getElementById('full').click()");
  await calm();
  s = await st(p);
  say(
    ok(s, 23) &&
      s.full &&
      s.size.width === s.scr[0] &&
      s.size.height === s.scr[1],
    'button: full screen, spread fills it',
    s,
  );
  await drawn(p, 'c3.full');
  await key(p, 'ArrowRight', 39);
  s = await st(p);
  say(ok(s, 25) && s.full, 'right arrow turns the spread', s);
  await key(p, 'ArrowDown', 40);
  s = await st(p);
  say(ok(s, 27), 'down arrow turns it too', s.page);
  await key(p, 'ArrowUp', 38);
  s = await st(p);
  say(ok(s, 25), 'up arrow goes back', s.page);
  const wh = async (d: number) => {
    const D = p.webContents.debugger;
    await D.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: 900,
      y: 600,
    });
    void D.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: 900,
      y: 600,
      deltaX: 0,
      deltaY: d,
    });
    await wait(1500);
    // the viewer takes one turn of the wheel at a time, for about a second
    await calm();
  };
  await wh(100);
  s = await st(p);
  say(ok(s, 27), 'the wheel turns it', s.page);
  await wh(-100);
  s = await st(p);
  say(ok(s, 25), 'and back', s.page);
  const bo = async () =>
    js<number>(p, "+getComputedStyle(document.getElementById('bar')).opacity");
  const o1 = await bo();
  p.webContents.sendInputEvent({type: 'mouseMove', x: 900, y: 15});
  await calm();
  const o2 = await bo();
  p.webContents.send('mouse');
  await calm();
  const r = await js<[number, number, number]>(
    p,
    "(()=>{const e=document.querySelector('.pull'),r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,+getComputedStyle(e).opacity]})()",
  );
  await shot(p, 'c.tab');
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) {
    p.webContents.sendInputEvent({
      type,
      x: Math.round(r[0]),
      y: Math.round(r[1]),
      button: 'left',
      clickCount: 1,
    });
  }
  await calm();
  const o3 = await bo();
  await shot(p, 'c.top');
  say(
    o1 === 0 && o2 === 0 && r[2] === 1 && o3 === 1,
    'the bar shows only when its tab is clicked',
    [o1, o2, r, o3],
  );
  await key(p, 'ArrowRight', 39);
  s = await st(p);
  say(ok(s, 27), 'the arrow keys still turn the pages then', s.page);
  await key(p, 'ArrowLeft', 37);
  await js(p, "document.getElementById('next').click()");
  await calm();
  s = await st(p);
  say(
    s.full && s.two && s.fit === 'fit-to-page' && s.page >= 25,
    'Next works in full screen',
    s,
  );
  await js(p, "document.getElementById('prev').click()");
  await calm();
  await vf(p).executeJavaScript(
    "document.querySelector('pdf-viewer').viewport.fitToPage({page:24})",
  );
  await calm();
  await key(p, 'Escape', 27);
  s = await st(p);
  say(ok(s, 25) && !s.full && !p.isFullScreen(), 'Esc leaves it, view kept', s);
  await drawn(p, 'c4.after');
  await key(p, 'F11', 122);
  s = await st(p);
  say(ok(s, 25) && s.full, 'F11 on, focus in the PDF', s);
  await key(p, 'F11', 122);
  s = await st(p);
  say(ok(s, 25) && !s.full && !p.isFullScreen(), 'F11 off', s);
  await js(p, "document.getElementById('full').focus()");
  await key(p, 'F11', 122);
  s = await st(p);
  say(s.full, 'F11 on, focus on the bar');
  await key(p, 'Escape', 27);
  s = await st(p);
  say(!s.full && !p.isFullScreen(), 'Esc off');
  await vf(p).executeJavaScript(
    "document.querySelector('pdf-viewer').viewport.setZoom(1.5)",
  );
  await js(p, "document.getElementById('next').click()");
  await calm();
  s = await st(p);
  say(
    s.two && s.fit === 'none' && [29, 30].includes(s.page),
    'a zoom you chose stays on Next, which counts from the section on the page',
    s,
  );
  p.setSize(1000, 1000);
  p.close();
  await calm();
  await js(m, "pane.open('kite.101|wksht:ch.18:hale')");
  const k = sure(await until(() => byKind('pages')[0]), 'the pages window');
  k.showInactive();
  await until(async () => {
    try {
      return await vf(k).executeJavaScript(
        "(()=>{const e=document.querySelector('pdf-viewer');return e?.loadState_==='success'})()",
      );
    } catch {
      return false;
    }
  });
  await calm();
  s = await st(k);
  say(one(s), 'txtbk wksht: one page, fit', s);
  say(
    (await js<string>(
      k,
      "[...document.querySelectorAll('#bar > *')].filter(e=>!e.hidden).map(e=>e.textContent).join('|')",
    )) !== '',
    'its bar',
    await js<string[]>(
      k,
      "[...document.querySelectorAll('#bar > *')].filter(e=>e.offsetWidth).map(e=>e.textContent)",
    ),
  );
  await drawn(k, 'c5.wksht');
  await js(k, "document.getElementById('full').click()");
  await calm();
  s = await st(k);
  say(s.full && one(s), 'wksht full screen', s);
  await drawn(k, 'c6.wksht.full');
  k.close();
  await calm();
  say(k.isDestroyed(), 'closes from full screen');
  await calm();
  app.exit();
};

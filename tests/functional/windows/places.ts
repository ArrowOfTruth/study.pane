import {screen} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {Shown} from '../../../apps/shared/page/pane.ts';
import type {BrowserWindow, Display, Rectangle} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

// where a window was, as the pane keeps it
type Kept = Rectangle & {max?: boolean; full?: boolean};

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot, app, wins} = t;
  const F = path.join(sure(process.env['STUDY_PANE_LOCAL']), 'windows.json');
  const near = (a: Rectangle, b: Rectangle) =>
    (['x', 'y', 'width', 'height'] satisfies Array<keyof Rectangle>).every(
      k => Math.abs(a[k] - b[k]) <= 2,
    );
  const D = screen.getAllDisplays();
  const P = screen.getPrimaryDisplay();
  const O = D.find(d => d.id !== P.id) ?? P;
  const W = D.find(d => d.id !== P.id && d.id !== O.id) ?? O;
  const on = (w: BrowserWindow) => screen.getDisplayMatching(w.getBounds()).id;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const V = await js<Shown>(m, 'pane.view(false)');
  const C = sure(V.courses.find(c => c.code === 'kite.101'));
  const u = sure(C.groups.flatMap(g => g.units).find(x => x.scope === 'ch.18'));
  const key = `kite.101|${
    sure(u.items.find(i => i.type === 'vid' && /part 1/i.test(i.title))).id
  }`;
  const book = `kite.101|${sure(u.items.find(i => i.type === 'reading')).id}`;
  const cm = u.links.findIndex(l => l.label === 'Concept map');
  const course = C.links.findIndex(l => /map/i.test(l.label));
  const openAll = async () => {
    await js(m, `pane.open(${JSON.stringify(key)})`);
    await js(m, `pane.link('kite.101',null,${course})`);
    await js(m, `pane.link('kite.101',${JSON.stringify(u.path)},${cm})`);
    await js(m, `pane.open(${JSON.stringify(book)})`);
    const by = async (p: string) =>
      sure(
        await until(() => wins().find(w => w.place === p && w.settled), 20_000),
        `the ${p} window`,
      );
    return {
      v: await by('vid'),
      a: await by('answers'),
      cc: await by('map.course'),
      c: await by('map'),
      b: await by('book'),
    };
  };
  type Opened = Awaited<ReturnType<typeof openAll>>;
  const again = process.env['PT_AGAIN'] === '1';
  const at = (d: Display, x: number, y: number, w: number, h: number) => ({
    x: d.workArea.x + x,
    y: d.workArea.y + y,
    width: w,
    height: h,
  });
  const want = {
    main: at(O, 60, 40, 1000, 700),
    vid: at(P, 120, 60, 1100, 720),
    answers: at(O, 200, 90, 900, 640),
    'map.course': at(W, 40, 30, 1010, 690),
    map: at(W, 300, 80, 820, 640),
    book: at(P, 90, 50, 1200, 800),
  };
  const K = (w: BrowserWindow, k: string) => {
    w.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    w.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
  };
  const mv = async (w: BrowserWindow, x: number, y: number) => {
    w.webContents.sendInputEvent({type: 'mouseMove', x, y});
    await calm();
  };
  const op = async (w: BrowserWindow, q: string) =>
    js<number>(w, `+getComputedStyle(document.querySelector('${q}')).opacity`);
  const check = (x: Opened, when: string) => {
    say(
      near(m.getNormalBounds(), want.main) || !again,
      `${when}: main`,
      m.getNormalBounds(),
    );
    say(
      x.v.isFullScreen() && on(x.v) === P.id,
      `${when}: vid in full screen on its screen`,
      x.v.getBounds(),
    );
    say(
      x.a.isMaximized() && on(x.a) === O.id && !x.a.isFullScreen(),
      `${when}: answers maximized on theirs`,
      x.a.getBounds(),
    );
    say(
      near(x.cc.getBounds(), want['map.course']) && !x.cc.isMaximized(),
      `${when}: course map`,
      x.cc.getBounds(),
    );
    say(
      near(x.c.getBounds(), want.map),
      `${when}: concept map, apart from the course map`,
      x.c.getBounds(),
    );
    say(
      x.b.isFullScreen() && on(x.b) === P.id,
      `${when}: book in full screen`,
      x.b.getBounds(),
    );
  };
  if (again) {
    const x = await openAll();
    await calm();
    check(x, 'new start');
    fillOff(x);
    await calm();
    say(
      near(x.v.getBounds(), want.vid),
      'leaving full screen gives the vid its old size',
      x.v.getBounds(),
    );
    x.a.unmaximize();
    await calm();
    say(
      near(x.a.getBounds(), want.answers),
      'and the answers theirs',
      x.a.getBounds(),
    );
    app.once('will-quit', () => say(true, 'quits'));
    m.close();
    // what you did last may take it 3 seconds to send (before-quit)
    await until(() => false, 30_000);
    say(false, 'should have quit');
    app.exit(1);
    return;
  }
  function fillOff(x: Opened) {
    K(x.v, 'FS');
  }
  m.setBounds(want.main);
  let x = await openAll();
  await calm();
  // on a busy computer its first picture comes later than its length and size
  await until(async () =>
    js<boolean>(x.v, "document.querySelector('video').readyState>=2"),
  );
  const T = await js<[boolean, number, number]>(
    x.v,
    "(()=>{const v=document.querySelector('video');return [v.paused,v.currentTime,v.readyState]})()",
  );
  say(T[0] && T[1] === 0 && T[2] >= 2, 'a vid opens paused', T);
  K(x.v, 'Space');
  await calm();
  say(
    await js<boolean>(x.v, "!document.querySelector('video').paused"),
    'Space plays it',
  );
  K(x.v, 'Space');
  await calm();
  x.v.setBounds(want.vid);
  x.a.setBounds(want.answers);
  x.cc.setBounds(want['map.course']);
  x.c.setBounds(want.map);
  x.b.setBounds(want.book);
  await calm();
  // the vid in full screen. The bar comes only when the tab at the top right is
  // clicked, or with its key, and stays until the next time
  const tab = async (w: BrowserWindow) =>
    js<{
      on: boolean;
      x: number;
      y: number;
      w: number;
      h: number;
      right: number;
      says: string;
    }>(
      w,
      "(()=>{const p=document.querySelector('.pull'),r=p.getBoundingClientRect(),s=getComputedStyle(p);return {on:s.display!=='none'&&+s.opacity===1,x:r.x,y:r.y,w:r.width,h:r.height,right:innerWidth-r.right,says:p.getAttribute('aria-label')}})()",
    );
  // oxlint-disable-next-line typescript/require-await -- awaited where it's used, for a turn after the clicks
  const press = async (w: BrowserWindow, px: number, y: number, n = 1) => {
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) {
      w.webContents.sendInputEvent({
        type,
        x: Math.round(px),
        y: Math.round(y),
        button: 'left',
        clickCount: n,
      });
    }
  };
  const pull = async (w: BrowserWindow) => {
    const p = await tab(w);
    await press(w, p.x + p.w / 2, p.y + p.h / 2);
    await calm();
    return p;
  };
  const barKey = async (w: BrowserWindow) => {
    for (const type of ['keyDown', 'keyUp'] as const) {
      w.webContents.sendInputEvent({type, keyCode: 'FB'});
    }
    await calm();
  };
  const low = async (w: BrowserWindow, q: string) =>
    js<number>(
      w,
      `document.querySelector('${q}').getBoundingClientRect().bottom`,
    );
  const r = await js<[number, number]>(
    x.v,
    "(()=>{const r=document.getElementById('full').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()",
  );
  for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) {
    x.v.webContents.sendInputEvent({
      type,
      x: Math.round(r[0]),
      y: Math.round(r[1]),
      button: 'left',
      clickCount: 1,
    });
  }
  await until(() => x.v.isFullScreen(), 4000);
  await calm();
  await mv(x.v, 900, 700);
  const vr = await js<[number, number, number]>(
    x.v,
    "(()=>{const r=document.querySelector('video').getBoundingClientRect();return [r.y,r.height,innerHeight]})()",
  );
  say(
    x.v.isFullScreen() && vr[0] === 0 && vr[1] === vr[2],
    'the vid fills the whole screen',
    vr,
  );
  say((await op(x.v, '#bars')) === 0, 'with its controls hidden');
  await shot(x.v, 'v.full');
  await mv(x.v, 900, 20);
  let p = await tab(x.v);
  say(
    (await op(x.v, '#bars')) === 0 &&
      p.on &&
      p.y === 0 &&
      Math.abs(p.right - 14) < 1.5,
    'the mouse at the top leaves them away, and a tab shows at the right',
    p,
  );
  await shot(x.v, 'v.tab');
  {
    const d = await js<[number, number]>(
      x.v,
      "(()=>{const r=document.querySelector('.mark').getBoundingClientRect();return [r.x+12,r.bottom-4]})()",
    );
    await press(x.v, ...d);
  }
  await calm();
  say(
    !(await js<boolean>(x.v, "document.getElementById('done').checked")),
    "a click on a button that can't be seen does nothing",
  );
  say(
    await until(async () => !(await tab(x.v)).on, 15_000),
    'the tab goes when the mouse rests',
  );
  await mv(x.v, 900, 600);
  say((await tab(x.v)).on, 'and comes back when it moves');
  // a double-click: both at once, so that nothing of the test comes in between
  p = await tab(x.v);
  for (const n of [1, 2]) {
    await press(x.v, p.x + p.w / 2, p.y + p.h / 2, n);
  }
  await calm();
  p = await tab(x.v);
  say(
    (await op(x.v, '#bars')) === 1 &&
      Math.abs(p.y - (await low(x.v, '#bars'))) < 1.5 &&
      p.says === 'Put the bar away',
    'a click on it brings the bar, and it hangs under it',
    p,
  );
  say(
    !(await js<boolean>(x.v, "document.getElementById('done').checked")) &&
      (await op(x.v, '#bars')) === 1,
    'the second half of a double-click presses nothing on the bar',
  );
  await mv(x.v, 900, 700);
  say((await op(x.v, '#bars')) === 1, 'the bar stays when the mouse goes away');
  await shot(x.v, 'v.top');
  await pull(x.v);
  say(
    (await op(x.v, '#bars')) === 0 && (await tab(x.v)).y === 0,
    'the next click puts it away',
  );
  await barKey(x.v);
  say((await op(x.v, '#bars')) === 1, 'FB shows it');
  await barKey(x.v);
  say((await op(x.v, '#bars')) === 0, 'and puts it away');
  await js(x.v, 'toggleSheet()');
  await calm();
  await mv(x.v, 900, 700);
  say(
    (await op(x.v, '#bars')) === 0 && (await op(x.v, '#sheet .bars')) === 0,
    'over the vid, the answers hide theirs too',
  );
  await shot(x.v, 'o.full');
  await barKey(x.v);
  const y = await js<[number, number]>(
    x.v,
    "[document.getElementById('bars').getBoundingClientRect().bottom,document.querySelector('#sheet .bars').getBoundingClientRect().y]",
  );
  say(
    (await op(x.v, '#bars')) === 1 &&
      (await op(x.v, '#sheet .bars')) === 1 &&
      Math.abs(y[0] - y[1]) < 1.5,
    'FB shows both, one under the other',
    y,
  );
  p = await tab(x.v);
  say(
    Math.abs(p.y - (await low(x.v, '#sheet .bars'))) < 1.5,
    'and the tab hangs under the lower one',
    p,
  );
  await shot(x.v, 'o.top');
  await barKey(x.v);
  await mv(x.v, 900, 700);
  K(x.v, 'Escape');
  await calm();
  say(
    x.v.isFullScreen() &&
      (await js<boolean>(
        x.v,
        "document.getElementById('sheet').classList.contains('off')",
      )),
    'Esc first puts the answers away',
  );
  K(x.v, 'Escape');
  await until(() => !x.v.isFullScreen(), 3000);
  await calm();
  say(
    !x.v.isFullScreen() &&
      near(x.v.getBounds(), want.vid) &&
      (await op(x.v, '#bars')) === 1,
    'then leaves full screen',
    x.v.getBounds(),
  );
  // the answers in full screen
  K(x.a, 'FS');
  await until(() => x.a.isFullScreen(), 3000);
  await calm();
  await mv(x.a, 900, 700);
  say(
    x.a.isFullScreen() && !x.v.isFullScreen() && (await op(x.a, '.bars')) === 0,
    'FS in the answers window makes that one full screen, bar hidden',
  );
  await shot(x.a, 'a.full');
  await mv(x.a, 900, 10);
  say(
    (await op(x.a, '.bars')) === 0 && (await tab(x.a)).on,
    'the mouse at the top shows only the tab',
  );
  await pull(x.a);
  say(
    (await op(x.a, '.bars')) === 1,
    'and a click on it the bar',
    await js<string[]>(
      x.a,
      "[...document.querySelectorAll('.bars button')].map(b=>b.textContent)",
    ),
  );
  await shot(x.a, 'a.top');
  K(x.a, 'Escape');
  await until(() => !x.a.isFullScreen(), 3000);
  await calm();
  say(!x.a.isFullScreen(), 'Esc leaves it');
  await js(
    x.a,
    "[...document.querySelectorAll('.bars button')].find(b=>b.textContent==='Full screen').click()",
  );
  say(await until(() => x.a.isFullScreen(), 3000), 'the button works too');
  K(x.a, 'F11');
  await until(() => !x.a.isFullScreen(), 3000);
  await calm();
  // states, closed, opened again
  x.a.maximize();
  K(x.v, 'FS');
  K(x.b, 'F11');
  await until(() => x.v.isFullScreen() && x.b.isFullScreen(), 5000);
  await calm();
  for (const w of [x.v, x.b, x.c, x.cc]) {
    w.close();
  }
  await until(() => wins().length === 1, 8000);
  await calm();
  say(
    wins().length === 1,
    'all closed',
    Object.fromEntries(
      Object.entries(
        readOwn<Record<string, Kept>>(fs.readFileSync(F, 'utf8')),
      ).map(([k, b]) => [
        k,
        [
          b.x,
          b.y,
          b.width,
          b.height,
          b.max ? 'max' : '',
          b.full ? 'full' : '',
        ].join(' '),
      ]),
    ),
  );
  say(
    (await js(m, "localStorage.getItem('answers')")) === null,
    'closing the vid is not closing the answers',
  );
  x = await openAll();
  await calm();
  check(x, 'opened again');
  app.once('will-quit', () => say(true, 'quits'));
  m.close();
  // what you did last may take it 3 seconds to send (before-quit)
  await until(() => false, 30_000);
  say(false, 'should have quit');
  app.exit(1);
};

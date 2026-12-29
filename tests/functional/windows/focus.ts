// a window you come back to: one click works a button, and a click on a vid's
// picture doesn't play it
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  const spot = async (w: BrowserWindow, q: string) =>
    js<{x: number; y: number}>(
      w,
      `(()=>{const r=document.querySelector(${JSON.stringify(q)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
    );
  const mouse = (
    w: BrowserWindow,
    type: 'mouseDown' | 'mouseUp' | 'mouseMove',
    p: {x: number; y: number},
    n = 1,
  ) =>
    w.webContents.sendInputEvent({type, ...p, button: 'left', clickCount: n});
  await js(
    m,
    "show('kite.101','lec','kite.101/lec/ch.18');document.querySelector('nav .fold[aria-expanded=false]')&&[...document.querySelectorAll('nav .fold[aria-expanded=false]')].forEach(b=>document.querySelector('[data-k=\"'+b.dataset.k+'\"]').click())",
  );
  await calm();
  const w = '.acts [data-k^="ow"]';
  const p = await spot(m, w);
  // a hidden window has no focus
  m.webContents.debugger.attach();
  await m.webContents.debugger.sendCommand(
    'Emulation.setFocusEmulationEnabled',
    {enabled: true},
  );
  say(
    await js<boolean>(
      m,
      "(()=>{const b=document.querySelector('nav [aria-current=true]');b.focus();window.lost=0;b.addEventListener('blur',()=>lost++);return document.hasFocus()&&document.activeElement===b})()",
    ),
    'the button used last still has the keyboard, as when you come back',
  );
  // Windows gives the window the focus as the button goes down
  await js(m, `document.querySelector('${w}').was=true`);
  mouse(m, 'mouseMove', p);
  mouse(m, 'mouseDown', p);
  m.emit('focus');
  await calm();
  say((await js<number>(m, 'lost')) > 0, 'pressing another takes it away');
  mouse(m, 'mouseUp', p);
  say(
    !!(await until(() => byKind('pages')[0], 4000)),
    'one click on a wksht button opens it, though the list is told to draw again meanwhile',
  );
  say(
    !!(await until(
      async () => js<boolean>(m, `!document.querySelector('${w}').was`),
      3000,
    )),
    'and the list is drawn again after the click',
  );
  await js(m, "localStorage.setItem('answers','closed')");
  const v0 = await js<string>(
    m,
    "pane.view().then(v=>{const i=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(i=>i.type==='vid'&&/part 1/i.test(i.title));pane.open('kite.101|'+i.id);return i.id})",
  );
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () =>
    js<boolean>(
      v,
      "!!info&&document.querySelector('video').readyState>2",
    ).catch(() => 0),
  );
  const c = await spot(v, 'video');
  const off = async () =>
    js<boolean>(v, "document.querySelector('video').paused");
  say(await off(), 'the vid opens paused', v0);
  mouse(v, 'mouseDown', c);
  mouse(v, 'mouseUp', c);
  await calm();
  say(await off(), "a click on its picture doesn't play it");
  v.webContents.sendInputEvent({type: 'keyDown', keyCode: 'Space'});
  v.webContents.sendInputEvent({type: 'keyUp', keyCode: 'Space'});
  say(
    !!(await until(async () => !(await off()), 3000)),
    'Space after that click does',
  );
  mouse(v, 'mouseDown', c);
  mouse(v, 'mouseUp', c);
  await calm();
  say(!(await off()), "and a click doesn't pause it");
  await js(v, "document.querySelector('video').pause()");
  t.app.exit(0);
};

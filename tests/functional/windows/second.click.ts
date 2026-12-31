// The second half of a double-click presses nothing on the bar that came up
// under it, however busy the page was meanwhile: it goes by when it was
// clicked, and not by when that was handled. And a click of its own does.
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const HELD = 700; // how long the page is busy, in ms: longer than a double-click
const HALF = 500; // how long after a click another one counts as its half

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await js(
    m,
    "pane.view(false).then(v=>pane.open('kite.101|'+v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(i=>i.type==='vid').id))",
  );
  const v = sure(await until(() => byKind('vid')[0]), 'the vid');
  await calm();
  v.webContents.sendInputEvent({type: 'keyDown', keyCode: 'FS'});
  await until(() => v.isFullScreen());
  await calm();
  const at = await js<{x: number; y: number}>(
    v,
    "(()=>{const r=document.querySelector('.pull').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()",
  );
  // what a button hears, and what's under the mouse
  await js(
    v,
    `window.heard=[];
    for(const k of ['mousedown','click','dblclick'])
      addEventListener(k,e=>{if(e.detail>1)heard.push(k)});
    window.under=()=>!!document.elementFromPoint(${at.x},${at.y})?.closest('.bars .mark');
    window.isDown=()=>document.documentElement.classList.contains('down');1`,
  );
  const {debugger: d} = v.webContents;
  d.attach('1.3');
  const press = async (clickCount: number, pointerType: 'mouse' | 'pen') => {
    const its = {...at, button: 'left', clickCount, pointerType};
    const how = 'Input.dispatchMouseEvent';
    await Promise.all([
      d.sendCommand(how, {...its, type: 'mousePressed'}),
      d.sendCommand(how, {...its, type: 'mouseReleased'}),
    ]);
  };
  const touch = async () => {
    const how = 'Input.dispatchTouchEvent';
    await Promise.all([
      d.sendCommand(how, {type: 'touchStart', touchPoints: [at]}),
      d.sendCommand(how, {type: 'touchEnd', touchPoints: []}),
    ]);
  };
  const done = async () =>
    js<boolean>(v, "document.getElementById('done').checked");
  const away = async () => {
    await js(v, "if(isDown())document.querySelector('.pull').click();1");
    await calm();
  };
  const ways: Array<[string, (n: number) => Promise<void>]> = [
    ['a mouse', async n => press(n, 'mouse')],
    ['a pen', async n => press(n, 'pen')],
    ['a finger', touch],
  ];
  for (const [who, click] of ways) {
    // the first click brings the bar, and then the page is busy
    await js(
      v,
      `heard.length=0;addEventListener('click',()=>{const e=performance.now()+${HELD};while(performance.now()<e);},{once:true});1`,
    );
    await Promise.all([click(1), click(2)]);
    await calm();
    say(
      (await js<boolean>(v, 'isDown()&&under()')) &&
        !(await done()) &&
        !(await js<number>(v, 'heard.length')),
      `with ${who}, a double-click only brings the bar, also when the page is busy in between`,
      [await done(), await js(v, 'heard')],
    );
    if (await done()) await js(v, "document.getElementById('done').click()");
    await away();
  }
  // one that was meant, once that time is over, though it's still counted as a
  // second one
  await js(
    v,
    "document.querySelector('.pull').addEventListener('click',e=>{window.first=e.timeStamp},{once:true});1",
  );
  await press(1, 'mouse');
  await calm();
  await until(async () => js(v, `performance.now()-first>${HALF}`));
  await press(2, 'mouse');
  await calm();
  say(await done(), 'a click right after half a second presses what is there');
  t.app.exit(0);
};

// In a narrow window the bar at the bottom never covers what the keyboard is
// on: by Tab both ways, and by the calendar's arrows.
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  m.setMinimumSize(300, 300);
  await until(async () => js(m, "!!document.querySelector('.row')"));
  // where the keyboard is, when a bar lies over it
  const COVERED = `(()=>{const a=document.activeElement;if(!a||a===document.body)return '';
    const r=a.getBoundingClientRect();
    for(const b of document.querySelectorAll('.dock,.float,.either')){
      if(b.contains(a)||!b.checkVisibility()||getComputedStyle(b).position!=='fixed')continue;
      const q=b.getBoundingClientRect();
      if(Math.min(r.bottom,q.bottom)-Math.max(r.top,q.top)>1&&Math.min(r.right,q.right)>Math.max(r.left,q.left))
        return (a.dataset.k||a.textContent.trim().slice(0,20))+' under .'+b.className.split(' ').pop();
    }
    return ''})()`;
  // a hidden window fires no focus events: what's focused is what tells
  const press = async (keyCode: string, modifiers: Array<'shift'> = []) => {
    await js(m, 'window.was=document.activeElement');
    for (const type of ['keyDown', 'keyUp'] as const) {
      m.webContents.sendInputEvent({type, keyCode, modifiers});
    }
    await until(async () => js(m, 'document.activeElement!==window.was'));
  };
  const walk = async (what: string, back?: boolean) => {
    await js(m, 'document.activeElement.blur()');
    const stops = await js<number>(
      m,
      '[...document.querySelectorAll(\'a[href],button:not(:disabled),input,select,[tabindex="0"]\')].filter(e=>e.checkVisibility()).length',
    );
    const under: string[] = [];
    for (let n = 0; n < stops; n++) {
      await press('Tab', back ? ['shift'] : []);
      const x = await js<string>(m, COVERED);
      if (x) under.push(x);
    }
    say(
      stops > 4 && !under.length,
      `${what}, ${back ? 'backward' : 'forward'}`,
      under.slice(0, 4),
    );
  };
  const both = async (what: string) => {
    await calm();
    await walk(what);
    await walk(what, true);
  };
  for (const [w, h] of [
    [390, 700],
    [600, 640],
  ] as const) {
    m.setContentSize(w, h);
    await calm();
    const size = `${w}x${h}`;
    await js(m, "show('kite.101','lec','kite.101/lec/ch.18');side(true)");
    await both(`${size}: the list`);
    await js(
      m,
      "data.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.path==='kite.101/lec/ch.18').items.find(i=>i.type==='vid').at=40",
    );
    await js(m, "document.querySelector('nav .unit').click()");
    await calm();
    say(
      await js(m, "!!document.querySelector('.float')?.checkVisibility()"),
      `${size}: the bar with the vid to go on with is there`,
    );
    await both(`${size}: a chapter, with the vid to go on with`);
    for (const view of ['month', 'week']) {
      await js(
        m,
        `localStorage.setItem('calendar','${view}');calendar.at('2027-01-19')`,
      );
      await calm();
      await js(m, `document.querySelector('[data-k=v${view}]').click()`);
      await both(`${size}: the calendar by ${view}`);
    }
    await js(m, "document.querySelector('[data-k=vmonth]').click()");
    await calm();
    await js(m, 'document.querySelector(\'[data-k="d2027-01-05"]\').focus()');
    const under: string[] = [];
    for (let n = 0; n < 4; n++) {
      await press('Down');
      const x = await js<string>(m, COVERED);
      if (x) under.push(x);
    }
    say(!under.length, `${size}: the arrows go down the month`, under);
    await js(m, "document.querySelector('#fit [data-k=close]').click()");
  }
  t.app.exit(0);
};

// a chapter's parts: each with its name and one pane, which fold from the name
// and stay so for that chapter; the chapters' names beside their numbers; and
// the maps' own keys
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {KeyboardInputEvent} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const C = 'kite.101';
  const text = async (q: string) =>
    js<string>(
      m,
      `document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')||''`,
    );
  const size = async (w: number, h: number) => {
    m.setMinimumSize(300, 300);
    m.setContentSize(w, h);
    await calm();
  };
  const key = async (
    k: string,
    ...modifiers: NonNullable<KeyboardInputEvent['modifiers']>
  ) => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k, modifiers});
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k, modifiers});
    await calm();
  };
  const click = async (q: string) => {
    await js(m, `document.querySelector(${JSON.stringify(q)}).click()`);
    await calm();
  };
  const parts = async () =>
    js<string[]>(
      m,
      "[...document.querySelectorAll('#body .cols section')].map(s=>[s.className,s.querySelector('h2 .its1').innerText.trim(),s.children.length-1,s.querySelector('h2 .folds').getAttribute('aria-expanded')].join())",
    );
  await size(1440, 1000);
  await js(m, `show('${C}','lec','${C}/lec/ch.18')`);
  await calm();
  const open = await parts();
  say(
    open.length >= 2 &&
      open.every(p => p.endsWith(',1,true')) &&
      open[0]?.startsWith('vids,Vids') &&
      open[1]?.startsWith('reading,Reading'),
    'each part has its name and one pane: the vids first, and then the reading',
    open,
  );
  await shot(m, 'parts');
  for (const w of [1000, 1500]) {
    await size(w, 1000);
    say(
      await js<boolean>(
        m,
        "(q=>q.vids<q.reading)(Object.fromEntries(['vids','reading'].map(c=>[c,document.querySelector('#body section.'+c).getBoundingClientRect().top])))",
      ),
      `one under the other, at ${w}`,
    );
  }
  await size(1440, 1000);
  say(
    await js<boolean>(
      m,
      "(g=>g.length===1&&g[0].innerText.startsWith('Extracurricular: '))([...document.querySelectorAll('.vids .group')])&&document.querySelectorAll('.vids .tag').length===1",
    ),
    'the vids are under their source, which is named once',
    await text('.vids'),
  );
  const left = await text('.reading h2 .soft');
  await js(m, "document.querySelector('.reading h2 .folds').focus()");
  await click('.reading h2 .folds');
  say(
    !(await js<boolean>(m, "!!document.querySelector('.reading .list')")) &&
      (await text('.reading h2 .soft')) === left &&
      (await js<boolean>(
        m,
        "document.activeElement.matches('.reading .folds')",
      )),
    'a part folds from its name, which still says how much is left',
    await text('.reading'),
  );
  await shot(m, 'folded');
  await click('.reading h2 .folds');
  say(
    await js<boolean>(m, "!!document.querySelector('.reading .list')"),
    'and unfolds from it again',
  );
  await click('.reading h2 .folds');
  await js(m, `show('${C}','lec','${C}/lec/ch.28')`);
  await calm();
  say(
    await js<boolean>(m, "!!document.querySelector('.reading .list')"),
    'another chapter keeps its own',
  );
  await js(m, `show('${C}','lec','${C}/lec/ch.18')`);
  // isOld: the page from before is still there for a moment
  await js(m, 'window.isOld=true');
  m.webContents.reload();
  await until(async () =>
    js<boolean>(m, "!window.isOld&&!!document.querySelector('.reading')").catch(
      () => 0,
    ),
  );
  await calm();
  say(
    !(await js<boolean>(m, "!!document.querySelector('.reading .list')")),
    'and it stays folded, also after the pane is opened again',
  );
  await key('FO');
  say(
    (await parts()).every(p => p.endsWith(',0,false')),
    'FO folds them all',
    await parts(),
  );
  await key('FO');
  say(
    (await parts()).every(p => p.endsWith(',1,true')),
    'and shows them all again',
    await parts(),
  );
  await click('.vids .group .folds');
  say(
    (await js<number>(
      m,
      "document.querySelectorAll('.vids .list > *').length",
    )) === 1,
    "a source's vids fold too",
    await text('.vids'),
  );
  await click('.vids .group .folds');
  await size(412, 890);
  await js(m, 'side(false)');
  await calm();
  say(
    await js<boolean>(
      m,
      "!document.querySelector('.reading button.folds')&&!!document.querySelector('.reading .list')",
    ),
    'on a phone the tabs take their place',
  );
  await size(1440, 1000);
  // a chapter's name
  const tip = async () =>
    js<string>(
      m,
      String.raw`(t=>t.hidden?'':t.innerText.replace(/\s+/g,' '))(document.querySelector('.tip'))`,
    );
  const at = async () =>
    js<[number, number]>(
      m,
      "(r=>[r.x+r.width/2,r.y+r.height/2])(document.querySelectorAll('nav .unit')[1].getBoundingClientRect())",
    );
  const send = async (type: string, o = {}) =>
    js<boolean>(
      m,
      `document.querySelectorAll('nav .unit')[1].dispatchEvent(new PointerEvent('${type}',{bubbles:true,pointerType:'touch',...${JSON.stringify(o)}}))`,
    );
  const mouse = (x: number, y: number) =>
    m.webContents.sendInputEvent({
      type: 'mouseMove',
      x: Math.round(x),
      y: Math.round(y),
    });
  const seen = await until(async () => {
    mouse(700, 500);
    mouse(...(await at()));
    await calm();
    return tip();
  }).catch(() => '');
  /* looked up again each time: a busy computer can take a while to give the window its size */ say(
    /^Wind Near the Ground \d+ of \d+ left$/.test(String(seen)),
    "with the mouse over a chapter's number, its name shows",
    seen,
  );
  await shot(m, 'name');
  m.webContents.sendInputEvent({type: 'mouseMove', x: 700, y: 500});
  await until(async () => !(await tip()));
  say(true, 'and goes with it');
  const on = async () =>
    js<string>(
      m,
      "document.querySelector('nav .unit[aria-current=true]').dataset.t",
    );
  const was = await on();
  await send('pointerdown');
  await until(tip);
  await send('pointerup');
  await js(m, "document.querySelectorAll('nav .unit')[1].click()");
  await calm();
  say(
    (await on()) === was && !!(await tip()),
    'a long press shows it, and does not open the chapter',
    [was, await on()],
  );
  await send('pointerdown');
  await send('pointerup');
  await js(m, "document.querySelectorAll('nav .unit')[1].click()");
  await calm();
  say(
    (await on()) === 'Wind Near the Ground' && !(await tip()),
    'and a tap opens it as always',
    await on(),
  );
  // the maps' own keys
  await js(m, `show('${C}','lec','${C}/lec/ch.18')`);
  await calm();
  const shows = async () => js<string>(m, 'it.tab');
  for (const [k, id] of [
    ['CC', 'course.map'],
    ['MM', 'concept.map'],
    ['SS', 'study.guide'],
  ] satisfies Array<[string, string]>) {
    await key(k);
    say(
      (await shows()) === id,
      `${k} shows the ${id.replace('.', ' ')}`,
      await shows(),
    );
  }
  await js(m, "menus.open('menu')");
  await calm();
  say(
    (await text('.tools')).includes(
      'Study guide SS Course map CC Concept map MM',
    ),
    'the menu shows them',
    await text('.tools'),
  );
  await js(
    m,
    "menus.close();(([c,g,u])=>show(c.code,g.side,u.path))(data.courses.flatMap(c=>c.groups.flatMap(g=>g.units.map(u=>[c,g,u]))).find(([,,u])=>!u.links.some(l=>l.kind==='study.guide')))",
  );
  await js(m, "menus.open('menu')");
  await calm();
  say(
    (await text('.tools')).includes('Study guide not made yet'),
    'and says what is not made yet',
    await text('.tools'),
  );
  await shot(m, 'not.made');
  t.app.exit(0);
};

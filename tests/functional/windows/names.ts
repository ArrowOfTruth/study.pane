// for the keyboard alone, and for a screen reader: every button on every screen
// has a name and can be reached, and no two on one screen say the same but do
// something else
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';
import {crowded} from '../../helpers/crowded.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const LOOK = `(()=>{const seen=e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('[hidden],[inert]')},all=[...document.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=slider],[contenteditable]')].filter(seen);
 const name=e=>(e.getAttribute('aria-label')||(e.getAttribute('aria-labelledby')||'').split(' ').map(i=>document.getElementById(i)?.textContent||'').join(' ').trim()||[...(e.labels||[])].map(l=>l.textContent).join(' ').trim()||(e.innerText||'').trim()||e.textContent.trim()||e.title||e.placeholder||'').trim();
 return {n:all.length,none:all.filter(e=>!/[\\p{L}\\p{N}+−–-]/u.test(name(e))).map(e=>e.outerHTML.slice(0,140)),unreached:all.filter(e=>e.tabIndex<0&&!e.disabled&&!e.closest('[role=radiogroup],[role=grid],[role=menu],[role=tablist],dialog,.month,.week')).map(e=>e.outerHTML.slice(0,140)),pics:[...document.querySelectorAll('img')].filter(e=>seen(e)&&!e.hasAttribute('alt')).map(e=>e.outerHTML.slice(0,140)),lang:document.documentElement.lang,
  // what's seen on it, as in "say what you see", is part of what it's called
  other:all.filter(e=>e.hasAttribute('aria-label')&&!e.matches('select,input,textarea,[contenteditable]')).map(e=>{const p=s=>s.toLowerCase().replace(/[^\\p{L}\\p{N}+−]+/gu,' ').trim(),c=e.cloneNode(true);c.querySelectorAll('[aria-hidden=true],[hidden],.aloud').forEach(x=>x.remove());const w=document.createTreeWalker(c,4),on=[];while(w.nextNode())on.push(p(w.currentNode.data));return [name(e),...on.filter(x=>!p(name(e)).includes(x))]}).filter(x=>x.length>1),
  dialogs:[...document.querySelectorAll('dialog[open]')].filter(e=>!e.ariaLabel).map(e=>e.outerHTML.slice(0,140))}})()`;
export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, clock} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const at = async (w: BrowserWindow, what: string) => {
    const r = await js<{
      n: number;
      none: unknown[];
      unreached: unknown[];
      pics: unknown[];
      lang: string;
      other: unknown[];
      dialogs: unknown[];
    }>(w, LOOK);
    say(
      r.n > 0 && !r.none.length,
      `${what}: each of its ${r.n} buttons and boxes has a name`,
      r.none.length ? r.none : undefined,
    );
    say(
      !r.unreached.length,
      `${what}: and Tab gets to them`,
      r.unreached.length ? r.unreached.slice(0, 6) : undefined,
    );
    say(
      !r.pics.length,
      `${what}: a picture says what it is, or that it's only for looks`,
      r.pics.length ? r.pics : undefined,
    );
    say(
      !r.other.length,
      `${what}: a button's name has the words that are on it`,
      r.other.length ? r.other.slice(0, 6) : undefined,
    );
    say(!r.dialogs.length, `${what}: what opens over it has a name`, r.dialogs);
    say(r.lang === 'en', `${what}: it says it's in English`, r.lang);
  };
  // today, whatever day that is, and two days when every course has classes: the
  // end of a month, with the next one's first days beside it, and February
  for (const d of ['2027-01-29', '2027-02-02', undefined]) {
    await clock(m, d, 6);
    await js(m, "show('kite.101','lec','kite.101/lec/ch.18');draw()");
    await crowded(t, m);
    await at(m, `a chapter, ${d ?? 'today'}`);
    await js(m, "tools.open('calendar')");
    await crowded(t, m);
    await at(m, `calendar, ${d ?? 'today'}`);
  }
  for (const k of [
    'cards',
    'study.guide',
    'course.map',
    'concept.map',
    'class.notes',
  ]) {
    await js(m, `tools.open('${k}')`);
    await calm();
    await at(m, k);
  }
  for (const k of ['classes', 'menu']) {
    await js(m, `menus.open('${k}')`);
    await calm();
    await at(m, `the menu ${k}`);
    await js(m, 'menus.close()');
  }
  await js(
    m,
    "menus.open('menu');document.querySelector('[data-k=set]').click()",
  );
  const s = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(s, "document.querySelectorAll('button').length>5").catch(
      () => 0,
    ),
  );
  await calm();
  await at(s, 'Settings');
  s.close();
  await js(
    m,
    "localStorage.setItem('answers','closed');pane.view().then(v=>{const i=v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(i=>i.type==='vid'&&/part 1/i.test(i.title));pane.open('kite.101|'+i.id)})",
  );
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () =>
    js<boolean>(
      v,
      "!!info&&document.querySelector('video').readyState>2",
    ).catch(() => 0),
  );
  await calm();
  await at(v, 'a vid');
  v.close();
  t.app.exit(0);
};

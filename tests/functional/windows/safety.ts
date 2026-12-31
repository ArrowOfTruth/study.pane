// a page stays a page: it can't reach the computer, go somewhere else, or open
// a program, and what comes from another device is only ever text
import {shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const went: string[] = [];
const ran: string[] = [];
// oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
shell.openExternal = async u => {
  went.push(u);
};
// oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
shell.openPath = async f => {
  ran.push(f);
  return '';
};
const BAD =
  '<img src=x onerror="window.hit=1"><script>window.hit=1</script><a href="javascript:window.hit=1">here</a><iframe src="https://example.org"></iframe><b>kept</b>';
export const run: WindowTest['run'] = async t => {
  const {say, calm, until, wins, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const url = m.webContents.getURL();
  const here = () => m.webContents.getURL().split('#')[0] === url.split('#')[0];
  say(
    await js<boolean>(
      m,
      "typeof require==='undefined'&&typeof process==='undefined'&&typeof module==='undefined'&&typeof Buffer==='undefined'",
    ),
    'a page has nothing of Node',
  );
  say(
    await js<boolean>(
      m,
      "(()=>{try{pane.mark=1}catch{}return typeof pane.mark==='function'&&Object.keys(pane).every(k=>typeof pane[k]!=='string'||!/ipc|require/i.test(k))})()",
    ),
    "and what it may ask for can't be changed by it",
  );
  const n = wins().length;
  for (const u of [
    'https://example.org/a',
    'file:///C:/Windows/System32/notepad.exe',
    'ms-settings:',
  ]) {
    await js(
      m,
      `{const a=document.createElement('a');a.href=${JSON.stringify(u)};a.target='_blank';a.id='x';a.style.cssText='position:fixed;z-index:999;left:200px;top:200px;width:90px;height:40px';document.body.append(a)};1`,
    );
    // pressed for real: a page can't press one itself (shut.in.ts)
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) {
      m.webContents.sendInputEvent({
        type,
        x: 220,
        y: 220,
        button: 'left',
        clickCount: 1,
      });
      await t.wait(100);
    }
    await calm();
    await js(m, 'x.remove()');
  }
  say(
    wins().length === n && went.join(',') === 'https://example.org/a',
    'a website opens in the browser, never in a window of the pane, and nothing but a website goes out',
    went,
  );
  for (const to of [
    'https://example.org/b',
    'file:///C:/Windows/win.ini',
    'file:///C:/Windows/System32/notepad.exe',
    // oxlint-disable-next-line eslint/no-script-url -- what must never work
    'javascript:document.title="hit"',
    'data:text/html,hit',
  ]) {
    await js(
      m,
      `{const a=document.createElement('a');a.href=${JSON.stringify(to)};a.textContent='x';document.body.append(a);a.click();a.remove()};1`,
    ).catch(() => {});
    await calm();
    say(
      here() && wins().length === n && !ran.length,
      `a link can't take the pane away: ${to.slice(0, 40)}`,
    );
  }
  for (const f of [
    `pane.open('nothing|here')`,
    `pane.open('kite.101|vid:../../../x')`,
    `pane.link('kite.101','../../x',0)`,
    `pane.link('../..','',0)`,
    `pane.map('../..','..')`,
    `pane.picture('../../../../Windows/win.ini')`,
    `pane.write('kite.101','../../../../Windows/win.ini')`,
    `pane.note('kite.101','../../../../Windows/win.ini')`,
  ]) {
    const r = await js<string>(
      m,
      `Promise.resolve().then(()=>${f}).then(x=>JSON.stringify(x??null),e=>'refused')`,
    );
    await calm();
    say(
      !/win\.ini/i.test(r || '') && !ran.length && wins().length === n,
      `it gets nothing it has no right to: ${f}`,
      r,
    );
  }
  // what another device wrote: its marks stay, and nothing in it runs
  await js(m, 'pane.view(true)');
  await js(
    m,
    "notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','2027-01-19','typed')",
  );
  await calm();
  const clean = await until(
    async () =>
      js<{html: string; bad: number; kept: boolean}>(
        m,
        `(()=>{const d=document.querySelector('[contenteditable]');return d&&/kept/.test(d.textContent)?{html:d.innerHTML.slice(0,300),bad:d.querySelectorAll('script,img,iframe,a,[onerror]').length,kept:true}:null})()`,
      ),
    6000,
  );
  say(
    clean && !clean.bad && clean.kept && !(await js(m, 'window.hit')),
    'a note with a script in it is only its words',
    clean,
  );
  // what a page sends is turned into what it has to be, before any of it runs in
  // a window or gets into a file
  const vid = 'kite.101|vid:madeup01801';
  await js(m, `pane.open('${vid}')`);
  const v = await until(() => byKind('vid')[0], 8000);
  if (v) {
    const plays = "document.querySelector('video')?.readyState>0";
    await until(async () => js(v, plays).catch(() => false), 20_000);
    await js(m, `pane.jump('${vid}','0,window.hit=1')`);
    await calm();
  }
  say(
    v && (await js(v, 'window.hit??0')) === 0,
    'code sent in place of a time in a vid never runs',
  );
  const sent = await js<{id: string; last: number; got: unknown}>(
    m,
    `(async()=>{const {id,last}=data.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).flatMap(u=>u.items).find(i=>i.type==='reading'&&i.last>i.first);const got=await pane.place(String(last),'kite.101|'+id,true);await pane.sync(true);return {id,last,got}})()`,
  );
  say(
    sent.got === sent.last && t.J('kite.101')?.items[sent.id]?.at === sent.last,
    'and a page sent as text is kept as a number',
    [sent, t.J('kite.101')?.items[sent.id]],
  );
  say(
    (await js<string>(
      m,
      "fetch('https://example.org').then(()=>'got it',()=>'refused')",
    )) === 'refused',
    "a page can't ask the internet for anything",
  );
  // a map is a page made from a course's files: it can't save a file either
  await js(
    m,
    "pane.view().then(v=>{const n=v.courses.find(c=>c.code==='kite.101').links.findIndex(l=>/map/i.test(l.label));return pane.link('kite.101',null,n)})",
  );
  const map = sure(await until(() => byKind('map')[0]), 'the course map');
  await until(async () => js(map, "document.querySelectorAll('.t').length>20"));
  const stopped = new Promise<boolean>(resolve => {
    map.webContents.session.once('will-download', e => {
      resolve(e.defaultPrevented);
    });
  });
  await js(
    map,
    "{const a=document.createElement('a');a.href='data:application/octet-stream,hit';a.download='hit.exe';document.body.append(a);a.click();a.remove()};1",
  );
  say(await stopped, "a map can't put a file on the computer");
  t.app.exit(0);
};
export const before: WindowTest['before'] = t => {
  const other = path.join(t.D, 'devices', 'other');
  fs.mkdirSync(other, {recursive: true});
  fs.writeFileSync(
    path.join(other, 'kite.101.notes.json'),
    JSON.stringify({
      version: 1,
      course: 'kite.101',
      notes: {
        'lec/2027-01-19': {
          html: `<div>${BAD}</div>`,
          at: Date.now() - 864e5,
          saw: {},
        },
      },
    }),
  );
};
// what this test tries is meant to be refused, and Chrome says so
export const refused =
  /Content Security Policy|Not allowed to navigate top frame|Refused to connect/;

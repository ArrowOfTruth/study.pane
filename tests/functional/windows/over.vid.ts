import assert from 'node:assert/strict';
import {screen} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {AnswerPage, Shown} from '../../../apps/shared/page/pane.ts';
import type {BrowserWindow, KeyboardInputEvent} from 'electron';
import type {Kind} from '../../../apps/windows/window.ts';
import type {Keys} from '../../../apps/shared/rules/keys.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const p = screen.getPrimaryDisplay();
  screen.getAllDisplays = () => [p];
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const V = await js<Shown>(m, 'pane.view(false)');
  const u = sure(
    V.courses
      .find(c => c.code === 'kite.101')
      ?.groups.flatMap(g => g.units)
      .find(x => x.scope === 'ch.18'),
  );
  const key = `kite.101|${
    sure(u.items.find(i => i.type === 'vid' && /part 1/i.test(i.title))).id
  }`;
  await js(m, "localStorage.setItem('answers','closed')");
  await js(m, `pane.open(${JSON.stringify(key)})`);
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(
    async () =>
      js<boolean>(v, "document.querySelector('video').currentTime>0.5"),
    20_000,
  );
  say(byKind('answers').length === 0, 'starts without answers');
  const K = (
    w: BrowserWindow,
    k: string,
    mod?: NonNullable<KeyboardInputEvent['modifiers']>,
  ) => {
    w.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: k,
      modifiers: mod ?? [],
    });
    w.webContents.sendInputEvent({
      type: 'keyUp',
      keyCode: k,
      modifiers: mod ?? [],
    });
  };
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const hid: Array<Kind | undefined> = [];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a window's constructor is its class
  const BW = sure(t.wins()[0]).constructor as typeof BrowserWindow;
  BW.prototype.hide = function hide(this: BrowserWindow) {
    hid.push(this.kind);
  };
  const st = async () =>
    js<{
      on: boolean;
      h?: string | undefined;
      playing: boolean;
      paused: boolean;
      t: number;
      clock: string;
      seek: number;
      max: number;
      controls: boolean;
    }>(
      v,
      "({on:!document.getElementById('sheet').classList.contains('off'),h:document.querySelector('#sheet h1')?.textContent,playing:document.getElementById('view').classList.contains('playing'),paused:document.querySelector('video').paused,t:document.querySelector('video').currentTime,clock:document.getElementById('clock').textContent,seek:+document.getElementById('seek').value,max:+document.getElementById('seek').max,controls:document.querySelector('video').controls})",
    );
  const inside = async (f: string) => {
    const fr = v.webContents.mainFrame.framesInSubtree.find(x =>
      x.url.startsWith('chrome-extension:'),
    );
    return fr ? fr.executeJavaScript(f).catch(() => null) : null;
  };
  const at = async () =>
    inside(
      "(()=>{const w=document.querySelector('pdf-viewer'); return w&&w.loadState_==='success'?w.viewport.getMostVisiblePage()+1:0})()",
    );
  const rect = async (q: string) =>
    js<{x: number; y: number; w: number; h: number; b: number}>(
      v,
      `(()=>{const r=document.querySelector(${JSON.stringify(q)}).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom}})()`,
    );
  const hit = async (q: string, fx?: number) => {
    const r = await rect(q);
    const x = Math.round(r.x + r.w * (fx ?? 0.5));
    const y = Math.round(r.y + r.h / 2);
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) {
      v.webContents.sendInputEvent({type, x, y, button: 'left', clickCount: 1});
    }
    await calm();
  };
  const V0 = await rect('video');
  const C0 = await rect('.controls');
  const T0 = await rect('#view > header .top');
  say(
    C0.y >= T0.b - 1 && V0.y >= C0.b - 1 && !(await st()).controls,
    'the controls are at the top, above the vid, and it has none of its own',
    {C0, V0, inner: await js<number>(v, 'innerHeight')},
  );
  say(
    await js<boolean>(v, 'document.documentElement.scrollWidth<=innerWidth'),
    'nothing runs off the side',
  );
  const x = await st();
  await hit('#play');
  let y = await st();
  say(!x.paused && y.paused && !y.playing, 'the play button pauses');
  K(v, 'Space');
  await calm();
  say(!(await st()).paused, 'then Space plays, once');
  K(v, 'Space');
  await calm();
  await hit('#seek', 0.5);
  y = await st();
  say(
    Math.abs(y.t / y.max - 0.5) < 0.02 && Math.abs(y.seek - y.t) < 1,
    'clicking halfway along the timeline goes there',
    y.clock,
  );
  await hit('#mute');
  const mu = await js<boolean>(v, "document.querySelector('video').muted");
  await hit('#mute');
  say(
    mu && !(await js<boolean>(v, "document.querySelector('video').muted")),
    'mute and back',
  );
  await hit('#volume', 0.5);
  say(
    Math.abs(
      (await js<number>(v, "document.querySelector('video').volume")) - 0.5,
    ) < 0.1,
    'volume',
  );
  const q = await st();
  await hit('video');
  say((await st()).paused === q.paused, 'clicking the vid changes nothing');
  if (!(await st()).paused) K(v, 'Space');
  await calm();
  await js(v, "document.querySelector('video').currentTime=1500");
  await calm();
  await shot(v, 'plain');
  const n0 = t.wins().length;
  K(v, 'VA');
  await calm();
  say(
    (await st()).on && t.wins().length === n0,
    'VA shows the answers inside the vid window, with no new window',
    await st(),
  );
  say(await until(async () => (await at()) === 9, 15_000), 'on the right page');
  const A = await rect('#sheet');
  say(
    Math.abs(A.y - V0.y) < 1 &&
      Math.abs(A.w - V0.w) < 1 &&
      Math.abs(A.b - V0.b) < 1,
    'they cover the vid and not the controls',
    {A, V0},
  );
  const bl = async () =>
    js<string>(
      v,
      "getComputedStyle(document.querySelector('#sheet iframe')).filter",
    );
  v.webContents.sendInputEvent({type: 'mouseMove', x: 200, y: 10});
  await calm();
  const b0 = await bl();
  await shot(v, 'readable');
  K(v, 'VU');
  await calm();
  const b1 = await bl();
  K(v, 'VU');
  await calm();
  say(
    b0 === 'none' && b1.includes('blur') && (await bl()) === 'none',
    'VA shows them ready to read, and VU blurs them and back',
    [b0, b1],
  );
  v.webContents.sendInputEvent({type: 'mouseMove', x: 500, y: 500});
  await calm();
  await shot(v, 'clear');
  await hit('#seek', 0.2);
  const T2 = readOwn<{pages: AnswerPage[]}>(
    fs.readFileSync(
      path.join(
        t.AT,
        'kite.101/agent/lec/ch.18/wkshts/extracurricular.dr.lark/kite.101.ch.18.extracurricular.dr.lark.part.01.wksht.pdf.times.json',
      ),
      'utf8',
    ),
  ).pages;
  const s2 = (await st()).t;
  const w2 = T2.filter(z => z.at && z.at[0] <= s2)
    .toSorted((a, b) => a.at[0] - b.at[0])
    .pop();
  say(
    await until(async () => (await at()) === sure(w2).page, 5000),
    'they follow the timeline while they cover the vid',
    {s2, page: sure(w2).page},
  );
  v.webContents.sendInputEvent({
    type: 'mouseDown',
    x: 500,
    y: 500,
    button: 'left',
    clickCount: 1,
  });
  v.webContents.sendInputEvent({
    type: 'mouseUp',
    x: 500,
    y: 500,
    button: 'left',
    clickCount: 1,
  });
  await calm();
  K(v, 'Space');
  await calm();
  say(
    !(await st()).paused,
    'after a click in the PDF, Space still plays the vid',
  );
  const big = (await st()).t;
  K(v, 'Right');
  await calm();
  say((await st()).t - big > 9, 'and Right skips ahead');
  K(v, 'Escape');
  await calm();
  say(!(await st()).on, 'Esc puts them away');
  await hit('#over');
  say(
    (await st()).on &&
      (await js<string>(
        v,
        "document.getElementById('over').getAttribute('aria-pressed')",
      )) === 'true',
    'so does the button, both ways',
  );
  K(v, 'VA');
  await calm();
  say(!(await st()).on, 'VA too');
  v.setBounds({x: 100, y: 100, width: 560, height: 500});
  await calm();
  say(
    await js<boolean>(v, 'document.documentElement.scrollWidth<=innerWidth'),
    'the smallest window still fits',
    await rect('#seek'),
  );
  await js(
    v,
    "(()=>{const x=document.querySelector('video');x.pause();x.currentTime=800})()",
  );
  await shot(v, 'small');
  v.setBounds({x: 100, y: 80, width: 1280, height: 860});
  await calm();
  await js(
    v,
    "[...document.querySelectorAll('#links button')].find(b=>b.textContent==='Answers window').click()",
  );
  const a = await until(() => byKind('answers')[0]);
  say(!!a, 'the window of its own still opens');
  assert.ok(a, 'the answers window');
  await until(async () =>
    js<boolean>(
      a,
      "document.querySelector('h1').textContent&&!!sheet.info",
    ).catch(() => 0),
  );
  await calm();
  const ab = async () =>
    js<boolean>(
      a,
      "document.querySelector('.sheet').classList.contains('clear')",
    );
  say(
    (await ab()) &&
      (await js<boolean>(v, "document.getElementById('over').hidden")),
    'ready to read, and the button for over the vid is gone',
  );
  K(v, 'VA');
  await calm();
  say(
    !(await st()).on && !(await ab()),
    'VA with their window open blurs them there, and puts nothing over the vid',
  );
  K(a, 'VA');
  await calm();
  say(!(await st()).on && (await ab()), 'and VA there unblurs them');
  a.close();
  await until(() => a.isDestroyed());
  await calm();
  K(v, 'VA');
  await calm();
  const had = (await st()).on;
  await js(v, "document.getElementById('window').click()");
  const a1 = sure(
    await until(() => byKind('answers')[0]),
    'the answers window',
  );
  await calm();
  say(
    had && !(await st()).on,
    'opening their window takes them off the vid: never in two places',
  );
  a1.close();
  await until(() => a1.isDestroyed());
  await calm();
  // the thin line in full screen
  const far = async () =>
    js<{
      on: boolean;
      y: number;
      h: number;
      w: number;
      part: number;
      want: number;
    }>(
      v,
      "(()=>{const f=document.getElementById('far'),r=f.getBoundingClientRect(),i=f.firstElementChild.getBoundingClientRect();return {on:getComputedStyle(f).display!=='none',y:r.y,h:r.height,w:r.width,part:i.width/(r.width||1),want:document.querySelector('video').currentTime/document.querySelector('video').duration}})()",
    );
  const F = (answers: number) => {
    v.webContents.sendInputEvent({type: 'mouseMove', x: 400, y: answers});
  };
  F(500);
  await calm();
  say(!(await far()).on, 'no progress line outside full screen');
  K(v, 'FS');
  await until(() => v.isFullScreen());
  await calm();
  F(500);
  await calm();
  await hit('video');
  await js(
    v,
    "document.querySelector('video').currentTime=document.querySelector('video').duration*0.4",
  );
  await calm();
  const g = await far();
  say(
    g.on &&
      g.y === 0 &&
      g.h >= 2 &&
      g.h <= 4 &&
      g.w === (await js<number>(v, 'innerWidth')) &&
      Math.abs(g.part - g.want) < 0.01 &&
      Math.abs(g.part - 0.4) < 0.02,
    'in full screen a thin line along the top says how far it is',
    g,
  );
  // once nobody has moved the mouse for a while, and what it shows is gone
  await until(async () =>
    js<boolean>(v, "!!document.querySelector('.full.still')"),
  );
  // and it stands still, or its captions come and go
  await js(
    v,
    "(()=>{const x=document.querySelector('video');x.pause();x.currentTime=x.duration*0.4})()",
  );
  await shot(v, 'far');
  F(15);
  await calm();
  say((await far()).on, 'the mouse at the top leaves it there');
  await js(v, "document.querySelector('.pull').click()");
  await calm();
  say(!(await far()).on, 'and it goes away while the bar shows');
  await js(v, "document.querySelector('.pull').click()");
  await calm();
  K(v, 'FS');
  await until(() => !v.isFullScreen());
  await calm();
  say(!(await far()).on, 'and with full screen');
  // settings
  await js(
    m,
    "menus.open('menu');document.querySelector('.tools [data-k=set]').click()",
  );
  const s = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(s, "document.querySelectorAll('button.keyrow').length>30"),
  );
  const cell = async (k: string) =>
    js<string>(s, `document.querySelector('[data-k="${k}"]').textContent`);
  const caps = async (k: string) =>
    js<string>(
      s,
      `[...document.querySelectorAll('[data-k="line.${k}"] kbd')].map(e=>e.textContent).join()`,
    );
  const open = async (k: string) =>
    js<boolean | undefined>(
      s,
      `(b=>b.getAttribute('aria-expanded')==='true'||b.click())(document.querySelector('[data-k="line.${k}"]'))`,
    );
  const pick = async (c: string, ...ks: string[]) => {
    await open(c);
    await js(s, `document.querySelector('[data-k="${c}"]').click()`);
    await calm();
    for (const k of ks) {
      K(s, k);
      await calm();
    }
  };
  say(
    (await caps('over')) === 'V,A' &&
      (await caps('full')) === 'F,S,F11' &&
      (await caps('back')) === '\u2190,\u2192' &&
      (await caps('card.1')) === '1,2,3,4',
    'settings shows each key as it is pressed, and what goes together on one line',
    [await caps('over'), await caps('full'), await caps('back')],
  );
  say(
    await js<boolean>(
      s,
      `(()=>{const x=k=>Math.round(document.querySelector("[data-k='line."+k+"']").getBoundingClientRect().x);return x('mapkey')===x('sync')&&x('pop.cards')===x('over')&&x('over')===x('play')&&x('mapkey')<x('over')&&[...document.querySelectorAll('#keys h3')].map(e=>e.textContent).join()==='Show,The pane,In a window of its own,Vids and wkshts,While a flashcard shows,One press'&&document.documentElement.scrollWidth<=innerWidth})()`,
    ),
    'in groups, in two halves',
  );
  await js(
    s,
    "document.getElementById('keys').previousElementSibling.previousElementSibling.scrollIntoView()",
  );
  await shot(s, 'settings.all');
  await open('over');
  say(
    (await cell('over')) === 'VA' &&
      (await cell('global.over')) === 'None' &&
      (await js<boolean>(s, "document.querySelectorAll('.change').length===1")),
    'a line opens to change its keys, in the app and global',
  );
  await shot(s, 'settings.open');
  await pick('over', 'Z');
  say(
    (await js<string>(s, 'said.textContent')).includes('second letter') &&
      (await cell('over')) === 'Z and ...',
    'one letter waits for the other',
  );
  K(s, '1');
  await calm();
  say(
    (await js<string>(s, 'said.textContent')).includes('comes a letter'),
    'which has to be a letter',
  );
  K(s, 'Q');
  await calm();
  K(s, 'Enter');
  await calm();
  say((await cell('over')) === 'ZQ', 'ZQ');
  await pick('over', 'MM', 'F8');
  say(
    (await cell('over')) === 'MM or F8' && (await caps('mapkey')) === '',
    'two for one thing, taken from what had it',
    await js<string>(s, 'said.textContent'),
  );
  await open('mapkey');
  await js(s, `document.querySelector('[data-k="reset.mapkey"]').click()`);
  await calm();
  say(
    (await caps('mapkey')) === 'M,M' && (await caps('over')) === 'F8',
    'and Reset brings it back',
    [await caps('mapkey'), await caps('over')],
  );
  await pick('back', 'Escape');
  await js(s, "document.querySelector('[data-k=ahead]').click()");
  K(s, 'Backspace');
  await calm();
  say(
    (await cell('back')) === 'Left arrow' && (await cell('ahead')) === 'None',
    'Esc keeps, Backspace empties',
    [await cell('back'), await cell('ahead')],
  );
  await pick('over', 'QQ', 'F8');
  await shot(s, 'settings');
  say(
    (await js<string>(v, "document.getElementById('over').title")).includes(
      '(QQ)',
    ),
    'the button shows the new key',
    await js<string>(v, "document.getElementById('over').title"),
  );
  K(v, 'VA');
  await calm();
  const no = (await st()).on;
  K(v, 'F8');
  await calm();
  say(!no && (await st()).on, 'the new key works and the old one is off');
  K(v, 'QQ');
  await calm();
  say(!(await st()).on, 'and so does the other');
  const f = readOwn<Keys>(
    fs.readFileSync(
      path.join(sure(process.env['STUDY_PANE_LOCAL']), 'keys.json'),
      'utf8',
    ),
  );
  say(same(f['over'], ['Q Q', 'F8']), 'saved', f);
  const back = async (answers: string) => {
    await open(answers);
    await js(
      s,
      `document.querySelector('[data-k="reset.${answers}"]').click()`,
    );
    await calm();
  };
  say(
    !(await js<boolean>(
      s,
      'document.querySelector(\'[data-k="reset.over"]\').disabled',
    )),
    'a key that was changed can be reset',
  );
  await open('full');
  say(
    await js<boolean>(
      s,
      'document.querySelector(\'[data-k="reset.full"]\').disabled',
    ),
    'and only that',
  );
  await back('over');
  say(
    (await caps('over')) === 'V,A' && (await caps('back')) === '\u2190',
    'one is reset by itself',
  );
  await open('back');
  await js(s, 'document.querySelector(\'[data-k="reset.ahead"]\').click()');
  await calm();
  say(
    (await caps('over')) === 'V,A' && (await caps('back')) === '\u2190,\u2192',
    'and the others the same way',
  );
  await js(v, "document.getElementById('window').click()");
  const a3 = sure(
    await until(() => byKind('answers')[0]),
    'the answers window',
  );
  await calm();
  v.close();
  await until(() => v.isDestroyed() && a3.isDestroyed(), 6000);
  say(
    v.isDestroyed() &&
      a3.isDestroyed() &&
      (await js(m, "localStorage.getItem('answers')")) === null,
    'closing the vid closes both',
  );
  t.app.once('will-quit', () => {
    say(
      true,
      'quits; place kept',
      readOwn<Record<string, unknown>>(
        fs.readFileSync(
          path.join(sure(process.env['STUDY_PANE_LOCAL']), 'windows.json'),
          'utf8',
        ),
      )['answers'],
    );
  });
  m.close();
  // what you did last may take it 3 seconds to send (before-quit)
  await until(() => false, 30_000);
  say(false, 'should have quit');
  t.app.exit(1);
};

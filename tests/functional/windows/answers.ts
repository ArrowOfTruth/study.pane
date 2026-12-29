import assert from 'node:assert/strict';
import {screen} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {AnswerPage, Shown} from '../../../apps/shared/page/pane.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, wait, calm, until, byKind, js, shot} = t;
  const T = readOwn<{pages: AnswerPage[]}>(
    fs.readFileSync(
      path.join(
        t.AT,
        'kite.101/agent/lec/ch.18/wkshts/extracurricular.dr.lark/kite.101.ch.18.extracurricular.dr.lark.part.01.wksht.pdf.times.json',
      ),
      'utf8',
    ),
  ).pages;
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
  const vids = u.items.filter(i => i.type === 'vid');
  const key = `kite.101|${sure(vids.find(i => /part 1/i.test(i.title))).id}`;
  await js(m, `pane.open(${JSON.stringify(key)})`);
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  const a = await until(() => byKind('answers')[0]);
  say(!!a, 'answers open with the vid by themselves');
  assert.ok(a, 'the answers window');
  say(true, 'windows', {
    vid: v.getBounds(),
    answers: a.getBounds(),
    screens: screen.getAllDisplays().map(d => d.workArea),
  });
  const inside = async (f: string) => {
    const fr = a.webContents.mainFrame.framesInSubtree.find(x =>
      x.url.startsWith('chrome-extension:'),
    );
    return fr ? fr.executeJavaScript(f).catch(() => null) : null;
  };
  const at = async () =>
    inside(
      "(()=>{const w=document.querySelector('pdf-viewer'); return w&&w.loadState_==='success'?w.viewport.getMostVisiblePage()+1:0})()",
    );
  const seek = async (s: number) =>
    js<number>(v, `document.querySelector('video').currentTime=${s}`);
  const h = async () =>
    js<{h: string; note: string; chips: string; follow: string}>(
      a,
      "({h:document.querySelector('h1').textContent,note:document.querySelector('.note').hidden?'':document.querySelector('.note').textContent,chips:[...document.querySelectorAll('.chips .btn')].map(b=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':'')).join(' '),follow:document.querySelector('.follow').textContent})",
    );
  await until(
    async () =>
      js<boolean>(v, "document.querySelector('video').currentTime>0.5"),
    20_000,
  );
  await until(at, 20_000);
  await js(v, "document.querySelector('video').pause()");
  await seek(30);
  await calm();
  say(
    (await h()).note.startsWith('The wksht has nothing'),
    'title slide: says there is nothing',
    await h(),
  );
  let bad = 0;
  for (const p of T.filter(x => x.at)) {
    const s = (p.at[0] + p.at[1]) / 2;
    await seek(s);
    const ok = await until(async () => (await at()) === p.page, 6000);
    if (!ok) {
      bad++;
      say(false, 'wrong page', {
        want: p.page,
        got: await at(),
        s,
        h: await h(),
      });
    }
  }
  say(!bad, 'every timed page shows at its time', T.filter(p => p.at).length);
  say(true, 'last', await h());
  await shot(a, 'answers');
  await seek(700);
  await until(async () => (await at()) === 5, 5000);
  const F = await h();
  await js(a, "[...document.querySelectorAll('.chips .btn')][2].click()");
  say(
    (await until(async () => (await at()) === 6, 5000)) &&
      (await h()).follow === 'Unfollow the vid' &&
      F.follow === 'Unfollow the vid',
    'picking page 3 shows it and keeps following',
    await h(),
  );
  await seek(703);
  await calm();
  say((await at()) === 6, 'it stays while the vid is still on the same page');
  await seek(1000);
  say(
    await until(async () => (await at()) === 7, 5000),
    'and turns when the vid gets to another',
    await h(),
  );
  await js(a, "document.querySelector('.follow').click()");
  await seek(700);
  await wait(1200);
  say(
    (await at()) === 7 && (await h()).follow === 'Follow the vid',
    'Unfollow the vid stops the pages turning',
    await h(),
  );
  await js(a, "document.querySelector('.follow').click()");
  say(
    (await until(async () => (await at()) === 5, 5000)) &&
      (await h()).follow === 'Unfollow the vid',
    'Follow the vid goes back',
  );
  const blur = async () =>
    js<string>(a, "getComputedStyle(document.querySelector('iframe')).filter");
  const mv = (x: number, y: number, type?: 'mouseLeave') =>
    a.webContents.sendInputEvent({type: type || 'mouseMove', x, y});
  const b0 = await blur();
  await shot(a, 'blurred');
  mv(400, 300);
  await calm();
  const b1 = await blur();
  mv(-1, -1, 'mouseLeave');
  await calm();
  const b2 = await blur();
  say(
    b0.includes('blur') && b1 === 'none' && b2.includes('blur'),
    'blurred, clear under the mouse, blurred again',
    [b0, b1, b2],
  );
  const edge = sure(T.find(p => p.page === 18));
  await seek(edge.at[0] - 2);
  await calm();
  await js(
    v,
    "(()=>{const v=document.querySelector('video');v.playbackRate=1;v.play()})()",
  );
  say(
    await until(async () => (await at()) === 18, 9000),
    'playing over a turn turns the page',
  );
  a.webContents.sendInputEvent({type: 'keyDown', keyCode: 'Space'});
  say(
    await until(
      async () => js<boolean>(v, "document.querySelector('video').paused"),
      4000,
    ),
    'Space in the answers window pauses the vid',
  );
  const t0 = await js<number>(v, "document.querySelector('video').currentTime");
  a.webContents.sendInputEvent({type: 'keyDown', keyCode: 'Right'});
  await calm();
  say(
    Math.abs(
      (await js<number>(v, "document.querySelector('video').currentTime")) -
        t0 -
        10,
    ) < 1.5,
    'right arrow there skips 10 seconds',
  );
  a.close();
  await until(() => a.isDestroyed());
  await calm();
  say(
    (await js<string>(v, "localStorage.getItem('answers')")) === 'closed' &&
      !v.isDestroyed(),
    'closing the answers is remembered, and the vid stays',
  );
  const p2 = `kite.101|${sure(vids.find(i => /part 2/i.test(i.title))).id}`;
  await js(m, `pane.open(${JSON.stringify(p2)})`);
  const v2 = sure(
    await until(() => byKind('vid').find(w => w !== v)),
    'the vid window',
  );
  await until(
    async () =>
      js<boolean>(v2, "document.querySelector('video').currentTime>0.3"),
    15_000,
  );
  await calm();
  say(byKind('answers').length === 0, 'so the next vid opens without them');
  await js(
    v2,
    "[...document.querySelectorAll('#links button')].find(b=>b.textContent==='Answers window').click()",
  );
  const a2 = sure(
    await until(() => byKind('answers')[0]),
    'the answers window',
  );
  say(
    !!a2,
    'the Answers button brings them back',
    await js(v2, "localStorage.getItem('answers')"),
  );
  await calm();
  v2.close();
  await until(() => a2.isDestroyed(), 6000);
  await calm();
  say(
    a2.isDestroyed() &&
      (await js(v, "localStorage.getItem('answers')")) === null,
    'closing the vid closes its answers, and they open again next time',
  );
  const lab = sure(
    V.courses
      .find(c => c.code === 'kite.101')
      ?.groups.flatMap(g => g.units)
      .find(x => x.scope === 'ex.40'),
  ).items.find(i => i.type === 'vid' && i.file);
  await js(m, `pane.open(${JSON.stringify(`kite.101|${sure(lab).id}`)})`);
  const v3 = sure(
    await until(() => byKind('vid').find(w => w !== v)),
    'the vid window',
  );
  await until(
    async () =>
      js<boolean>(
        v3,
        "!!document.querySelector('h1').textContent&&document.querySelector('h1').textContent!==''",
      ),
    8000,
  );
  await calm();
  say(
    !(await js<boolean>(
      v3,
      "[...document.querySelectorAll('#links button')].some(b=>b.textContent==='Answers window')",
    )) && byKind('answers').length === 0,
    'a vid with no wksht has no Answers button',
  );
  await shot(v, 'vid');
  t.app.once('will-quit', () => say(true, 'and with it the pane'));
  m.close();
  // what you did last may take it 3 seconds to send (before-quit)
  await until(() => false, 30_000);
  say(false, 'should have quit');
  t.app.exit(1);
};

// five formats at once, tracking, closing question, second start
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Shown} from '../../../apps/shared/page/pane.ts';
import {shell} from 'electron';
import type {BrowserWindow} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, wait, calm, until, byKind, js, shot, J, wins} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const V = await js<Shown>(m, 'pane.view(false)');
  say(
    V.courses.length === 6,
    'all six courses listed',
    V.courses.map(c => c.groups.length),
  );
  const pick: Record<string, [string, string]> = {
    'h264+opus': ['ex.27', 'quiz'],
    av1: ['ex.42', 'Cutting the Spars'],
    'h264+aac': ['ex.32', 'Flat'],
    'vp9 10bit': ['ex.40', 'Mending'],
    vp9: ['ch.18', 'part 1'],
  };
  const keys: Record<string, string> = {};
  const all = sure(V.courses.find(c => c.code === 'kite.101')).groups.flatMap(
    g => g.units,
  );
  for (const [k, [s, n]] of Object.entries(pick)) {
    const u = sure(all.find(x => x.scope === s));
    const i = u.items.find(
      x => x.type === 'vid' && x.title.toLowerCase().includes(n.toLowerCase()),
    );
    if (!i) {
      say(
        false,
        `no vid for ${k}`,
        u.items.filter(x => x.type === 'vid').map(x => x.title),
      );
      continue;
    }
    keys[k] = `kite.101|${i.id}`;
    await js(m, `pane.open(${JSON.stringify(keys[k])})`);
  }
  await until(() => byKind('vid').length === 5);
  say(
    byKind('vid').length === 5,
    'vid windows open at once',
    byKind('vid').length,
  );
  const W: Record<string, BrowserWindow> = {};
  for (const [k, key] of Object.entries(keys)) {
    const w = sure(
      byKind('vid').find(x => x.item && `kite.101|${x.item.id}` === key),
    );
    W[k] = w;
    const ok = await until(
      async () =>
        js<boolean>(w, "document.querySelector('video').currentTime>1"),
      20_000,
    );
    const s = await js<{
      t: number;
      h: number;
      err: number | null;
      fr: number;
      au: number;
    }>(
      w,
      "(()=>{const v=document.querySelector('video');return {t:+v.currentTime.toFixed(1),h:v.videoHeight,err:v.error&&v.error.message,fr:v.getVideoPlaybackQuality().totalVideoFrames,au:v.webkitAudioDecodedByteCount}})()",
    );
    say(!!ok && s.h > 0 && s.au > 0, `plays ${k}`, s);
  }
  await js(m, `pane.open(${JSON.stringify(keys['vp9'])})`);
  await calm();
  say(byKind('vid').length === 5, 'opening a vid again reuses its window');
  const c = t.spawn();
  const code = await Promise.race([
    new Promise(resolve => {
      c.on('exit', resolve);
    }),
    wait(9000).then(() => 'still running'),
  ]);
  say(code === 0 && t.second() === 1, 'second start hands over to the first', {
    code,
    second: t.second(),
  });
  // skipping to the end isn't watching
  const a = sure(W['h264+aac']);
  await js(
    a,
    "(()=>{const v=document.querySelector('video');v.currentTime=v.duration*0.96})()",
  );
  await wait(2500);
  t.clearAsked();
  a.close();
  await until(() => a.isDestroyed());
  say(t.asked().length === 0, 'skipping ahead: closes without asking');
  // really play the short one, fast
  const w = sure(W['vp9 10bit']);
  for (const k of ['h264+opus', 'av1', 'vp9']) {
    await js(sure(W[k]), "document.querySelector('video').pause()");
  }
  await js(w, "document.querySelector('video').currentTime=0");
  await calm();
  await js(w, "document.querySelector('video').playbackRate=12");
  await until(
    async () =>
      js<boolean>(
        w,
        "(()=>{const v=document.querySelector('video');return v.currentTime>v.duration*0.93||v.ended})()",
      ),
    45_000,
  );
  await js(w, "document.querySelector('video').pause()");
  await calm();
  t.clearAsked();
  t.answer(2, 0);
  w.close();
  await until(() => t.asked().length === 1, 4000);
  await calm();
  say(
    t.asked().length === 1 && !w.isDestroyed(),
    'asks at 90%, and Keep watching keeps it open',
    t.asked()[0]?.detail,
  );
  w.close();
  await until(() => w.isDestroyed(), 4000);
  say(w.isDestroyed(), 'then closes');
  let d = J('kite.101');
  const it = d && d.items[sure(sure(keys['vp9 10bit']).split('|')[1])];
  say(
    !!(it && it.done),
    'marked finished in the file',
    it && {done: it.done, at: it.at, pieces: sure(it.watched).length},
  );
  say(d && d.log.length >= 1, 'sitting logged', d && d.log);
  await shot(m, 'main');
  await shot(sure(W['vp9']), 'vid');
  // closing the pane saves the rest
  await js(sure(W['vp9']), "document.querySelector('video').currentTime=1500");
  await wait(1500);
  await js(sure(W['vp9']), "document.querySelector('video').play()");
  await wait(2500);
  t.answer(1, 1, 1);
  // a vid that isn't saved opens in the browser, at the time asked for
  const went: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async u => {
    went.push(u);
  };
  const listed = await js<Shown>(m, 'pane.view(false)');
  const far = sure(
    listed.courses
      .flatMap(course =>
        course.groups.flatMap(g =>
          g.units.flatMap(u => u.items.map(i => ({c: course, i}))),
        ),
      )
      .find(
        x => x.i.type === 'vid' && !x.i.file && /^vid:[\w-]{11}$/.test(x.i.id),
      ),
    'a vid with no saved copy',
  );
  await js(m, `pane.open('${far.c.code}|${far.i.id}',{at:90})`);
  say(
    !!(await until(() => went.length)) &&
      went[0] === `https://www.youtube.com/watch?v=${far.i.id.slice(4)}&t=90s`,
    'a vid with no saved copy opens in the browser, at the time asked for',
    went,
  );
  t.app.once('will-quit', () => {
    d = J('kite.101');
    const s = sure(d).items[sure(sure(keys['vp9']).split('|')[1])];
    say(
      s && (s.at ?? 0) > 1500 && (s.at ?? 0) < 1510,
      'closing the pane saved the spot',
      s && s.at,
    );
    say(wins().length === 0, 'every window closed', wins().length);
  });
  m.close();
};

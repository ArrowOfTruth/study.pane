import {ipcMain} from 'electron';

export const run = async t => {
  const {say, calm, until, byKind, js, shot, wins, app} = t;
  const K = 'kite.101|vid:madeup01801';
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await js(m, `pane.open('${K}')`);
  const v = await until(() => byKind('vid')[0]);
  await until(() => js(v, '!!info&&v.duration>0').catch(() => 0));
  const a = await until(() => byKind('answers')[0]);
  await until(() => js(a, '!!sheet.info').catch(() => 0));
  const seek = async s => {
    await js(
      v,
      `new Promise(r=>{v.addEventListener('seeked',()=>setTimeout(r,150),{once:true});v.currentTime=${s}})`,
    );
  };
  const S = (w, n = 'sheet') =>
    js(
      w,
      `({mode:${n}.mode,h1:${n}.h1.textContent,page:${n}.papers[${n}.mode].page,none:${n}.none.hidden?'':${n}.none.textContent,off:Object.values(${n}.papers).map(p=>p.frame.classList.contains('off')),on:[...${n}.strip.children].findIndex(b=>b.getAttribute('aria-pressed')==='true')})`,
    );
  const seen = async (w, load) => {
    for (const f of w.webContents.mainFrame.framesInSubtree.filter(x =>
      x.url.startsWith('chrome-extension:'),
    )) {
      const r = await f
        .executeJavaScript(
          `(e=>String(e?.originalUrl).includes('?${load}#')&&e.loadState_==='success'?e.viewport.getMostVisiblePage()+1:0)(document.querySelector('pdf-viewer'))`,
        )
        .catch(() => 0);
      if (r) return r;
    }
    return 0;
  };
  const at = async (w, n, mode, p) =>
    !!(await until(
      async () =>
        (await seen(w, await js(w, `${n}.papers.${mode}.load`))) === p,
      12_000,
    ));
  const info = await js(a, 'sheet.info');
  say(
    info.slides.length === 11 && info.pages.length === 21,
    '11 slides, 21 answer pages',
  );
  say(!(await js(a, 'sheet.seg.hidden')), 'the switch shows');
  await seek(900);
  let s = await S(a);
  const ansPage = s.page;
  say(s.mode === 'answers', 'starts on answers', s);
  await until(() => at(a, 'sheet', 'answers', ansPage));
  await js(a, 'sheet.seg.children[1].click()');
  s = await S(a);
  say(
    s.mode === 'slides' &&
      s.h1.startsWith('Slide 03') &&
      s.page === 2 &&
      s.on === 1,
    'slides: the one on screen',
    s,
  );
  say(await at(a, 'sheet', 'slides', 2), 'its page shows in the PDF');
  await calm();
  await shot(a, 'slides');
  const bad = [];
  for (const x of info.slides) {
    await seek(x.at[0] + 5);
    s = await S(a);
    if (s.h1 !== x.label || s.page !== x.page || s.none) bad.push([x, s]);
  }
  say(!bad.length, 'every slide follows the vid', bad);
  say(await at(a, 'sheet', 'slides', 11), 'PDF at the last one');
  await seek(30);
  s = await S(a);
  say(
    s.none.startsWith('Nothing to show') && s.off[1],
    'a slide with no page says so',
    s,
  );
  await shot(a, 'none');
  await js(a, 'sheet.strip.children[5].click()');
  say(
    !!(await until(
      async () =>
        Math.abs((await js(v, 'v.currentTime')) - info.slides[5].at[0]) < 1,
    )),
    'clicking a number moves the vid',
  );
  say(
    !!(await until(async () => (await S(a)).page === 6, 5000)),
    'and the slide follows',
  );
  await seek(info.slides[5].at[0] + 60);
  await js(a, 'sheet.hit.click()');
  say(
    !!(await until(
      async () =>
        Math.abs((await js(v, 'v.currentTime')) - info.slides[5].at[0]) < 1,
    )),
    'clicking the slide goes to its start',
  );
  say(await js(v, 'v.paused'), 'the vid stays paused');
  await js(a, 'sheet.button.click()');
  await seek(200);
  s = await S(a);
  say(s.page === 6, 'unfollowed: stays');
  await js(a, 'sheet.flip()');
  s = await S(a);
  say(
    s.mode === 'answers' && s.h1 === info.slides[5].label,
    'unfollowed: switching keeps the slide',
    s,
  );
  await js(a, 'sheet.flip()');
  await js(a, 'sheet.strip.children[2].click()');
  await calm();
  s = await S(a);
  say(s.page === 3, 'unfollowed: a number shows it', s);
  await js(a, 'sheet.button.click()');
  await seek(900);
  s = await S(a);
  say(s.page === 2, 'follows again', s);
  a.webContents.sendInputEvent({type: 'keyDown', keyCode: 'VS'});
  a.webContents.sendInputEvent({type: 'keyUp', keyCode: 'VS'});
  await calm();
  s = await S(a);
  say(
    s.mode === 'answers' && s.page === ansPage,
    'VS in the answers window',
    s,
  );
  say(await at(a, 'sheet', 'answers', ansPage), 'answers PDF at its page');
  await js(v, "act('slides')");
  await calm();
  say((await S(a)).mode === 'slides', 'S in the vid turns the answers window');
  await js(v, 'toggleSheet()');
  await js(v, "act('slides')");
  await calm();
  s = await S(v);
  say(
    s.mode === 'slides' && s.page === 2 && (await S(a)).mode === 'slides',
    'over the vid: S switches that one',
    s,
  );
  say(await at(v, 'sheet', 'slides', 2), 'its PDF shows the page');
  await shot(v, 'over');
  await js(v, 'sheet.strip.children[0].click()');
  await calm();
  say(
    Math.abs((await js(v, 'v.currentTime')) - info.slides[0].at[0]) < 1 &&
      (await S(v)).page === 1,
    'over the vid: a number moves it',
  );
  await js(v, 'toggleSheet()');
  await calm();
  await shot(v, 'vid');
  const an = [];
  for (const w of wins()) {
    an.push(
      await js(
        w,
        "document.getAnimations().length+[...document.querySelectorAll('*')].filter(e=>{const c=getComputedStyle(e);return c.transitionDuration!=='0s'||c.animationName!=='none'}).length",
      ),
    );
  }
  say(
    an.every(x => Number(x) === 0),
    'nothing animated',
    an,
  );
  // one slide with more pages than the first eight letters
  ipcMain.removeHandler('answers');
  ipcMain.handle('answers', () => ({
    ...info,
    slides: Array.from({length: 28}, () => ({...info.slides[0]})),
  }));
  const buttons = await js(
    a,
    `sheet.start('${K}').then(()=>[...sheet.strip.children].map(b=>b.textContent))`,
  );
  const letters = [...'abcdefghijklmnopqrstuvwxyz', 'aa', 'ab'];
  say(
    buttons.join(',') === letters.map(x => `02${x}`).join(','),
    'each page of one slide gets the next letter, however many',
    buttons,
  );
  app.exit(0);
};

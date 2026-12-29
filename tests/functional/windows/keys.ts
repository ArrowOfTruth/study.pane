// the same keys in every window, the answers over a wksht, and unblurring them
// from the vid
import {globalShortcut} from 'electron';

export const run = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const V = await js(m, 'pane.view(false)');
  const u = V.courses
    .find(c => c.code === 'kite.101')
    .groups.flatMap(g => g.units)
    .find(x => x.scope === 'ch.18');
  const vid = u.items.find(i => i.type === 'vid' && /part 1/i.test(i.title));
  const sheet = u.items.find(i => i.of === vid.id);
  const K = async (w, k) => {
    w.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    w.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  const viewers = w =>
    w.webContents.mainFrame.framesInSubtree.filter(f =>
      f.url.startsWith('chrome-extension:'),
    );
  const look = async w =>
    (
      await Promise.all(
        viewers(w).map(f =>
          f
            .executeJavaScript(
              "(()=>{const v=document.querySelector('pdf-viewer');return v&&v.loadState_==='success'?{f:String(v.originalUrl).split('/').pop().split('?')[0],page:v.viewport.getMostVisiblePage()+1,fit:v.viewport.fittingType,bars:getComputedStyle(v.shadowRoot.querySelector('#toolbar')).display!=='none',ro:[v.viewport.getPageScreenRect(v.viewport.getMostVisiblePage())].map(r=>[r.x,r.y,r.width,r.height].map(Math.round))[0]}:null})()",
            )
            .catch(() => null),
        ),
      )
    ).filter(Boolean);
  const answers = async w =>
    (await look(w)).find(x => x.f.endsWith('answers.pdf'));
  const wk = async w => (await look(w)).find(x => x.f.endsWith('wksht.pdf'));
  const turn = (w, re, p) =>
    Promise.all(
      viewers(w).map(f =>
        f
          .executeJavaScript(
            `(()=>{const v=document.querySelector('pdf-viewer');if(v&&${re}.test(v.originalUrl))v.viewport.fitToPage({page:${p - 1}})})()`,
          )
          .catch(() => {}),
      ),
    );
  const over = w =>
    js(w, "!document.getElementById('answers').classList.contains('off')");
  // a txtbk wksht, with no vid open
  await js(m, "pane.open('kite.101|wksht:ch.18:hale')");
  const b = await until(() => byKind('pages')[0]);
  await until(() => wk(b));
  await calm();
  say(
    !(await js(b, "document.getElementById('over').hidden")) &&
      /\(VA\)/.test(await js(b, "document.getElementById('over').title")),
    'a wksht has an Answers button, with its key',
    await js(b, "document.getElementById('over').title"),
  );
  await turn(b, String.raw`/wksht\.pdf/`, 37);
  await calm();
  await shot(b, 'wksht');
  await K(b, 'VA');
  let x = await until(async () => {
    const a = await answers(b);
    return a && a.page === 37 && (await over(b)) && a;
  }, 12_000);
  say(!!x, 'VA shows its answers, on the same page', x);
  await calm();
  await shot(b, 'wksht.answers');
  say(
    (await js(
      b,
      "getComputedStyle(document.getElementById('answers')).filter",
    )) === 'none',
    'not blurred',
  );
  const r = await js(
    b,
    "['.stage','#answers'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round).join()})",
  );
  say(r[0] === r[1], 'they cover the wksht, not the bar', r);
  await K(b, 'VA');
  say(
    !(await over(b)) && (await wk(b)).page === 37,
    'VA puts them away, and the wksht is where it was',
  );
  await turn(b, String.raw`/wksht\.pdf/`, 41);
  await js(b, "document.getElementById('over').click()");
  say(
    !!(await until(
      async () => (await over(b)) && (await answers(b)).page === 41,
      8000,
    )),
    'the button shows them again, on the page you went to',
  );
  await K(b, 'FS', 1600);
  x = await look(b);
  say(
    b.isFullScreen() && x.length === 2 && x.every(q => !q.bars),
    'FS: full screen, with the answers up',
    x,
  );
  await shot(b, 'wksht.full');
  await K(b, 'Escape');
  say(!(await over(b)) && b.isFullScreen(), 'Esc puts the answers away first');
  await K(b, 'Escape', 1300);
  say(!b.isFullScreen(), 'then leaves full screen');
  await K(b, 'F11', 1300);
  say(b.isFullScreen(), 'F11 works as well');
  await K(b, 'FS', 1300);
  say(!b.isFullScreen(), 'FS leaves it');
  x = await wk(b);
  say(x.page === 41 && x.bars, 'the wksht is as it was', x);
  await K(b, 'VU');
  await K(b, 'Space');
  say(
    byKind('vid').length === 0 && !b.isDestroyed(),
    "the vid's keys do nothing with no vid open",
  );
  // the other windows
  await K(m, 'FS', 900);
  say(m.isFullScreen(), 'FS in the main window');
  await K(m, 'FS', 900);
  say(!m.isFullScreen(), 'and back');
  await js(
    m,
    "pane.view().then(v=>{const n=v.courses.find(c=>c.code==='kite.101').links.findIndex(l=>/map/i.test(l.label));return pane.link('kite.101',null,n)})",
  );
  const c = await until(() => byKind('map')[0]);
  await until(() => js(c, "!!document.getElementById('q')").catch(() => 0));
  await calm();
  await K(c, 'FS', 900);
  say(c.isFullScreen(), 'FS in the course map');
  await K(c, 'Escape', 900);
  say(!c.isFullScreen(), 'Esc leaves it');
  // a hidden page hears nothing about focus
  c.webContents.debugger.attach();
  await c.webContents.debugger.sendCommand(
    'Emulation.setFocusEmulationEnabled',
    {enabled: true},
  );
  await js(c, "document.getElementById('q').focus()");
  await calm();
  say(c.typing === true, "it knows you're typing in the map's search box");
  await K(c, 'FS', 900);
  say(!c.isFullScreen(), 'so FS there is two letters');
  await js(c, "document.getElementById('q').blur()");
  await calm();
  say(!c.typing, 'and not after');
  c.close();
  // the vid, its answers window, and its wksht
  await js(m, "localStorage.setItem('answers','closed')");
  await js(m, `pane.open('kite.101|${vid.id}')`);
  const v = await until(() => byKind('vid')[0]);
  await until(() =>
    js(
      v,
      "!!info&&document.querySelector('video').readyState>2&&!!document.getElementById('clear')",
    ).catch(() => 0),
  );
  await js(v, 'jump(1500)');
  await calm();
  const paused = () => js(v, "document.querySelector('video').paused");
  const at = () => js(v, "document.querySelector('video').currentTime");
  const blur = w =>
    js(w, "getComputedStyle(document.querySelector('.sheet iframe')).filter");
  const label = w =>
    js(
      w,
      "[...document.querySelectorAll('button')].find(b=>/^(Unb|B)lur/.test(b.textContent)).textContent",
    );
  say(
    (await js(v, "document.getElementById('clear').title")).endsWith('VU)'),
    'the vid has an Unblur button, with its key',
  );
  await K(v, 'VU');
  const a = await until(() => byKind('answers')[0]);
  say(
    !!a && !!(await until(async () => (await blur(a)) === 'none', 4000)),
    'VU with no answers open opens them, unblurred',
  );
  say(
    !!(await until(() => answers(a), 12_000)) && (await paused()),
    'the vid stays paused',
  );
  say(
    (await label(a)) === 'Blur' && (await label(v)) === 'Blur answers',
    'both buttons say so',
    [await label(a), await label(v)],
  );
  await shot(a, 'unblurred');
  await K(v, 'VU');
  say(
    /blur/.test(await blur(a)) && (await label(a)) === 'Unblur',
    'VU again, in the vid, blurs them',
  );
  await js(v, "document.getElementById('clear').click()");
  await calm();
  say((await blur(a)) === 'none', 'so does the button');
  await K(a, 'VU');
  say(/blur/.test(await blur(a)), 'and VU in the answers window');
  await js(v, 'jump(1600)');
  await K(v, 'VU');
  await js(v, 'jump(2400)');
  await calm();
  say((await blur(a)) === 'none', 'they stay unblurred as the pages turn');
  await K(v, 'VA');
  say(
    /blur/.test(await blur(a)) && !(await js(v, 'sheetOn')),
    'VA does the same there, and puts nothing over the vid',
  );
  await K(v, 'VA');
  say((await blur(a)) === 'none', 'and back');
  a.close();
  await until(() => a.isDestroyed());
  await calm();
  say(
    (await label(v)) === 'Unblur answers',
    'closing them starts over, blurred',
  );
  await js(m, `pane.open('kite.101|${sheet.id}')`);
  const w = await until(() => byKind('pages').find(p => p !== b));
  await until(() => wk(w));
  await calm();
  await turn(w, String.raw`/wksht\.pdf/`, 5);
  await K(w, 'VA');
  say(
    !!(await until(
      async () => (await over(w)) && (await answers(w))?.page === 5,
      12_000,
    )),
    "a vid's wksht shows its answers the same way",
  );
  await K(w, 'Escape');
  say(!(await over(w)), 'Esc puts them away');
  await K(w, 'Space');
  say(
    !!(await until(async () => !(await paused()), 3000)),
    "Space in the vid's wksht plays the vid",
  );
  await K(w, 'Space');
  say(!!(await until(paused, 3000)), 'and pauses it');
  await K(w, '>');
  say(
    (await js(v, "document.querySelector('video').playbackRate")) > 1,
    'and > makes it faster',
  );
  await K(w, '<');
  const t1 = await at();
  await K(w, 'Right');
  say((await at()) === t1, 'the arrows are left for its pages');
  await K(w, 'VU');
  const a2 = await until(() => byKind('answers')[0]);
  say(
    !!a2 && !!(await until(async () => (await blur(a2)) === 'none', 4000)),
    "VU in the wksht unblurs the vid's answers",
  );
  await K(w, 'VA', 600);
  say(
    /blur/.test(await blur(a2)) && !(await over(w)),
    'and with them open, VA in the wksht works on them too, not over the wksht',
  );
  await K(w, 'VA', 600);
  await K(b, '>');
  say(
    (await js(v, "document.querySelector('video').playbackRate")) > 1,
    '> in another window reaches the vid you used last',
  );
  await K(b, '<');
  await K(b, 'Space', 600);
  say(await paused(), 'but Space there goes down a page');
  await K(a2, 'FS', 900);
  say(
    a2.isFullScreen() && !v.isFullScreen(),
    'FS in the answers window is for that window',
  );
  await K(a2, 'F11', 900);
  say(!a2.isFullScreen(), 'F11 leaves it');
  await K(v, 'F11', 900);
  say(v.isFullScreen(), 'F11 in the vid');
  await K(v, 'FS', 900);
  say(!v.isFullScreen(), 'FS leaves it');
  // a global hotkey, as Windows would call it (hotkeys.ts presses the real one)
  const real = globalShortcut.register;
  const took = {};
  globalShortcut.register = function register(k, f) {
    took[k] = f;
    return real.call(this, k, f);
  };
  await js(
    m,
    "pane.keys().then(k=>pane.setKeys({...k,'global.clear':['Ctrl+Alt+F19']}))",
  );
  const c0 = await label(a2);
  /* not the blur itself: it's off while the real mouse is over the window */ say(
    typeof took['Ctrl+Alt+F19'] === 'function',
    'Unblur can be a global hotkey',
  );
  took['Ctrl+Alt+F19']?.();
  say(
    !!(await until(async () => (await label(a2)) !== c0, 3000)),
    'and it works on the vid used last',
  );
  await js(m, "localStorage.removeItem('answers')");
  // after the first letter, a bar says what can follow, in any window, and it
  // goes with the second one, Esc, or a click
  const bar = win =>
    js(
      win,
      String.raw`document.getElementById('which')?.innerText.replace(/\s+/g,' ')||''`,
    );
  const one = async (win, k) => {
    for (const type of ['keyDown', 'keyUp']) {
      win.webContents.sendInputEvent({type, keyCode: k});
    }
    await calm();
  };
  await one(m, 'f');
  let b1 = await bar(m);
  say(
    b1.startsWith('F then ') &&
      /F Flashcards/.test(b1) &&
      /S Full screen/.test(b1) &&
      /O Fold the parts/.test(b1) &&
      !/Bar of/.test(b1),
    'F: the bar says what can follow',
    b1,
  );
  say(
    await js(
      m,
      "(()=>{const e=document.getElementById('which'),r=e.getBoundingClientRect();return getComputedStyle(e).position==='fixed'&&r.bottom<innerHeight&&r.left>=0&&r.right<=innerWidth&&!e.getAnimations().length})()",
    ),
    'along the bottom, all of it on the window',
  );
  await shot(m, 'which');
  await t.wait(1500);
  say((await bar(m)) === b1, 'it waits as long as you need');
  await one(m, 'Escape');
  say(!(await bar(m)) && !m.isFullScreen(), 'Esc lets go');
  await one(m, 'f');
  await one(m, 'q');
  say(!(await bar(m)), 'so does a letter that is nothing');
  await one(m, 'g');
  m.webContents.sendInputEvent({
    type: 'mouseDown',
    x: 4,
    y: 4,
    button: 'left',
    clickCount: 1,
  });
  m.webContents.sendInputEvent({
    type: 'mouseUp',
    x: 4,
    y: 4,
    button: 'left',
    clickCount: 1,
  });
  await calm();
  say(!(await bar(m)), 'and a click');
  await one(v, 'v');
  b1 = await bar(v);
  say(/C Captions/.test(b1) && /A Answers/.test(b1), 'V in the vid', b1);
  await shot(v, 'which.vid');
  await one(v, 'Escape');
  say(!(await bar(v)) && !v.isDestroyed(), 'Esc there');
  await one(b, 'h');
  say(/H Highlight/.test(await bar(b)), 'over a book too', await bar(b));
  await shot(b, 'which.book');
  await one(b, 'Escape');
  await one(m, 'h');
  say(!(await bar(m)), 'H is nothing in the main window');
  await one(m, 'z');
  say(!(await bar(m)), 'nor is Z with no flashcard');
  // what a window can't do goes to the main one
  await js(m, "tools.open('calendar')");
  await K(v, 'MM');
  say(
    !!(await until(() => js(m, "it.tab==='concept.map'"), 4000)),
    'MM in the vid shows the concept map in the main window',
  );
  await js(m, "tools.open('calendar')");
  // XX closes everything, but not one X, and not while you type
  const app = t.app;
  let gone = false;
  app.once('will-quit', () => {
    gone = true;
    say(true, 'XX, in the vid, closes the whole pane');
  });
  await js(v, "said.open(true);document.querySelector('#words input').focus()");
  await calm();
  if (v.typing) {
    v.webContents.sendInputEvent({type: 'keyDown', keyCode: 'x'});
    v.webContents.sendInputEvent({type: 'keyDown', keyCode: 'x'});
    await t.wait(700);
  }
  say(!gone, 'typing it does nothing');
  await js(v, 'document.activeElement.blur();said.open(false)');
  await calm();
  v.webContents.sendInputEvent({type: 'keyDown', keyCode: 'x'});
  v.webContents.sendInputEvent({
    type: 'keyDown',
    keyCode: 'x',
    modifiers: ['isAutoRepeat'],
  });
  await t.wait(500);
  say(!gone, 'holding X is one press');
  await one(v, 'x');
  await t.wait(4000);
  say(false, 'should have quit');
  app.exit(1);
};

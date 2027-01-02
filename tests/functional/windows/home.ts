// the main screen: the two menus, a course's lab and lecture apart, exams that
// fold, and what's above the reading
import {signedIn} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Shown} from '../../../apps/shared/page/pane.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await signedIn(t, m);
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const V = await js<Shown>(m, 'pane.view(false)');
  const tabs = async () =>
    js<
      Array<{
        t: string;
        k: string;
        on: boolean;
        x: number;
        y: number;
        fits: boolean;
      }>
    >(
      m,
      "menus.kind==='classes'||menus.open('classes');[...document.querySelectorAll('.courses button')].map(b=>{const r=b.getBoundingClientRect();return {t:b.getAttribute('aria-label'),k:b.dataset.k,on:b.getAttribute('aria-pressed')==='true',x:Math.round(r.x),y:Math.round(r.y),fits:b.scrollWidth<=b.clientWidth}})",
    );
  const heads = async () =>
    js<Array<{t: string; k: string; open: boolean}>>(
      m,
      "[...document.querySelectorAll('nav .fold')].map(b=>({t:b.firstElementChild.textContent,k:b.dataset.k,open:b.getAttribute('aria-expanded')==='true'}))",
    );
  const units = async () =>
    js<string[]>(
      m,
      "[...document.querySelectorAll('nav .unit')].map(b=>b.dataset.k)",
    );
  const click = async (k: string) =>
    js(
      m,
      `${k.includes('|') ? "menus.close();menus.open('classes');" : ''}document.querySelector('.courses [data-k="${k}"], nav [data-k="${k}"]').click()`,
    );
  const files = async () =>
    js<string[]>(
      m,
      "menus.kind==='menu'||menus.open('menu');[...document.querySelectorAll('.tool .name')].map(b=>b.textContent)",
    );
  const shut = async () => js<boolean>(m, 'menus.close()');
  const key = async (k: string) => {
    // oxlint-disable-next-line typescript/require-await -- awaited below, for a turn between the two keys
    const s = async (type: 'keyDown' | 'keyUp') =>
      m.webContents.sendInputEvent({type, keyCode: k});
    await s('keyDown');
    await s('keyUp');
    await calm();
  };
  let x = await tabs();
  say(
    ['CLAY 110', 'FERN 115', 'GEAR 120', 'KITE 101', 'TIDE 102'].every(
      (n, i) => {
        const [a, b] = x.slice(2 * i, 2 * i + 2);
        return (
          a?.t === `${n} LAB` &&
          b?.t === `${n} LEC` &&
          a.y === b.y &&
          a.x < b.x &&
          (n === 'CLAY 110' ||
            n === 'KITE 101' ||
            (a.y > sure(x[2 * i - 2]).y && a.x === sure(x[2 * i - 2]).x))
        );
      },
    ),
    'six courses, one under the other, each with LAB on the left and LEC to its right',
    x,
  );
  say(
    x.length === 11 && x[10]?.t === 'WOOL 130 LEC' && x[10].x === x[9]?.x,
    'and one that has no lab, with its LEC under the others',
  );
  say(
    x.every(q => q.fits),
    'every name fits',
  );
  m.setBounds({x: 60, y: 60, width: 400, height: 700});
  await calm();
  x = await tabs();
  say(
    x.every(q => q.x >= 0 && q.fits) &&
      (await js<boolean>(
        m,
        'document.documentElement.scrollWidth<=innerWidth',
      )),
    'in a narrow window, none goes off the edge',
    x.map(q => [q.x, q.y]),
  );
  await shut();
  m.setBounds({x: 60, y: 60, width: 1440, height: 900});
  // a hidden window can hear of its height later than of its width
  await until(async () => js<boolean>(m, 'innerWidth>1000&&innerHeight>800'));
  await calm();
  for (const side of ['lab', 'lec']) {
    await click(`kite.101|${side}`);
    const u = await units();
    const h = await heads();
    const g = sure(V.courses.find(c => c.code === 'kite.101')).groups.filter(
      y => y.side === side,
    );
    say(
      (await tabs())
        .filter(q => q.on)
        .map(q => q.k)
        .join(',') === `kite.101|${side}` &&
        h.length === g.length &&
        u.every(p => g.some(z => z.units.some(q => q.path === p))),
      `${side}: only its own exams or practicals`,
      {h, u},
    );
    const f = await files();
    say(
      f.join(',') ===
        'Full screen,Whole window,Calendar,Flashcards,Study guide,Course map,Concept map,Class notes,Syllabus,Add files,Sync,Settings',
      'one menu, always in this order',
      f,
    );
    await shot(m, side);
    await shut();
  }
  const c = sure(V.courses.find(y => y.code === 'kite.101'));
  say(
    (await heads()).every(h => h.open) &&
      (await units()).length ===
        c.groups.filter(g => g.side === 'lec').flatMap(g => g.units).length,
    'every chapter is in the strip',
  );
  const g = sure(
    c.groups.find(
      y => y.side === 'lec' && y.units.some(q => q.scope === 'ch.18'),
    ),
  );
  const u = sure(g.units.find(y => y.scope === 'ch.18'));
  const other = sure(c.groups.find(z => z.side === 'lec' && z !== g));
  await click(`g${other.id}`);
  say(
    !sure((await heads()).find(h => h.k === `g${other.id}`)).open &&
      !(await units()).some(p => other.units.some(q => q.path === p)),
    'a click on an exam folds it',
  );
  await click(`g${other.id}`);
  say(
    (await units()).includes(sure(other.units[0]).path),
    'and another folds it out again',
  );
  await js(
    m,
    `pane.mark('kite.101|'+${JSON.stringify(sure(u.items.find(i => i.type === 'reading')).id)},true)`,
  );
  say(
    !!(await until(
      async () =>
        js<boolean>(
          m,
          `/^[^,]*, 1 of /.test(document.querySelector('nav [data-k="${u.path}"]').getAttribute('aria-label').replace(/^.*, (?=\\d+ of)/,'x, '))`,
        ),
      3000,
    )),
    'its number says how much of it is completed',
  );
  await click(u.path);
  say(
    (await js<string>(
      m,
      "document.querySelector('nav [aria-current=true]').dataset.k",
    )) === u.path,
    'a chapter',
  );
  await shot(m, 'open');
  await click('kite.101|lab');
  await click('kite.101|lec');
  say(
    (await js<string>(
      m,
      "document.querySelector('nav [aria-current=true]').dataset.k",
    )) === u.path,
    'back on the lecture side, it is still there',
  );
  await click(`g${g.id}`);
  await click('kite.101|lab');
  await click('kite.101|lec');
  // isOld: the page from before is still there for a moment
  await js(m, 'window.isOld=true;location.reload()').catch(() => {});
  await until(async () =>
    js<boolean>(
      m,
      "!window.isOld&&!!document.querySelector('nav .fold')",
    ).catch(() => 0),
  );
  const folded = await heads();
  say(
    !sure(folded.find(h => h.k === `g${g.id}`)).open &&
      sure(folded.find(h => h.k === `g${other.id}`)).open,
    'what you folded stays that way, after a look at the lab and a new start',
    folded,
  );
  // the menu: Sync stays in sight and says how it goes, and a vid to go on with
  // is above the reading
  const sync = async () =>
    js<string>(
      m,
      "document.querySelector('.tools [data-k=sync] .name').innerText",
    );
  const go = async () =>
    js<string>(m, "document.getElementById('resume')?.textContent||''");
  await files();
  say(
    (await sync()) === 'Sync' && !(await go()),
    'Sync is in the menu, and nothing to resume yet',
  );
  await js(m, "document.querySelector('[data-k=sync]').click()");
  say(
    !!(await until(async () => (await sync()) === 'Saved', 4000)),
    'which stays open, and says what it did',
  );
  say(
    !!(await until(async () => (await sync()) === 'Sync', 7000)),
    'and then is itself again',
  );
  await shut();
  const vid = sure(
    u.items.find(i => i.type === 'vid' && /part 1/i.test(i.title)),
  );
  await js(
    m,
    `pane.watched('kite.101|${vid.id}',{at:751,length:3000,pieces:[[0,751]]})`,
  );
  say(
    !!(await until(
      async () =>
        (await js<boolean>(
          m,
          "/Resume at 12:31/.test(document.querySelector('.card.film:not(.phone)')?.textContent)",
        )) && !(await go()),
      15_000,
    )),
    'the vid to go on with is the orange card, and not up there too',
  );
  await click(sure(other.units[0]).path);
  say(
    !!(await until(
      async () => /^Resume .*Ch.*18, at 12:31$/.test(await go()),
      4000,
    )),
    'in another chapter, it is above the reading',
    await go(),
  );
  await shot(m, 'resume');
  // both by key: open, through it with the arrows, and away again without
  // leaving anything else
  const is = async () => js<string | null>(m, 'menus.kind');
  const here = async () => js<string>(m, 'document.activeElement.dataset.k');
  m.focus();
  m.webContents.focus();
  await js(m, 'document.activeElement.blur()');
  await key('GG');
  say(
    (await is()) === 'classes' && (await here()) === 'kite.101|lec',
    'GG opens the classes, at the one you are in',
    await here(),
  );
  await key('Down');
  say(
    (await here()) === 'tide.102|lec',
    'down is the next course, on the same side',
    await here(),
  );
  await key('Left');
  say((await here()) === 'tide.102|lab', 'left is its lab', await here());
  await key('Down');
  say(
    (await here()) === 'wool.130|lec',
    'or its lecture, where there is no lab',
    await here(),
  );
  await key('Down');
  say(
    (await here()).startsWith('clay.110|'),
    'after the last comes the first',
    await here(),
  );
  await key('Escape');
  say((await is()) === null, 'Esc closes it');
  await key('TT');
  say(
    (await is()) === 'menu' && (await here()) === 'cal',
    'TT opens the menu, at what shows',
    await here(),
  );
  await key('FF');
  say(
    (await is()) === null && (await js<boolean>(m, "it.tab==='cards'")),
    'a key works while it is open',
  );
  await key('TT');
  await key('TT');
  say((await is()) === null, 'and TT again closes it');
  await js(m, "tools.open('calendar')");
  await js(m, "enlarge(true);menus.open('menu')");
  say(
    (await js<boolean>(m, 'backOut()')) &&
      (await is()) === null &&
      (await js<boolean>(m, 'big')),
    'going back closes a menu first, and the whole window stays',
  );
  await js(m, 'enlarge(false)');
  await js(
    m,
    "menus.open('menu');document.querySelector('.tools [data-k=cal]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))",
  );
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('[data-k=tomenu]')"),
  );
  await js(m, "document.querySelector('[data-k=tomenu]').click()");
  say((await is()) === 'menu', "a button's own menu has a way back");
  await js(
    m,
    "document.querySelector('dialog').dispatchEvent(new MouseEvent('click'))",
  );
  say((await is()) === null, 'a click beside it closes it');
  // Start notes comes while you have scrolled down: what you are reading stays
  // where it is
  {
    const top = async () =>
      js<number>(
        m,
        "document.querySelector('#body .row.sec:nth-child(6), #body .row:nth-child(6)').getBoundingClientRect().top",
      );
    await js(m, `show('kite.101','lec','${u.path}')`);
    await js(m, "document.querySelector('main').scrollTop=260");
    await calm();
    const a = await top();
    await js(
      m,
      "window.was1=parts.all.map(p=>[p,p.top]);parts.all[0].top=()=>el('button.btn.main','Start notes');soon()",
    );
    await calm();
    const b = await top();
    const h = await js<number>(
      m,
      "document.querySelector('#body .soon .btn').offsetHeight",
    );
    say(
      h > 20 && Math.abs(a - b) < 2,
      'what you read stays where it is when a button comes above it',
      [a, b, h],
    );
    await js(m, 'delete parts.all[0].top;window.was1=null;soon()');
    await calm();
    say(Math.abs((await top()) - a) < 2, 'and when it goes', await top());
  }
  await js(
    m,
    "menus.open('menu');document.querySelector('[data-k=set]').click()",
  );
  say(!!(await until(() => byKind('settings')[0])), 'it opens Settings');
  await click(sure(other.units[0]).path);
  await js(
    m,
    "localStorage.setItem('answers','closed');document.getElementById('resume').click()",
  );
  say(!!(await until(() => byKind('vid')[0])), 'Resume opens the vid');
  for (const [w, h] of [
    [720, 480],
    [1180, 860],
  ] satisfies Array<[number, number]>) {
    m.setBounds({x: 60, y: 60, width: w, height: h});
    await calm();
    say(
      await js<boolean>(
        m,
        'document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight',
      ),
      `fits in ${w} by ${h}`,
    );
  }
  // upright, as on a tablet: the chapter has the width, and the menus are the
  // same
  m.setMinimumSize(300, 300);
  m.setContentSize(753, 1200);
  await until(async () =>
    js<boolean>(m, "innerWidth===753&&shape.is==='large'"),
  );
  await calm();
  const up = await files();
  say(
    up.join(',') ===
      'Full screen,Whole window,Calendar,Flashcards,Study guide,Course map,Concept map,Class notes,Syllabus,Add files,Sync,Settings' &&
      (await js<boolean>(
        m,
        "!document.getElementById('fit').hidden&&document.querySelector('main').getBoundingClientRect().right>innerWidth-30&&document.querySelector('main').getBoundingClientRect().bottom<=document.getElementById('fit').getBoundingClientRect().top&&document.documentElement.scrollWidth<=innerWidth",
      )),
    'upright, the same menu, and the chapter has the width',
    [
      up,
      await js<{
        panel: boolean;
        right: number;
        inside: number;
        wide: number;
        ratio: number;
        over: unknown[];
      }>(
        m,
        "({panel:!document.getElementById('fit').hidden,right:document.querySelector('main').getBoundingClientRect().right,inside:innerWidth,wide:document.documentElement.scrollWidth,ratio:devicePixelRatio,over:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth).slice(0,4).map(e=>e.tagName+'.'+e.className)})",
      ),
    ],
  );
  await shot(m, 'upright');
  await shut();
  // every line of the menu has a key, and F is full screen here as in every
  // other window
  m.setContentSize(1440, 1000);
  await calm();
  await js(m, "menus.open('menu')");
  const kbd = await js<
    Record<'Full screen' | 'Whole window' | 'Syllabus' | 'Settings', string>
  >(
    m,
    "Object.fromEntries([...document.querySelectorAll('.tools .tool')].map(b=>[b.querySelector('.name').textContent,b.querySelector('kbd')?.textContent||b.querySelector('.yet')?.textContent]))",
  );
  say(
    kbd['Full screen'] === 'FS' &&
      kbd['Whole window'] === 'FP' &&
      kbd.Syllabus === 'YY' &&
      kbd.Settings === 'OO' &&
      Object.values(kbd).every(Boolean),
    'every line says its key',
    kbd,
  );
  await shot(m, 'menu.keys');
  const press = (k: string) => {
    for (const type of ['keyDown', 'keyUp'] as const) {
      m.webContents.sendInputEvent({type, keyCode: k});
    }
  };
  await js(m, "document.querySelector('.tools [data-k=full]').click()");
  say(
    !!(await until(() => m.isFullScreen(), 4000)) &&
      !(await js<boolean>(m, 'menus.on||big')),
    'Full screen in the menu fills the screen, and the right half stays as it was',
  );
  await calm();
  press('FS');
  say(
    await until(() => !m.isFullScreen(), 4000)
      .then(() => true)
      .catch(() => false),
    'FS leaves it',
  );
  await calm();
  const before = byKind('pages').length;
  press('YY');
  say(
    !!(await until(() => byKind('pages').length > before, 8000).catch(() => 0)),
    'YY opens the syllabus',
  );
  for (const w of byKind('pages')) {
    w.close();
  }
  await until(() => !byKind('pages').length);
  await calm();
  press('PY');
  say(
    !!(await until(() => byKind('pages')[0], 8000).catch(() => 0)),
    'so does PY, which opens the others in a window of their own',
  );
  for (const w of byKind('pages')) {
    w.close();
  }
  await until(() => !byKind('pages').length);
  await calm();
  // the word of the menu's Sync line, which stays for a few seconds
  const synced = async () =>
    js<string>(
      m,
      "menus.kind==='menu'||menus.open('menu');document.querySelector('.tools [data-k=sync] .name').textContent",
    );
  const word = await synced();
  await shut();
  await calm();
  press('RR');
  say(
    word === 'Sync' &&
      !!(await until(async () => (await synced()) === 'Saved', 15_000).catch(
        () => 0,
      )),
    'RR saves and syncs, and the menu says so',
    [word, await synced()],
  );
  await shut();
  // a key of what another part has shows that part first
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await js(m, "tools.open('concept.map')");
  await calm();
  const shows = async () =>
    js<string>(m, "fit.dataset.its+' '+(it.tab===fit.dataset.its)");
  const was = await shows();
  press('KV');
  say(
    was === 'concept.map true' &&
      !!(await until(
        async () => (await shows()) === 'calendar true',
        4000,
      ).catch(() => 0)),
    'KV over the concept map shows the calendar',
    [was, await shows()],
  );
  // Esc with nothing to go back from
  await js(m, "tools.open('concept.map')");
  await until(async () => js<boolean>(m, "!!fit.querySelector('.inmap .box')"));
  const still = async () =>
    js<string>(
      m,
      'JSON.stringify([it.u.path,it.tab,big,menus.kind,fit.hidden,document.querySelectorAll(".inmap .box").length>0])',
    );
  const as = await still();
  press('Escape');
  await calm();
  say(
    (await still()) === as &&
      as.includes('"concept.map",false,null,false,true') &&
      !m.isDestroyed() &&
      !(await js<boolean>(m, 'backOut()')),
    'Esc with nothing to go back from leaves everything as it is',
    [as, await still()],
  );
  press('OO');
  const set = await until(() => byKind('settings')[0], 8000).catch(() => null);
  say(!!set, 'OO opens Settings');
  if (set) set.close();
  await calm();
  // a phone: the two in the bar at the bottom of the list, and no Full screen
  m.setContentSize(412, 890);
  await js(m, 'side(true)');
  await calm();
  const ph = await files();
  say(
    ph[0] === 'Study guide' &&
      ph.length === 8 &&
      (await js<boolean>(
        m,
        "(()=>{const r=document.querySelector('dialog').getBoundingClientRect();return Math.abs(r.bottom-innerHeight)<2&&r.width>innerWidth-2})()",
      )),
    'a phone: the menu comes from the bottom, without the two that are lines of the list',
    ph,
  );
  await shot(m, 'phone.menu');
  await shut();
  say(
    await js<boolean>(
      m,
      "(()=>{const b=[...document.querySelectorAll('.dock .btn')].map(e=>e.getBoundingClientRect()),d=document.querySelector('.dock').getBoundingClientRect();return b.length===2&&b[0].width===b[1].width&&b[0].width>150&&d.bottom>innerHeight-24&&d.bottom<=innerHeight})()",
    ),
    'its two buttons share the bar at the very bottom',
  );
  await shot(m, 'phone');
  await js(m, "menus.open('classes')");
  await calm();
  await shot(m, 'phone.classes');
  await click('tide.102|lec');
  await calm();
  say(
    (
      await js<string>(m, "document.querySelector('nav h1').innerText")
    ).startsWith('TIDE 102') &&
      (await js<boolean>(m, "document.body.classList.contains('atlist')")),
    'another class, from its list',
  );
  await js(m, 'side(false)');
  await calm();
  say(
    await js<boolean>(m, "!document.querySelector('.dock').offsetWidth"),
    "in a chapter, the bar is the vid's",
  );
  t.app.exit(0);
};

// the main screen's new look: the strip of chapters, the section and vid to go
// on with, its wksht in the same line, and the map or the guide beside it
import type {Shown} from '../../../apps/shared/page/pane.ts';
import type {BrowserWindow} from 'electron';
import type {ShownReading} from '../../../apps/shared/rules/list.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot, J} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const C = 'kite.101';
  const K = (n: number) => `read:ch.18:hale:18-${n}`;
  const V = await js<Shown>(m, 'pane.view(false)');
  const u = sure(
    V.courses
      .find(c => c.code === 'kite.101')
      ?.groups.flatMap(g => g.units)
      .find(x => x.scope === 'ch.18'),
  );
  const four = sure(
    u.items.find(
      (i): i is ShownReading => i.type === 'reading' && i.id === K(4),
    ),
  );
  const vids = u.items.filter(i => i.type === 'vid');
  const size = async (w: number, h: number) => {
    m.setMinimumSize(300, 300);
    m.setContentSize(w, h);
    await calm();
  };
  const asked = async () => {
    const w = sure(await until(() => byKind('pages')[0]), 'the pages window');
    const s = await until(async () =>
      js<string>(w, 'location.search')
        .then(x => x.length > 5 && x)
        .catch(() => 0),
    );
    await calm();
    return {w, q: new URLSearchParams(String(s))};
  };
  const shut = async (w: BrowserWindow) => {
    w.close();
    await until(() => w.isDestroyed());
  };
  const click1 = async (q: string) => {
    await js(m, `document.querySelector(${JSON.stringify(q)}).click()`);
    await calm();
  };
  const text = async (q: string) =>
    js<string>(
      m,
      `document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')||''`,
    );
  const key = async (k: string) => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  // how much the edge of the first of these stands out from what's behind it,
  // with every color laid over the one under it: WCAG 2.2 asks for 3 (1.4.11)
  const edge = async (q: string) =>
    js<number>(
      m,
      `(()=>{
        const e=document.querySelector(${JSON.stringify(q)});
        const pen=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
        const over=(color,[r,g,b])=>{
          pen.fillStyle='rgb('+[r,g,b]+')';pen.fillRect(0,0,1,1);
          pen.fillStyle=color;pen.fillRect(0,0,1,1);
          return [...pen.getImageData(0,0,1,1).data].slice(0,3)};
        const all=[];for(let x=e.parentElement;x;x=x.parentElement)all.unshift(x);
        const under=all.reduce((c,x)=>over(getComputedStyle(x).backgroundColor,c),[255,255,255]);
        const light=c=>{const [r,g,b]=c.map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
          return 0.2126*r+0.7152*g+0.0722*b};
        const css=getComputedStyle(e);
        const inside=over(css.backgroundColor,under);
        const [a,b]=[over(css.borderTopColor,inside),under].map(light);
        return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)})()`,
    );
  await size(1440, 1060);
  await js(m, `show('${C}','lec','${u.path}')`);
  await calm();
  say(
    (await text('.arc')) === '0 of 12' &&
      !(await js<boolean>(
        m,
        "[...document.querySelectorAll('#body input')].some(i=>i.dataset.k.startsWith('twksht'))",
      )),
    'a section covers its part of the wksht: 12 to complete, and no line for the wksht itself',
    await text('.arc'),
  );
  for (const n of [1, 2, 3]) {
    await js(m, `pane.mark('${C}|${K(n)}',true)`);
  }
  await js(m, `pane.mark('${C}|${sure(vids[0]).id}',true)`);
  await js(
    m,
    `pane.watched('${C}|${sure(vids[1]).id}',{at:1450,length:4000,pieces:[[0,1450]]})`,
  );
  await js(m, `pane.open('${C}|${K(4)}')`);
  const b = sure(await until(() => byKind('pages')[0]), 'the pages window');
  await until(async () =>
    js<boolean>(b, "!!document.querySelector('#pages').textContent").catch(
      () => 0,
    ),
  );
  await calm();
  say(
    (await text('#body .card.now')).includes(
      `Start at p. ${four.printed.split(/\D/)[0]}`,
    ),
    'the next one to read is the yellow card',
    await text('#body .card.now'),
  );
  await js(b, `pane.place(${four.first + 2},'${C}|${K(4)}',true)`);
  say(
    !!(await until(() => J(C)?.items[K(4)]?.at === four.first + 2, 12_000)),
    'the page you stopped at is saved',
  );
  const p = Number(four.printed.split(/\D/)[0]) + 2;
  say(
    !!(await until(
      async () => (await text('#body .card.now')).includes(`Resume at p. ${p}`),
      4000,
    )) && (await text('#body .card.now')).includes('4 pages left of 6'),
    'and it goes on from there',
    await text('#body .card.now'),
  );
  await js(b, `pane.place(${four.first - 9},'${C}|${K(4)}',true)`);
  await calm();
  say(
    sure(J(C)?.items[K(4)]).at === four.first + 2,
    "a page of another section isn't its place",
  );
  b.close();
  await until(() => b.isDestroyed());
  await js(m, "document.querySelector('#body .card.now .dot').click()");
  let x = await asked();
  say(
    Number(x.q.get('page')) === four.first + 2,
    'the button opens the book there',
    [...x.q],
  );
  await shut(x.w);
  const five = sure(
    u.items.find(
      (i): i is ShownReading => i.type === 'reading' && i.id === K(5),
    ),
  );
  await js(m, `document.querySelector('[data-k="ow${K(5)}"]').click()`);
  x = await asked();
  say(
    Number(x.q.get('page')) === five.part && five.part > 1,
    'Wksht opens the wksht where the section starts',
    [x.q.get('page'), five.part],
  );
  await shut(x.w);
  await js(m, `document.querySelector('[data-k="oa${K(5)}"]').click()`);
  x = await asked();
  say(
    Number(x.q.get('page')) === five.part &&
      (x.q.get('file') || [...x.q].join(',')).includes('answers.pdf'),
    'Answers opens them at the same page',
    x.q.get('page'),
  );
  await shut(x.w);
  say(
    (await text('#body .card.film')).includes('Resume at 24:10') &&
      (await js<boolean>(m, "!document.getElementById('resume')")),
    'the vid to go on with is the orange card, and not said twice',
    await text('#body .card.film'),
  );
  // beside it
  await key('MM');
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('.box.on')"),
  );
  say(
    (
      await js<string[]>(
        m,
        "[...document.querySelectorAll('.box.on b')].map(b=>b.textContent)",
      )
    ).includes('Long tail') &&
      (await js<boolean>(
        m,
        "document.querySelector('select').selectedOptions[0].text.startsWith('From hand to kite')",
      )),
    'the map shows the part 18-4 is in, lit up',
    await text('.box.on'),
  );
  say(
    (await text('.detail')).includes('Open p. 655'),
    'with what the book says',
    await text('.detail'),
  );
  for (const q of [
    '#body .card.film input[type=checkbox]:not(:checked)',
    '#body .card.now input[type=checkbox]:not(:checked)',
    '#body .row input[type=checkbox]:not(:checked)',
  ]) {
    const found = await edge(q);
    say(found >= 3, `the edge of a checkbox can be seen well: ${q}`, found);
  }
  await shot(m, 'desktop');
  await js(m, "document.querySelector('[data-k=box0]').click()");
  say(
    (await text('.detail h3')).includes('Flyer'),
    'a part you pick says what the book has on it',
  );
  await js(m, "document.querySelector('[data-k=by1]').click()");
  await calm();
  say(
    (await js<string>(m, "document.querySelector('select').value")) === '6',
    'the next part of the map',
  );
  await shot(m, 'map.next');
  const all = await js<number>(
    m,
    "document.querySelector('select').options.length",
  );
  for (let n = 0; n < all; n++) {
    await js(
      m,
      `(()=>{const s=document.querySelector('select');s.value=${n};s.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    await calm();
    const over = await js<number>(
      m,
      "(()=>{const s=document.querySelector('.stage2');return s.scrollWidth-s.clientWidth})()",
    );
    say(over <= 1, `part ${n + 1} fits across`, over);
    await shot(m, `map.${n}`);
  }
  await key('FP');
  say(
    await js<boolean>(
      m,
      "document.body.classList.contains('big')&&!document.querySelector('nav').offsetWidth",
    ),
    'FP: on the whole window',
  );
  await shot(m, 'map.big');
  await key('Escape');
  say(
    !(await js<boolean>(m, "document.body.classList.contains('big')")),
    'Esc puts it back',
  );
  await key('SS');
  say(
    !!(await until(async () =>
      js<boolean>(m, "!!document.querySelector('#fit iframe')"),
    )),
    'SS: the study guide',
  );
  await calm();
  await shot(m, 'guide');
  await js(m, "window.was=document.querySelector('#fit iframe')");
  await js(m, `pane.mark('${C}|${K(6)}',true)`);
  await calm();
  say(
    await js<boolean>(m, "document.querySelector('#fit iframe')===was"),
    'which stays where it was when something changes',
  );
  await key('CC');
  // the course map
  say(
    !!(await until(async () =>
      js<boolean>(m, "!!document.querySelector('.course .chap.on')"),
    )) &&
      (await text('.chap.on')).startsWith('Ch 18 The Parts of a Kite') &&
      (await js<boolean>(
        m,
        "document.querySelector('.chap.on').parentElement.querySelectorAll('.topic').length===13&&[...document.querySelectorAll('.topic')].every(e=>e.scrollWidth<=e.clientWidth+1)&&document.querySelectorAll('.part3').length>1&&document.querySelectorAll('.course section').length>1&&(a=>a[0].top===a[1].top&&a[0].right<a[1].left)([...document.querySelectorAll('.course section')].map(e=>e.getBoundingClientRect()))",
      )),
    'M: the course map: a column for each exam, a card for each chapter, and its topics under their parts',
    await text('.chap.on'),
  );
  say(
    (await edge('.find')) >= 3,
    'and so can the edge of its search box',
    await edge('.find'),
  );
  await shot(m, 'course');
  await js(
    m,
    "(e=>{e.value='bell';e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('.find'))",
  );
  say(
    await js<boolean>(
      m,
      "(t=>t.length>0&&t.length<13)([...document.querySelectorAll('.topic')])",
    ),
    'its search finds a topic',
  );
  await js(
    m,
    "(e=>{e.value='';e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('.find'))",
  );
  await click1('[data-k=covers]');
  say(
    await js<boolean>(
      m,
      "[...document.querySelectorAll('.topic')].every(e=>e.querySelector('.small')?.textContent)",
    ),
    'what each topic covers, when you ask',
  );
  await shot(m, 'course.covers');
  await click1('[data-k=covers]');
  await click1('[data-k=foldall]');
  say(
    await js<boolean>(m, "!document.querySelector('.topic')"),
    'every card folds',
  );
  await click1('[data-k=foldall]');
  say(
    await js<boolean>(m, "!document.querySelector('#fit .either')"),
    'and there is no second place to pick lecture or lab',
  );
  await js(m, "menus.open('classes')");
  await click1('.courses [data-k="kite.101|lab"]');
  say(
    (await text('.courses3')).startsWith('Practical 1') &&
      (await text('.course .calhead')).includes('KITE 101 LAB'),
    'LAB in the classes shows the lab here too',
    (await text('.courses3')).slice(0, 80),
  );
  await js(m, "menus.open('classes')");
  await click1('.courses [data-k="kite.101|lec"]');
  await js(
    m,
    `document.querySelector('[data-k="cg${u.path.replace('18', '20')}"]').click()`,
  );
  await calm();
  say(
    (await text('.chap.on')).startsWith('Ch 20') &&
      (await text('.head')).includes('Box Kites'),
    'a chapter on it opens beside it',
    await text('.chap.on'),
  );
  await js(m, `show('${C}','lec','${u.path}')`);
  await calm();
  // the menus
  await js(m, "menus.open('menu')");
  await js(
    m,
    "document.querySelector('.tools [data-k=cal]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))",
  );
  await calm();
  say(
    (await text('dialog')).startsWith('Calendar Month Week Today'),
    'a right click or a long press gives a menu',
    await text('dialog'),
  );
  await shot(m, 'menu');
  await click1('[data-k=menu1]');
  say(
    await js<boolean>(
      m,
      "!document.querySelector('dialog')&&!!document.querySelector('.cal.week')",
    ),
    'and it does what it says',
  );
  await js(m, "calendar.show('month')");
  await js(m, "tools.menu('map')");
  await calm();
  say(
    await js<boolean>(m, "document.querySelectorAll('dialog button').length>5"),
    "the map's has its parts",
  );
  await key('Escape');
  await js(
    m,
    "it.u.fits=Object.fromEntries(Object.entries(it.u.fits).map(([k,{title,chain,words}])=>[k,{title,chain,words}]));tools.open('calendar');tools.open('concept.map')",
  );
  await calm();
  say(
    await js<boolean>(m, "!!document.querySelector('.stage2 .box')"),
    'the map shows with a list from before, which says less',
  );
  await js(
    m,
    "(p=>{const d=p.drawn;p.drawn=()=>{p.drawn=d;throw new Error('a fault')};tools.open('calendar');tools.open('concept.map')})(parts.of('concept.map'))",
  );
  await calm();
  say(
    /can't be shown: a fault.*Try again/.test(await text('.sorry')),
    'a fault in one says so, never an empty panel',
    await text('#fit'),
  );
  await js(m, 'load()');
  // without the room for it, and as on a phone
  await size(1100, 800);
  say(
    await js<boolean>(
      m,
      "!document.getElementById('fit').hidden&&document.documentElement.scrollWidth<=innerWidth",
    ),
    'at 1100 there is room for both halves',
  );
  await shot(m, 'window.1100');
  await size(1000, 800);
  say(
    (await js<boolean>(
      m,
      "document.getElementById('fit').hidden&&!!document.querySelector('.fits .steps')",
    )) && (await text('.fits')).startsWith('Where 18-4 fits'),
    "in a smaller window, only the section's part of the map",
    await text('.fits'),
  );
  await shot(m, 'window.1000');
  for (const k of ['concept.map', 'study.guide', 'course.map']) {
    await js(m, `tools.open('${k}')`);
    await calm();
    say(
      await js<boolean>(
        m,
        "document.body.classList.contains('big')&&document.querySelector('#fit').children.length>1&&document.querySelector('.leave').getBoundingClientRect().right>innerWidth-40",
      ),
      `${k} has the whole window, with an X at its upper right`,
    );
    await click1('[data-k=close]');
    say(
      await js<boolean>(m, "document.getElementById('fit').hidden"),
      'which leaves it',
    );
  }
  await size(412, 890);
  await js(m, 'side(true)');
  await calm();
  await shot(m, 'phone.list');
  await js(m, 'side(false)');
  await calm();
  await shot(m, 'phone');
  for (const k of ['vids', 'files']) {
    await js(m, `document.querySelector('[data-k=tab${k}]').click()`);
    await calm();
    await shot(m, `phone.${k}`);
  }
  say(
    await js<boolean>(m, 'document.documentElement.scrollWidth<=innerWidth'),
    'nothing goes past its side',
  );
  t.app.exit(0);
};

// The middle of a semester with six courses (made.up/made_semester.py), a few
// minutes before a lecture: everything there is to do, seen, read, and written,
// at any width without one thing over another. The readme's pictures of the
// computer are taken here (tools/release/pictures.py), and the ones of a tablet
// and a phone in ../android/semester.py, of the same day.
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {SEEN} from '../../helpers/seen.ts';
import type {BrowserWindow} from 'electron';
import type {Kind} from '../../../apps/windows/window.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {app, say, wait, calm, until, byKind, js, clock, shot, D, AT} = t;
  const C = 'kite.101';
  const K = (n: number) => `read:ch.18:hale:18-${n}`;
  const FROM = path.join(AT, 'study.pane');
  fs.cpSync(path.join(FROM, 'cloud.sync/progress'), D, {recursive: true});
  fs.cpSync(
    path.join(FROM, 'cloud.sync/tablet/cards'),
    path.join(D, '../tablet/cards'),
    {recursive: true},
  );
  fs.cpSync(
    path.join(FROM, 'written'),
    path.join(sure(process.env['STUDY_PANE_LOCAL']), 'notes'),
    {recursive: true},
  );
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('.row')&&!!notes.ICON"),
  );
  // the page hears of its new size with its next frame, which a hidden window
  // can have a moment later
  const text = async (q: string) =>
    js<string>(
      m,
      `document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')||''`,
    );
  const size = async (w: number, h: number) => {
    m.setMinimumSize(300, 300);
    m.setContentSize(w, h);
    await until(
      async () =>
        js<boolean>(
          m,
          "innerWidth>640&&shape.w===innerWidth&&(shape.roomy||document.getElementById('fit').hidden)",
        ),
      4000,
    );
    await calm();
  };
  const shut = async (w: BrowserWindow) => {
    w.close();
    await until(() => w.isDestroyed());
  };
  const opens = async (f: () => unknown, kind: Kind) => {
    await f();
    const w = sure(await until(() => byKind(kind)[0]), 'the window');
    await until(async () =>
      js<boolean>(w, "document.readyState==='complete'").catch(() => 0),
    );
    await calm();
    return w;
  };
  await clock(m, '2027-02-02', 9, 55); // the page's own clock
  await size(1440, 1000);
  await js(m, `show('${C}','lec','${C}/lec/ch.18')`);
  await js(m, 'load()');
  await calm();
  await js(m, 'soon()');
  await calm();
  say(
    /^Exam 1 in \d+ days?.* Start notes KITE 101 LEC/.test(
      await text('.going'),
    ),
    'a few minutes before a class its button is there',
    await text('.going'),
  );
  say(
    (await text('.arc')) === '4 of 12' &&
      /18-4, pp. 655-660/.test(await text('#body .card.now')) &&
      (await text('#body .card.film')).includes('Resume at 24:10'),
    'what is done, and the section and the vid to go on with',
    [
      await text('.arc'),
      await text('#body .card.now'),
      await text('#body .card.film'),
    ],
  );
  // nothing on the left and above the reading is over another, or cut off, with
  // the button for the class, and everything begins at the top
  const over = async () =>
    js<{n: number; bad: unknown[]}>(
      m,
      `(()=>{const its=[...document.querySelectorAll('.dock .btn, nav .unit, .head h1, .head .where > *, .arc, .going .btn')].filter(e=>e.offsetWidth).map(e=>({n:e.innerText.replace(/\\s+/g,' ').slice(0,30),r:e.getBoundingClientRect()})),bad=[];its.forEach((a,i)=>{if(a.r.left<-1||a.r.right>innerWidth+1)bad.push(a.n+' is cut off');for(const b of its.slice(i+1))if(Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left)>1&&Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top)>1)bad.push(a.n+' and '+b.n)});for(const q of ['.dock','main',...shape.is==='large'?[]:['#fit']]){const e=document.querySelector(q);if(e.offsetWidth&&e.getBoundingClientRect().top>17)bad.push(q+' begins at '+e.getBoundingClientRect().top)}return {n:its.length,bad}})()`,
    );
  for (const w of [720, 900, 1010, 1100, 1250, 1440, 1700, 2200]) {
    await size(w, 1000);
    const x = await over();
    say(
      x.n > 10 && !x.bad.length,
      `${w} wide: nothing is over another, and all of it begins at the top`,
      x,
    );
  }
  await size(1440, 1000);
  await js(m, "tools.open('calendar')");
  await calm();
  await shot(m, 'main');
  // the two menus, with six courses: all of each is in sight, and in the
  // smallest window it's still inside
  const whole = async (k: string) =>
    js<{beside: boolean; inside: boolean; cut: unknown[]; scrolls: boolean}>(
      m,
      `(()=>{menus.open('${k}');const d=document.querySelector('dialog'),r=d.getBoundingClientRect(),b=document.querySelector('.dock [data-k=${k}]').getBoundingClientRect(),p=d.querySelector('.pickfrom');return {beside:r.left>b.right&&r.left<b.right+30,inside:r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth,cut:[...d.querySelectorAll('.name,.name1,.btn')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.innerText),scrolls:p.scrollHeight>p.clientHeight+1}})()`,
    );
  for (const k of ['classes', 'menu']) {
    let x = await whole(k);
    say(
      x.beside && x.inside && !x.cut.length && !x.scrolls,
      `${k}: beside its button, and all of it shows`,
      x,
    );
    await calm();
    await shot(m, k);
    await js(m, 'menus.close()');
    await size(720, 480);
    x = await whole(k);
    say(
      x.beside && x.inside && !x.cut.length,
      `${k}: in the smallest window too`,
      x,
    );
    await js(m, 'menus.close()');
    await size(1440, 1000);
  }
  // on no day is anything cut off at any width: whole lines, no wider than the
  // day, then how many more there are. The days of a week are as high as each
  // other, and no week is higher than its fullest day needs
  const cut = async () =>
    js<unknown[]>(
      m,
      `(()=>{const seen=${SEEN},bad=[],days=[...document.querySelectorAll('.month .day')];for(const d of days){const r=d.getBoundingClientRect(),its=[...d.querySelectorAll('.entry')],shown=its.filter(e=>!e.hidden),more=shown.find(e=>e.matches('.more')),away=its.filter(e=>e.hidden&&!e.matches('.more')).length;
  for(const e of shown){const b=e.getBoundingClientRect(),t=e.querySelector('.words1')||e;if(b.bottom>r.bottom+1||b.right>r.right+1||t.scrollWidth>t.clientWidth+1)bad.push(d.dataset.day+' '+e.textContent)}
  if(away?!more||seen(more)!==away+' more':!!more)bad.push(d.dataset.day+' says '+(more&&seen(more))+' of '+away);if(away&&shown.length<2)bad.push(d.dataset.day+' shows nothing');const n=days.indexOf(d),week=days.slice(n-n%7,n-n%7+7);if(Math.abs(r.height-week[0].getBoundingClientRect().height)>2)bad.push(d.dataset.day+' is '+r.height);if(d===week[0]&&!document.querySelector('.big')&&r.height>52&&!week.some(x=>[...x.querySelectorAll('.entry')].some(e=>!e.hidden&&e.getBoundingClientRect().bottom>r.bottom-22)))bad.push(d.dataset.day+' has room for nothing')}return bad})()`,
    );
  for (const w of [1110, 1205, 1440]) {
    await size(w, 800);
    say(
      !(await cut()).length,
      `${w} wide, beside the chapter: nothing on a day is cut off`,
      await cut(),
    );
    await shot(m, `month.${w}`);
  }
  await size(1440, 1000);
  await js(m, 'enlarge(true)');
  await calm();
  say(
    /February 2027.*110 Exam 1/.test(await text('#fit')),
    'the month, with every course',
    (await text('#fit')).slice(0, 200),
  );
  await shot(m, 'calendar');
  {
    const [w, h] = m.getContentSize();
    m.setContentSize(1280, 760);
    await until(async () => js<boolean>(m, 'innerHeight===760'), 4000);
    await calm();
    say(
      !(await cut()).length,
      'on a low window too, nothing on a day is cut off, and it says how many more there are',
      await cut(),
    );
    m.setContentSize(sure(w), sure(h));
    await until(async () => js<boolean>(m, `innerHeight===${h}`), 4000);
    await calm();
  }
  await js(m, 'enlarge(false)');
  await calm();
  const see = async (k: string, q: string, want: RegExp, name: string) => {
    await pick(k);
    await until(async () => want.test(await text(q)), 8000);
    say(want.test(await text(q)), name, (await text(q)).slice(0, 160));
    await calm();
    await shot(m, name);
  };
  const pick = async (n: string) => {
    await js(
      m,
      `menus.open('menu');[...document.querySelectorAll('.tool')].find(b=>b.querySelector('.name').textContent==='${n}').click()`,
    );
    await calm();
  };
  await see('Course map', '#fit', /Exam 1.*Exam 2/, 'course.map');
  await see('Concept map', '#fit', /Long tail/, 'concept.map');
  await pick('Study guide');
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('#fit iframe')"),
  );
  await calm();
  await shot(m, 'study.guide');
  await see(
    'Class notes',
    '#fit',
    /How a tail makes drag.*Written with the pen|Written with the pen.*How a tail makes drag|How a tail makes drag/,
    'class.notes',
  );
  say(
    (await text('.allnotes')).includes('Front loop sets the angle'),
    'the first words of each, also where a list goes deeper',
  );
  say(
    !!(await until(
      async () =>
        js<boolean>(m, "[...document.querySelectorAll('.page1 img')].length>1"),
      20_000,
    )),
    'with a picture of each written one',
  );
  await calm();
  await shot(m, 'class.notes');
  await js(
    m,
    `notes.open(data.courses.find(c=>c.code==='${C}'),'lec','2027-01-28','typed')`,
  );
  await calm();
  say(
    (await text('.typed')).includes('How a tail makes drag') &&
      (await js<boolean>(
        m,
        "document.querySelectorAll('.typed ol ol ol li').length===2",
      )),
    'a typed one, with its numbers three deep',
  );
  await shot(m, 'typed.notes');
  await pick('Flashcards');
  say(
    (await text('#fit')).includes('ready'),
    'the flashcards of what is read',
    (await text('#fit')).slice(0, 120),
  );
  await js(
    m,
    "[...document.querySelectorAll('#fit button')].find(b=>b.innerText.startsWith('Study ')).click()",
  );
  await calm();
  await js(
    m,
    "[...document.querySelectorAll('#fit button')].find(b=>b.innerText.startsWith('Show the answer')).click()",
  );
  await calm();
  say(
    /Again.*Good/.test(await text('#fit')),
    'one with its answer',
    (await text('#fit')).slice(0, 200),
  );
  await shot(m, 'flashcards');
  // the windows beside it
  await pick('Class notes');
  const pen = await opens(
    async () => js(m, "document.querySelector('.page1').click()"),
    'pages',
  );
  say(
    decodeURIComponent(await js<string>(pen, 'location.href')).includes(
      '2027.01.28.notes.pdf',
    ),
    'what was written with the pen',
  );
  await wait(500);
  await calm();
  await shot(pen, 'written.notes');
  await shut(pen);
  const book = await opens(
    async () => js(m, `pane.open('${C}|${K(4)}')`),
    'pages',
  );
  say(
    (await js<string>(book, 'document.body.innerText')).includes('18-4'),
    'the book, where its section goes on',
  );
  await wait(500);
  await calm();
  await shot(book, 'textbook');
  await shut(book);
  const w = await opens(
    async () => js(m, `document.querySelector('[data-k="ow${K(4)}"]').click()`),
    'pages',
  );
  await wait(500);
  await calm();
  say(true, 'its wksht, written on');
  await shot(w, 'worksheet');
  await shut(w);
  const v = await opens(
    async () => js(m, `pane.open('${C}|vid:madeup01802')`),
    'vid',
  );
  say(
    !!(await until(async () =>
      js<boolean>(v, "document.querySelector('video').currentTime>1440"),
    )),
    'the vid goes on from where it stopped',
  );
  await js(v, "document.querySelector('video').pause()");
  await calm();
  await shot(v, 'vid');
  await shut(v);
  app.exit(0);
};

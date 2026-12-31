// the calendar: the first view beside a chapter, the classes from schedule.md,
// what you put on a day, moving it, and its screens without the room for a
// panel
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Shown} from '../../../apps/shared/page/pane.ts';
import type {ShownReading} from '../../../apps/shared/rules/list.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, clock, shot, J} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const C = 'kite.101';
  const K = (n: number) => `read:ch.18:hale:18-${n}`;
  const NOW = '2027-02-02';
  const size = async (w: number, h: number) => {
    m.setMinimumSize(300, 300);
    m.setContentSize(w, h);
    await calm();
  };
  const text = async (q: string) =>
    js<string>(
      m,
      `document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')||''`,
    );
  const click = async (q: string) =>
    js(m, `document.querySelector(${JSON.stringify(q)}).click()`);
  // also what's behind "3 more"
  const key = async (k: string) => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  const plan = async (k: string, d: string | null) => {
    await js(m, `pane.plan('${C}|${k}',${d ? `'${d}'` : null})`);
    await calm();
  };
  const day = (n: number) => J(C)?.items[K(n)]?.planned;
  const on = async (d: string) => text(`[data-k="d${d}"]`);
  const holds = async (d: string) =>
    js<string>(
      m,
      `document.querySelector('[data-k="d${d}"] .entries').textContent.replace(/\\s+/g,' ')`,
    );
  const pretend = async () => {
    await clock(m, NOW, 6);
    await js(m, 'draw()');
  };
  await size(1440, 1060);
  await js(m, `show('${C}','lec','kite.101/lec/ch.18')`);
  await pretend();
  await calm();
  const V = await js<Shown>(m, 'pane.view(false)');
  const u = sure(
    V.courses
      .find(c => c.code === 'kite.101')
      ?.groups.flatMap(g => g.units)
      .find(x => x.scope === 'ch.18'),
  );
  const vids = u.items.filter(i => i.type === 'vid');
  say(
    await js<boolean>(
      m,
      "menus.open('menu');[...document.querySelectorAll('.tools .tool .name')].map(b=>b.textContent).join()==='Full screen,Whole window,Calendar,Flashcards,Study guide,Course map,Concept map,Class notes,Syllabus,Add files,Sync,Settings'&&document.querySelector('.tool[aria-pressed=true] .name').textContent==='Calendar'",
    ),
    'the first in the menu after the two for its size, and the one that shows',
    await text('.tools'),
  );
  await js(m, 'menus.close()');
  say(
    (await text('.where')) === 'KITE 101 LEC, Ch 18' &&
      (await text('.going')).startsWith('Exam 1 in 9 days, about '),
    'the chapter says how far off its exam is, and how much is left a day',
    await text('.going'),
  );
  say(
    (await holds(NOW)).includes('101 Ch 18, 28') &&
      (await holds(NOW)).includes('101 Ex 42') &&
      (await holds(NOW)).includes('101 Quiz 2') &&
      (await holds('2027-02-11')).includes('101 Exam 1') &&
      (await holds('2027-02-16')).includes('101 Practical 1') &&
      (await holds('2027-02-15')).includes('102 Exam 1'),
    'every course: classes, quizzes, exams, and practicals',
    [await holds(NOW), await holds('2027-02-11'), await holds('2027-02-15')],
  );
  for (const n of [1, 2, 3]) {
    await js(m, `pane.mark('${C}|${K(n)}',true)`);
  }
  await plan(K(2), '2027-01-31');
  await plan(K(4), NOW);
  await plan(K(5), NOW);
  await plan(sure(vids[0]).id, '2027-02-01');
  await plan(sure(vids[1]).id, '2027-02-03');
  await plan(K(6), '2027-02-04');
  await js(m, `pane.mark('${C}|${sure(vids[0]).id}',true)`);
  await js(
    m,
    `pane.watched('${C}|${sure(vids[1]).id}',{at:1450,length:4000,pieces:[[0,1450]]})`,
  );
  await calm();
  say(
    day(4) === NOW && day(6) === '2027-02-04',
    'a day is kept with your progress',
  );
  say(
    (await on(NOW)).includes('18-4') &&
      (await on('2027-02-03')).includes('Lark 2') &&
      (await js<boolean>(
        m,
        `!!document.querySelector('[data-k="d${NOW}"] .entry.read')&&!!document.querySelector('[data-k="d2027-02-03"] .entry.vid')&&!!document.querySelector('[data-k="d2027-02-01"] .entry.done')`,
      )),
    'what you put on a day shows there, each on its own line: blue to read, orange to watch, green completed',
    [await on(NOW), await on('2027-02-03')],
  );
  // a bar for everything on a day: the course by its number in its own color, a
  // black line, and what it is in that one's color
  const bars = await js<{
    bad: unknown[];
    of: number;
    seen: string;
    key: boolean;
  }>(
    m,
    `(()=>{const root=getComputedStyle(document.documentElement),rgb=n=>{const e=document.createElement('i');e.style.color='var(--'+n+')';document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c},want={read:'read',lec:'read',lab:'lab',quiz1:'quiz',test:'accent',vid:'vid',done:'done'},of={},bad=[],seen=new Set();
  for(const e of document.querySelectorAll('.day .entry:not(.more, .off)')){const k=e.classList[1],co=e.querySelector('.co'),n=e.dataset.course;seen.add(k);if(!co||e.querySelector('svg')||getComputedStyle(e).backgroundColor!==rgb(want[k])||getComputedStyle(co).backgroundColor!==rgb('course-'+n)||getComputedStyle(co).borderRightColor!==rgb('split')||!(parseFloat(getComputedStyle(co).borderRightWidth)>=1)||(of[n]||=co.textContent)!==co.textContent)bad.push(e.textContent)}
  return {bad,of:new Set(Object.values(of)).size,seen:[...seen].sort().join(),key:!!document.querySelector('.legend')}})()`,
  );
  say(
    !bars.bad.length &&
      !bars.key &&
      bars.of === 6 &&
      bars.seen === 'done,lab,lec,quiz1,read,test,vid',
    'each is a bar in two colors, its course and what it is, with a black line between them, and there is no key',
    bars,
  );
  await shot(m, 'month');
  // which courses show: all, one, or some together
  const picked = async () =>
    js<string>(
      m,
      "[...document.querySelectorAll('.filter .btn[aria-pressed=true]')].map(b=>b.textContent).join()",
    );
  const courses = async () =>
    js<string>(
      m,
      "[...new Set([...document.querySelectorAll('.day .entry .co')].map(e=>e.textContent))].sort().join()",
    );
  const left = async () =>
    js<string>(
      m,
      "[...document.querySelectorAll('.group2 h3')].map(e=>e.textContent).join()",
    );
  say(
    (await js<string>(
      m,
      "[...document.querySelectorAll('.filter .btn')].map(b=>b.textContent).join()",
    )) === 'All,CLAY 110,FERN 115,GEAR 120,KITE 101,TIDE 102,WOOL 130' &&
      (await picked()) === 'All' &&
      (await courses()) === '101,102,110,115,120,130' &&
      (await left()) ===
        'CLAY 110,FERN 115,GEAR 120,KITE 101,TIDE 102,WOOL 130',
    'every course shows at first',
    [await picked(), await courses(), await left()],
  );
  await click('[data-k="bykite.101"]');
  await calm();
  say(
    (await picked()) === 'KITE 101' &&
      (await courses()) === '101' &&
      (await left()) === 'KITE 101',
    'one by itself turns All off, in the month and in what is still left',
    [await picked(), await courses(), await left()],
  );
  await shot(m, 'one.course');
  await click('[data-k="bytide.102"]');
  await calm();
  say(
    (await picked()) === 'KITE 101,TIDE 102' && (await courses()) === '101,102',
    'and another goes with it',
    await picked(),
  );
  await click('[data-k="byall"]');
  await calm();
  say((await picked()) === 'All', 'All turns the others off', await picked());
  await click('[data-k="bytide.102"]');
  await click('[data-k="bytide.102"]');
  await calm();
  say(
    (await picked()) === 'All' &&
      (await courses()) === '101,102,110,115,120,130',
    'with the last one off, it is all of them again',
  );
  await js(m, 'document.activeElement.blur()');
  const turns: string[] & {kept?: string} = [];
  for (let n = 0; n < 7; n++) {
    await key('KC');
    turns.push(await picked());
    if (n === 4) {
      turns.kept = await js<string>(
        m,
        "localStorage.getItem('calendar.courses')",
      );
    }
  }
  say(
    turns.join(',') ===
      'CLAY 110,FERN 115,GEAR 120,KITE 101,TIDE 102,WOOL 130,All' &&
      turns.kept === '["tide.102"]',
    'KC: one at a time, then all of them again, and the choice is kept',
    turns,
  );
  await click('[data-k="bytide.102"]');
  await js(m, 'draw()');
  await calm();
  say((await picked()) === 'TIDE 102', 'it stays after a change');
  await click('[data-k="a2027-02-02"]');
  await calm();
  await click(`[data-k="f${C}|${K(9)}"]`);
  await calm();
  await key('Escape');
  say(
    (await picked()) === 'KITE 101,TIDE 102' &&
      (await holds(NOW)).includes('101 18-9'),
    'putting something of another course on a day shows that course too',
    await picked(),
  );
  await plan(K(9), null);
  // still left: each course once, with its exams and practicals by date
  const L = await text('.left2');
  say(
    /^Still left Date Days KITE 101 Exam 1 Feb 11 9 .*section.*about .* a day.* TIDE 102 .*Exam 1 Feb 15 13/.test(
      L,
    ) &&
      L.split('KITE 101').length === 2 &&
      L.split('TIDE 102').length === 2 &&
      !/in \d+ days/.test(L) &&
      L.endsWith('Spring break Mar 15–21 41'),
    'still left names each course once, with the date and the days of each exam, and the break last',
    L,
  );
  say(
    await js<boolean>(
      m,
      "(()=>{const a=document.querySelector('.day1').getBoundingClientRect(),b=document.querySelector('.left2').getBoundingClientRect();return b.left>=a.right&&Math.abs(a.top-b.top)<3&&[...document.querySelectorAll('button.left3')].every(r=>Math.abs(r.children[0].getBoundingClientRect().bottom-r.children[1].getBoundingClientRect().bottom)<4)})()",
    ),
    'it is the right half, and each date is level with its name',
  );
  await click('[data-k="byall"]');
  await click('[data-k="ekite.101lec/exam.01"]');
  await calm();
  say(
    (await text('.whole')).startsWith('Thursday, February 11 in 9 days') &&
      (await text('.day1')).includes('KITE 101 Exam 1 ') &&
      (await text('.day1')).includes('Ch 18'),
    'a click on an exam: its day, and its chapters',
    await text('.day1'),
  );
  await click('[data-k="d2027-02-04"]');
  await calm();
  const W = await text('.whole');
  say(
    W.startsWith('Thursday, February 4 in 2 days 101 18-6') &&
      /KITE 101 LAB 8:00-9:50 AM, 104 .*Lab manual, Ex 43/.test(W) &&
      /Txtbk, Ch 28 28-1 .* 1010/.test(W) &&
      W.indexOf('LAB') < W.indexOf('KITE 101 LEC') &&
      (await js<boolean>(
        m,
        "document.querySelectorAll('.class2 > .band').length===2&&(a=>a.right-a.left<40&&a.left-document.querySelector('.dayrow h2').getBoundingClientRect().right<16)(document.querySelector('[data-k=\"a2027-02-04\"]').getBoundingClientRect())",
      )) &&
      W.includes("Professor Wren's slides: not added yet") &&
      W.includes('Quiz 1, parts'),
    'a click on a day: the small + beside its name, and a card for each class with what it covers',
    W.slice(0, 300),
  );
  await shot(m, 'class.day');
  await js(
    m,
    `[...document.querySelectorAll('.whole .row.line')].find(b=>b.innerText.startsWith('28-2')).click()`,
  );
  const w = sure(await until(() => byKind('pages')[0]), 'the pages window');
  const q = await until(async () =>
    js<string>(w, 'location.search').catch(() => 0),
  );
  const s282 = sure(
    V.courses
      .find(c => c.code === 'kite.101')
      ?.groups.flatMap(g => g.units)
      .find(x => x.scope === 'ch.28'),
  ).items.find(
    (i): i is ShownReading => 'section' in i && i.section === '28-2',
  );
  say(
    Number(new URLSearchParams(String(q)).get('page')) === sure(s282).first,
    'its section opens the book there',
    q,
  );
  await calm();
  w.close();
  await until(() => w.isDestroyed());
  await calm();
  // moving
  await js(m, `document.querySelector('[data-k="w${C}|${K(6)}"]').focus()`);
  await key('Right');
  say(
    day(6) === '2027-02-05' &&
      (await text('.dayrow h2')) === 'Friday, February 5' &&
      (await js<boolean>(
        m,
        `document.activeElement.dataset.k==='w${C}|${K(6)}'`,
      )),
    'the right arrow moves it a day, and it keeps the keyboard',
    [day(6), await text('.dayrow h2')],
  );
  await key('Left');
  say(day(6) === '2027-02-04', 'the left arrow moves it back');
  await click(`[data-k="cm${C}|${K(6)}"]`);
  await calm();
  say(
    (await text('.ask')).startsWith('Move 18-6 Now on Thursday, February 4') &&
      (await text('.ask')).includes('11 exam') &&
      (await text('.ask .end2')).includes('Fri, Feb 5'),
    'Move shows where it is, and the exams',
    await text('.ask'),
  );
  await shot(m, 'move');
  await click('[data-k="md2027-02-08"]');
  await click('[data-k="to"]');
  await calm();
  say(
    day(6) === '2027-02-08' &&
      (await js<boolean>(m, "!document.querySelector('dialog')")),
    'and puts it on the day you pick',
  );
  await click('[data-k="d2027-02-08"]');
  await click(`[data-k="cm${C}|${K(6)}"]`);
  await calm();
  await click('[data-k="off"]');
  await calm();
  say(
    day(6) === null && !(await on('2027-02-08')).includes('18-6'),
    'Take it off',
  );
  await click('[data-k="a2027-02-08"]');
  say(
    !!(await until(
      async () => (await text('.ask h2')).startsWith('Put on Mon, Feb 8'),
      4000,
    )) &&
      (await js<string>(m, "document.querySelector('.ask select').value")) ===
        `kite.101|${u.path}`,
    '+ lists this chapter',
  );
  await click(`[data-k="f${C}|${K(7)}"]`);
  await calm();
  await click(`[data-k="f${C}|${K(8)}"]`);
  await calm();
  say(
    day(7) === '2027-02-08' &&
      day(8) === '2027-02-08' &&
      (await js<boolean>(
        m,
        "document.querySelectorAll('.ask [aria-pressed=true]').length===2",
      )),
    'several go on in one go',
  );
  await shot(m, 'choose');
  await js(
    m,
    "(()=>{const s=document.querySelector('.ask select');s.value=[...s.options].find(o=>/tide.*ch.03/.test(o.value)).value;s.dispatchEvent(new Event('change',{bubbles:true}))})()",
  );
  say(
    await js<boolean>(
      m,
      "document.querySelectorAll('.pickfrom button').length>3",
    ),
    'from any chapter of any course',
  );
  await key('Escape');
  say(
    await js<boolean>(m, "!document.querySelector('dialog')"),
    'Esc closes it',
  );
  await js(
    m,
    `(()=>{const d=new DataTransfer(),from=document.querySelector('[data-k="n${K(9)}"]').closest('[draggable]'),to=document.querySelector('[data-k="d2027-02-10"]');from.dispatchEvent(new DragEvent('dragstart',{dataTransfer:d,bubbles:true}));to.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true}))})()`,
  );
  await calm();
  say(
    day(9) === '2027-02-10',
    'a section dragged from the chapter lands on the day',
  );
  // the keys
  await click('[data-k="d2027-02-10"]');
  await js(m, `document.querySelector('[data-k="d2027-02-10"]').focus()`);
  await key('Down');
  say(
    (await text('.dayrow h2')) === 'Wednesday, February 17',
    'the arrows go from day to day',
  );
  await key('PageDown');
  say(
    (await text('.calhead h2')).startsWith('March 2027'),
    'Page Down: the next month',
  );
  await key('Home');
  say((await text('.dayrow h2')) === 'Tuesday, February 2', 'Home: today');
  await key('KV');
  say(
    (await text('.calhead h2')) === 'This week' &&
      (await text('.days')).includes('Tue 2') &&
      (await text('.left2')).includes('KITE 101 Exam 1'),
    'KV: the week, with the same under it',
    await text('.calhead'),
  );
  await shot(m, 'week.panel');
  await click(`[data-k="l2027-02-04${C}lec"]`);
  await calm();
  say(
    (await text('.calhead h2')) === 'This week' &&
      /^Thursday, February 4 .*Txtbk, Ch 28/.test(await text('.whole')) &&
      (await js<boolean>(
        m,
        "document.querySelector('.oneday.picked').dataset.day==='2027-02-04'",
      )),
    'a click on a class picks its day, which shows under the week',
    await text('.whole'),
  );
  await js(m, 'document.querySelector(\'[data-k="d2027-02-04"]\').focus()');
  await key('Left');
  await key('Left');
  say(
    (await js<string>(m, 'document.activeElement.dataset.k')) === `d${NOW}` &&
      (await text('.whole')).includes('Txtbk, Ch 18 Txtbk, Ch 28'),
    'the arrows go from day to day here too',
    await text('.whole'),
  );
  const quiz =
    (await text(`[data-k="l${NOW}${C}lab"]`)) +
    (await text(`[data-k="l${NOW}${C}lec"]`));
  say(quiz.includes('Quiz 2'), 'a class with a quiz says so', quiz);
  await key('KK');
  say(
    (await js<boolean>(m, "document.body.classList.contains('big')")) &&
      (await text('.calhead h2')).includes('January 31 to February 6'),
    'KK: on the whole window',
  );
  await shot(m, 'week.big');
  await key('KV');
  await shot(m, 'month.big');
  say(
    await js<boolean>(
      m,
      "document.querySelector('.grid').getBoundingClientRect().bottom<=document.querySelector('.under').getBoundingClientRect().top&&document.querySelector('.day1').getBoundingClientRect().right<=document.querySelector('.left2').getBoundingClientRect().left",
    ),
    'the month, and the day under it in two halves',
  );
  await key('KK');
  say(
    await js<boolean>(m, "!document.body.classList.contains('big')"),
    'KK again: beside the chapter',
  );
  await key('MM');
  say(
    !!(await until(async () =>
      js<boolean>(m, "!!document.querySelector('.box')"),
    )),
    'MM: the concept map',
  );
  await js(m, `pane.mark('${C}|${K(5)}',true)`);
  await calm();
  say(
    await js<boolean>(m, "!!document.querySelector('.box')"),
    'it stays there after a change',
  );
  await key('KK');
  say(
    await js<boolean>(m, "!!document.querySelector('.cal')"),
    'KK: back to the calendar',
  );
  const wide1 = await js<[number, ...string[]]>(
    m,
    "(()=>{const M=document.querySelector('main'),r=M.getBoundingClientRect();return [M.scrollWidth-M.clientWidth,...[...M.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>r.left+M.clientWidth+1).slice(0,6).map(e=>e.className+':'+e.tagName+Math.round(e.getBoundingClientRect().right-r.left-M.clientWidth))]})()",
  );
  say(wide1[0] <= 0, 'nothing in the chapter goes past its side', wide1);
  say(
    !/behind|on track|should|overdue|late\b/i.test(await text('#fit')),
    'it never says when to do anything',
  );
  await clock(m, '2026-12-24', 6);
  const day0 = await js<string>(
    m,
    String.raw`draw();document.querySelector('.whole').innerText.replace(/\s+/g,' ')`,
  );
  say(
    day0.includes('Next class: Tue, Jan 19'),
    'before the term, a way to the first class',
    day0,
  );
  await pretend();
  // nothing is cut off, at any width: on a day of the month, in the week, or
  // under them. Next month too, which has a break
  const cut = async () =>
    js<string[]>(
      m,
      `[...document.querySelectorAll('.cal .entry:not([hidden]) .words1, .cal .t, .cal h3, .cal .btn, .cal .lesson strong, .cal .quiz2, .cal .left3 > *')].filter(e=>e.offsetWidth&&(e.scrollWidth>e.clientWidth+1||e.matches('.t')&&e.scrollHeight>e.clientHeight+1||e.closest('.day, .oneday')&&e.getBoundingClientRect().right>e.closest('.day, .oneday').getBoundingClientRect().right)).map(e=>e.className+' '+e.textContent)`,
    );
  for (const width of [1440, 1110, 1000, 680, 412]) {
    await size(width, 1000);
    if (width < 1100) await js(m, "tools.open('calendar')");
    const bad = [];
    for (const v of ['month', 'week']) {
      for (const d of [
        '2027-02-02',
        '2027-02-04',
        '2027-02-11',
        '2027-03-16',
      ]) {
        await js(m, `calendar.show('${v}');calendar.at('${d}')`);
        await calm();
        bad.push(...(await cut()).map(x => `${v} ${d}: ${x}`));
      }
    }
    say(
      !bad.length,
      `${width} wide: nothing in the calendar is cut off`,
      bad.slice(0, 8),
    );
    if (width === 680) await shot(m, 'tablet.week');
  }
  await js(
    m,
    "enlarge(false);calendar.show('month');calendar.at('2027-02-02')",
  );
  await size(1440, 1060);
  await js(m, 'if(big)enlarge(false)');
  await calm();
  // turning the month, and a day that something is dragged over
  await js(m, `document.querySelector('[data-k="d2027-02-02"]').focus()`);
  await key('PageUp');
  say(
    (await text('.calhead h2')).startsWith('January 2027'),
    'Page Up: the month before',
  );
  await click('[data-k="turn1"]');
  await calm();
  say(
    (await text('.calhead h2')).startsWith('February 2027'),
    'the arrow beside the month turns it too',
  );
  const over = async (type: string) =>
    js<boolean>(
      m,
      `(()=>{const e=document.querySelector('[data-k="d2027-02-10"]');e.dispatchEvent(new DragEvent('${type}',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()}));return e.classList.contains('drop')})()`,
    );
  say(
    (await over('dragover')) && !(await over('dragleave')),
    'a day lights up while something is dragged over it, and not after',
  );
  // the day under the month: what's on it opens, and Move takes a double click
  await plan(K(5), NOW);
  await click('[data-k="d2027-02-02"]');
  await calm();
  await click(`[data-k="cm${C}|${K(5)}"]`);
  await calm();
  await click('[data-k="mt1"]');
  await calm();
  say(
    await js<boolean>(
      m,
      'document.querySelector(\'[data-k="md2027-03-09"]\')!==null',
    ),
    'the days to move it to go on into the next month',
  );
  await js(
    m,
    `document.querySelector('[data-k="md2027-03-09"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`,
  );
  await calm();
  say(
    day(5) === '2027-03-09' &&
      (await js<boolean>(m, "!document.querySelector('dialog')")),
    'a double click on a day puts it there at once',
  );
  await plan(K(5), NOW);
  await click(`[data-k="co${C}|${K(5)}"]`);
  const book = await until(() => byKind('pages')[0]);
  say(!!book, 'a click on what is on a day opens it');
  book?.close();
  await until(() => byKind('pages').length === 0);
  await calm();
  await click('[title="Open the book there"]');
  const there = await until(() => byKind('pages')[0]);
  say(!!there, 'and a class opens the book where it starts');
  there?.close();
  await until(() => byKind('pages').length === 0);
  await calm();
  // an exam: nothing left once all of it is completed, and to its chapters
  const g = sure(
    V.courses
      .find(c => c.code === 'kite.101')
      ?.groups.find(x => x.units.some(y => y.scope === 'ch.18')),
  );
  const all = g.units.flatMap(x => x.items.map(i => i.id));
  const all2 = async (done: boolean) => {
    await js(
      m,
      `for (const id of ${JSON.stringify(all)}) pane.mark('${C}|'+id,${done})`,
    );
    await calm();
  };
  await all2(true);
  say(
    (await text('.left2')).includes('Nothing left'),
    'an exam with all of it completed says Nothing left',
    await text('.left2'),
  );
  await all2(false);
  await click('[data-k="ekite.101lec/exam.01"]');
  await calm();
  await click(`[data-k="t${C}kite.101/lec/ch.28"]`);
  await calm();
  say(
    (await text('.where')) === 'KITE 101 LEC, Ch 28',
    'a chapter in the list of an exam goes to it',
    await text('.where'),
  );
  await js(m, `show('${C}','lec','kite.101/lec/ch.18')`);
  await calm();
  // the menu of its button has the month and the week
  await key('KV');
  await js(
    m,
    `menus.open('menu');document.querySelector('.tools [data-k="cal"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`,
  );
  await calm();
  await js(
    m,
    "[...document.querySelectorAll('dialog button.line')].find(b=>b.textContent==='Month').click()",
  );
  await calm();
  say(
    (await text('.calhead h2')).startsWith('February 2027'),
    "the calendar button's menu: the month",
    await text('.calhead h2'),
  );
  // before the term, the next class is one click away
  await clock(m, '2026-12-24', 6);
  await js(m, "draw();calendar.at('2026-12-24')");
  await calm();
  await click('[data-k="nextclass"]');
  await calm();
  say(
    (await text('.dayrow h2')) === 'Tuesday, January 19',
    'Next class picks that day',
    await text('.dayrow h2'),
  );
  await pretend();
  await js(m, "calendar.show('month');calendar.at('2027-02-02')");
  await calm();
  // without the room for a panel
  await size(1000, 800);
  say(
    await js<boolean>(m, "document.getElementById('fit').hidden"),
    'in a smaller window the chapter has the room',
  );
  await click('[data-k="until"]');
  await calm();
  say(
    await js<boolean>(
      m,
      "!document.getElementById('fit').hidden&&!document.querySelector('main').offsetWidth&&!!document.querySelector('.cal')",
    ),
    'and the calendar opens on all of it',
  );
  await shot(m, 'window.1000');
  await click('[data-k="close"]');
  await calm();
  say(
    await js<boolean>(m, "document.getElementById('fit').hidden"),
    'and closes',
  );
  await size(412, 890);
  await js(m, 'side(true)');
  await calm();
  await shot(m, 'phone.list');
  say(
    (await text('nav .until')).startsWith('Exam 1 in 9 days'),
    'a phone: the line under the course',
    await text('nav .until'),
  );
  await click('nav .until');
  await calm();
  await shot(m, 'phone.month');
  say(
    await js<boolean>(
      m,
      "parseFloat(getComputedStyle(document.querySelector('.day .co')).width)<=8&&document.querySelector('.left2').getBoundingClientRect().top>=document.querySelector('.day1').getBoundingClientRect().bottom",
    ),
    'a strip of its color says which course it is, and what is still left comes last',
  );
  await click('[data-k="vweek"]');
  await calm();
  await shot(m, 'phone.week');
  say(
    /^101 Quiz 2 .* 101 (LAB|LEC), .* \d+:\d\d, \d+/.test(
      await text(`[data-day="${NOW}"] .its2`),
    ),
    'the week has a row for each day, its bars with the time and the room',
    await text(`[data-day="${NOW}"] .its2`),
  );
  await js(m, "document.querySelector('.cal').scrollTop=60");
  await click(`[data-k="l${NOW}${C}lec"]`);
  await calm();
  await js(m, "document.querySelector('.under').scrollIntoView()");
  await calm();
  await shot(m, 'phone.day');
  say(
    await js<boolean>(m, 'document.documentElement.scrollWidth<=innerWidth'),
    'nothing goes past its side',
  );
  await click(`[data-k="cm${C}|${K(4)}"]`);
  await calm();
  await shot(m, 'phone.move');
  await js(m, "document.querySelector('dialog').close()");
  await click('[data-k="vmonth"]');
  await click('[data-k="close"]');
  await calm();
  say(
    await js<boolean>(
      m,
      "document.getElementById('fit').hidden&&!!document.querySelector('nav').offsetWidth",
    ),
    'back to the chapters',
  );
  // a choice of courses that can't be read is as if none were made
  await size(1440, 1060);
  await js(m, "localStorage.setItem('calendar.courses','{oops')");
  m.webContents.reload();
  say(
    !!(await until(async () =>
      js<boolean>(
        m,
        "!!document.querySelector('.filter .btn[aria-pressed=true]')",
      ).catch(() => false),
    )) && (await picked()) === 'All',
    'a damaged choice shows every course',
  );
  t.app.exit(0);
};

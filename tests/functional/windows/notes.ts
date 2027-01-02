// Class notes, typed: from the calendar's day, on lines the letters stay on,
// with formatting; kept as you type, and together with another device's.
import {nativeImage} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {empty} from '../../../apps/windows/pages.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {KeyboardInputEvent} from 'electron';
import type {NotesFile} from '../../../apps/shared/rules/notebook.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {app, say, wait, calm, until, byKind, js, clock, shot, D} = t;
  const C = 'kite.101';
  const DAY = '2027-01-19';
  const KEY = `lec/${DAY}`;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  m.setContentSize(1440, 1000);
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('.row')&&!!notes.ICON"),
  );
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const own = () => {
    try {
      return readOwn<NotesFile>(
        fs.readFileSync(
          path.join(D, 'devices/test', `${C}.notes.json`),
          'utf8',
        ),
      ).notes[KEY];
    } catch {
      return null;
    }
  };
  const text = async (q: string) =>
    js<string>(
      m,
      `document.querySelector(${JSON.stringify(q)})?.innerText||''`,
    );
  const html = async () =>
    js<string>(m, "document.querySelector('.typed').innerHTML");
  const click = async (q: string) =>
    js(m, `document.querySelector(${JSON.stringify(q)}).click()`);
  const key = async (
    k: string,
    ms = 120,
    ...mods: NonNullable<KeyboardInputEvent['modifiers']>
  ) => {
    if (k === 'Escape') {
      await js(
        m,
        "document.activeElement.dispatchEvent(new FocusEvent('focusout',{bubbles:true}))",
      );
    }
    m.webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: k,
      modifiers: mods,
    });
    if ((k.length === 1 || k === 'Return') && !mods.includes('control')) {
      m.webContents.sendInputEvent({
        type: 'char',
        keyCode: k === 'Return' ? '\r' : k,
        modifiers: mods,
      });
    }
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k, modifiers: mods});
    await (ms < 100 ? wait(ms) : calm());
  };
  const type = async (s: string) => {
    for (const c of s) {
      await key(c === '\n' ? 'Return' : c, c === '\n' ? 40 : 12);
    }
    await calm();
  };
  const typed = async () =>
    js<boolean>(
      m,
      "document.querySelector('.typed')&&document.activeElement===document.querySelector('.typed')",
    );
  await js(m, `show('${C}','lec','kite.101/lec/ch.18')`);
  await js(m, `calendar.at('${DAY}')`);
  await calm();
  say(
    (await text('.under')).includes('Take notes'),
    'a class day has Take notes',
  );
  await shot(m, 'day');
  await click('.under [data-k^="nkite.101lec"]');
  await calm();
  say(
    (await typed()) &&
      (await text('.notes h2')).includes('Tuesday, January 19') &&
      (await text('.notes .calhead')).includes('KITE 101 LEC'),
    'it opens the class, ready to type',
    await text('.notes .calhead'),
  );
  // a hidden window never has the keyboard, so it isn't told by itself
  const typing = async () =>
    js<boolean>(
      m,
      "document.querySelector('.typed').dispatchEvent(new FocusEvent('focusin',{bubbles:true}))",
    );
  await typing();
  await calm();
  say(
    !own() && !fs.existsSync(path.join(D, 'devices/test', `${C}.notes.json`)),
    'only looking makes no file',
  );
  // the pages for the pen are there already, with nothing on them: Written
  // opens
  // them to read, and they're no notes yet
  const ready = path.join(
    sure(process.env['STUDY_PANE_LOCAL']),
    'notes',
    C,
    'product/notes/lec/2027.01.19/kite.101.lec.2027.01.19.notes.pdf',
  );
  say(
    !!(await until(() => fs.existsSync(ready))) &&
      empty(fs.readFileSync(ready)),
    'its pages for the pen are made ahead of time',
  );
  say(
    await js<boolean>(m, "!document.querySelector('[data-k=aspen]').disabled"),
    'Written can always be pressed',
  );
  await click('[data-k=aspen]');
  const pages = await until(() =>
    byKind('pages').find(w =>
      /KITE 101 LEC, 2027.01.19: notes/.test(w.getTitle()),
    ),
  );
  say(!!pages, 'and opens the pages to read');
  if (pages) pages.close();
  await calm();
  await js(m, "document.querySelector('.typed').focus()");
  await typing();
  // letters are letters, and the marks
  await type('cq nmw first line\n');
  say(
    (await text('.typed')).startsWith('cq nmw first line') &&
      (await js<boolean>(
        m,
        "it.tab==='notes'&&!document.body.classList.contains('big')",
      )),
    'letters that are keys elsewhere are typed',
    await text('.typed'),
  );
  await key('B', 60, 'control');
  await type('bold');
  await key('B', 60, 'control');
  await type(' plain\n- one\ntwo');
  await key('Tab');
  await type('\n\n\n1. first\nsecond\n\n');
  let h = await html();
  say(
    h.includes('<b>bold</b>') &&
      h.includes('<ul><li>one</li><ul><li>two') &&
      h.includes('<ol><li>first</li><li>second'),
    'bold, and lists that begin by themselves, with one moved in',
    h,
  );
  await click('[data-k=nth2]');
  await type('Heading');
  await key('Return');
  await click('[data-k="ntmark"]');
  await type('lit');
  await click('[data-k="ntmark"]');
  await click('[data-k="ntink-red"]');
  await type('red');
  await click('[data-k="ntink-red"]');
  await type(' Ca');
  await click('[data-k=ntsup]');
  await type('2+');
  await click('[data-k=ntsup]');
  await type(' x');
  await js(m, 'notes.done()');
  let o = await until(() => own());
  await calm();
  o = sure(own(), 'the note');
  say(
    o.html.includes('<h2>Heading</h2>') &&
      o.html.includes('<mark>lit</mark>') &&
      o.html.includes('<span class="ink-red">red</span>') &&
      o.html.includes('Ca<sup>2+</sup>') &&
      !/style=|<font/.test(o.html),
    'it is kept in plain tags',
    o.html,
  );
  say((await text('.kept1')).includes('Saved'), 'and says so');
  const md = path.join(
    sure(process.env['STUDY_PANE_LOCAL']),
    'notes',
    C,
    'product/notes/lec/2027.01.19/kite.101.lec.2027.01.19.notes.md',
  );
  say(
    !!(await until(() => fs.existsSync(md))) &&
      /\*\*bold\*\* plain\n- one\n {2}- two/.test(fs.readFileSync(md, 'utf8')),
    'and as a page to read',
    fs.existsSync(md) && fs.readFileSync(md, 'utf8'),
  );
  await shot(m, 'typed');
  // a program has that page open, and the tablet's list: neither is written over
  // in part, and both are there once it's closed. Here a minute goes by at once
  const list = path.join(D, '../tablet/snapshot.json');
  const {renameSync} = fs;
  const {setTimeout: later} = globalThis;
  const {now} = Date;
  const held = new Set<string>();
  Object.assign(fs, {
    renameSync: (from: string, to: string) => {
      if (to !== md && to !== list) {
        renameSync(from, to);
        return;
      }
      held.add(to);
      throw Object.assign(new Error('open'), {code: 'EPERM'});
    },
  });
  Object.assign(globalThis, {
    setTimeout: (f: () => void, ms?: number) =>
      later(f, ms === 60_000 ? 100 : ms),
  });
  Date.now = () => now() + 120_000;
  const were = [md, list].map(f => fs.readFileSync(f, 'utf8'));
  await type(' and held');
  await js(m, 'notes.done()');
  const done = {id: 'vid:madeup01801', patch: {done: '2027-01-19T10:00:00Z'}};
  await js(m, `pane.keep('progress', '${C}', ${JSON.stringify(done)})`);
  await js(m, "pane.stopped('progress')");
  await until(() => held.size === 2);
  const stay = [md, list].map(f => fs.readFileSync(f, 'utf8'));
  Object.assign(fs, {renameSync});
  await until(
    () =>
      fs.readFileSync(md, 'utf8').includes('and held') &&
      fs.readFileSync(list, 'utf8') !== were[1],
  );
  Object.assign(globalThis, {setTimeout: later});
  Date.now = now;
  await calm(); // and its name is on the disk too
  say(
    held.size === 2 &&
      stay.every((x, i) => x === were[i]) &&
      fs.readFileSync(md, 'utf8').includes('and held') &&
      fs.readFileSync(list, 'utf8') !== were[1] &&
      !fs.readdirSync(path.dirname(md)).some(n => n.endsWith('.tmp')),
    'what a program has open is written once it is closed',
    [[...held], fs.readdirSync(path.dirname(md))],
  );
  // a numbered list, a level further in each time: how it looks is in one
  // place,
  // and none of it is in the note
  await js<string>(
    m,
    "document.querySelector('.typed').innerHTML='<div><br></div>'",
  );
  await js(
    m,
    "editor.typing&&getSelection().collapse(document.querySelector('.typed').firstChild,0)",
  );
  await type('I. one');
  for (const x of ['two', 'three', 'four', 'five', 'six']) {
    await type('\n');
    await key('Tab');
    await type(x);
  }
  await type('\n');
  for (let n = 0; n < 5; n++) {
    await key('Tab', 60, 'shift');
  }
  await type('back');
  const looks = async () =>
    js<string>(
      m,
      "[...document.querySelectorAll('.typed li')].map(x=>x.innerText.trim()+' '+getComputedStyle(x).listStyleType).join('|')",
    );
  const L = await looks();
  say(
    /^one upper-roman\|two decimal\|three upper-alpha\|four lower-alpha\|five "\u2022.*\|six "\u25E6.*\|back upper-roman$/.test(
      L,
    ),
    'numbered by how far in it is',
    L,
  );
  h = await html();
  say(
    !/style|type=|class/.test(h) && (h.match(/<ol>/g) ?? []).length === 6,
    'the note says only how far in each line is',
    h,
  );
  await shot(m, 'levels');
  await js(m, 'notes.done()');
  await calm();
  say(
    /<ol type="I">\n {2}<li>one<\/li>\n {2}<ol type="1">\n {4}<li>two<\/li>\n {4}<ol type="A">\n {6}<li>three/.test(
      fs.readFileSync(md, 'utf8'),
    ),
    'and its page counts the same way',
    fs.readFileSync(md, 'utf8'),
  );
  await js(
    m,
    `document.querySelector('.typed').innerHTML=editor.live(${JSON.stringify(o.html)})`,
  );
  // pasted
  const paste = async (type1: string, s: string) =>
    js(
      m,
      `(()=>{const d=new DataTransfer();d.setData(${JSON.stringify(type1)},${JSON.stringify(s)});document.querySelector('.typed').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))})()`,
    );
  await paste(
    'text/html',
    '<p style="font-size:40px;line-height:3" onclick="window.HACK=1">Word <b style="mso-x:1">stays</b><script>window.HACK=1</script><img src=x onerror="window.HACK=1"><a href="javascript:1">link</a></p><table><tr><td>one</td><td>two</td></tr></table>',
  );
  await calm();
  h = await js<string>(
    m,
    "editor.clean(document.querySelector('.typed').innerHTML)",
  );
  say(
    h.includes('Word <b>stays</b>link') &&
      h.includes('one, two') &&
      !/img|script|href|onclick|40px/.test(h) &&
      !(await js<boolean>(m, '!!window.HACK')),
    'only words and marks are pasted',
    h.slice(-260),
  );
  // every line's letters are on its line, with every kind of formatting mixed,
  // at three sizes of letters
  const long = await js<string>(
    m,
    `(()=>{const bits=['plain words here','<b>bold</b>','<i>italic</i>','<u>under</u>','<s>struck</s>','<mark>lit</mark>','Ca<sup>2+</sup> and H<sub>2</sub>O','<b><i><mark>three</mark></i></b>','<span class="ink-blue">blue</span>'];let s=7;const r=k=>(s=s*16807%2147483647)%k,line=()=>Array.from({length:1+r(9)},()=>bits[r(bits.length)]).join(' ');return Array.from({length:200},()=>{const k=r(8);return k===0?'<h2>'+line()+'</h2>':k===1?'<h3>'+line()+'</h3>':k===2?'<ul><li>'+line()+'<ul><li>'+line()+'</li></ul></li></ul>':k===3?Array.from({length:6},()=>'<ol><li>'+line()+'</li>').join('')+'</ol>'.repeat(6):k===4?'<div><br></div>':'<div>'+line()+'</div>'}).join('')})()`,
  );
  const off = async () =>
    js<{n: number; low: number; high: number; L: number; lines: number}>(
      m,
      `(()=>{const n=document.querySelector('.typed'),L=parseFloat(n.style.getPropertyValue('--l')),top=n.getBoundingClientRect().top,all=[],cx=document.createElement('canvas').getContext('2d'),w=document.createTreeWalker(n,4);let t;while(t=w.nextNode()){const e=t.parentElement;if(e.closest('sub,sup')||!t.data.trim())continue;const cs=getComputedStyle(e);cx.font=cs.fontStyle+' '+cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;const M=cx.measureText('x');for(let i=0;i<t.length;i+=5){if(t.data[i]===' ')continue;const g=document.createRange();g.setStart(t,i);g.setEnd(t,i+1);const q=g.getClientRects()[0];if(!q)continue;const b=q.top-top+(q.height-(M.fontBoundingBoxAscent+M.fontBoundingBoxDescent))/2+M.fontBoundingBoxAscent;all.push(((b%L)+L)%L)}}return {n:all.length,low:Math.min(...all),high:Math.max(...all),L,lines:n.scrollHeight/L}})()`,
    );
  m.setContentSize(1800, 1000);
  await js(
    m,
    `document.querySelector('.typed').innerHTML=editor.live(${JSON.stringify(long)});dispatchEvent(new Event('resize'))`,
  );
  for (const z of [1, 1.25, 1.5]) {
    m.webContents.setZoomFactor(z);
    await calm();
    await js(m, "dispatchEvent(new Event('resize'))");
    const x = await off();
    say(
      x.n > 500 && x.high - x.low < 1.6,
      `every letter stays on its line at ${z * 100}%`,
      x,
    );
    if (z === 1.25) await shot(m, 'lines');
  }
  m.webContents.setZoomFactor(1);
  m.setContentSize(1440, 1000);
  await calm();
  await js(
    m,
    `document.querySelector('.typed').innerHTML=editor.live(${JSON.stringify(o.html)})`,
  );
  // another device had the same class: both texts show
  await js(m, 'notes.done()');
  fs.mkdirSync(path.join(D, 'devices/tab'), {recursive: true});
  const tab = (n: {html: string; at: number; saw: object}) =>
    fs.writeFileSync(
      path.join(D, 'devices/tab', `${C}.notes.json`),
      JSON.stringify({version: 1, course: C, notes: {[KEY]: n}}),
    );
  await key('Escape', 400);
  say(
    (await js<boolean>(m, "it.tab==='calendar'")) &&
      (await text('.under [data-k^="nkite.101lec"]')).includes('Notes'),
    'Esc goes back to the day, which now says Notes',
  );
  tab({
    html: '<div>from the tablet<script>window.HACK=1</script></div>',
    at: Date.now() + 5000,
    saw: {},
  });
  await calm();
  await js(m, 'load()');
  await calm();
  await click('.under [data-k^="nkite.101lec"]');
  await calm();
  await typing();
  say(
    (await text('.typed')).startsWith('from the tablet') &&
      (await text('.typed')).includes('Also typed on test') &&
      (await text('.typed')).includes('first line') &&
      !(await js<boolean>(m, '!!window.HACK')),
    'typed on both without seeing the other: both show, and nothing in one can run',
  );
  await shot(m, 'both');
  await type(' more');
  await js(m, 'notes.done()');
  await calm();
  say(
    (sure(own()).saw['tab'] ?? 0) > 0,
    'and the next version has seen both',
    sure(own()).saw,
  );
  // the button for the class that's on, and all of them by date
  await key('Escape', 400);
  say(
    await js<boolean>(m, "!document.querySelector('.soon .btn')"),
    'no button when no class is on',
  );
  await clock(m, DAY, 10, 30);
  await js(m, 'soon()');
  say(
    /^Go on with notes KITE 101 LEC, until 11:15 AM$/.test(
      (await text('#body .soon')).replaceAll(/\s+/g, ' '),
    ),
    'a class begins while the pane is open: its button is there',
    await text('#body .soon'),
  );
  await calm();
  await shot(m, 'now');
  await clock(m, '2027-01-21', 10, 30);
  await js(m, 'soon()');
  say(
    (await text('#body .soon')).startsWith('Start notes'),
    'and says Start when it has none',
  );
  await click('[data-k=classnow]');
  await calm();
  say(
    (await typed()) && (await text('.notes h2')).includes('January 21'),
    'it opens that class',
    await text('.notes h2'),
  );
  await typing();
  await type('second class here');
  // midnight passes while you type, and the main screen draws itself again
  await clock(m, '2027-01-22', 0, 1);
  await js(m, 'soon();load()');
  await calm();
  await typing();
  await type(' and after midnight');
  await js(m, 'notes.done()');
  await calm();
  const night = readOwn<NotesFile>(
    fs.readFileSync(path.join(D, 'devices/test', `${C}.notes.json`), 'utf8'),
  ).notes;
  say(
    /second class here(&nbsp;| )and after midnight/.test(
      night['lec/2027-01-21']?.html ?? '',
    ) &&
      !Object.keys(night).some(k => k.endsWith('2027-01-22')) &&
      (await text('.notes h2')).includes('January 21'),
    'what is typed after midnight stays with its class',
    [night, await text('.notes h2')],
  );
  await clock(m);
  await js(m, 'soon()');
  await key('Escape', 400);
  const pen = path.join(
    sure(process.env['STUDY_PANE_LOCAL']),
    'notes',
    C,
    'product/notes/lab/2027.01.19',
  );
  fs.mkdirSync(pen, {recursive: true});
  const pdf =
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length 36>>stream\n0 0 1 rg 60 640 240 90 re f         \nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
  fs.writeFileSync(path.join(pen, `${C}.lab.2027.01.19.notes.pdf`), pdf);
  await js(m, 'load()');
  await calm();
  await key('NA');
  const list1 = (await text('.allnotes')).replaceAll(/\s+/g, ' ');
  say(
    /Class notes January 2027 Thu, Jan 21 KITE 101 LEC.*second class here.*Tue, Jan 19 KITE 101 L.*Tue, Jan 19 KITE 101 L/.test(
      list1,
    ) && list1.includes('Written with the pen'),
    'NA: all of them, the newest first, with how each begins',
    list1,
  );
  const src = await until(
    async () =>
      js<string>(
        m,
        "(i=>i&&i.naturalWidth?i.src:'')(document.querySelector('.page1 img'))",
      ),
    15_000,
  );
  const i1 = nativeImage.createFromPath(
    fileURLToPath(sure(src, 'the small picture')),
  );
  const z = i1.getSize();
  const px = (x: number, y: number) => [
    ...i1
      .toBitmap()
      .subarray(
        4 * (Math.round(y * z.height) * z.width + Math.round(x * z.width)),
        4 * (Math.round(y * z.height) * z.width + Math.round(x * z.width)) + 3,
      ),
  ];
  const in1 = px(0.3, 0.14);
  const out1 = px(0.8, 0.5);
  say(
    sure(in1[0]) > 200 && sure(in1[2]) < 60 && out1.every(v => v > 240),
    'with a small picture of what is written',
    {z, in1, out1},
  );
  await calm();
  await shot(m, 'all');
  await click('.note1 .what');
  await calm();
  say(
    (await typed()) && (await text('.notes h2')).includes('January 21'),
    'a click opens it',
  );
  await key('Escape', 400);
  say(
    await js<boolean>(m, "it.tab==='class.notes'"),
    'and Esc goes back to all of them',
  );
  await js(m, `calendar.at('${DAY}')`);
  await calm();
  await click('.under [data-k^="nkite.101lec"]');
  await calm();
  await typing();
  // from a chapter, and the key
  await key('Escape', 400);
  say(
    (await text('.mynotes')).includes('Tue, Jan 19'),
    'a chapter has its class notes',
    await text('.mynotes'),
  );
  await js(m, 'document.activeElement.blur()');
  await key('NN', 500);
  const today = await js<string>(
    m,
    '(x=>x?dates.long(x.day):dates.long(dates.iso(new Date())))(dates.classAt(data.courses,new Date()))',
  );
  say(
    (await typed()) && (await text('.notes h2')).trim().startsWith(today),
    'NN opens the class that is on or was last',
    [await text('.notes h2'), today],
  );
  await key('Escape', 400);
  await js(m, "calendar.show('week')");
  await js(m, `calendar.at('${DAY}')`);
  await calm();
  say(
    (await text('.under [data-k^="nkite.101lec"]')).includes('Notes'),
    'under the week too, a class says it has notes',
  );
  await shot(m, 'week');
  m.setMinimumSize(300, 300);
  m.setContentSize(400, 860);
  await calm();
  await js(
    m,
    `notes.open(data.courses.find(c=>c.code==='${C}'),'lec','${DAY}')`,
  );
  await calm();
  say(
    await js<boolean>(
      m,
      "document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.paper').clientHeight>400",
    ),
    'on a phone there is room to type',
    await js<[number, number, number]>(
      m,
      "[document.documentElement.scrollWidth,innerWidth,document.querySelector('.paper').clientHeight]",
    ),
  );
  await shot(m, 'phone');
  app.exit(0);
};

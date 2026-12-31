// the flashcards: beside a chapter, one at a time with every key, multiple
// choice, a picture, undo, the look on every size, and answers that are kept,
// also from another device
import {nativeImage} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

// the courses that every test has. A copy for this one, which files slides
const FROM = sure(process.env['STUDY_PANE_COURSES']);
const MINE = path.join(sure(process.env['STUDY_PANE_LOCAL']), 'courses');
// a flashcard's answer: its id, what you said, when, and how long you took
type Answer = [string, number, number, number];
// what only some of the made-up flashcards have
interface More {
  s?: string;
  p?: Array<string | number>;
  o?: string[];
  r?: number;
  f?: string[];
  n?: string;
  like?: number;
}

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  const C = 'kite.101';
  const U = `${C}/lec/ch.18`;
  const DIR = sure(process.env['STUDY_PANE_PROGRESS']);
  const deck = path.join(DIR, '../tablet/cards');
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
  const click = async (q: string) => {
    await js(m, `document.querySelector(${JSON.stringify(q)}).click()`);
    await calm();
  };
  const key = async (k: string) => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    if (k.length === 1 || k === 'Space') {
      m.webContents.sendInputEvent({
        type: 'char',
        keyCode: k === 'Space' ? ' ' : k,
      });
    }
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  const mark = async (n: number, on = true) => {
    await js(m, `pane.mark('${C}|read:ch.18:hale:18-${n}',${on})`);
    await calm();
  };
  const kept = () => {
    try {
      return readOwn<{answers: Answer[]}>(
        fs.readFileSync(
          path.join(DIR, 'devices/test', `${C}.cards.json`),
          'utf8',
        ),
      ).answers;
    } catch {
      return [];
    }
  };
  // a small list of its own, with a picture
  fs.mkdirSync(deck, {recursive: true});
  fs.writeFileSync(
    path.join(deck, 'fig.jpg'),
    nativeImage
      .createFromBitmap(Buffer.alloc(600 * 300 * 4, 150), {
        width: 600,
        height: 300,
      })
      .toJPEG(80),
  );
  const card = (
    id: string,
    topic: number,
    q: string,
    a: string,
    more: More = {},
  ) => ({
    id,
    t: topic,
    q,
    a,
    s: 'Hale 3e, Checkpoint 1, p. 641, answer p. 1202',
    v: ['vid:madeup01801', 1450.4, 'the flyer comes before anything else'],
    p: ['wren.pdf', 14, 'Checking the flyer'],
    ...more,
  });
  const list = {
    format: 1,
    courses: {
      [C]: {
        [U]: {
          topics: [
            ['01 Flyers and Kites', '18-1'],
            ['02 The Bridle', '18-3'],
          ],
          cards: [
            card('MC-01', 0, 'Which one is made of paper?', '**the skin**', {
              o: ['the reel', 'the skin', 'the bell'],
              r: 1,
            }),
            card(
              'CP-01',
              0,
              'What does the long tail do?',
              'It makes the **steady drag**\nthat keeps a kite level.',
            ),
            card('CP-02', 0, 'Name the part.', 'The **front loop**', {
              f: ['fig.jpg'],
              n: 'It is at the front.',
            }),
            card('CP-03', 0, 'Also the bridle?', 'The **front loop**'),
            ...Array.from({length: 8}, (_, n) =>
              card(`RQ-${10 + n}`, 0, `Question ${n}?`, `**Answer ${n}**`),
            ),
            card('RQ-30', 1, 'What hangs from the frame?', 'The **long tail**'),
          ],
        },
      },
    },
  };
  for (const x of list.courses[C][U].cards) {
    if (x.a.includes('front loop')) x.like = 1;
  }
  fs.writeFileSync(path.join(deck, 'cards.json'), JSON.stringify(list));
  await size(1440, 1000);
  await js(m, `show('${C}','lec','${U}')`);
  await js(m, 'load()');
  await calm();
  await js(m, "menus.open('menu')");
  say(
    (await text('.tools')).includes('Calendar KK Flashcards FF Study guide'),
    'Flashcards comes after the calendar, each with its key',
    await text('.tools'),
  );
  await js(m, 'menus.close()');
  say(
    /^Flashcards 0 of 13 started Nothing is ready now 13 flashcards wait .*01 Flyers and Kites 0 of 12 02 The Bridle 0 of 1/.test(
      await text('.deck'),
    ),
    'a chapter has its flashcards after its reading, by topic, and none is ready before you read',
    await text('.deck'),
  );
  await mark(1);
  await until(
    async () => (await text('.deck')).includes('5 ready') || null,
    4000,
  ).catch(() => {});
  say(
    /^Flashcards 0 of 13 started 5 ready, about 5 min .*Study 5 01 Flyers and Kites 5 ready, 0 of 12/.test(
      await text('.deck'),
    ),
    'completing a section brings its new cards, a few a day',
    await text('.deck'),
  );
  say(
    (await js<boolean>(
      m,
      "document.querySelector('.dock [data-k=menu]').getAttribute('aria-label')==='Menu, 5 flashcards ready'",
    )) && (await text('.dock .count')) === '5',
    "their number is on the menu's button",
    await text('.dock'),
  );
  await key('FF');
  say(
    (await text('.study')).startsWith(
      'Every course Flashcards Study 5 flashcards 5 ready, about 5 min',
    ),
    'FF opens them',
    (await text('.study')).slice(0, 160),
  );
  say(
    /Ch 18: .* 0 of 13 started .*Study 5/.test(await text('.study')) &&
      (await text('.study')).includes('01 Flyers and Kites 5 ready, 0 of 12') &&
      (await text('.study')).includes(
        'KITE 101 Exam 1 0% Thu, Feb 11, 0 of 13 started, 5 ready',
      ),
    'the chapter, its topics, and each exam',
    (await text('.study')).slice(0, 900),
  );
  await calm();
  await shot(m, 'home');
  await click('[data-k="cards1"]');
  say(
    /Ch 18: .*5 left .*Which one is made of paper\?/.test(await text('.study')),
    "the chapter's line begins its cards",
    await text('.study'),
  );
  await shot(m, 'question');
  await key('1');
  say(
    (await text('.choices')).includes('the reel Your pick') &&
      (await text('.choices')).includes('the skin Right') &&
      (await js<boolean>(
        m,
        "document.querySelector('[data-k=g1]').classList.contains('main')&&document.activeElement.dataset.k==='g1'",
      )),
    'a wrong pick shows the right one, and suggests Again',
    await text('.study'),
  );
  say(
    (await text('.grades')).includes(
      'Again <1 min Hard <5 min Good <10 min Easy <3 days',
    ),
    'each button says when the card comes back',
    await text('.grades'),
  );
  await shot(m, 'picked');
  await key('Space');
  say(
    (await text('.ask1')).includes('What does the long tail do?'),
    'Space takes the suggestion, and the next card comes',
    await text('.study'),
  );
  await key('Space');
  say(
    (await text('.answer')).includes('steady drag that keeps a kite level') &&
      (await js<string>(
        m,
        "document.querySelector('.answer b').textContent",
      )) === 'steady drag',
    'Space shows the answer',
  );
  await key('Space');
  say(
    (await text('.ask1')).includes('Name the part') &&
      (await text('.face')).includes('new'),
    'and then means Good',
    await text('.study'),
  );
  await until(async () =>
    js<boolean>(m, "document.querySelector('.shot img')?.naturalWidth===600"),
  );
  say(true, 'with its picture');
  await key('Space');
  say((await text('.face')).includes('It is at the front'), 'and its note');
  await shot(m, 'answer');
  await key('4');
  say(
    !(await text('.ask1')).includes('Also the bridle'),
    'a look-alike waits for another day',
    await text('.ask1'),
  );
  await key('ZZ');
  say(
    (await text('.ask1')).includes('Name the part') &&
      !(await js<boolean>(m, "!!document.querySelector('.answer')")),
    'ZZ takes it back',
    await text('.ask1'),
  );
  await key('Space');
  await key('3');
  await key('Escape');
  say(
    (await text('.study')).startsWith('Every course Flashcards') &&
      !(await js<boolean>(m, 'document.body.classList.contains("big")')),
    'Esc goes back to all of them',
  );
  await until(() => kept().length || null);
  const a = kept();
  say(
    a.length === 5 &&
      a.map(x => x[1]).join(',') === '1,3,4,0,3' &&
      sure(a[3])[3] === sure(a[2])[2] &&
      sure(a[0])[0] === 'ch.18:MC-01',
    "every answer is in this device's own file, once you stop",
    a,
  );
  say(
    !fs.existsSync(
      path.join(sure(process.env['STUDY_PANE_LOCAL']), 'answers.jsonl'),
    ),
    'and only there',
  );
  say(
    (await text('.deck')).includes('3 of 13 started'),
    'the chapter follows',
    await text('.deck'),
  );
  say(
    (await js<string>(
      m,
      "[...document.querySelectorAll('#body .cols section')].map(s=>s.className).filter(c=>['vids','reading','deck'].includes(c)).join()",
    )) === 'vids,reading,deck',
    'the vids, the reading, and the flashcards, always in that order',
  );
  // back and forth, without answering
  const before = JSON.stringify(kept());
  const three = [];
  await key('FF');
  await js(m, "document.body.classList.contains('big')&&enlarge(false)");
  await click('[data-k="all"]');
  three.push(await text('.ask1'));
  await key('Right');
  three.push(await text('.ask1'));
  await key('Space');
  await key('Right');
  three.push(await text('.ask1'));
  say(
    new Set(three).size === 3,
    'Right goes on to other cards without an answer',
    three,
  );
  await key('Left');
  say(
    (await text('.ask1')) === three[1] && !!(await text('.answer')),
    'Left goes back, and what was open there still is',
  );
  await key('Left');
  say(
    (await text('.ask1')) === three[0] &&
      (await js<boolean>(
        m,
        "document.querySelector('[data-k=before]').disabled",
      )),
    'as far as the first',
  );
  await key('Left');
  await calm();
  say(
    JSON.stringify(kept()) === before &&
      (await text('.now2')).includes(' left'),
    'and nothing was saved',
  );
  await shot(m, 'browse');
  await key('Space');
  await key('3');
  say(
    (await text('.ask1')) === three[1],
    'an answer goes on to the next one you have not answered',
    await text('.ask1'),
  );
  await key('Left');
  say(
    (await text('.said')).includes('Your answer: Good') &&
      !!(await text('.answer')),
    'one you answered shows what you said',
    await text('.grades'),
  );
  await shot(m, 'said');
  await click('[data-k="change"]');
  say(
    (await text('.ask1')) === three[0] && !(await text('.answer')),
    'and Change asks it again',
  );
  await js(
    m,
    "(async()=>{for(let n=0;n<40&&!document.querySelector('[data-k=after]').disabled;n++)document.querySelector('[data-k=after]').click()})()",
  );
  await calm();
  say(
    (await js<string>(m, "document.querySelector('[data-k=after]').title")) ===
      'Those are all of them',
    'past the last one there is nothing more',
  );
  await key('Escape');
  const b = kept();
  say(
    b.length === readOwn<Answer[]>(before).length + 2 &&
      sure(b.at(-1))[1] === 0 &&
      sure(b.at(-1))[3] === sure(b.at(-2))[2],
    'one answer, and that answer taken back, are all there is in the file',
    b.slice(-3),
  );
  // another device, and a course at rest
  const day = 864e5;
  const now = Date.now();
  fs.mkdirSync(path.join(DIR, 'devices/tab'), {recursive: true});
  fs.writeFileSync(
    path.join(DIR, 'devices/tab', `${C}.cards.json`),
    JSON.stringify({
      version: 1,
      course: C,
      answers: [
        ['ch.18:RQ-10', 3, now - 9 * day, 8],
        ['ch.18:RQ-10', 3, now - 9 * day + 7e5, 8],
        ...[9, 5, 4, 3].flatMap(n =>
          [
            [1, 0],
            [3, 1e5],
            [3, 8e5],
          ].map(([g, ms]) => [
            'ch.18:RQ-30',
            g,
            now - n * day - 2e6 + sure(ms),
            5,
          ]),
        ),
      ],
    }),
  );
  await js(m, 'load()');
  await calm();
  say(
    (await text('.deck')).includes('5 of 13 started'),
    "another device's answers count too",
    await text('.deck'),
  );
  say(
    /To fix .*Ch 18, RQ-30 What hangs/.test(await text('.study')),
    'one missed 4 times is set aside to be fixed',
    (await text('.study')).slice(-400),
  );
  await click(`[data-k="b${C}|ch.18:RQ-30"]`);
  say(!(await text('.study')).includes('To fix'), 'until you put it back');
  await click(`[data-k="r${C}"]`);
  say(
    (await text('.deck')).includes('Nothing is ready now') &&
      (await text('.study')).includes('KITE 101 rests'),
    'a course can rest',
    await text('.deck'),
  );
  await click(`[data-k="r${C}"]`);
  say(/\d ready/.test(await text('.deck')), 'and go on');
  // the book, the map, and a study that stays while you look around
  await click('[data-k="hunread"],[data-k="hnew"]');
  await key('Space');
  if (await js<boolean>(m, "!document.querySelector('.answer')")) {
    await key('Space');
  }
  await key('GB');
  const w = sure(await until(() => byKind('pages')[0]), 'the pages window');
  const q = await until(async () =>
    js<string>(w, 'location.search').catch(() => 0),
  );
  say(
    Number(new URLSearchParams(String(q)).get('page')) > 0,
    'GB opens the book at its page',
    q,
  );
  w.close();
  await until(() => w.isDestroyed());
  await calm();
  const was = await text('.ask1');
  say(
    await js<boolean>(m, '!!document.querySelector(\'[data-k="go.map"]\')'),
    'and it has a place on the map',
  );
  await click('[data-k="go.map"]');
  say(
    await js<boolean>(m, "!!document.querySelector('.stage2')"),
    'which shows beside the chapter',
  );
  await key('FF');
  say((await text('.ask1')) === was && !!was, 'the card is still there', [
    was,
    await text('.ask1'),
  ]);
  // every place it comes from, under its answer
  if (!(await js<boolean>(m, "!!document.querySelector('.answer')"))) {
    await key('Space');
  }
  await js(
    m,
    `(u=>{u.links.push({kind:'lecture',label:"Professor's slides",file:'C:/x/wren.pdf',by:''});study.refresh();study.draw()})((r=>r.trail[r.at].o.u)(study.now()))`,
  );
  await calm();
  say(
    (await js<string>(
      m,
      "[...document.querySelectorAll('.place1 .kind1')].map(e=>e.textContent).join()",
    )) === 'Vid,Book,Slide,Map',
    'the vid, the book, the slide, and the map',
    await text('.places1'),
  );
  say(
    /^Vid Dr\. Lark, part 1, at 24:10 “the flyer comes before anything else” GV Book Hale.*, p\. \d+ .* GB Slide .*, slide 14 Checking the flyer GS Map Concept map: .* GM$/.test(
      await text('.places1'),
    ),
    'each says where, and its key',
    await text('.places1'),
  );
  await shot(m, 'places');
  const V = `${C}|vid:madeup01801`;
  const at0 = async () =>
    js<number>(
      m,
      `load().then(()=>data.courses.flatMap(c=>c.groups.flatMap(g=>g.units.flatMap(u=>u.items))).find(i=>i.id==='vid:madeup01801').at)`,
    );
  await js(m, `pane.watched('${V}',{at:300,length:4284,pieces:[[0,300]]})`);
  await calm();
  await key('GV');
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  say(
    !!(await until(
      async () =>
        js<boolean>(
          v,
          'v.readyState>1&&!v.seeking&&v.currentTime>=1450&&v.currentTime<1475&&look.was===300',
        ).catch(() => 0),
      15_000,
    )),
    'GV opens the vid when it says this',
    await js<[number, {was: number; n: number}]>(v, '[v.currentTime,look]'),
  );
  await js(v, 'watched.length&&(fresh.push([1450,1470]),report())');
  await calm();
  say((await at0()) === 300, 'a look leaves where you were in it', await at0());
  await js(m, `pane.open('${V}',{at:2000})`);
  say(
    !!(await until(
      async () => js<boolean>(v, 'Math.abs(v.currentTime-2000)<1'),
      8000,
    )) && byKind('vid').length === 1,
    'an open one goes there too',
  );
  await js(v, 'fresh.push([2000,2061]);jump(2061)');
  await until(async () => (await at0()) > 2000, 5000);
  say(
    (await at0()) > 2000,
    'and once you have played a minute there, that is where you are',
    await at0(),
  );
  v.close();
  if ((await until(() => v.isDestroyed(), 4000)) === null) v.destroy();
  await calm();
  const n1 = await js<number>(
    m,
    "it.c.links.findIndex(l=>l.kind==='syllabus')",
  );
  await js(m, `pane.link('${C}',null,${n1},false,2)`);
  const s2 = sure(await until(() => byKind('pages')[0]), 'the pages window');
  say(
    /[?&]page=2(&|$)/.test(
      String(
        await until(async () =>
          js<string>(s2, 'location.search').catch(() => 0),
        ),
      ),
    ),
    'slides open at their page',
  );
  s2.close();
  await until(() => s2.isDestroyed());
  // how it looks
  const over = async () =>
    js<[number, ...string[]]>(
      m,
      "(()=>{const f=document.querySelector('.study'),r=f.getBoundingClientRect();return [f.scrollWidth-f.clientWidth,...[...f.querySelectorAll('*')].filter(e=>e.tagName!=='CANVAS'&&e.getBoundingClientRect().right>r.right+1).slice(0,5).map(e=>e.className+e.tagName)]})()",
    );
  await shot(m, 'card');
  say(
    (await over())[0] <= 0,
    'nothing goes past its side in the panel',
    await over(),
  );
  await key('FP');
  await shot(m, 'window');
  await key('FP');
  await size(390, 844);
  await js(m, 'draw()');
  await js(m, 'enlarge(true)');
  await calm();
  say((await over()).length === 1, 'nor on a phone', await over());
  const g = await js<[number, number, number, number]>(
    m,
    "(()=>{const b=[...document.querySelectorAll('.grades .btn')].map(b=>b.getBoundingClientRect());return [b.length,Math.min(...b.map(r=>r.height)),Math.max(...b.map(r=>r.bottom)),innerHeight]})()",
  );
  say(
    g[1] >= 48 && g[2] <= g[3],
    'the buttons are at the bottom, large enough to tap',
    g,
  );
  await shot(m, 'phone.card');
  await key('Escape');
  await shot(m, 'phone.home');
  say(
    (await over()).length === 1,
    'nor does what there is to study',
    await over(),
  );
  await key('Escape');
  say(
    !(await js<boolean>(m, 'document.body.classList.contains("big")')),
    'Esc again goes back to the chapters',
  );
  await js(m, 'side(true);draw()');
  await calm();
  await shot(m, 'phone.list');
  // the other ways in: beside the chapter, by topic, by exam, and the menu of
  // the flashcards' button. And by hand on a flashcard
  await size(1440, 1000);
  for (const n of [2, 3]) await mark(n);
  const chapter = async () => {
    await js(m, `if(big)enlarge(false);show('${C}','lec','${U}')`);
    await calm();
  };
  const asked = async (what: string, button: string) => {
    await chapter();
    await click(button);
    say(!!(await text('.ask1')), what, (await text('.study')).slice(0, 200));
    await key('Escape');
  };
  await asked('beside the chapter: Study begins', '.deck [data-k="here"]');
  await asked("a topic's line beside the chapter", '.deck [data-k^="t"]');
  await chapter();
  await key('FF');
  await click('.study [data-k^="st"]');
  say(!!(await text('.ask1')), "a topic's line among the flashcards");
  await key('Escape');
  await click('.study [data-k^="gkite.101"]');
  say(!!(await text('.ask1')), "an exam's box begins its flashcards");
  await key('Escape');
  await chapter();
  await js(m, "calendar.show('month');calendar.at('2027-02-11')");
  await calm();
  await click('[data-k^="xckite.101"]');
  say(!!(await text('.ask1')), "and so does the exam's day in the calendar");
  await key('Escape');
  const entries = async () => {
    await chapter();
    await js(
      m,
      `menus.open('menu');document.querySelector('.tools [data-k="cards"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))`,
    );
    await calm();
    return js<string[]>(
      m,
      "[...document.querySelectorAll('dialog button.line')].map(b=>b.textContent)",
    );
  };
  const choose = async (n: number) => {
    await js(
      m,
      `document.querySelectorAll('dialog button.line')[${n}].click()`,
    );
    await calm();
  };
  const menu = await entries();
  say(
    menu.some(x => /^What's ready: \d+ flashcards?$/.test(x)) &&
      menu.some(x => /^Ch 18: \d+ flashcards?$/.test(x)),
    "the menu of the flashcards' button says what's ready, and how many",
    menu,
  );
  await choose(0);
  say(!!(await text('.ask1')), 'and begins it');
  await key('Escape');
  const weak = (await entries()).findIndex(x => x.endsWith('weakest first'));
  await choose(weak);
  say(weak !== -1 && !!(await text('.ask1')), 'also the weakest first');
  // the pen writes on a flashcard, and Clear takes it away
  const drawn = async () =>
    js<boolean>(
      m,
      "(c=>!!c&&c.width>0&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0))(document.querySelector('.study canvas'))",
    );
  const pen = async (type: string, x: number, y: number) =>
    js(
      m,
      `(o=>{const r=o.getBoundingClientRect();o.dispatchEvent(new PointerEvent('${type}',{bubbles:true,cancelable:true,pointerId:1,pointerType:'pen',clientX:r.left+${x},clientY:r.top+${y}}))})(document.querySelector('.study canvas').parentElement)`,
    ).catch(() => {});
  await pen('pointerdown', 40, 40);
  await pen('pointermove', 120, 90);
  await pen('pointerup', 120, 90);
  say(await drawn(), 'what the pen writes on a flashcard shows');
  await click('[data-k="wipe"]');
  say(!(await drawn()), 'and Clear takes it away');
  // a finger's swipe goes on, and the button goes back
  const swipe = async (by: number) => {
    await js(
      m,
      `(o=>{const e=(t,x)=>o.dispatchEvent(new PointerEvent(t,{bubbles:true,pointerId:2,pointerType:'touch',clientX:x,clientY:300}));e('pointerdown',500);e('pointerup',${500 + by})})(document.querySelector('.study'))`,
    );
    await calm();
  };
  const first = await text('.ask1');
  await swipe(-200);
  const second = await text('.ask1');
  say(
    second !== first && !!second,
    'a finger swiped to the left brings the next flashcard',
    [first, second],
  );
  await click('[data-k="before"]');
  say((await text('.ask1')) === first, 'and the button before goes back');
  await key('Escape');
  await chapter();
  // the professor's slides that have what a flashcard asks, on the computer
  const W = 'wool.130';
  const UW = `${W}/lec/ch.01`;
  const added = path.join(MINE, W, 'source/slides');
  const name = `${W}.ch.01.professor.lecture.pdf`;
  fs.mkdirSync(path.join(added, 'lec/ch.01/professor'), {recursive: true});
  fs.copyFileSync(
    path.join(MINE, W, 'source/reading/heddle/chapters/ch.01.fleece.pdf'),
    path.join(added, 'lec/ch.01/professor', name),
  );
  const courses: Record<string, object> = list.courses;
  courses[W] = {
    [UW]: {
      topics: [['01 Fleece', '1-1']],
      cards: [
        card('WL-01', 0, 'What is spun?', 'The **fleece**', {
          s: 'Made up',
          p: [name, 2, 'Washing the fleece'],
        }),
      ],
    },
  };
  fs.writeFileSync(path.join(deck, 'cards.json'), JSON.stringify(list));
  await size(1440, 1000);
  await js(m, `show('${W}','lec','${UW}')`);
  await until(
    async () =>
      js(
        m,
        `load(true).then(()=>data.courses.flatMap(c=>c.groups.flatMap(g=>g.units)).find(u=>u.path==='${UW}').links.some(l=>l.kind==='lecture'))`,
      ),
    15_000,
  );
  await calm();
  await click('[data-k="shunread"]'); // nothing of it is read yet
  await key('Space');
  if (!(await js(m, "!!document.querySelector('.answer')"))) await key('Space');
  say(
    (await text('.places1')).includes(
      'Slide Professor Skein, slide 2 Washing the fleece GS',
    ),
    "a flashcard's slide is one of its places on the computer",
    [await text('.places1'), (await text('.study')).slice(0, 200)],
  );
  await shot(m, 'slide.place');
  await key('GS');
  const s3 = await until(() => byKind('pages')[0], 8000);
  say(
    !!s3 &&
      /[?&]page=2(&|$)/.test(
        String(
          await until(async () => js(s3, 'location.search').catch(() => 0)),
        ),
      ),
    'and GS opens them at that slide',
  );
  s3?.close();
  say(
    !fs.existsSync(path.join(FROM, W, 'source/slides')),
    'the courses that every test has stay as they are',
  );
  t.app.exit(0);
};
export const before: WindowTest['before'] = () => {
  fs.cpSync(FROM, MINE, {recursive: true, preserveTimestamps: true});
  process.env['STUDY_PANE_COURSES'] = MINE;
};

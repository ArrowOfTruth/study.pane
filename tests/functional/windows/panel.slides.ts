// a list in the panel moves inside it: the page around it never does, on a
// computer and at the size of a tablet both ways, half of one, and a phone. The
// flashcards' own is swiped with a finger, and turned with the wheel
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const C = 'kite.101';
const U = `${C}/lec/ch.18`;
const TOPICS = 45; // more than any of these sizes has room for

interface Size {
  name: string;
  w: number;
  h: number;
  finger: boolean;
}
const SIZES: Size[] = [
  {name: 'a tablet', w: 1280, h: 800, finger: true},
  {name: 'a tablet held upright', w: 800, h: 1280, finger: true},
  {name: 'half of a tablet', w: 640, h: 800, finger: true},
  {name: 'half of a tablet held upright', w: 800, h: 640, finger: true},
  {name: 'a phone', w: 411, h: 914, finger: true},
  {name: 'a phone on its side', w: 914, h: 411, finger: true},
  {name: 'a computer', w: 1440, h: 900, finger: false},
  {name: 'a small window', w: 1000, h: 620, finger: false},
];
/** Every part that has a list, or a page of its own: how it's opened. */
const PARTS = {
  month: "(tools.open('calendar'),calendar.show('month'),1)",
  week: "(tools.open('calendar'),calendar.show('week'),1)",
  'study guide': "(tools.open('study.guide'),1)",
  'course map': "(tools.open('course.map'),1)",
  'concept map': "(tools.open('concept.map'),1)",
  'class notes': "(tools.open('class.notes'),1)",
  'add files': "(tools.open('adding'),1)",
  flashcards: "(tools.open('cards'),1)", // the last: it stays open
};
/** How far the page itself can move, and what's below the panel's edge. */
const LOOSE = `(()=>{
  const fit=document.querySelector('#fit');
  const end=fit.getBoundingClientRect().bottom+1;
  const held=e=>{for(let p=e.parentElement;p!==fit;p=p.parentElement)
    if(getComputedStyle(p).overflowY!=='visible')return true;
    return false};
  return {page:document.scrollingElement.scrollHeight-innerHeight,
    below:fit.hidden?['no panel']:[...fit.querySelectorAll('*')]
      .filter(e=>e.offsetHeight&&e.checkVisibility()&&e.getBoundingClientRect().bottom>end&&!held(e))
      .map(e=>e.innerText.slice(0,30))}})()`;
/** What of the flashcards moves: its list, or on a phone all of its page. */
const MOVES =
  "[...document.querySelectorAll('#fit .study,#fit .study>.calbody')].find(e=>getComputedStyle(e).overflowY==='auto'&&e.scrollHeight>e.clientHeight)";

export const run: WindowTest['run'] = async t => {
  const {app, say, calm, until, byKind, js, shot, clock, D, AT} = t;
  const from = path.join(AT, 'study.pane');
  const local = sure(process.env['STUDY_PANE_LOCAL']);
  fs.cpSync(path.join(from, 'cloud.sync/progress'), D, {recursive: true});
  fs.cpSync(path.join(from, 'written'), path.join(local, 'notes'), {
    recursive: true,
  });
  // the semester's own flashcards, and many topics in this chapter
  const deck = readOwn<{courses: Record<string, Record<string, unknown>>}>(
    fs.readFileSync(
      path.join(from, 'cloud.sync/tablet/cards/cards.json'),
      'utf8',
    ),
  );
  const all = Array.from({length: TOPICS}, (_, n) => n);
  sure(deck.courses[C])[U] = {
    topics: all.map(n => [`${String(n + 1).padStart(2, '0')} Topic`, '18-1']),
    cards: all.map(n => ({
      id: `CP-${n}`,
      t: n,
      q: `Question ${n}?`,
      a: `**Answer ${n}**`,
      s: 'Hale 3e, p. 641',
    })),
  };
  const cards = path.join(D, '../tablet/cards');
  fs.mkdirSync(cards, {recursive: true});
  fs.writeFileSync(path.join(cards, 'cards.json'), JSON.stringify(deck));

  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('.row')&&!!notes.ICON"),
  );
  await clock(m, '2027-02-02', 9, 55);
  await js(m, `show('${C}','lec','${U}')`);
  await js(m, 'load()');
  await calm();
  const line = m.webContents.debugger;
  line.attach('1.3');
  const page = async () =>
    js<number>(m, 'Math.round(document.scrollingElement.scrollTop)');
  const list = async () => js<number>(m, `${MOVES}?.scrollTop||0`);
  /** Move what's in the middle of the panel up, until something has moved. */
  const move = async (finger: boolean, far: number) => {
    const moved = async () =>
      until(async () => (await list()) || (await page()), 4000);
    const [x, y] = await js<[number, number]>(
      m,
      "(r=>[Math.round(r.x+r.width/2),Math.round(Math.min(r.y+r.height*0.8,innerHeight-90))])(document.querySelector('#fit').getBoundingClientRect())",
    );
    if (!finger) {
      const wheel = {type: 'mouseWheel', x, y, deltaX: 0, deltaY: far};
      await line.sendCommand('Input.dispatchMouseEvent', wheel);
      await moved();
      return;
    }
    const touch = async (type: string, ...at: number[]): Promise<void> => {
      await line.sendCommand('Input.dispatchTouchEvent', {
        type,
        touchPoints: at.map(to => ({x, y: to})),
      });
    };
    // a hidden window answers a touch only with its next frame, so they aren't
    // waited for one by one. The finger stays down until something has moved
    const down = [touch('touchStart', y)];
    for (let n = 1; n <= 10; n++) {
      down.push(touch('touchMove', y - (far * n) / 10));
    }
    await moved();
    await Promise.all([...down, touch('touchEnd')]);
  };

  /** Put fingers here on the panel, or none, and don't wait for the answer. */
  const fingers = (type: string, ...at: number[]) => {
    const touchPoints = at.map((y, id) => ({x: 960 + 90 * id, y, id}));
    const how = {type, touchPoints};
    sent.push(line.sendCommand('Input.dispatchTouchEvent', how));
  };
  const sent: Array<Promise<unknown>> = [];
  const past = async (at: number) =>
    until(async () => (await list()) > at, 4000);
  const isSame = async () => js<boolean>(m, 'under.isConnected');
  const isNew = async () => until(async () => !(await isSame()), 4000);
  /** Begin a swipe, and have the page read everything again meanwhile. */
  const swiped = async () => {
    // what waited for the finger before this one is drawn first
    await js(m, 'new Promise(done=>setTimeout(done,500))');
    await calm();
    await js(m, `(window.under=${MOVES},under.scrollTop=0,1)`);
    fingers('touchStart', 600);
    fingers('touchMove', 500);
    await past(0);
    fingers('touchMove', 499);
    await js(m, 'load(false)');
    fingers('touchMove', 500);
    return list();
  };
  /** What a swipe does when the page has to be drawn again before it's over. */
  const drawn = async () => {
    const half = await swiped();
    fingers('touchMove', 400);
    await past(half);
    const to = await list();
    say(
      (await isSame()) && to > half,
      'a swipe goes on, though the page is to be drawn again',
      [half, to],
    );
    fingers('touchEnd');
    say(
      (await isNew()) && (await list()) >= to,
      "it's drawn again once the finger is up, and the list stays where it is",
      [to, await list()],
    );

    await swiped();
    fingers('touchStart', 500, 500);
    fingers('touchMove', 500); // only the first is left
    await js(m, 'load(false)');
    say(await isSame(), 'a second finger that comes and goes changes nothing');
    fingers('touchEnd');
    say(await isNew(), "and it's drawn again after the first");

    await swiped();
    // a hidden window is drawn about once a second, and only then says it scrolled
    await js(
      m,
      `(window.glides=new Promise(done=>under.addEventListener('touchend',()=>{
        let n=0;const on=setInterval(()=>{
          under.dispatchEvent(new Event('scroll'));
          if(++n<20&&under.isConnected)return;
          clearInterval(on);done(under.isConnected)},40)})),1)`,
    );
    fingers('touchEnd');
    say(
      await js<boolean>(m, 'glides'),
      'a list that glides on after the finger is up does so',
    );
    say(await isNew(), "and it's drawn again once the list is at rest");

    await swiped();
    // it says it scrolled, on and on, as if it never came to rest
    await js(
      m,
      "(window.rolls=setInterval(()=>under.dispatchEvent(new Event('scroll')),40),1)",
    );
    fingers('touchEnd');
    say(
      await until(async () => !(await isSame()), 9000),
      "a list that never comes to rest: it's drawn again after a while all the same",
    );
    await js(m, '(clearInterval(window.rolls),1)');

    await swiped();
    await js(m, 'under.replaceChildren()');
    const lifted = Date.now();
    fingers('touchEnd');
    say(
      (await isNew()) && Date.now() - lifted < 4000,
      "what the finger was on is gone: it's drawn again once it's up",
      Date.now() - lifted,
    );

    await swiped();
    say(
      (await isSame()) && (await until(async () => !(await isSame()), 9000)),
      "a finger that never says it's up: it's drawn again after a while",
    );
    fingers('touchCancel');
    await Promise.all(sent);
  };

  m.setMinimumSize(300, 300);
  for (const {name, w, h, finger} of SIZES) {
    m.setContentSize(w, h);
    await line.sendCommand('Emulation.setTouchEmulationEnabled', {
      enabled: finger,
      maxTouchPoints: 5,
    });
    await js(m, 'shape.look()');
    await calm();
    const loose: Record<string, unknown> = {};
    for (const [part, open] of Object.entries(PARTS)) {
      await js(m, "document.body.classList.contains('big')&&enlarge(false)");
      await js(m, open);
      await calm();
      const its = await js<{page: number; below: string[]}>(m, LOOSE);
      if (its.page > 0 || its.below.length) loose[part] = its;
    }
    say(
      !Object.keys(loose).length,
      `${name}: every part stays inside the panel, and the page has nowhere to go`,
      loose,
    );
    await shot(m, name.replaceAll(' ', '.')); // which draws it: until a hidden window has, no finger moves it
    await move(finger, Math.round(h * 0.3));
    await calm();
    const moved = await list();
    say(
      moved && (await page()) === 0,
      `${name}: ${finger ? 'a swipe' : 'the wheel'} over the flashcards moves only their list`,
      [moved, await page()],
    );
    if (name === 'a tablet') await drawn();
    await js(m, `(e=>{if(e)e.scrollTop=e.scrollHeight})(${MOVES})`);
    say(
      await js<boolean>(
        m,
        "(e=>e.getBoundingClientRect().bottom<=document.querySelector('#fit').getBoundingClientRect().bottom)([...document.querySelectorAll('#fit .whole button')].at(-1))",
      ),
      `${name}: and its last line can be reached`,
    );
    await js(m, 'scrollTo(0,0)');
  }
  line.detach();
  app.exit(0);
};

// The panel of the computer's main window with more flashcards than it has room
// for, and a finger or a wheel on it. panel.slides.ts and panel.redrawn.ts use it
import fs from 'node:fs';
import path from 'node:path';
import {readOwn, sure} from '../../apps/shared/rules/sure.ts';
import type {Given} from './window.kit.ts';

const C = 'kite.101';
const U = `${C}/lec/ch.18`;
const TOPICS = 45; // more than any of these sizes has room for

/** What of the flashcards moves: its list, or on a phone all of its page. */
export const MOVES =
  "[...document.querySelectorAll('#fit .study,#fit .study>.calbody')].find(e=>getComputedStyle(e).overflowY==='auto'&&e.scrollHeight>e.clientHeight)";

/** Open the chapter with the many flashcards, and give what moves its list. */
export const crowdedPanel = async (t: Given) => {
  const {calm, until, byKind, js, clock, D, AT} = t;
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
  m.setMinimumSize(300, 300);
  /** Make the window this large, for a finger or a mouse. */
  const size = async (w: number, h: number, finger: boolean) => {
    m.setContentSize(w, h);
    await line.sendCommand('Emulation.setTouchEmulationEnabled', {
      enabled: finger,
      maxTouchPoints: 5,
    });
    await js(m, 'shape.look()');
    await calm();
  };
  return {m, line, page, list, move, size};
};

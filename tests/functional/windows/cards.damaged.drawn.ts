// Pictures of the places that lead to the flashcards, in the very states of
// their drawings: a chapter's page and the day of its exam, with a good list of
// flashcards and with a damaged one. What the Flashcards page itself says is in
// trouble.ts.
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const UNREAD = "Flashcards: can't be read";

export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, calm, shot} = t;
  const U = 'kite.101/lec/ch.18';
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  m.setBounds({x: 60, y: 60, width: 1400, height: 900});
  await js(m, `show('kite.101','lec','${U}')`);
  const deck = path.join(t.D, '../tablet/cards/cards.json');
  const card = (id: string, topic: number) => ({
    id,
    t: topic,
    q: 'What tugs?',
    a: 'The **line**',
    s: 'p. 6',
  });
  const good = JSON.stringify({
    format: 1,
    courses: {
      'kite.101': {
        [U]: {
          topics: [
            ['01 Flyers', '18-1'],
            ['02 Lines', '18-2'],
          ],
          cards: [card('CP-01', 0), card('CP-02', 0), card('CP-03', 1)],
        },
      },
    },
  });
  fs.mkdirSync(path.dirname(deck), {recursive: true});
  const has = async (at: string) =>
    js<string>(m, `document.querySelector('${at}')?.innerText||''`);
  const part = async () => has('#body .deck');
  const first = async () =>
    js<string>(m, `document.querySelector('[data-k="cardsl"]').textContent`);
  const press = async (k: string) =>
    js(m, `document.querySelector('[data-k="${k}"]')?.click()`);
  const middle = async (at: string) => {
    await js(
      m,
      `document.querySelector('${at}')?.scrollIntoView({block:'center'})`,
    );
    await calm();
  };
  const top = async () => {
    await js(m, "document.querySelector('.row').scrollIntoView({block:'end'})");
    await calm();
  };
  const listIs = async (damaged: boolean) => {
    fs.writeFileSync(deck, damaged ? good.slice(0, 60) : good);
    await js(m, 'load()');
    await calm();
  };
  const STATES: Array<[name: string, damaged: boolean]> = [
    ['good', false],
    ['damaged', true],
  ];
  for (const [state, damaged] of STATES) {
    await listIs(damaged);
    await middle('#body .deck');
    await shot(m, `chapter.${state}`);
    say(
      (await part()).includes(
        damaged ? "The list of flashcards can't be read" : '0 of 3 started',
      ),
      `a chapter's page has its flashcards' part: ${state}`,
      await part(),
    );
    say(
      (await first()) === (damaged ? UNREAD : 'Flashcards: none ready'),
      `the first screen of a phone says how they are: ${state}`,
      await first(),
    );
  }
  await js(m, "look('calendar')");
  await calm();
  for (const [state, damaged] of STATES) {
    await listIs(damaged);
    await top();
    await press('ekite.101lec/exam.01');
    await calm();
    await middle('.class2 > .entry.test');
    await shot(m, `exam.${state}`);
    const says = await has('[data-k="xckite.101lec/exam.01"]');
    say(
      says.startsWith(damaged ? UNREAD : 'Flashcards: 0 of 3 started'),
      `the day of the exam has its button: ${state}`,
      says,
    );
    // its words, the button, and the card around it
    const ends = await js<number[]>(
      m,
      `(()=>{const b=document.querySelector('[data-k="xckite.101lec/exam.01"]');
      if(!b)return [];const r=document.createRange();r.selectNodeContents(b);
      return [r,b,b.closest('.class2')].map(e=>e.getBoundingClientRect().right)})()`,
    );
    const [words = 1, button = 0, around = 0] = ends;
    say(
      words <= button && button <= around,
      `its words end in the button, and the button in its card: ${state}`,
      ends.join(' '),
    );
  }
  await press('xckite.101lec/exam.01');
  say(
    !!(await until(async () =>
      (await has('.study')).includes("The list of flashcards can't be read ("),
    )),
    'it opens the Flashcards page, which says why',
    await has('.study'),
  );
  await calm();
  await shot(m, 'flashcards.damaged');
  // put right, without its time saying so: only Try again looks at it anew
  const {atime, mtime} = fs.statSync(deck);
  fs.writeFileSync(deck, good);
  fs.utimesSync(deck, atime, mtime);
  await press('cardsagain');
  say(
    !!(await until(
      async () =>
        (await part()).includes('0 of 3 started') &&
        (await has('.study')).includes('0 of 3 started'),
    )),
    "Try again on a chapter's page reads it again, for every place",
    `${await part()} ${await has('.study')}`,
  );
  // and from the Flashcards page
  fs.writeFileSync(deck, good.slice(0, 60));
  await js(m, 'load()');
  await until(async () => (await part()).includes("can't be read"));
  const then = fs.statSync(deck);
  fs.writeFileSync(deck, good);
  fs.utimesSync(deck, then.atime, then.mtime);
  await press('retry');
  say(
    !!(await until(
      async () =>
        (await part()).includes('0 of 3 started') &&
        (await first()) === 'Flashcards: none ready',
    )),
    'and so does the one on the Flashcards page',
    `${await part()} ${await first()}`,
  );
  app.exit(0);
};

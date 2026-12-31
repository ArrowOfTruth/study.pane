// What a screen reader is told: that a save failed, and nothing when it worked,
// a flashcard's answer and the next question, how Sync and Add went, and what
// the vid's button does.
import {ipcMain} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {signedIn} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

// each live region's words, every time they change. "! " before what breaks in
const HEAR = `window.heard=[];new MutationObserver(l=>{for(const x of l){const n=(x.target.closest?x.target:x.target.parentElement)?.closest('[role=alert],[aria-live]');if(n&&n.textContent){const s=(n.matches('[role=alert],[aria-live=assertive]')?'! ':'')+n.textContent.replace(/\\s+/g,' ').trim();if(heard.at(-1)!==s)heard.push(s)}}}).observe(document.body,{subtree:true,childList:true,characterData:true});0`;

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, wait} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  m.setContentSize(1440, 1000);
  await until(async () =>
    js(m, "!!document.querySelector('.row')&&!!notes.ICON"),
  );
  await signedIn(t, m);
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  await js(m, HEAR);
  const heard = async () => js<string>(m, "heard.join(' / ')");
  const forget = async () => js(m, 'heard.length=0');

  // a typed note
  const type = async (words: string) =>
    js(
      m,
      `document.querySelector('.typed').focus();document.execCommand('insertText',false,'${words}')`,
    );
  const line = async () =>
    js<string>(m, "document.querySelector('.kept1')?.textContent||''");
  await js(
    m,
    "notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','2027-01-19')",
  );
  await until(async () => js(m, "!!document.querySelector('.typed')"));
  await calm();
  await forget();
  await type('kept');
  await until(async () => (await line()).startsWith('Saved'));
  say((await heard()) === '', 'a note that is saved is silent', await heard());
  ipcMain.removeHandler('keep');
  ipcMain.handle('keep', () => 'the disk is full');
  await type(' lost');
  await until(async () => (await line()).includes('Not saved'));
  await type(' and more');
  await wait(900);
  say(
    (await heard()) === '! Not saved: the disk is full',
    'one that is not breaks in with why, once however long you go on',
    await heard(),
  );

  // flashcards, from a small list of their own
  const deck = path.join(
    sure(process.env['STUDY_PANE_PROGRESS']),
    '../tablet/cards',
  );
  const card = (id: string, q: string, a: string, more?: object) => ({
    id,
    t: 0,
    q,
    a,
    s: 'Hale 3e',
    ...more,
  });
  const cards = [
    card('MC-01', 'Which one is made of paper?', '**the skin**', {
      o: ['the reel', 'the skin'],
      r: 1,
    }),
    card('CP-01', 'What does the long tail do?', 'It **drags**\nand steadies.'),
    card('CP-02', 'Name the part.', 'The **front loop**', {n: 'At the front.'}),
  ];
  fs.mkdirSync(deck, {recursive: true});
  fs.writeFileSync(
    path.join(deck, 'cards.json'),
    JSON.stringify({
      format: 1,
      courses: {
        'kite.101': {
          'kite.101/lec/ch.18': {topics: [['01 Kites', '18-1']], cards},
        },
      },
    }),
  );
  await js(m, "pane.mark('kite.101|read:ch.18:hale:18-1',true)");
  await js(m, 'load()');
  await calm();
  await js(m, "tools.open('cards')");
  await calm();
  await js(m, "document.querySelector('[data-k=cards1]').click()");
  await calm();
  const press = async (q: string) => {
    await js(m, `document.querySelector('${q}').click()`);
    await calm();
  };
  const told = async (what: string, is: string) => {
    say((await heard()) === is, what, await heard());
    await forget();
  };
  await forget();
  await press('[data-k=c0]');
  await told(
    'a pick is answered: the right one, and yours',
    'b, the skin, Right. a, the reel, Your pick.',
  );
  await press('[data-k=g4]');
  await told('after grading, the next question', 'What does the long tail do?');
  await press('[data-k=show]');
  await told('the answer, when it is shown', 'It drags and steadies.');
  await press('[data-k=g4]');
  await told('and the next question again', 'Name the part.');
  await press('[data-k=show]');
  await told('with its note', 'The front loop At the front.');
  await press('[data-k=g4]');
  await told('and at the end, that that was all', "That's all that was ready.");

  // Sync by its key: with the menu open, the keyboard is on its own line there
  await js(m, "tools.open('calendar')");
  await calm();
  await forget();
  await js(m, "act('sync')");
  await until(async () => (await heard()).includes(' / '));
  await told('Sync says that it began, and how it went', 'Syncing / Saved');

  // Add files, one of two that can't be added
  ipcMain.removeHandler('add');
  ipcMain.handle('add', (_, what: unknown) => {
    const x = {id: 'slides', label: 'Slides', says: 'Nothing is made.'};
    const row = (id: string) => ({id, name: `${id}.pptx`, choices: [x]});
    return what === 'choose'
      ? {rows: [row('a'), row('b')], places: {}}
      : what === 'guess'
        ? {what: 'slides', sure: true}
        : what === 'put'
          ? [
              {id: 'a', ok: true},
              {id: 'b', ok: false, wrong: 'The disk is full.'},
            ]
          : null;
  });
  await js(m, "act('add')");
  await calm();
  await press('[data-k=choose]');
  await until(async () =>
    js(m, "document.querySelector('[data-k=put]').textContent==='Add 2 files'"),
  );
  await forget();
  await press('[data-k=put]');
  await told(
    'Add says what it does, how it went, and what went wrong',
    'Adding 2 files / 1 file added. b.pptx: The disk is full.',
  );

  // the vid's button is named by what it would do now
  await js(m, "localStorage.setItem('answers','closed')");
  await js(
    m,
    "pane.view().then(v=>pane.open('kite.101|'+v.courses.find(c=>c.code==='kite.101').groups.flatMap(g=>g.units).find(u=>u.scope==='ch.18').items.find(i=>i.type==='vid'&&/part 1/i.test(i.title)).id))",
  );
  const v = sure(await until(() => byKind('vid')[0]), 'the vid');
  await until(async () =>
    js(v, "!!info&&document.querySelector('video').readyState>2").catch(
      () => 0,
    ),
  );
  const named = async (is: string, what: string) => {
    const name = async () =>
      js<string>(
        v,
        "document.querySelector('#play').getAttribute('aria-label')",
      );
    await until(async () => (await name()) === is, 8000).catch(() => {});
    say((await name()) === is, what, await name());
  };
  const press1 = async () => js(v, "document.querySelector('#play').click()");
  // a test's pane starts a vid by itself
  await named('Pause', 'a vid that plays: Pause');
  await press1();
  await named('Play', 'one that is stopped: Play');
  await press1();
  await named('Pause', 'and playing again: Pause');
  t.app.exit(0);
};

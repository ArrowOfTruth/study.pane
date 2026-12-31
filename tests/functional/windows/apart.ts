// a part of the panel in a window of its own: opened, used, and brought back,
// always in one place at a time
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {BrowserWindow} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, shot, calm, first} = t;
  const C = 'kite.101';
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, `show('${C}','lec','${C}/lec/ch.18')`);
  await calm();
  const text = async (w: BrowserWindow, q: string) =>
    js<string>(
      w,
      `document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g,' ')||''`,
    );
  const click = async (w: BrowserWindow, q: string) => {
    await js(w, `document.querySelector(${JSON.stringify(q)}).click()`);
    await calm();
  };
  const key = async (w: BrowserWindow, k: string) => {
    w.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    await calm();
  };
  const own = async (id: string) =>
    until(() => {
      const w = byKind('part').find(x => x.part === id && !x.isDestroyed());
      return w && !w.calls && w;
    }, 12_000);
  const gone = async (id: string) =>
    until(() => !byKind('part').some(w => w.part === id), 6000);
  say(
    await js<boolean>(
      m,
      '!!document.querySelector(\'#fit .calhead [data-k="pop.calendar"]\')',
    ),
    'the calendar has the button',
  );
  await js(m, "calendar.at('2027-02-04')");
  await calm();
  await click(m, '#fit [data-k="pop.calendar"]');
  const k = await own('calendar');
  await calm();
  say(
    !!k &&
      (await text(k, '.calhead h2')).includes('February 2027') &&
      (await js<string>(
        k,
        "document.querySelector('.oneday.picked,.day1.picked,[aria-current=date],.picked')?.dataset.day||calendar.where().day||''",
      )
        .then(d => d.includes('2027-02-04'))
        .catch(() => true)),
    'it opens in a window of its own, where you were in it',
    await text(sure(k), '.calhead h2'),
  );
  assert.ok(k, 'the calendar window');
  say(
    await js<boolean>(
      k,
      "!document.querySelector('main').offsetWidth&&!document.querySelector('.rail').offsetWidth&&document.documentElement.scrollWidth<=innerWidth&&!document.querySelector('.popb')",
    ),
    'with nothing else on it',
  );
  await shot(k, 'calendar');
  say(
    (await text(m, '#fit')).includes('In a window of its own Calendar') &&
      (await js<boolean>(m, "!document.querySelector('#fit .grid')")),
    'the panel says so, and does not show it twice',
    await text(m, '#fit'),
  );
  await shot(m, 'away');
  await click(m, '[data-k=goto]');
  say(byKind('part').length === 1, 'Go to it opens no second one');
  await key(m, 'KV');
  say(
    !!(await until(
      async () => js<boolean>(k, "!!document.querySelector('.cal.week')"),
      4000,
    )),
    'its keys reach it from the main window',
  );
  await key(k, 'KV');
  say(
    !!(await until(
      async () => js<boolean>(k, "!!document.querySelector('.cal.month')"),
      4000,
    )),
    'and work in it',
  );
  await key(k, 'MM');
  say(
    !!(await until(async () => js<boolean>(m, "it.tab==='concept.map'"), 4000)),
    "another part's key shows that one in the panel",
  );
  // changes go to and fro
  await js(m, `pane.plan('${C}|18-7','2027-02-04')`).catch(() => {});
  const id = await js<string>(
    m,
    "now.items.find(i=>i.type==='reading'&&!i.done&&!i.planned).id",
  );
  await js(m, `pane.plan('${C}|${id}','2027-02-05')`);
  say(
    !!(await until(
      async () =>
        js<boolean>(
          k,
          `data.courses.flatMap(c=>c.groups.flatMap(g=>g.units.flatMap(u=>u.items))).find(i=>i.id==='${id}').planned==='2027-02-05'`,
        ),
      5000,
    )),
    'what changes in one shows in the other',
  );
  // the concept map goes along with the chapter
  await key(m, 'PM');
  const c = await own('concept.map');
  await calm();
  say(
    !!c && (await text(c, '#fit')).includes('Ch 18 Concept map'),
    'PM: the concept map too',
    await text(sure(c), '.calhead'),
  );
  assert.ok(c, 'the concept map window');
  await shot(c, 'map');
  await js(m, `show('${C}','lec','${C}/lec/ch.20')`);
  say(
    !!(await until(
      async () => (await text(c, '#fit')).includes('Ch 20'),
      5000,
    )),
    'another chapter in the main window, and it goes along',
    await text(c, '#fit'),
  );
  await shot(c, 'map.none');
  await js(m, `show('${C}','lec','${C}/lec/ch.18')`);
  say(
    !!(await until(
      async () => (await text(c, '#fit')).includes('Ch 18 Concept map'),
      5000,
    )),
    'and back',
  );
  // flashcards: the one you're on comes along both ways
  const deck = path.join(
    sure(process.env['STUDY_PANE_PROGRESS']),
    '../tablet/cards',
  );
  fs.mkdirSync(deck, {recursive: true});
  fs.writeFileSync(
    path.join(deck, 'cards.json'),
    JSON.stringify({
      format: 1,
      courses: {
        [C]: {
          [`${C}/lec/ch.18`]: {
            topics: [
              ['01 Flyers and Kites', '18-1'],
              ['02 The Bridle', '18-3'],
            ],
            cards: Array.from({length: 8}, (_, n) => ({
              id: `RQ-${10 + n}`,
              t: n > 5 ? 1 : 0,
              q: `Question ${n}?`,
              a: `**Answer ${n}**`,
              s: 'Hale 3e, Checkpoint 1, p. 641, answer p. 1202',
            })),
          },
        },
      },
    }),
  );
  await js(m, 'load()');
  await calm();
  const face = async (w: BrowserWindow) => text(w, '#fit .face');
  await js(m, "tools.open('cards')");
  await calm();
  await js(m, "study.begin({kind:'unit',c:it.c,u:it.u},'unread')");
  await calm();
  const q = await face(m);
  say(/Question \d/.test(q), 'studying in the panel', q);
  await key(m, 'PF');
  const f = await own('cards');
  await calm();
  say(
    !!(await until(async () => (await face(sure(f))) === q, 5000)),
    'PF: the same flashcard in its own window',
    await face(sure(f)),
  );
  assert.ok(f, 'the flashcards window');
  await shot(f, 'cards');
  await key(f, 'Space');
  say(
    !!(await until(
      async () => js<boolean>(f, "!!document.querySelector('.answer')"),
      3000,
    )),
    'and its keys work there',
  );
  await js(m, "tools.open('calendar')");
  await js(m, "study.topic(it.c,it.u,'02 The Bridle')");
  await calm();
  say(
    /Question [67]/.test(await face(f)),
    'a topic picked elsewhere starts in it',
    await text(f, '#fit'),
  );
  const at = await face(f);
  await js(m, "tools.open('cards')");
  await calm();
  f.close();
  await gone('cards');
  await calm();
  say(
    !!(await until(async () => (await face(m)) === at, 5000)),
    'closed, it goes on in the panel',
    [at, await face(m)],
  );
  // class notes, with what's being typed
  await js(m, "tools.open('class.notes')");
  await calm();
  await key(m, 'PN');
  const n = await own('class.notes');
  await calm();
  say(
    !!n && (await text(n, '#fit')).includes('Class notes'),
    'PN: class notes',
  );
  assert.ok(n, 'the class notes window');
  await js(
    m,
    "notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','2027-01-19')",
  );
  say(
    !!(await until(
      async () =>
        js<boolean>(
          n,
          "it.tab==='notes'&&!!document.querySelector('.paper [contenteditable]')||!!document.querySelector('[contenteditable]')",
        ),
      5000,
    )),
    "a class's notes open there",
  );
  await calm();
  await js(
    n,
    "document.querySelector('[contenteditable]').focus();document.execCommand('insertText',false,'the reel holds the line')",
  );
  await calm();
  await js(m, "apart.out('class.notes')&&pane.back('class.notes')");
  await gone('class.notes');
  say(
    !!(await until(
      async () =>
        (
          await js<string>(
            m,
            "document.querySelector('#fit [contenteditable]')?.innerText||''",
          )
        ).includes('the reel holds the line'),
      6000,
    )),
    'brought back, with every word',
    await text(m, '#fit'),
  );
  // the places, and closing
  k.setBounds({x: 120, y: 90, width: 900, height: 700});
  await calm();
  k.close();
  await gone('calendar');
  await js(m, "tools.open('calendar')");
  say(
    !!(await until(
      async () => js<boolean>(m, "!!document.querySelector('#fit .grid')"),
      5000,
    )),
    'the calendar is back too',
  );
  // Your courses can change just while it opens, so it reads them again before
  // it's done: it still goes on from where you were
  const others = new Set(
    [...byKind('main'), ...byKind('part')].map(w => w.webContents),
  );
  let reads = 0; // how often its page read your courses, and then your answers
  first('yours', async (page, what) => {
    if (what !== 'cards' || others.has(page) || ++reads > 1) return;
    page.send('changed');
    await until(() => reads > 1, 5000);
  });
  await js(m, "calendar.at('2027-03-09')");
  await calm();
  await key(m, 'PK');
  const k2 = await own('calendar');
  say(
    !!k2 && k2.getBounds().width === 900,
    'and opens again where it was',
    k2 && k2.getBounds(),
  );
  assert.ok(k2, 'the calendar window again');
  first('yours');
  say(reads > 1, 'your courses changed while it opened', reads);
  say(
    (await text(k2, '.calhead h2')).includes('March 2027'),
    'where you were in it, also when your courses change meanwhile',
    await text(k2, '.calhead h2'),
  );
  await key(k2, 'PK');
  say(!!(await gone('calendar')), 'its own key brings it back');
  await key(m, 'PS');
  await own('study.guide');
  await key(m, 'PC');
  const co = sure(await own('course.map'), 'the course map window');
  await calm();
  await shot(co, 'course');
  say(byKind('part').length === 3, 'three at once');
  await js(m, "menus.open('menu')");
  await calm();
  say(
    (await js<number>(
      m,
      "document.querySelectorAll('.toolrow .popb').length",
    )) === 7,
    'the menu has one for each of the seven',
  );
  await shot(m, 'menu');
  await js(m, 'menus.close()');
  await key(co, 'YY');
  say(
    !!(await until(() => byKind('pages')[0], 8000)),
    'YY from one of them opens the syllabus',
  );
  // one part's window asks for another part's, and the calendar in its own
  // is asked from here, and asks back
  co.webContents.sendInputEvent({type: 'keyDown', keyCode: 'PK'});
  // asked for while that window is still opening: it gets it once it can
  const coming = sure(
    await until(() => byKind('part').find(x => x.part === 'calendar')),
    'the calendar window, again',
  );
  const early = !!coming.calls;
  await js(m, "calendar.at('2027-02-11')");
  const k3 = sure(await own('calendar'), 'the calendar window, open');
  say(!!k3, "a part's key for a window of its own works in another part's too");
  say(
    !!(await until(
      async () => (await text(k3, '.dayrow h2')) === 'Thursday, February 11',
      5000,
    )),
    'a day asked for while the calendar window opens shows in it',
    [early, await text(k3, '.dayrow h2')],
  );
  await click(k3, `[data-k="ekite.101lec/exam.01"]`);
  await click(k3, `[data-k="t${C}${C}/lec/ch.28"]`);
  say(
    !!(await until(
      async () => (await text(m, '.where')) === 'KITE 101 LEC, Ch 28',
      5000,
    )),
    'a chapter picked in the calendar window shows in the main one',
    await text(m, '.where'),
  );
  t.app.once('will-quit', () =>
    say(true, 'closing the main window closes them all'),
  );
  m.close();
  await t.wait(6000);
  say(false, 'should have quit');
  t.app.exit(1);
};

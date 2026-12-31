// Where the keyboard is left: after Sync, after Add, on leaving a typed note
// with Esc, and after a study guide's topic button. It's back where it was, or
// at the first thing of what opened. And Esc puts a chapter's name away.
import {ipcMain} from 'electron';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, wait} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  m.setContentSize(1440, 1000);
  await until(async () =>
    js(m, "!!document.querySelector('.row')&&!!notes.ICON"),
  );
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  const key = async (k: string) => {
    m.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    if (k === 'Return') {
      m.webContents.sendInputEvent({type: 'char', keyCode: '\r'});
    }
    m.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  const go = async (q: string) =>
    js(m, `document.querySelector('${q}').focus()`);
  const press = async (q: string) => {
    await go(q);
    await key('Return');
  };
  // where the keyboard is, by the name the pane gives it, and whether it shows
  const at = async () =>
    js<string>(
      m,
      "(e=>e===document.body?'nowhere':e.dataset.k||e.tagName)(document.activeElement)",
    );
  const is = async (where: string, what: string) => {
    say((await at()) === where, what, await at());
  };

  await press('[data-k=menu]');
  await press('dialog [data-k=sync]');
  await is('sync', 'after Sync it stays on Sync');
  await until(async () =>
    js(
      m,
      "document.querySelector('dialog [data-k=sync] .name').innerText==='Sync'",
    ),
  );
  await calm();
  await is('sync', 'also once it has said how it went');
  await key('Escape');

  // Add files, from the menu, and with its key
  await press('[data-k=menu]');
  await press('dialog [data-k=add]');
  await is('close', 'Add files opens at the first thing in it, the way out');
  await key('Escape');
  await is('menu', 'and Esc goes back to where it was');
  await go('[data-k=list], .row button');
  const was = await at();
  await js(m, "act('add')");
  await calm();
  await is('close', 'by its key too');
  await press('[data-k=close]');
  await is(was, 'and closing it goes back');

  // the Add in it, which can't be pressed while the files are copied
  ipcMain.removeHandler('add');
  ipcMain.handle('add', async (_, what: unknown) => {
    if (what === 'choose') {
      const x = {id: 'slides', label: 'Slides', says: 'Nothing is made.'};
      return {rows: [{id: 'a', name: 'a.pptx', choices: [x]}], places: {}};
    }
    if (what === 'guess') return {what: 'slides', sure: true};
    if (what !== 'put') return null;
    await wait(1500);
    return [{id: 'a', ok: true}];
  });
  await js(m, "act('add')");
  await calm();
  await press('[data-k=choose]');
  await until(async () =>
    js(m, "!document.querySelector('[data-k=put]').disabled"),
  );
  await go('[data-k=put]');
  m.webContents.sendInputEvent({type: 'keyDown', keyCode: 'Return'});
  m.webContents.sendInputEvent({type: 'char', keyCode: '\r'});
  m.webContents.sendInputEvent({type: 'keyUp', keyCode: 'Return'});
  await wait(500);
  await is('put', 'while it adds, it stays on Add');
  await until(async () => js(m, "!document.querySelector('.ft')"));
  await calm();
  await is('close', 'and once they are added, at the first thing');
  await key('Escape');

  // a typed note, opened from each place that can
  const left = async (where: string, what: string) => {
    await until(async () => (await at()) === 'typed');
    await key('Escape');
    await is(where, what);
  };
  await js(m, "calendar.at('2027-01-19')");
  await calm();
  const day = 'nkite.101lec2027-01-19';
  await press(`.under [data-k="${day}"]`);
  await left(day, 'Esc from a note goes back to its class in the calendar');
  await js(m, "tools.open('cards')");
  await press('[data-k=menu]');
  await key('Escape');
  await js(m, 'document.activeElement.blur()');
  await js(m, "act('notes')");
  await calm();
  await until(async () => (await at()) === 'typed');
  await key('Escape');
  await calm();
  const first = await js<string>(
    m,
    "fit.querySelector('button:not(:disabled)').dataset.k",
  );
  await is(first, 'and with nowhere to go back to, at the first thing there');
  // a chapter's own line of its class notes
  await js(
    m,
    "notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','2027-01-19')",
  );
  await calm();
  await js(
    m,
    "document.querySelector('.typed').focus();document.execCommand('insertText',false,'kept')",
  );
  await js(m, 'notes.done()');
  const line = '.mynotes [data-k^=ulec]';
  await until(async () => js(m, `!!document.querySelector('${line}')`));
  await calm();
  const mine = await js<string>(
    m,
    `document.querySelector('${line}').dataset.k`,
  );
  await press(line);
  await left(mine, "and to the chapter's line of notes it was opened from");

  // a study guide's topics take the keyboard along
  await js(m, "tools.open('study.guide')");
  const inGuide = (code: string) =>
    `(d=>${code})(document.querySelector('.guide1 iframe').contentDocument)`;
  await until(async () => js(m, inGuide("!!d?.querySelector('nav button')")));
  await calm();
  await js(m, inGuide("d.querySelectorAll('nav button')[2].click()"));
  const topic = await js<string[]>(
    m,
    inGuide(
      "[d.activeElement.textContent,d.querySelectorAll('nav button')[2].textContent,getComputedStyle(d.activeElement).outlineStyle]",
    ),
  );
  say(
    topic[0] === topic[1] && topic[2] === 'none',
    "a study guide's topic button takes the keyboard to its heading, and nothing shows there",
    topic,
  );

  // the name beside a chapter's number
  const tip = async () =>
    js<boolean>(m, "!document.querySelector('.tip').hidden");
  const chapter = await js<{x: number; y: number}>(
    m,
    "(r=>({x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}))(document.querySelector('nav .unit').getBoundingClientRect())",
  );
  m.webContents.sendInputEvent({type: 'mouseMove', ...chapter});
  await until(tip);
  say(await tip(), 'the mouse over a chapter shows its name');
  await js(m, 'document.activeElement.blur()'); // out of the study guide
  await key('Escape');
  say(!(await tip()), 'and Esc puts it away, with the mouse still there');
  t.app.exit(0);
};

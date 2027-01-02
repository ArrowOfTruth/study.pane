// A disk that takes 1.5 s for each file: the windows go on, and what you do as
// the pane closes, or Windows does, is there all the same.
import {BrowserWindow} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const SLOW = 1500; // ms, for what's in it, and again for its name

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, calm, wait, J, app} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await calm();
  const C = 'kite.101';
  const [one, two, three] = (
    await js<string[]>(
      m,
      `data.courses.find(c=>c.code==='${C}').groups.flatMap(g=>g.units).flatMap(u=>u.items).filter(i=>!i.done).map(i=>'${C}|'+i.id)`,
    )
  ).slice(0, 3);
  const isDone = (key: string | undefined) =>
    !!J(C)?.items[sure(key).slice(C.length + 1)]?.done;
  const mark = async (key: string | undefined) =>
    js(m, `void pane.mark(${JSON.stringify(key)},true)`);

  let under = 0;
  const {open} = fs.promises;
  fs.promises.open = async (...a: Parameters<typeof open>) => {
    const its = await open(...a);
    const sync = its.sync.bind(its);
    its.sync = async () => {
      under++;
      await wait(SLOW);
      await sync();
      under--;
    };
    return its;
  };

  // each answer of the pane, as a key would have it
  let worst = 0;
  const asks = async (ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const from = performance.now();
      await js(m, 'pane.keys()');
      worst = Math.max(worst, performance.now() - from);
      await wait(20);
    }
  };
  await mark(one);
  const typed = js<string>(
    m,
    `pane.keep('notes','${C}',{key:'lec/2027-01-19',last:0,note:{html:'typed',at:Date.now(),saw:{}}})`,
  );
  const from = Date.now();
  let took = 0;
  void typed.then(() => {
    took = Date.now() - from;
  });
  await asks(1000);
  say(under > 0 && !took, 'the disk still takes it', `${under}, ${took}`);
  say(
    await js<boolean>(m, `pane.view().then(v=>JSON.stringify(v).length>0)`),
    'the list comes meanwhile',
  );
  await asks(3000);
  say(worst < 500, 'the windows go on meanwhile', `${Math.round(worst)} ms`);
  say((await typed) === '', 'what was typed is kept');
  say(took >= 2 * SLOW, 'and only said so once the disk has it', `${took} ms`);
  await until(() => isDone(one), 10_000);
  say(isDone(one), 'the checkmark is saved');

  await mark(two);
  say(!isDone(two), 'the next one is on its way');
  m.emit('session-end');
  say(isDone(two), 'Windows shuts down: it is there in that same step');

  await mark(three);
  const bounds = path.join(app.getPath('userData'), 'windows.json');
  app.on('before-quit', () => {
    say(isDone(three), 'the pane closes: it is there before it ends');
    say(
      !fs
        .readdirSync(app.getPath('userData'))
        .some(f => f === 'notes.json' || f === 'progress.unsaved.json'),
      'and nothing of it waits anymore',
    );
  });
  app.on('will-quit', () => {
    say(fs.existsSync(bounds), 'where the window was is kept too');
    say(!BrowserWindow.getAllWindows().length, 'every window is closed');
    app.exit(0);
  });
  m.close();
  await wait(20_000);
  say(false, 'it closes');
  app.exit(1);
};

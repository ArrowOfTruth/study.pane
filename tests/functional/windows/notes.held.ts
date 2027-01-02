// Another program has the file open that a typed note is kept in on this
// computer, while the note is saved. Once it's closed, the next try takes that
// file away, or an older text would be under the note at the next start.
import {app} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, wait, D} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  await until(async () => js(m, "!!document.querySelector('.row')"));
  await calm();
  const safe = path.join(app.getPath('userData'), 'notes.json');
  const keep = async (html: string, at: number, last: number) => {
    const its = {key: 'lec/2027-01-19', last, note: {html, at, saw: {}}};
    return js<string>(
      m,
      `pane.keep('notes', 'kite.101', ${JSON.stringify(its)})`,
    );
  };
  const now = Date.now();
  say((await keep('a', now, 0)) === '', 'a note is kept');
  const {renameSync, rmSync} = fs;
  let tries = 0;
  const held = (f: fs.PathLike) => {
    if (f !== safe) return;
    tries++;
    throw Object.assign(new Error('open'), {code: 'EPERM'});
  };
  Object.assign(fs, {
    renameSync: (from: string, to: string) => {
      held(to);
      renameSync(from, to);
    },
    rmSync: (f: string, o?: fs.RmOptions) => {
      held(f);
      rmSync(f, o);
    },
  });
  const wrong = await keep('ab', now + 1, now);
  say(wrong !== '', 'what comes while that file is open is not', wrong);
  const no = await js<string>(m, "pane.stopped('notes')");
  say(no.includes('notes.json'), 'and it says which file it is', no);
  const its = path.join(D, 'devices', sure(process.env['STUDY_PANE_DEVICE']));
  const text = fs.readFileSync(path.join(its, 'kite.101.notes.json'), 'utf8');
  say(text.includes('"ab"'), "the note is in the course's file", text);
  // the pane tries again by itself. However often, no window loads again for it
  const told: string[] = [];
  const send = m.webContents.send.bind(m.webContents);
  m.webContents.send = (name: string, ...a: unknown[]) => {
    told.push(name);
    send(name, ...a);
  };
  // the note's own file was just written, and the windows hear of that half a
  // second later (fs.watch in main.ts)
  let had = -1;
  while (had < told.length) {
    had = told.length;
    await wait(1500);
  }
  told.length = 0;
  const {now: clock} = Date;
  const before = tries;
  for (let n = 1; n < 5; n++) {
    Date.now = () => clock() + n * 1_000_000;
    await js(m, "pane.stopped('notes')");
  }
  say(
    tries >= before + 4 && !told.includes('changed'),
    'held for long, it is tried again, and no window hears of it',
    [tries - before, told],
  );
  Object.assign(fs, {renameSync, rmSync});
  Date.now = () => clock() + 9_000_000;
  const yes = await js<string>(m, "pane.stopped('notes')");
  say(
    yes === '' && !fs.existsSync(safe) && !fs.existsSync(`${safe}.parts`),
    'once it is closed, the next try takes it away',
    [yes, fs.readdirSync(path.dirname(safe)).filter(f => f.includes('notes'))],
  );
  Date.now = clock;
  const {problems} = await js<{problems: string[]}>(m, 'pane.view()');
  say(
    !problems.length && told.includes('changed'),
    'and the windows are told that nothing is wrong anymore',
    [problems, told],
  );
  t.app.exit(0);
};

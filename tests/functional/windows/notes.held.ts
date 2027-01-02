// Another program has the file open that a typed note is kept in on this
// computer, while the note is saved. Once it's closed, the next save takes that
// file away, or an older text would be under the note at the next start.
import {app} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, D} = t;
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
  const held = (f: fs.PathLike) => {
    if (f === safe) throw Object.assign(new Error('open'), {code: 'EPERM'});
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
  Object.assign(fs, {renameSync, rmSync});
  // as the page does after 10 s, and the pane each minute
  const yes = await js<string>(m, "pane.stopped('notes')");
  say(
    yes === '' && !fs.existsSync(safe) && !fs.existsSync(`${safe}.parts`),
    'once it is closed, the next save takes it away',
    [yes, fs.readdirSync(path.dirname(safe)).filter(f => f.includes('notes'))],
  );
  t.app.exit(0);
};

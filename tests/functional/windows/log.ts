// an error that nobody catches in the pane's main program is in this computer's
// log, without what it says, and the pane goes on
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, app} = t;
  await until(() => byKind('main')[0]);
  const logs = path.resolve(
    sure(process.env['STUDY_PANE_PROGRESS']),
    '../logs',
  );
  const lines = () =>
    fs
      .globSync('*/*.txt', {cwd: logs})
      .flatMap(f => fs.readFileSync(path.join(logs, f), 'utf8').split('\n'))
      .filter(l => l.includes(' | crash | '));
  // the test's own would call it a fault, and Electron's would ask on the screen
  const others = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  let heard = 0;
  process.once('uncaughtException', () => {
    heard += 1;
  });
  setTimeout(() => {
    throw new RangeError('what I typed');
  }, 0);
  await until(() => heard);
  for (const l of others) process.on('uncaughtException', l);
  say(heard === 1, 'what hears of the error without the log still does');
  await until(() => lines().length);
  const [its = '', ...more] = lines();
  say(
    /\| crash \| RangeError at .*\(log\.ts:\d+\)/.test(its) && !more.length,
    'it is one line in the log, with where it was',
    [its, ...more],
  );
  say(!its.includes('typed'), 'and without what the error says', its);
  say(byKind('main').length === 1, 'the pane goes on');
  app.exit(0);
};

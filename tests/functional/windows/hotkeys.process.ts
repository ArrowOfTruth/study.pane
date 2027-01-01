// The process that the global hotkeys have (apps/windows/hotkeys.ts): when it's
// there, what it costs while nothing is pressed, and what happens without it. No
// key is pressed here: hotkeys.ts does that.
import {app, globalShortcut, utilityProcess} from 'electron';
import cp from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {isNumber, sure} from '../../../apps/shared/rules/sure.ts';
import {PANE} from '../../../apps/windows/where.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const gone = 'Study Pane hotkeys';
const KEY = 'Ctrl+Alt+Shift+F22';
const OTHER = 'Ctrl+Alt+Shift+F21';
const VID = 'kite.101|vid:madeup01801';

/** The processes there are for the hotkeys. */
const there = () => app.getAppMetrics().filter(p => p.name === gone);
/** Whether any program has a key. Taking it for a moment is how to tell. */
const isTaken = (key: string) => {
  const isFree = globalShortcut.register(key, () => {});
  if (isFree) globalShortcut.unregister(key);
  return !isFree;
};

export const run: WindowTest['run'] = async t => {
  const {say, wait, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js(m, "!!document.querySelector('.row')"));
  const set = async (play: string[]) =>
    js(
      m,
      `pane.keys().then(k=>pane.setKeys({...k,'global.play':${JSON.stringify(play)}})).then(()=>1)`,
    );
  const open = async () => {
    await js(m, `pane.open('${VID}')`);
    return sure(await until(() => byKind('vid')[0]), 'the vid window');
  };
  // pane.takenKeys waits until the last change is done
  const done = async () => js<string[]>(m, 'pane.takenKeys()');

  const v = await open();
  await done();
  say(!there().length, 'none while no hotkey is set', there().length);
  await set([KEY]);
  say(!(await done()).length, 'the key is free for the pane');
  const [first] = there();
  say(there().length === 1, 'one once a hotkey is set and a vid is open');
  say(isTaken(KEY), 'and it has the key');
  say(
    !globalShortcut.isRegistered(KEY),
    "not by Electron's own way, which can't tell a press from holding",
  );

  const used = () => there()[0]?.cpu.cumulativeCPUUsage ?? Number.NaN;
  await wait(500); // it has only just started
  const before = used();
  await wait(4000);
  const spent = used() - before;
  say(
    isNumber(spent) && spent < 0.05,
    'while nothing is pressed it takes no time of the processor',
    {seconds: spent, of: 4, memory: there()[0]?.memory},
  );

  await set([OTHER]);
  say(!(await done()).length && isTaken(OTHER), 'another key is taken');
  say(!isTaken(KEY), 'and the one before is given back');
  say(
    there().length === 1 && there()[0]?.pid !== first?.pid,
    'by one process, in place of the one before',
  );
  v.destroy();
  say(
    await until(() => !there().length),
    'it ends when the last vid is closed',
  );
  say(!isTaken(OTHER), 'and gives the key back');

  // the pane is gone, without a word to it: here a program in its place
  const pane = cp.spawn('cmd', ['/c', 'pause'], {stdio: 'pipe'});
  const alone = utilityProcess.fork(
    path.join(PANE, 'apps/windows/hotkeys.process.ts'),
    [String(pane.pid), JSON.stringify([['play', KEY]])],
  );
  let code: number | null = null;
  alone.once('exit', c => {
    code = c;
  });
  say(await until(() => isTaken(KEY), 20_000), 'it runs for another program');
  pane.kill();
  say(
    await until(() => code === 0, 10_000),
    'it ends by itself when the pane is gone, also when that crashed',
    code,
  );

  // and without it: whatever ends it, a virus scanner or a fault
  const w = await open();
  await done();
  process.kill(sure(there()[0], 'its process').pid);
  say(
    await until(() => globalShortcut.isRegistered(OTHER)),
    "when it ends by itself, Electron's own way takes the key",
  );
  const trouble = path.join(app.getPath('userData'), 'hotkeys.trouble.txt');
  const says = fs.existsSync(trouble) ? fs.readFileSync(trouble, 'utf8') : '';
  say(
    /^20\S+ it ended by itself, with .+\n$/.test(says),
    'and a file says when and why',
    says,
  );
  await set([KEY]);
  await done();
  say(
    globalShortcut.isRegistered(KEY) && !there().length,
    'it stays so until the pane is closed, also with another key',
  );
  w.destroy();
  await wait(200);
  say(!isTaken(KEY), 'and the key is given back when the vid closes');
  app.exit(0);
};

// what you see when something on the computer goes wrong: what the pane keeps
// for itself can't be written, another program has a global key, or a file
// can't be what you add it as. And closing it while a vid asks
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {globalShortcut} from 'electron';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, asked, app, dialog} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const keys = async () =>
    js<Record<string, string[]>>(m, 'pane.keys()').then(k => k);
  const set = async (some: Record<string, string[]>) => {
    await js(
      m,
      `pane.keys().then(k=>pane.setKeys({...k,...${JSON.stringify(some)}}))`,
    );
    await calm();
  };
  const press = async (w: typeof m, k: string) => {
    w.webContents.sendInputEvent({type: 'keyDown', keyCode: k});
    w.webContents.sendInputEvent({type: 'keyUp', keyCode: k});
    await calm();
  };
  // what it keeps for itself can't be written: it all still holds until it closes
  await set({full: ['F7']});
  say(
    (await keys())['full']?.join(',') === 'F7',
    'a key you change is changed, though it can’t be kept',
    (await keys())['full'],
  );
  await press(m, 'F7');
  say(!!(await until(() => m.isFullScreen(), 5000)), 'and it works');
  await press(m, 'F7');
  await until(() => !m.isFullScreen(), 5000);
  say(
    !(await js<boolean>(m, 'pane.following(false)')),
    'the tablet stops following, though that can’t be kept',
  );
  m.setContentSize(900, 700);
  await calm();
  say(!asked().length, 'and nothing is asked or said about any of it', asked());
  // another program has the global key
  await set({'global.clear': ['Ctrl+Alt+F19']});
  await js(m, 'pane.settings()');
  const s = sure(
    await until(() => byKind('settings')[0]),
    'the Settings window',
  );
  const other = 'Another program uses its global key';
  say(
    !!(await until(async () =>
      js<boolean>(
        s,
        `document.body.innerText.includes(${JSON.stringify(other)})`,
      ).catch(() => false),
    )),
    'Settings says which global key another program has',
  );
  await press(s, 'F7');
  say(
    !!(await until(() => s.isFullScreen(), 5000)),
    'the key for full screen works in Settings too',
  );
  await press(s, 'F7');
  await until(() => !s.isFullScreen(), 5000);
  s.close();
  await until(() => s.isDestroyed());
  // a file that can't be what it's added as
  const from = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'pane.mishaps.')),
    'scan.xyz',
  );
  fs.writeFileSync(from, 'not slides');
  Object.assign(dialog, {
    // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
    showOpenDialog: async () => ({filePaths: [from]}),
  });
  await js(m, "adding.one('kite.101/lec/ch.18|slides')");
  say(
    !!(await until(async () =>
      js<boolean>(
        m,
        `document.querySelector('.adds')?.innerText.includes("A .xyz file can't be that.")`,
      ),
    )),
    'it’s listed with why, and isn’t filed',
    await js<string>(
      m,
      "document.querySelector('.adds')?.innerText.slice(0, 400)",
    ),
  );
  fs.rmSync(path.dirname(from), {recursive: true, force: true});
  // closing the pane while a vid asks: Keep watching keeps all of it open
  const K = 'kite.101|vid:madeup01801';
  await js(m, `pane.open('${K}')`);
  const v = sure(await until(() => byKind('vid')[0]), 'the vid window');
  await until(async () =>
    js<boolean>(v, '!!info&&v.duration>0').catch(() => 0),
  );
  const d = await js<number>(v, 'v.duration');
  await js(
    m,
    `pane.watched('${K}',{at:${d * 0.95},length:${d},pieces:[[0,${d * 0.95}]]})`,
  );
  await calm();
  t.answer(2);
  await js(m, 'pane.quit()');
  say(
    !!(await until(() =>
      asked().some(o => o.message === 'Mark this vid completed?'),
    )),
    'closing the pane asks about a vid you’ve all but watched',
    asked().map(o => o.message),
  );
  await calm();
  say(
    !m.isDestroyed() && !v.isDestroyed(),
    'Keep watching: the pane and the vid stay',
  );
  t.clearAsked();
  t.answer(1);
  app.once('will-quit', () => {}); // it's meant to close
  app.on('quit', () => {
    say(true, 'Not yet: all of it closes');
  });
  await js(m, 'pane.quit()');
  await until(() => m.isDestroyed());
};

export const before: WindowTest['before'] = t => {
  const own = t.app.getPath('userData');
  // a folder where each of these files belongs: none of them can be written
  for (const f of ['settings.json', 'keys.json', 'windows.json']) {
    fs.mkdirSync(path.join(own, f), {recursive: true});
  }
  // every global key is another program's, as far as the pane can tell
  globalShortcut.register = () => false;
};

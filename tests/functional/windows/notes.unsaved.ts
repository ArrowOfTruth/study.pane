// A typed note that couldn't be kept: "Not saved" stays, it's tried again by
// itself, and "Saved" is said only once it worked.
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

  let full = true;
  let tries = 0;
  const wrong = () => (full ? 'the disk is full' : '');
  ipcMain.removeHandler('keep');
  ipcMain.handle('keep', wrong);
  ipcMain.removeHandler('stopped');
  ipcMain.handle('stopped', (_, kind: unknown) => {
    if (kind !== 'notes') return '';
    tries++;
    return wrong();
  });
  const line = async () =>
    js<string>(m, "document.querySelector('.kept1')?.textContent||''");
  const shows = async (start: string, long = 8000) => {
    await until(async () => (await line()).startsWith(start), long).catch(
      () => {},
    );
    return (await line()).startsWith(start);
  };
  const open = async () => {
    await js(
      m,
      "notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','2027-01-19')",
    );
    await until(async () => js(m, "!!document.querySelector('.typed')"));
    await calm();
  };

  await open();
  await js(
    m,
    "document.querySelector('.typed').focus();document.execCommand('insertText',false,'kept late')",
  );
  say(await shows('Not saved'), 'it says that it is not saved', await line());
  await js(m, "document.querySelector('[data-k=today1]').click()");
  await calm();
  await open();
  say(await shows('Not saved'), 'and says so when opened again', await line());
  const before = tries;
  await wait(11_000);
  say(tries > before, 'it is tried again by itself', `${before}, ${tries}`);
  say((await line()).startsWith('Not saved'), 'and still said', await line());
  full = false;
  say(await shows('Saved', 15_000), 'once it works: Saved', await line());
  const done = tries;
  await wait(11_000);
  say(tries === done, 'and no more tries after that', `${done}, ${tries}`);
  t.app.exit(0);
};

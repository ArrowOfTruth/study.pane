// A class note is opened while another program lets nobody read the file it's in:
// the page can only show what waits to be saved. Typing on takes nothing away
// that it couldn't show, and the page has all of it once the file can be read.
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, D} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main screen');
  m.setContentSize(1440, 1000);
  await until(async () =>
    js(m, "!!document.querySelector('.row')&&!!notes.ICON"),
  );
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  const day = '2027-01-19';
  const file = path.join(
    D,
    'devices',
    sure(process.env['STUDY_PANE_DEVICE']),
    'kite.101.notes.json',
  );
  const html = async () =>
    js<string>(m, "document.querySelector('.typed')?.innerText||''");
  const open = async () => {
    await js(
      m,
      `notes.open(data.courses.find(c=>c.code==='kite.101'),'lec','${day}')`,
    );
    await until(async () => js(m, "!!document.querySelector('.typed')"));
    await calm();
  };
  const type = async (text: string) => {
    await js(
      m,
      `(()=>{const e=document.querySelector('.typed');e.focus();getSelection().selectAllChildren(e);getSelection().collapseToEnd();document.execCommand('insertText',false,'${text}')})()`,
    );
  };
  const back = async () => {
    await js(m, "document.querySelector('[data-k=today1]').click()");
    await calm();
  };
  await open();
  await type('from before');
  await back();
  await until(() => fs.existsSync(file));
  await js(m, "pane.stopped('notes')");

  const {readFileSync} = fs;
  let isHeld = true;
  Object.assign(fs, {
    readFileSync: (...a: unknown[]) => {
      if (isHeld && a[0] === file) {
        throw Object.assign(new Error('EBUSY: in use'), {code: 'EBUSY'});
      }
      return Reflect.apply(readFileSync, fs, a) as unknown;
    },
  });
  m.webContents.send('changed');
  await calm();
  const said = async () =>
    js<string>(m, "document.querySelector('#problems').innerText");
  await open();
  say(
    !(await html()).includes('before'),
    "what can't be read isn't shown",
    await html(),
  );
  say(
    (await said()).includes("can't be read"),
    'and the pane says so',
    await said(),
  );
  await type('since');
  await back();
  await open();
  say(
    (await html()).trim() === 'since',
    'opened again, it has what waits',
    await html(),
  );
  await type(' and on');
  const line = async () =>
    js<string>(m, "document.querySelector('.kept1')?.textContent||''");
  await until(async () => (await line()).startsWith('Not saved'), 20_000);
  say(
    (await said()).includes("Couldn't save your notes"),
    'which is said not to be saved',
    await said(),
  );
  isHeld = false;
  // the pane tries again by itself
  const now = () => fs.readFileSync(file, 'utf8');
  await until(() => now().includes('since and on'), 30_000).catch(() => {});
  const text = now();
  say(
    text.includes('since and on') && text.includes('from before'),
    'once the file can be read, both are in it',
    text,
  );
  say(
    (await html()).trim() === 'since and on',
    'the page stays as it is while the cursor is there',
    await html(),
  );
  await js(m, 'document.activeElement.blur()');
  m.webContents.send('changed');
  await until(async () => (await html()).includes('from before'), 8000).catch(
    () => {},
  );
  say(
    /^since and on\s+from before\s*$/.test(await html()),
    'without the cursor there, it has both, one under the other',
    await html(),
  );
  say(!(await said()), 'and nothing is wrong anymore', await said());
  t.app.exit(0);
};

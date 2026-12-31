// Pressing the Sync button while you're signed out: what you have is saved, and
// the courses' folder read again, as Sync always does. Only then does the page
// to sign in on open. It says so, or why the page can't be opened. No page is
// really opened, and nothing is signed in: up.to.date.ts has that.
import {shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const NOTE = '<p>before you sign in</p>';
const CANT = "The page to sign in on can't be opened: no browser";
const GO = 'Sign in on the page that opened in your browser.';

export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, D} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  const isKept = () =>
    fs
      .readdirSync(D, {recursive: true, encoding: 'utf8'})
      .some(
        f =>
          f.endsWith('.notes.json') &&
          fs.readFileSync(path.join(D, f), 'utf8').includes(NOTE),
      );
  let isBroken = true; // this computer has no browser
  const opened: Array<{readonly isKept: boolean; readonly at: number}> = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async () => {
    if (isBroken) throw new Error('no browser');
    opened.push({isKept: isKept(), at: Date.now()});
  };
  const named = async (what: string) =>
    until(async () => {
      await js(m, "document.querySelector('.tools')||menus.open('menu')");
      return js<boolean>(
        m,
        `document.querySelector('.tools [data-k=sync] .name')?.textContent===${JSON.stringify(what)}`,
      );
    });
  const press = async () =>
    js(m, "document.querySelector('.tools [data-k=sync]').click()");
  const heard = async (what: string) =>
    until(async () =>
      js<boolean>(
        m,
        `document.querySelector('#said').innerText===${JSON.stringify(what)}`,
      ),
    );

  await js(m, 'pane.settings()');
  const w = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  const isOut = await named('Signed out');
  await press();
  const isHeard = await heard(CANT);
  const isShown = await named(CANT);
  const isTold = await until(async () =>
    js<boolean>(
      w,
      `document.getElementById('syncing').textContent.includes(${JSON.stringify(CANT)})`,
    ),
  );
  say(
    isOut && isHeard && isShown && isTold,
    "when the page to sign in on can't be opened, the button says why, aloud too, and so does Settings",
    {isOut, isHeard, isShown, isTold},
  );

  isBroken = false;
  await named('Signed out');
  // what's typed is only written once you stop
  const change = {
    key: 'lec/2027-02-02',
    note: {html: NOTE, at: Date.now(), saw: {}},
    last: 0,
  };
  await js(m, `pane.keep('notes', 'kite.101', ${JSON.stringify(change)})`);
  const wasKept = isKept();
  const was = await js<number>(m, 'pane.asOf()');
  await press();
  const isNext = await heard(GO);
  const read = await js<number>(m, 'pane.asOf()');
  const [its] = opened;
  say(
    !wasKept && its?.isKept && was < read && read <= its.at,
    "it saves, and reads the courses' folder again, before the page opens",
    {wasKept, was, read, opened},
  );
  say(
    isNext && opened.length === 1,
    'and says aloud where to go on, with one page opened',
    opened.length,
  );

  // the line in the button's own menu does the same
  await js(m, "menus.close();tools.menu('sync')");
  await until(async () =>
    js<boolean>(m, "!!document.querySelector('dialog.ask .pickfrom button')"),
  );
  await js(
    m,
    "[...document.querySelectorAll('dialog.ask .pickfrom button')].find(b=>b.textContent==='Sign in').click()",
  );
  const isAgain = await until(() => opened.length === 2);
  const later = await js<number>(m, 'pane.asOf()');
  say(
    isAgain && later > read,
    '"Sign in" in the menu of the button does the same',
    {opened, read, later},
  );
  app.exit(0);
};

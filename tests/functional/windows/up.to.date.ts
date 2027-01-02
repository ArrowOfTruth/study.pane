// Settings, Syncing, says "Everything is up to date" only once it is: not while
// the pane knows of something that OneDrive doesn't have yet. And the Sync
// button on the main screen says when something didn't sync, and why. With a
// stand-in for Microsoft, and a folder of the test's own
import {shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {server} from '../../integration/syncing/computer/server.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Stand} from '../../integration/syncing/computer/server.ts';
import type {Syncs} from '../../../apps/shared/page/pane.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const LOCAL = sure(process.env['STUDY_PANE_LOCAL']);
const FROM = sure(process.env['STUDY_PANE_COURSES']);
const MINE = path.join(LOCAL, 'courses');
const T = 'school/courses';
const FILE = 'kite.101/product/x.waits.md';
const HERE = path.join(MINE, FILE);
const DONE = 'Everything is up to date';
const DECIDE =
  '1 file waits for your choice.Choose below. Everything else is up to date';
/** What the Sync button says: its name, whether it's yellow, and its own menu. */
interface Button {
  readonly name: string;
  readonly warns: boolean;
  readonly says: string;
  readonly lines: string[];
}
const BUTTON = `(async()=>{await tools.menu('sync');const d=document.querySelector('dialog.ask');
 const its={name:d.querySelector('h2').textContent,says:d.querySelector('.says').innerText,lines:[...d.querySelectorAll('.pickfrom button')].map(b=>b.textContent),warns:!!document.querySelector('.dock [data-k="menu"].warns')};
 menus.close();return its})()`;
let s: Stand | null = null;

export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, calm, shot} = t;
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- before() sets it
  while (!s) {
    await t.wait(50);
  }
  const {fake} = s;
  for (const d of fs.readdirSync(MINE, {recursive: true, encoding: 'utf8'})) {
    const f = path.join(MINE, d);
    const {mtimeMs} = fs.statSync(f);
    if (fs.statSync(f).isFile()) {
      const to = `${T}/${d.replaceAll('\\', '/')}`;
      fake.put(to, fs.readFileSync(f), Math.round(mtimeMs));
    }
  }
  const web: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async u => {
    web.push(u);
  };
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, 'pane.settings()');
  const w = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  const state = async () => js<Syncs & {line: boolean}>(w, 'pane.syncs()');
  const text = async () =>
    js<string>(w, "document.getElementById('syncing').textContent");
  const says = async (x: string) =>
    until(async () => (await text()).includes(x), 30_000);
  // before any syncing has begun, and not only while it uploads
  const waits = async () =>
    until(
      async () => !(await text()).includes(DONE) && !(await state()).running,
    );
  const there = () => String(fake.files(T).get(FILE));
  /** Whether it says so before OneDrive has this. */
  const early = async (what: string) => {
    let isEarly = false;
    await until(async () => {
      const now = await text();
      if (there() === what) return true;
      isEarly ||= now.includes(DONE);
      return false;
    }, 30_000);
    return isEarly;
  };
  await until(async () =>
    js<boolean>(w, '!!document.querySelector(\'[data-k="s.in"]\')'),
  );
  const button = async () => js<Button>(m, BUTTON);
  /** Wait until the button has this name, and give all it says then. */
  const named = async (name: string) =>
    (await until(async () => {
      const its = await button();
      return its.name === name && its;
    }, 30_000)) ?? {...(await button()), late: true};
  /** Press a line of the menu, or of the button's own. */
  const presses = async (what: string) =>
    js(
      m,
      `[...document.querySelectorAll('dialog.ask .pickfrom button')].find(b=>b.textContent.startsWith(${JSON.stringify(what)}))?.click()`,
    );
  const out = await named('Signed out');
  await js(m, "menus.open('menu')");
  await presses('Signed out');
  say(
    out.warns &&
      out.says.endsWith("You're signed out of OneDrive, so nothing syncs.") &&
      String(out.lines) === 'Sign in,Settings' &&
      !!(await until(() => web.length)),
    'signed out, the Sync button says so, and pressing it signs in',
    {out, web: web.length},
  );
  await js(m, 'menus.close()');
  web.length = 0;
  await js(w, 'document.querySelector(\'[data-k="s.in"]\').click()');
  await until(() => web.length);
  app.emit('second-instance', {}, ['x', s.yes(sure(web[0]))]);
  await until(async () => (await state()).last, 30_000);
  say(!!(await says(DONE)), 'once all of it is in OneDrive, it says so');
  const well = await named('Sync');
  say(
    !well.warns && String(well.lines) === 'Sync now,Settings',
    'and the Sync button has nothing to warn of',
    well,
  );

  // Once OneDrive's own line to the pane is open, the pane looks once more for
  // what came meanwhile, a second later. A file written just before that goes up
  // at once, and is never seen to wait: so first that look is over
  await until(async () => (await state()).line);
  const opened = Date.now();
  await until(async () => {
    const {last, running} = await state();
    return !running && Date.now() - Math.max(last, opened) > 2000;
  });
  fs.writeFileSync(HERE, 'A');
  const isKnown = await waits();
  const isBefore = there() !== 'A';
  const isEarly = await early('A');
  say(
    isKnown && isBefore && !isEarly && !!(await says(DONE)),
    'but not of what you write, before OneDrive has it',
    {isKnown, isBefore, isEarly},
  );

  // the pane itself keeps what's typed until you stop
  const typed = {html: '<p>typed</p>', at: Date.now(), saw: {}};
  const change = {key: 'lec/2027-02-04', note: typed, last: 0};
  await js(m, `pane.keep('notes', 'kite.101', ${JSON.stringify(change)})`);
  const isHeld = await waits();
  const isWritten = () =>
    [...fake.files(T)].some(
      ([p, b]) => p.endsWith('.notes.json') && String(b).includes(typed.html),
    );
  const isSoon = isWritten();
  await js(m, "pane.stopped('notes')");
  const isDone = await says(DONE);
  say(
    isHeld && !isSoon && isDone && isWritten(),
    'nor of what you type, also before you stop',
    {isHeld, isSoon, isDone},
  );

  const {copyFileSync} = fs;
  Object.assign(fs, {
    copyFileSync: (...a: Parameters<typeof copyFileSync>) => {
      if (String(a[0]) === HERE) {
        throw Object.assign(new Error('locked'), {code: 'EBUSY'});
      }
      copyFileSync(...a);
    },
  });
  fs.writeFileSync(HERE, 'B');
  await until(async () => (await state()).waits && !(await state()).running);
  const isSaid = await says('SyncingIt looks once a minute');
  const locked = await text();
  await js(w, "document.getElementById('syncing').scrollIntoView()");
  await calm();
  await shot(w, '1.locked');
  Object.assign(fs, {copyFileSync});
  s.tell();
  const isOpen = await early('B');
  say(
    isSaid && !locked.includes(DONE) && !isOpen && !!(await says(DONE)),
    'nor of a file that another program has open',
    {isSaid, locked, isOpen},
  );

  // changed in two places: the rest is up to date, and this waits for you
  const other = Buffer.from('from the tablet');
  s.say = () => [503, {}];
  fs.writeFileSync(HERE, 'C');
  fake.put(`${T}/${FILE}`, other, Date.now());
  s.say = null;
  s.tell();
  const isAsked = await says('Both changed');
  const isSettled = await says(DECIDE);
  const open = await text();
  await js(w, "document.getElementById('syncing').scrollIntoView()");
  await calm();
  await shot(w, '2.decide');
  const choice = await named('Not synced');
  let isOpened = false;
  t.first('settings', () => {
    isOpened = true;
  });
  await js(m, "tools.menu('sync')");
  await presses('Choose');
  say(
    choice.warns &&
      choice.says.endsWith('\n1 file waits for your choice.') &&
      String(choice.lines) === 'Choose,Sync now,Settings' &&
      !!(await until(() => isOpened)),
    'the Sync button says that a file waits for your choice, and Choose opens Settings',
    {choice, isOpened},
  );
  t.first('settings');
  await js(
    w,
    `document.querySelector(${JSON.stringify(`[data-k="s.both.${FILE}"]`)}).click()`,
  );
  const isOver = await says(DONE);
  say(
    isAsked &&
      isSettled &&
      !open.includes(DONE) &&
      isOver &&
      !(await text()).includes(DECIDE),
    'nor while a file waits for your choice: it says so, until you have chosen',
    {isAsked, isSettled, open, isOver},
  );
  const chosen = await named('Sync');
  say(!chosen.warns, 'and then the Sync button warns of nothing', chosen);

  // OneDrive has a fault of its own, and is well again
  s.say = () => [500, {}];
  s.tell();
  const wrong = await named('Not synced');
  s.say = null;
  s.tell();
  const again = await named('Sync');
  say(
    wrong.warns &&
      wrong.says.includes('Not synced: OneDrive has a problem of its own') &&
      String(wrong.lines) === 'Sync now,Settings' &&
      !again.warns,
    'when syncing fails, the Sync button says why, until it works again',
    {wrong, again},
  );
  app.exit(0);
};
export const before: WindowTest['before'] = () => {
  // one course, without its large files
  for (const d of ['kite.101', 'study.pane']) {
    fs.cpSync(path.join(FROM, d), path.join(MINE, d), {
      recursive: true,
      preserveTimestamps: true,
      filter: f => {
        const its = fs.statSync(f);
        return path.basename(f) !== '.git' && !(its.size > 200_000);
      },
    });
  }
  const list = path.join(MINE, 'study.pane/cloud.sync/tablet/snapshot.json');
  if (!fs.existsSync(list)) {
    fs.mkdirSync(path.dirname(list), {recursive: true});
    fs.writeFileSync(list, '{}');
  }
  const port = 23_000 + (process.pid % 18_000);
  process.env['STUDY_PANE_COURSES'] = MINE;
  // in the folder that syncs, as it really is
  process.env['STUDY_PANE_PROGRESS'] = path.join(
    MINE,
    'study.pane/cloud.sync/progress',
  );
  process.env['OneDriveConsumer'] = path.join(LOCAL, 'no.program.of.onedrives');
  process.env['STUDY_PANE_ONEDRIVE'] = JSON.stringify({
    login: `http://127.0.0.1:${port}`,
    files: `http://127.0.0.1:${port}`,
  });
  server({port})
    .then(x => {
      s = x;
    })
    .catch((e: unknown) => {
      throw e; // the runner writes it down
    });
};

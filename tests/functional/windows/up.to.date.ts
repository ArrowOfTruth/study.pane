// Settings, Syncing, says "Everything is up to date" only once it is: not while
// the pane knows of something that OneDrive doesn't have yet. With a stand-in
// for Microsoft, and a folder of the test's own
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
  'Something waits for you to decideChoose below. Everything else is up to date';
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
  const state = async () => js<Syncs>(w, 'pane.syncs()');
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
  await js(w, 'document.querySelector(\'[data-k="s.in"]\').click()');
  await until(() => web.length);
  app.emit('second-instance', {}, ['x', s.yes(sure(web[0]))]);
  await until(async () => (await state()).last, 30_000);
  say(!!(await says(DONE)), 'once all of it is in OneDrive, it says so');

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

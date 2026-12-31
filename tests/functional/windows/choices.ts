// what else the syncing part of Settings can do: which books and vids stay on
// this computer, comparing two versions, opening and moving the courses'
// folder, signing out, and what's said when one of those goes wrong. With a
// stand-in for Microsoft, and folders of the test's own
import {Menu, shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {server} from '../../integration/syncing/computer/server.ts';
import type {Stand} from '../../integration/syncing/computer/server.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {Syncs} from '../../../apps/shared/page/pane.ts';
import type {MessageBoxOptions} from 'electron';
import type {WindowTest} from '../../helpers/window.kit.ts';

const LOCAL = sure(process.env['STUDY_PANE_LOCAL']);
const FROM = sure(process.env['STUDY_PANE_COURSES']);
const OWN = path.join(LOCAL, 'own');
const MINE = path.join(LOCAL, 'courses');
const T = 'school/courses';
const LIST = 'study.pane/cloud.sync/tablet/snapshot.json';
let s: Stand | null = null;

/** Every file of the made-up courses, as [its place, its full path]. */
const files = () =>
  fs
    .readdirSync(FROM, {withFileTypes: true, recursive: true})
    .filter(d => d.isFile())
    .map(d => path.join(d.parentPath, d.name))
    .map((f): [string, string] => [
      path.relative(FROM, f).replaceAll('\\', '/'),
      f,
    ])
    .filter(([p]) => !p.split('/').includes('.git'));

export const run: WindowTest['run'] = async t => {
  const {app, dialog, say, until, byKind, js, calm, asked, answer} = t;
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- before() sets it
  while (!s) {
    await t.wait(50);
  }
  const all = files();
  for (const [p, f] of all) {
    const time = Math.round(fs.statSync(f).mtimeMs);
    s.fake.put(`${T}/${p}`, fs.readFileSync(f), time);
  }
  if (!s.fake.look(`${T}/${LIST}`)) {
    s.fake.put(`${T}/${LIST}`, Buffer.from('{}'), 1.7e12);
  }
  const web: string[] = [];
  const opened: string[] = [];
  let menu: Electron.Menu | null = null;
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async u => {
    web.push(u);
  };
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openPath = async f => {
    opened.push(f);
    return '';
  };
  // oxlint-disable-next-line typescript/unbound-method -- it's called on Menu, as before
  const {buildFromTemplate} = Menu;
  Menu.buildFromTemplate = template => {
    const its = buildFromTemplate.call(Menu, template);
    its.popup = () => {
      menu = its;
    };
    return its;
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
    until(async () => (await text()).includes(x));
  const has = async (k: string) =>
    js<boolean>(
      w,
      `!!document.querySelector(${JSON.stringify(`[data-k="s.${k}"]:not([disabled])`)})`,
    );
  const click = async (k: string) => {
    await until(async () => has(k));
    await js(
      w,
      `document.querySelector(${JSON.stringify(`[data-k="s.${k}"]`)}).click()`,
    );
  };
  const quiet = async (ms?: number) =>
    until(async () => (await state()).last && !(await state()).running, ms);
  const last = async (f: (o: MessageBoxOptions) => boolean, ms?: number) =>
    (await until(() => asked().some(o => f(o)), ms)) && asked().at(-1);

  // signing in
  const signIn = async () => {
    await click('in');
    await until(() => web.length);
    return sure(web.pop());
  };
  const no = await signIn();
  const back = new URL(s.yes(no));
  back.searchParams.delete('code');
  back.searchParams.set('error', 'access_denied');
  app.emit('second-instance', {}, ['x', String(back)]);
  say(
    !!(await until(async () =>
      (await state()).trouble?.startsWith("You didn't let the pane in"),
    )) && !(await state()).signedIn,
    'a sign-in that you called off changes nothing',
    await state(),
  );
  app.emit('second-instance', {}, ['x', s.yes(await signIn())]);
  await until(async () => has('out'));
  // 900 MB, twice: long, when the computer is slow or the tests are measured
  say(
    !!(await quiet(60_000)),
    'every file is compared with the one in OneDrive',
  );

  // what stays on this computer
  await click('want');
  const shown = sure(await until(() => menu), 'the menu');
  say(
    shown.items.map(i => `${i.label} ${i.checked}`).join(', ') ===
      'Books and other source files true, Saved vids true',
    'the books and the vids are on this computer until you choose otherwise',
    shown.items.map(i => i.label),
  );
  const book = sure(
    all.map(([p]) => p).find(p => /\/source\/reading\/.*\.pdf$/.test(p)),
  );
  const away = path.join(MINE, book);
  // oxlint-disable-next-line typescript/no-unsafe-call -- Electron says only Function of a menu item's click
  sure(shown.items[0]).click();
  say(
    !!(await until(() => !fs.existsSync(away))) &&
      !!s.fake.look(`${T}/${book}`) &&
      !!(await says('The vids, not the books')),
    'without the books, they are only in OneDrive',
    await text(),
  );
  // oxlint-disable-next-line typescript/no-unsafe-call -- Electron says only Function of a menu item's click
  sure(shown.items[1]).click();
  say(!!(await says('Neither')), 'and it says so when both are');
  await quiet();
  const key = 'kite.101|read:ch.18:hale:18-4';
  s.say = (_q, p) => (p.endsWith('/content') ? [500, {}] : null);
  await js(m, `void pane.open('${key}')`);
  // it's tried three times, with 4 and 8 seconds in between
  const o = await last(x => x.message.includes("couldn't be fetched"), 40_000);
  say(
    String(o?.detail).includes('problem of its own') && !byKind('pages').length,
    'when it cannot be fetched, it says why',
    o,
  );
  s.say = null;
  await js(m, `void pane.open('${key}')`);
  say(
    !!(await until(() => byKind('pages').length)) && !fs.existsSync(away),
    'and it is fetched as you open it, without staying',
  );
  byKind('pages')[0]?.close();

  // two versions of one file
  const one = sure(all.map(([p]) => p).find(p => p.endsWith('.wksht.pdf')));
  const here = path.join(MINE, one);
  s.say = () => [503, {}];
  fs.appendFileSync(here, '\n% A');
  const its = Buffer.concat([fs.readFileSync(here), Buffer.from('\n% B')]);
  s.fake.put(`${T}/${one}`, its, Date.now());
  s.say = null;
  s.tell();
  await until(async () => has(`compare.${one}`));
  say(
    !(await has(`mine.${one}`)),
    'before you have looked at both, neither can be picked over the other',
  );
  await click(`compare.${one}`);
  say(
    !!(await until(() => {
      const names = byKind('pages').map(x => x.getTitle());
      return ['This computer: ', 'OneDrive: '].every(n =>
        names.some(x => x.startsWith(n)),
      );
    })),
    'Compare opens both',
    byKind('pages').map(x => x.getTitle()),
  );
  for (const x of byKind('pages')) x.close();
  await until(async () => has(`theirs.${one}`));
  await calm();
  await t.shot(w, '1.compared');
  const q = (await state()).asks[0];
  say(
    (await js<string>(
      w,
      `pane.syncing('choose', ${JSON.stringify(one)}, 'mine', 'other', ${JSON.stringify(sure(q).there)})`,
    )) === 'It changed again. Choose once more.',
    'a choice about another version does nothing',
  );
  say(
    (await js<string>(w, "pane.syncing('compare', 'none')")) === '' &&
      (await js<string>(w, "pane.syncing('nothing')")) === '',
    'and neither does what is not there',
  );
  await click(`theirs.${one}`);
  say(
    !!(await until(() => fs.readFileSync(here).equals(its))),
    "OneDrive's comes in its place",
  );
  await quiet();
  // a choice that comes too late: another device was faster, and this page
  // hasn't heard of it yet
  s.say = () => [503, {}];
  fs.appendFileSync(here, '\n% C');
  const more = Buffer.concat([its, Buffer.from('\n% D')]);
  s.fake.put(`${T}/${one}`, more, Date.now());
  s.say = null;
  s.tell();
  const page = w.webContents;
  const send = page.send.bind(page);
  const drawn = async (name: string) => {
    const [wide = 0, high = 0] = w.getContentSize();
    for (const [form, zoom, width, height] of [
      ['computer', 1, 760, 676],
      ['computer.text.twice.as.large', 2, 1120, 1460],
    ] as const) {
      page.setZoomFactor(zoom);
      w.setContentSize(width, height);
      await calm();
      await js(w, "document.getElementById('syncing').scrollIntoView()");
      await calm();
      await t.shot(w, `${name}.${form}`);
    }
    page.setZoomFactor(1);
    w.setContentSize(wide, high);
  };
  for (const [name, newer, words] of [
    [
      'changed',
      Buffer.concat([more, Buffer.from('\n% E')]),
      'It changed again. Choose once more.',
    ],
    ['settled', fs.readFileSync(here), 'Already settled. Nothing was chosen.'],
  ] as const) {
    await until(async () => has(`both.${one}`));
    await quiet();
    const asks = (await state()).asks[0]?.there;
    page.send = (channel, ...a: unknown[]) => {
      if (channel !== 'syncing') send(channel, ...a);
    };
    s.fake.put(`${T}/${one}`, newer, Date.now());
    s.tell();
    await until(async () => (await state()).asks[0]?.there !== asks);
    page.send = send;
    await click(`both.${one}`);
    say(
      !!(await says(words)),
      `a choice that comes too late says so: ${name}`,
      await text(),
    );
    await drawn(name);
  }
  say(
    fs.readFileSync(here).equals(sure(s.fake.files(T).get(one))) &&
      [...s.fake.files(T).keys()].filter(p => p.endsWith('.wksht.pdf'))
        .length === all.filter(([p]) => p.endsWith('.wksht.pdf')).length,
    'and nothing was chosen: there is one of it, here and in OneDrive',
  );
  // as it was before, for what comes next
  s.fake.put(`${T}/${one}`, its, Date.now());
  s.tell();
  await until(() => fs.readFileSync(here).equals(its));
  await quiet();
  // and one of a kind that the pane doesn't open
  const other = 'kite.101/other.xyz';
  s.say = () => [503, {}];
  fs.writeFileSync(path.join(MINE, other), 'A');
  s.fake.put(`${T}/${other}`, Buffer.from('B'), Date.now());
  s.say = null;
  s.tell();
  await click(`compare.${other}`);
  say(
    !!(await last(x => (x.detail ?? '').includes("doesn't open that kind"))) &&
      !opened.length &&
      fs.readFileSync(path.join(MINE, other), 'utf8') === 'A',
    "a file of another kind is asked about too, but isn't opened",
    [opened, asked().at(-1)],
  );
  await click(`theirs.${other}`);
  say(
    !!(await until(
      () => fs.readFileSync(path.join(MINE, other), 'utf8') === 'B',
    )),
    'and syncs like any other',
  );
  await quiet();
  // written right after a newer one was put in its place, before anything else
  const {linkSync, renameSync} = fs;
  const then =
    (real: (from: fs.PathLike, to: fs.PathLike) => void) =>
    (from: fs.PathLike, to: fs.PathLike) => {
      real(from, to);
      if (to !== path.join(MINE, other)) return;
      Object.assign(fs, {linkSync, renameSync});
      fs.writeFileSync(to, 'D');
    };
  Object.assign(fs, {linkSync: then(linkSync), renameSync: then(renameSync)});
  s.fake.put(`${T}/${other}`, Buffer.from('C'), Date.now());
  s.tell();
  const isSent = await until(
    () => String(sure(s).fake.files(T).get(other)) === 'D',
  );
  const isDone = await says('Everything is up to date');
  say(
    isSent && isDone,
    'one that is written just as a newer one came goes up, and everything is up to date only then',
    {isSent, isDone},
  );
  await click('older');
  await until(() => opened.length);
  const older = path.join(sure(opened.pop()), '');
  say(
    fs
      .readdirSync(older, {recursive: true, encoding: 'utf8'})
      .some(f => f.endsWith(path.basename(one))),
    'and yours is with the older copies, which Show opens',
  );

  // many gone at once in OneDrive
  const gone = all
    .map(([p]) => p)
    .filter(p => p.startsWith('kite.101/product/') && p !== one)
    .slice(0, 45);
  const had = new Map(
    gone.map(p => [p, fs.readFileSync(path.join(MINE, p))] as const),
  );
  for (const p of gone) s.fake.del(`${T}/${p}`);
  s.tell();
  say(
    gone.length > 25 &&
      !!(await until(
        () => gone.every(p => !fs.existsSync(path.join(MINE, p))),
        20_000,
      )),
    'many gone in OneDrive at once: they go here too, and nothing is asked',
    [gone.length, await text()],
  );
  const kept = fs
    .readdirSync(older, {recursive: true, encoding: 'utf8'})
    .map(f => f.replaceAll('\\', '/'));
  say(
    gone.every(p =>
      kept.some(
        f =>
          f.endsWith(`/${p}`) &&
          fs.readFileSync(path.join(older, f)).equals(sure(had.get(p))),
      ),
    ),
    'and each is with the older copies',
    kept.length,
  );
  await quiet();

  // the folder
  await click('open');
  say(
    !!(await until(() => opened.includes(MINE))),
    'Open shows the folder',
    opened,
  );
  let to: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  Object.assign(dialog, {showOpenDialog: async () => ({filePaths: to})});
  await click('move');
  await quiet();
  to = [path.join(MINE, 'kite.101')];
  await click('move');
  say(
    !!(await says("Pick a folder that isn't in the one they are in now")),
    'the folder is never moved into itself',
    await text(),
  );
  let starts = 0;
  let quits = 0;
  app.relaunch = () => {
    starts += 1;
  };
  app.quit = () => {
    quits += 1;
  };
  to = [path.join(LOCAL, 'moved')];
  await click('move');
  say(
    !!(await until(() => starts && quits, 30_000)) &&
      readOwn<{courses: string}>(
        fs.readFileSync(path.join(OWN, 'courses.folder.json'), 'utf8'),
      ).courses === to[0] &&
      fs.readFileSync(path.join(sure(to[0]), one)).equals(its),
    'Move takes every file along, and the pane starts again from there',
    [starts, quits, await text()],
  );

  // signing out
  answer(1);
  await click('out');
  await last(x => x.message === 'Sign out of OneDrive?');
  say((await state()).signedIn, 'Cancel keeps you signed in');
  answer(0);
  await click('out');
  say(
    !!(await says("You're signed out, so nothing syncs")) &&
      fs.existsSync(path.join(sure(to[0]), one)),
    'Sign out does, and every file stays',
    await text(),
  );
  app.exit(0);
};
export const before: WindowTest['before'] = () => {
  fs.cpSync(FROM, MINE, {recursive: true, preserveTimestamps: true});
  const port = 22_000 + (process.pid % 19_000);
  process.env['STUDY_PANE_COURSES'] = MINE;
  process.env['STUDY_PANE_OWN'] = OWN; // where Move writes the new folder down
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

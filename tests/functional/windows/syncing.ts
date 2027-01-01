// the computer's own syncing, from Settings: signing in, one that changed in
// two places, and many removed at once. The first start is in setup.ts. With a
// stand-in for Microsoft, and a folder of the test's own
import {shell} from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {failsAt} from '../../helpers/sign.in.fails.ts';
import {server} from '../../integration/syncing/computer/server.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {Stand} from '../../integration/syncing/computer/server.ts';
import type {Syncs} from '../../../apps/shared/page/pane.ts';
import type {Stored} from '../../helpers/unit.kit.ts';
import type {Given, WindowTest} from '../../helpers/window.kit.ts';

const LOCAL = sure(process.env['STUDY_PANE_LOCAL']);
const AT = process.env['STUDY_PANE_COURSES'];
const MINE = path.join(LOCAL, 'courses');
const PORT = path.join(LOCAL, 'port.txt');
const THERE = path.join(LOCAL, 'onedrive.as.left.json');
const port = fs.existsSync(PORT)
  ? Number(fs.readFileSync(PORT, 'utf8'))
  : 21_000 + (process.pid % 20_000);
const T = 'school/courses';
// after a move, a file in the folder before that can't be brought over: there's
// a folder in its place
const WAS = path.join(LOCAL, 'courses.before');
const LEFT = 'kite.101/left.behind.md';
// the nightly copies
const NIGHTS = path.join(LOCAL, 'backups');
const nights = () =>
  fs.readdirSync(NIGHTS).filter(n => /^\d{4}\.\d\d\.\d\d$/.test(n));
let s: Stand | null = null;
export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, calm, shot} = t;
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- before() sets it
  while (!s) {
    await t.wait(50);
  }
  if (process.env['PT_AGAIN'] === '1') {
    await behind(t);
    return;
  }
  const all: Array<[string, string]> = [];
  const go = (at: string, rel: string[]) => {
    for (const d of fs.readdirSync(at, {withFileTypes: true})) {
      const p = [...rel, d.name];
      if (d.name === '.git') continue;
      if (d.isDirectory()) {
        go(path.join(at, d.name), p);
      } else if (d.isFile()) {
        all.push([p.join('/'), path.join(at, d.name)]);
      }
    }
  };
  go(sure(AT), []);
  for (const [p, f] of all) {
    s.fake.put(
      `${T}/${p}`,
      fs.readFileSync(f),
      Math.round(fs.statSync(f).mtimeMs),
    );
  }
  if (!s.fake.look(`${T}/study.pane/cloud.sync/tablet/snapshot.json`)) {
    s.fake.put(
      `${T}/study.pane/cloud.sync/tablet/snapshot.json`,
      Buffer.from('{}'),
      1.7e12,
    );
  }
  const web: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async u => {
    web.push(u);
  };
  const mine = MINE;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, 'pane.settings()');
  const w = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(w, '!!document.querySelector(\'[data-k="s.in"]\')'),
  );
  const has = async (k: string) =>
    js<boolean>(
      w,
      `!!document.querySelector('[data-k="s.${k}"]:not([disabled])')`,
    );
  const click = async (k: string) => {
    await until(async () => has(k));
    await js(w, `document.querySelector('[data-k="s.${k}"]').click()`);
  };
  const text = async () =>
    js<string>(w, "document.getElementById('syncing').textContent");
  const state = async () => js<Syncs>(w, 'pane.syncs()');
  const picture = async (n: string) => {
    await js(w, "document.getElementById('syncing').scrollIntoView()");
    await calm();
    await shot(w, n);
  };
  await picture('1.sign.in');
  say(
    (await text()).includes("You're signed out, so nothing syncs"),
    'signed out, it says so',
  );
  say(
    (await state()).left?.includes(LEFT) && !(await text()).includes(LEFT),
    "nor does it say there what couldn't be brought over after a move",
  );
  await failsAt(t, {w, s, web, click, where: 'Settings'});
  await click('in');
  await until(() => web.length);
  say(
    sure(web[0]).startsWith(s.at) && sure(web[0]).includes('code_challenge'),
    "Microsoft's page opens in your browser",
  );
  app.emit('second-instance', {}, ['x', s.yes(sure(web[0]))]);
  say(!!(await until(async () => has('out'))), 'and it comes back signed in');
  // until every file was compared once, a change here can't be told from one
  // there, and the pane asks which to keep. That's 900 MB, twice: long, when the
  // computer is slow or the tests are measured
  say(
    !!(await until(
      async () => (await state()).last && !(await state()).running,
      60_000,
    )),
    'every file is compared with the one in OneDrive',
  );
  await picture('2.on');
  // the nightly copy (backup.ts), which the pane made as it started
  const line = 'A copy each night of what you wrote';
  say(
    !!(await until(async () => (await text()).includes(`${line}Last made `))),
    'Settings says when what you wrote was copied last',
    await text(),
  );
  const shows: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openPath = async f => {
    shows.push(f);
    return '';
  };
  await click('copies');
  await until(() => shows.length);
  say(shows.join(',') === NIGHTS, 'its button opens their folder', shows);
  const copy = path.join(NIGHTS, sure(nights()[0]));
  const yours = all
    .map(([p]) => p)
    .filter(p => /^[^/]+\/product\/(wkshts|notes)\//.test(p));
  say(
    yours.length > 0 &&
      yours.every(p =>
        fs
          .readFileSync(path.join(copy, p))
          .equals(fs.readFileSync(path.join(mine, p))),
      ) &&
      !fs.existsSync(path.join(copy, 'kite.101', 'source')),
    'it has every wksht and all class notes, and no book',
    yours.length,
  );
  say(
    (await text()).includes(sure((await state()).left)),
    "signed in, it says what couldn't be brought over after a move",
  );
  say(
    !/go back|old folder/i.test(await text()) && !(await text()).includes('..'),
    'there is no other folder, and no way back',
    await text(),
  );
  say(
    !s.asked.some(a => a.startsWith('PUT') || a.startsWith('DELETE')),
    'nothing in OneDrive was changed',
  );
  const starts: boolean[] = [];
  // the pane's own event, which Electron's types don't list
  const events: NodeJS.EventEmitter = app;
  events.on('with-windows', (on: boolean) => {
    starts.push(on);
  });
  say(
    (await state()).closed &&
      (await text()).includes('While the pane is closed'),
    'it keeps syncing while the pane is closed',
  );
  await click('closed');
  await until(async () => !(await state()).closed);
  await until(async () => has('closed'));
  say(
    starts.join(',') === 'false' &&
      !(await js<boolean>(
        w,
        'document.querySelector(\'[data-k="s.closed"]\').checked',
      )),
    'unless you turn that off: then Windows no longer starts it',
    starts,
  );
  await click('closed');
  say(
    !!(await until(async () => (await state()).closed)) &&
      starts.join(',') === 'false,true',
    'and on again',
    starts,
  );
  const one = sure(all.find(([p]) => p.endsWith('.wksht.pdf')))[0];
  const here = path.join(mine, one);
  const u = Date.now();
  fs.appendFileSync(here, '\n% mine');
  say(
    !!(await until(() =>
      String(sure(s).fake.files(T).get(one)).endsWith('% mine'),
    )),
    'what is written goes up by itself',
    Date.now() - u,
  );
  await until(async () => !(await state()).running);
  s.fake.put(
    `${T}/${one}`,
    Buffer.concat([fs.readFileSync(here), Buffer.from('\n% tablet')]),
    Date.now(),
  );
  s.tell();
  say(
    !!(await until(() => String(fs.readFileSync(here)).endsWith('% tablet'))),
    'and what another device wrote comes down, by the live line',
  );
  await until(async () => !(await state()).running);
  s.say = () => [503, {}];
  fs.appendFileSync(here, '\n% A');
  s.fake.put(`${T}/${one}`, Buffer.from('%PDF B'), Date.now());
  s.say = null;
  s.tell();
  say(
    !!(await until(async () => has(`both.${one}`))),
    'changed in two places: it asks',
  );
  await picture('5.both');
  say(
    String(fs.readFileSync(here)).endsWith('% A') &&
      String(s.fake.files(T).get(one)) === '%PDF B',
    'and touches neither',
  );
  await click(`both.${one}`);
  say(
    !!(await until(() =>
      String(
        sure(s)
          .fake.files(T)
          .get(one.replace('.wksht.pdf', '.copy.2.wksht.pdf')),
      ).endsWith('% A'),
    )) && String(fs.readFileSync(here)) === '%PDF B',
    'both are kept',
  );
  await until(
    async () => !(await state()).running && !(await state()).asks.length,
  );
  const gone = all
    .map(([p]) => p)
    .filter(p => p.includes('/product/') && p !== one)
    .slice(0, 31);
  for (const p of gone) {
    fs.rmSync(path.join(mine, p));
  }
  say(
    gone.length > 25 &&
      !!(await until(
        () => gone.every(p => !sure(s).fake.look(`${T}/${p}`)),
        20_000,
      )),
    'many gone at once: they go in OneDrive too, and nothing is asked',
    [gone.length, await text()],
  );
  say(
    sure(s).fake.bin.length >= gone.length,
    "into OneDrive's recycle bin",
    sure(s).fake.bin.length,
  );
  await until(
    async () => !(await state()).running && !(await state()).changed,
    30_000,
  );
  // the new start finds that tonight's isn't there yet
  fs.renameSync(copy, path.join(NIGHTS, '2020.01.01'));
  leave(s);
  t.app.exit(0);
};
// started by Windows, or as the pane closed: it syncs without a window, opens
// when you open the pane, and is there again once you close it
const behind = async (t: Given) => {
  const {app, say, until, byKind, js, calm, wins} = t;
  const mine = path.join(LOCAL, 'courses');
  const p = 'kite.101/product/x.made.elsewhere.md';
  const here = path.join(mine, p);
  sure(s).fake.put(`${T}/${p}`, Buffer.from('from the tablet'), Date.now());
  say(
    !!(await until(
      () =>
        fs.existsSync(here) &&
        fs.readFileSync(here, 'utf8') === 'from the tablet',
      30_000,
    )),
    'with no window: what another device wrote comes down',
  );
  fs.writeFileSync(here, 'from here');
  say(
    !!(await until(
      () => String(sure(s).fake.files(T).get(p)) === 'from here',
      30_000,
    )),
    'and what is written here goes up',
  );
  say(
    !!(await until(() => nights().length === 2, 30_000)),
    'and what you wrote is copied for the night',
    nights(),
  );
  say(wins().length === 0, 'nothing is on the screen', wins().length);
  app.emit('second-instance', {}, ['x']);
  const m = await until(() => byKind('main')[0]);
  say(
    !!m &&
      !!(await until(async () =>
        js<boolean>(m, "!!document.querySelector('.row')"),
      )),
    'opening the pane opens its window',
  );
  assert.ok(m, 'the main window');
  await calm();
  app.relaunch = o => {
    say(
      sure(o?.args).join(',') === '--syncing',
      'closing it: it goes on without a window',
      o,
    );
    app.exit(0);
  };
  m.close();
  await until(() => 0, 20_000);
  say(false, 'it goes on once it is closed');
  app.exit(1);
};
export const before: WindowTest['before'] = () => {
  if (process.env['PT_AGAIN'] !== '1') {
    fs.cpSync(sure(AT), MINE, {recursive: true, preserveTimestamps: true});
    const keep = path.join(LOCAL, 'syncing');
    const all: Array<[string, string]> = [
      [path.join(WAS, LEFT), 'written there last'],
      [path.join(keep, 'syncing.json'), JSON.stringify({was: WAS})],
      [
        path.join(keep, 'moved.json'),
        JSON.stringify({from: WAS, to: MINE, files: {}}),
      ],
    ];
    for (const [f, its] of all) {
      fs.mkdirSync(path.dirname(f), {recursive: true});
      fs.writeFileSync(f, its);
    }
    fs.mkdirSync(path.join(MINE, LEFT));
  }
  process.env['STUDY_PANE_COURSES'] = MINE;
  fs.writeFileSync(PORT, String(port));
  /* the new start finds OneDrive where it was */ process.env[
    'STUDY_PANE_ONEDRIVE'
  ] = JSON.stringify({
    login: `http://127.0.0.1:${port}`,
    files: `http://127.0.0.1:${port}`,
  });
  server({port})
    .then(x => {
      if (process.env['PT_AGAIN'] === '1') again(x);
      s = x;
    })
    .catch((e: unknown) => {
      throw e; // the runner writes it down
    });
};
// OneDrive as the first start left it, with the sign-in that's kept: every file
// and folder as it was known there. What's in a file is the same as here
const again = (x: Stand) => {
  const was = readOwn<Pick<Stand['fake'], 'log' | 'n'> & {items: Stored[]}>(
    fs.readFileSync(THERE, 'utf8'),
  );
  const its = new Map(was.items.map(i => [i.id, i]));
  const place = (i: Stored): string[] => {
    const up = its.get(i.up ?? '');
    return up ? [...place(up), i.name] : [];
  };
  for (const i of was.items) {
    const f = path.join(MINE, path.relative(T, place(i).join('/')));
    x.fake.items.set(
      i.id,
      i.folder ? i : {...i, data: Buffer.from(fs.readFileSync(f))},
    );
  }
  x.any = true;
  x.fake.n = was.n;
  x.fake.log.push(...was.log);
};
/** Keep how it is there, for the new start. */
const leave = ({fake}: Stand) => {
  const items = [...fake.items.values()].map(({data: _, ...i}) => i);
  fs.writeFileSync(THERE, JSON.stringify({log: fake.log, n: fake.n, items}));
};

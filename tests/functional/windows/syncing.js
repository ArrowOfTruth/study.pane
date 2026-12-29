// the computer's own syncing, from Settings: signing in, one that changed in
// two places, and many gone at once. The first start is in setup.js. With a
// stand-in for Microsoft, and a folder of the test's own
import {shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {failsAt} from '../../helpers/sign.in.fails.js';
import {server} from '../../integration/syncing/computer/server.js';

const LOCAL = process.env.STUDY_PANE_LOCAL;
const AT = process.env.STUDY_PANE_COURSES;
const MINE = path.join(LOCAL, 'courses');
const PORT = path.join(LOCAL, 'port.txt');
const port = fs.existsSync(PORT)
  ? Number(fs.readFileSync(PORT, 'utf8'))
  : 21_000 + (process.pid % 20_000);
const T = 'school/courses';
// after a move, a file in the folder before that can't be brought over: there's
// a folder in its place
const WAS = path.join(LOCAL, 'courses.before');
const LEFT = 'kite.101/left.behind.md';
let s = null;
export const run = async t => {
  const {app, say, until, byKind, js, calm, shot} = t;
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- before() sets it
  while (!s) {
    await t.wait(50);
  }
  if (process.env.PT_AGAIN === '1') return behind(t);
  const all = [];
  const go = (at, rel) => {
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
  go(AT, []);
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
  const web = [];
  shell.openExternal = async u => {
    web.push(u);
  };
  const mine = MINE;
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  await js(m, 'pane.settings()');
  const w = await until(() => byKind('settings')[0]);
  await until(() => js(w, '!!document.querySelector(\'[data-k="s.in"]\')'));
  const has = k =>
    js(w, `!!document.querySelector('[data-k="s.${k}"]:not([disabled])')`);
  const click = async k => {
    await until(() => has(k));
    await js(w, `document.querySelector('[data-k="s.${k}"]').click()`);
  };
  const text = () => js(w, "document.getElementById('syncing').textContent");
  const state = () => js(w, "pane.syncing('status')");
  const picture = async n => {
    await js(w, "document.getElementById('syncing').scrollIntoView()");
    await calm();
    await shot(w, n);
  };
  await picture('1.sign.in');
  say(
    /You're signed out, so nothing syncs/.test(await text()),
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
    web[0].startsWith(s.at) && /code_challenge/.test(web[0]),
    "Microsoft's page opens in your browser",
  );
  app.emit('second-instance', {}, ['x', s.yes(web[0])]);
  say(!!(await until(() => has('out'))), 'and it comes back signed in');
  await until(async () => (await state()).last && !(await state()).running);
  await picture('2.on');
  say(
    (await text()).includes((await state()).left),
    "signed in, it says what couldn't be brought over after a move",
  );
  say(
    !/go back|old folder/i.test(await text()) && !/\.\./.test(await text()),
    'there is no other folder, and no way back',
    await text(),
  );
  say(
    !s.asked.some(a => a.startsWith('PUT') || a.startsWith('DELETE')),
    'nothing in OneDrive was changed',
  );
  const starts = [];
  app.on('with-windows', on => starts.push(on));
  say(
    (await state()).closed && /While the pane is closed/.test(await text()),
    'it keeps syncing while the pane is closed',
  );
  await click('closed');
  await until(async () => !(await state()).closed);
  await until(() => has('closed'));
  say(
    starts.join(',') === 'false' &&
      !(await js(w, 'document.querySelector(\'[data-k="s.closed"]\').checked')),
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
  const one = all.find(([p]) => p.endsWith('.wksht.pdf'))[0];
  const here = path.join(mine, one);
  const u = Date.now();
  fs.appendFileSync(here, '\n% mine');
  say(
    !!(await until(() => String(s.fake.files(T).get(one)).endsWith('% mine'))),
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
    !!(await until(() => has(`both.${one}`))),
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
        s.fake.files(T).get(one.replace('.wksht.pdf', '.copy.2.wksht.pdf')),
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
    !!(await until(() => has('many.no'), 20_000)),
    'many gone at once: it asks',
    gone.length,
  );
  await picture('6.many');
  say(
    gone.every(p => s.fake.look(`${T}/${p}`)),
    'and OneDrive still has them',
  );
  await click('many.no');
  say(
    !!(await until(
      () => gone.every(p => fs.existsSync(path.join(mine, p))),
      20_000,
    )),
    'they are brought back',
  );
  t.app.exit(0);
};
// started by Windows, or as the pane closed: it syncs without a window, opens
// when you open the pane, and is there again once you close it
const behind = async t => {
  const {app, say, until, byKind, js, calm, wins} = t;
  const mine = path.join(LOCAL, 'courses');
  const p = 'kite.101/product/x.made.elsewhere.md';
  const here = path.join(mine, p);
  s.fake.put(`${T}/${p}`, Buffer.from('from the tablet'), Date.now());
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
      () => String(s.fake.files(T).get(p)) === 'from here',
      30_000,
    )),
    'and what is written here goes up',
  );
  say(wins().length === 0, 'nothing is on the screen', wins().length);
  app.emit('second-instance', {}, ['x']);
  const m = await until(() => byKind('main')[0]);
  say(
    !!m && !!(await until(() => js(m, "!!document.querySelector('.row')"))),
    'opening the pane opens its window',
  );
  await calm();
  app.relaunch = o => {
    say(
      o.args.join(',') === '--syncing',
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
export const before = () => {
  if (process.env.PT_AGAIN !== '1') {
    fs.cpSync(AT, MINE, {recursive: true, preserveTimestamps: true});
    const keep = path.join(LOCAL, 'syncing');
    for (const [f, its] of [
      [path.join(WAS, LEFT), 'written there last'],
      [path.join(keep, 'syncing.json'), JSON.stringify({was: WAS})],
      [
        path.join(keep, 'moved.json'),
        JSON.stringify({from: WAS, to: MINE, files: {}}),
      ],
    ]) {
      fs.mkdirSync(path.dirname(f), {recursive: true});
      fs.writeFileSync(f, its);
    }
    fs.mkdirSync(path.join(MINE, LEFT));
  }
  process.env.STUDY_PANE_COURSES = MINE;
  fs.writeFileSync(PORT, String(port));
  /* the new start finds OneDrive where it was */ process.env.STUDY_PANE_ONEDRIVE =
    JSON.stringify({
      login: `http://127.0.0.1:${port}`,
      files: `http://127.0.0.1:${port}`,
    });
  server({port})
    .then(x => {
      if (process.env.PT_AGAIN === '1') again(x);
      s = x;
    })
    .catch(e => {
      throw e; // the runner writes it down
    });
};
// OneDrive as the first start left it, with the sign-in that's kept
// its list of changes goes on from where the first one's ended
const again = x => {
  const go = (at, rel) => {
    for (const d of fs.readdirSync(at, {withFileTypes: true})) {
      const f = path.join(at, d.name);
      if (d.isDirectory()) {
        go(f, [...rel, d.name]);
      } else {
        x.fake.put(
          `${T}/${[...rel, d.name].join('/')}`,
          fs.readFileSync(f),
          Math.round(fs.statSync(f).mtimeMs),
        );
      }
    }
  };
  go(path.join(LOCAL, 'courses'), []);
  x.any = true;
  x.fake.log.push(...Array.from({length: 1e5}, () => 'R'));
};

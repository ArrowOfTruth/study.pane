// The first start on a computer, from signing in to the pane itself, also
// closed halfway. With a stand-in for Microsoft, and a folder of the test's
// own.
import {shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {failsAt} from '../../helpers/sign.in.fails.js';
import {server} from '../../integration/syncing/computer/server.js';

const LOCAL = process.env.STUDY_PANE_LOCAL;
const FROM = process.env.STUDY_PANE_COURSES;
const OWN = path.join(LOCAL, 'own');
const MINE = path.join(OWN, 'courses');
const SETTING = path.join(OWN, 'courses.folder.json');
const T = 'school/courses';
const PORT = path.join(LOCAL, 'port.txt');
const port = fs.existsSync(PORT)
  ? Number(fs.readFileSync(PORT, 'utf8'))
  : 23_000 + (process.pid % 18_000);
let s = null;

/** Every file of the made-up courses, as [its place, its full path]. */
function files() {
  const all = [];
  const go = (at, rel) => {
    for (const d of fs.readdirSync(at, {withFileTypes: true})) {
      if (d.name === '.git') continue;
      if (d.isDirectory()) {
        go(path.join(at, d.name), [...rel, d.name]);
      } else if (d.isFile()) {
        all.push([[...rel, d.name].join('/'), path.join(at, d.name)]);
      }
    }
  };
  go(FROM, []);
  return all;
}

export const run = async t => {
  const {app, say, until, byKind, js, calm, shot, wait, wins} = t;
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- before() sets it
  while (!s) {
    await wait(50);
  }
  if (process.env.PT_AGAIN === '1') return opened(t);
  const web = [];
  const all = files();
  shell.openExternal = async u => {
    web.push(u);
  };
  let again = 0;
  app.relaunch = () => {
    again++;
  };
  app.quit = () => {};
  const w = await until(() => byKind('setup')[0]);
  const text = () => js(w, 'document.body.innerText');
  const has = k =>
    js(w, `!!document.querySelector('[data-k="s.${k}"]:not([disabled])')`);
  const click = async k => {
    await until(() => has(k));
    await js(w, `document.querySelector('[data-k="s.${k}"]').click()`);
  };
  const picture = async n => {
    await calm();
    await shot(w, n);
  };
  await until(() => has('in'));
  await picture('1.sign.in');
  say(
    /Set up this computer/.test(await text()) &&
      /Your courses come to this computer/.test(await text()),
    'it says what to do',
    await text(),
  );
  say(
    !(await has('pause')) && !(await has('want')) && wins().length === 1,
    'and nothing else can be done yet',
  );
  await failsAt(t, {w, s, web, click, where: 'the first start'});
  await click('in');
  await until(() => web.length);
  say(web[0].startsWith(s.at), "Microsoft's page opens in your browser");
  // the files don't come yet
  s.say = (q, p) =>
    q.method === 'GET' && p.startsWith('/data')
      ? [503, {}, {'retry-after': '1'}]
      : null;
  app.emit('second-instance', {}, ['x', s.yes(web[0])]);
  say(Boolean(await until(() => has('out'))), 'it comes back signed in');
  say(
    Boolean(await until(() => has('pause'))) && (await has('want')),
    'and the courses come by themselves',
  );
  await click('pause');
  say(
    Boolean(await until(async () => /Paused/.test(await text()))),
    'you can pause it',
    await text(),
  );
  await picture('2.paused');
  await wait(300);
  say(
    !fs.existsSync(SETTING) && again === 0,
    'nothing works from the folder while it is being filled',
  );
  s.say = null;
  await click('pause');
  say(
    Boolean(await until(() => again === 1, 40_000)),
    'once every file is here, the pane starts again by itself',
    await text(),
  );
  say(
    JSON.parse(fs.readFileSync(SETTING, 'utf8')).courses === MINE &&
      all.every(([p, f]) =>
        fs.readFileSync(path.join(MINE, p)).equals(fs.readFileSync(f)),
      ),
    'with every file, the same',
  );
  say(
    !s.asked.some(a => /^(PUT|PATCH|DELETE)/.test(a)),
    'and nothing in OneDrive was changed',
  );
  await picture('3.full');
  app.exit(0);
};

/** The start after that: the pane itself, from the new folder. */
async function opened({app, say, until, byKind, js, calm, shot}) {
  const m = await until(() => byKind('main')[0]);
  say(
    Boolean(m) &&
      Boolean(await until(() => js(m, "!!document.querySelector('.row')"))),
    'the pane opens, with your courses',
  );
  say(byKind('setup').length === 0, 'and asks for nothing');
  await js(m, 'pane.settings()');
  const w = await until(() => byKind('settings')[0]);
  await until(() => js(w, '!!document.querySelector(\'[data-k="s.out"]\')'));
  await calm();
  await shot(w, '4.settings');
  const its = await js(w, "pane.syncing('status')");
  say(
    its.step === 'on' && its.mine === MINE && its.signedIn,
    'it syncs that folder, still signed in',
    its,
  );
  app.exit(0);
}

export const before = () => {
  // the new start finds OneDrive where it was
  fs.writeFileSync(PORT, String(port));
  delete process.env.STUDY_PANE_COURSES;
  process.env.STUDY_PANE_OWN = OWN;
  process.env.OneDriveConsumer = path.join(LOCAL, 'no.program.of.onedrives');
  process.env.STUDY_PANE_ONEDRIVE = JSON.stringify({
    login: `http://127.0.0.1:${port}`,
    files: `http://127.0.0.1:${port}`,
  });
  const ready = x => {
    for (const [p, f] of files()) {
      x.fake.put(
        `${T}/${p}`,
        fs.readFileSync(f),
        Math.round(fs.statSync(f).mtimeMs),
      );
    }
    if (!x.fake.look(`${T}/study.pane/cloud.sync/tablet/snapshot.json`)) {
      x.fake.put(
        `${T}/study.pane/cloud.sync/tablet/snapshot.json`,
        Buffer.from('{}'),
        1.7e12,
      );
    }
    if (process.env.PT_AGAIN === '1') {
      x.any = true;
      x.fake.log.push(...Array.from({length: 1e5}, () => 'R'));
    }
    s = x;
  };
  server({port})
    .then(ready)
    .catch(e => {
      throw e; // the runner writes it down
    });
};

// The first start, with a disk that takes 1.5 s for each wait: what you chose
// there is kept, though you close the window right after it. With a stand-in for
// Microsoft, and a folder of the test's own.
import {shell} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {server} from '../../integration/syncing/computer/server.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {Stand} from '../../integration/syncing/computer/server.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const SLOW = 1500; // ms, for what's in it, and again for its name
const LOCAL = sure(process.env['STUDY_PANE_LOCAL']);
const port = 24_000 + (process.pid % 17_000);
let s: Stand | null = null;

export const run: WindowTest['run'] = async t => {
  const {app, say, until, byKind, js, wait} = t;
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- before() sets it
  while (!s) await wait(50);
  const web: string[] = [];
  // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
  shell.openExternal = async u => {
    web.push(u);
  };
  const w = sure(await until(() => byKind('setup')[0]), 'the setup window');
  const has = async (k: string) =>
    js<boolean>(
      w,
      `!!document.querySelector('[data-k="s.${k}"]:not([disabled])')`,
    );
  const click = async (k: string) => {
    await until(async () => has(k));
    await js(w, `document.querySelector('[data-k="s.${k}"]').click()`);
  };
  // it has to wait for the files, so there's something to pause
  s.say = (q, p) =>
    q.method === 'GET' && p.startsWith('/data')
      ? [503, {}, {'retry-after': '1'}]
      : null;
  await click('in');
  await until(() => web.length);
  app.emit('second-instance', {}, ['x', s.yes(sure(web[0]))]);
  await until(async () => has('pause'));
  await wait(500);

  const {open} = fs.promises;
  fs.promises.open = async (...a: Parameters<typeof open>) => {
    const file = await open(...a);
    const sync = file.sync.bind(file);
    file.sync = async () => {
      await wait(SLOW);
      await sync();
    };
    return file;
  };
  await click('pause');
  say(
    await until(async () =>
      (await js<string>(w, 'document.body.innerText')).includes('Paused'),
    ),
    'it says that it is paused',
  );
  // it's meant to close: the third that listens says so (inside.the.pane.ts),
  // and the first start has no listener of its own
  app.once('will-quit', () => {});
  app.once('will-quit', () => {});
  app.on('quit', () => {
    const all = fs
      .readdirSync(LOCAL, {recursive: true, encoding: 'utf8'})
      .filter(f => path.basename(f) === 'syncing.json')
      .map(f => fs.readFileSync(path.join(LOCAL, f), 'utf8'));
    say(
      all.length === 1 && sure(all[0]).includes('"paused": true'),
      'and that is on the disk as the window closes',
      all,
    );
  });
  w.close();
};
export const before: WindowTest['before'] = () => {
  delete process.env['STUDY_PANE_COURSES'];
  process.env['STUDY_PANE_OWN'] = path.join(LOCAL, 'own');
  process.env['OneDriveConsumer'] = path.join(LOCAL, 'none');
  const near = `http://127.0.0.1:${port}`;
  process.env['STUDY_PANE_ONEDRIVE'] = JSON.stringify({
    login: near,
    files: near,
  });
  void (async () => {
    const its = await server({port});
    its.fake.put(
      'school/courses/study.pane/cloud.sync/tablet/snapshot.json',
      Buffer.from('{}'),
      1.7e12,
    );
    await its.fake.ready();
    s = its;
  })();
};

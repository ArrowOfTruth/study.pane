// an update that doesn't work out: it stops half way, GitHub can't be reached,
// or what came has changed since. The pane says so and stays as it is
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const exe = Buffer.from('a newer pane'.repeat(9000));
const mine = {version: '2026.1226.1', pane: 'a'};
const newer = {
  version: '2027.101.1',
  pane: 'b',
  size: exe.length,
  sha256: crypto.createHash('sha256').update(exe).digest('hex'),
};
/** What GitHub does now: the whole of it, or only a part, or nothing. */
let serves: 'half' | 'all' | 'same' | 'nothing' = 'half';
let stop: (() => void) | null = null;
let ran = false;
export const run: WindowTest['run'] = async t => {
  const {say, until, asked, calm, byKind, js, app} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  const said = async (message: string) =>
    until(() => asked().find(o => o.message === message), 30_000);
  say(!!(await said('Update Study Pane?')), 'it asks as soon as it knows');
  say(
    !!(await until(() => /getting the update, \d+%/.test(m.getTitle()))),
    'after Install, the title says how far it is',
    m.getTitle(),
  );
  // the line drops half way
  sure(await until(() => stop), 'the half that came')();
  const gone = await said("The update didn't come.");
  say(
    !!gone && String(gone.detail).includes("can't be reached"),
    'a download that stops is said, with why',
    gone?.detail,
  );
  await calm();
  say(
    !m.isDestroyed() && m.getTitle() === 'Study Pane' && !ran,
    'and the pane stays, with its own title, and installs nothing',
    m.getTitle(),
  );
  const look = async () =>
    js<{newer?: string; said: string}>(m, 'pane.update(true)');
  serves = 'nothing';
  let got = await look();
  say(
    got.said.includes("can't be reached") && !got.newer,
    'Check for update says when GitHub can’t be reached',
    got,
  );
  serves = 'same';
  got = await look();
  say(
    got.said === 'You have the newest version.',
    'and when there’s nothing newer',
    got,
  );
  serves = 'all';
  got = await look();
  say(got.newer === newer.version && !got.said, 'and gets a newer one', got);
  // what came is changed before it's installed
  fs.writeFileSync(
    path.join(app.getPath('userData'), 'update', 'study.pane.setup.exe'),
    'not what came',
  );
  t.clearAsked();
  t.answer(0);
  await look();
  const bad = await said("The newer version can't be used.");
  say(!!bad, 'a file that changed since it came is never run', bad?.detail);
  await calm();
  say(
    !m.isDestroyed() &&
      !ran &&
      !(await js<{newer?: string}>(m, 'pane.update(false)')).newer,
    'the pane stays, and the changed file is gone',
  );
  app.exit(0);
};
export const before: WindowTest['before'] = t => {
  const dir = path.dirname(sure(process.env['PT_LOG']));
  const port =
    Number(sure(process.env['STUDY_PANE_FOLLOW']).split(':')[1]) + 300;
  const version = path.join(dir, 'version.json');
  fs.writeFileSync(version, JSON.stringify(mine));
  process.env['STUDY_PANE_VERSION'] = version;
  process.env['STUDY_PANE_LATEST'] = `http://127.0.0.1:${port}`;
  t.answer(0);
  http
    .createServer((a, r) => {
      if (serves === 'nothing') {
        a.socket.destroy();
      } else if (a.url === '/version.json') {
        r.end(
          JSON.stringify({
            windows:
              serves === 'same'
                ? {...mine, size: newer.size, sha256: newer.sha256}
                : newer,
          }),
        );
      } else if (serves === 'all') {
        r.end(exe);
      } else {
        r.write(exe.subarray(0, exe.length / 2));
        stop = () => {
          a.socket.destroy();
        };
      }
    })
    .listen(port, '127.0.0.1');
  // nothing is ever run here
  Object.assign(cp, {
    spawn: () => {
      ran = true;
      return {unref() {}};
    },
  });
  syncBuiltinESMExports();
};

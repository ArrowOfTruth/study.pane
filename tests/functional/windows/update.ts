// the pane opens while there's a newer version: it asks first thing, before all
// of it has come, gets the rest, and installs it as it closes
import cp from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const exe = Buffer.from('a newer pane'.repeat(9000));
let hold: (() => void) | null = null;
// the program it started, and what with
let ran: [string, string[]] | null = null;
export const run: WindowTest['run'] = async t => {
  const {say, until, asked, app} = t;
  // a busy computer takes this long just to open the pane, which it does before
  // it looks. That it's asked before all has come is held below, not timed
  const q = await until(
    () => asked().find(o => o.message.startsWith('Update Study Pane')),
    30_000,
  );
  say(
    !!q && /2027\.101\.1\n.*2026\.1226\.1/.test(String(q.detail)) && !ran,
    'it asks first thing, before all of the newer version is here',
    q && q.detail,
  );
  const m = t.byKind('main')[0];
  say(
    !!(await until(() => /getting the update, \d+%/.test(sure(m).getTitle()))),
    'after Install, the title says how far it is',
    sure(m).getTitle(),
  );
  app.once('will-quit', () => {}); // it's meant to close
  app.on('quit', () => {
    say(
      !!ran &&
        ran[0].endsWith('study.pane.setup.exe') &&
        fs.readFileSync(ran[0]).equals(exe) &&
        ran[1].includes('--force-run'),
      'once it is here, the pane closes and its installer runs',
      ran,
    );
  });
  // the rest only comes now
  say(!!(await until(() => hold)), 'the first half of it came');
  sure<() => void>(hold, 'the rest of it')();
};
export const before: WindowTest['before'] = t => {
  const dir = path.dirname(sure(process.env['PT_LOG']));
  const port =
    Number(sure(process.env['STUDY_PANE_FOLLOW']).split(':')[1]) + 300;
  const mine = path.join(dir, 'version.json');
  fs.writeFileSync(mine, JSON.stringify({version: '2026.1226.1', pane: 'a'}));
  process.env['STUDY_PANE_VERSION'] = mine;
  process.env['STUDY_PANE_LATEST'] = `http://127.0.0.1:${port}`;
  t.answer(0);
  http
    .createServer((a, r) => {
      if (a.url === '/version.json') {
        r.end(
          JSON.stringify({
            windows: {
              version: '2027.101.1',
              pane: 'b',
              size: exe.length,
              sha256: crypto.createHash('sha256').update(exe).digest('hex'),
            },
          }),
        );
        return;
      }
      r.write(exe.subarray(0, exe.length / 2));
      hold = () => {
        r.end(exe.subarray(exe.length / 2));
      };
    })
    .listen(port, '127.0.0.1');
  Object.assign(cp, {
    spawn: (...a: [string, string[]]) => {
      ran = a;
      return {unref() {}};
    },
  });
  // so that a module which imported it by name gets this one too
  syncBuiltinESMExports();
};

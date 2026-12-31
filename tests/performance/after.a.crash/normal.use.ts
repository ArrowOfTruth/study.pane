// Can normal use of the computer leave a broken file that then goes up over the
// good one in OneDrive, without a crash of Windows? Only throwaway folders, a
// OneDrive in memory, and programs this starts itself.
//   node normal.use.ts stopped <times>   a program is stopped by force while it
//     writes: the pane's own ways to write, and a builder's
//   node normal.use.ts held <times>      the same while another program has the
//     file open (Windows only)
//   node normal.use.ts slow              a program that takes a while to save
//   node normal.use.ts full <a small disk's folder>    the disk is full
import {spawn} from 'node:child_process';
import type {ChildProcess} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {Cloud} from '../../../apps/windows/syncing/cloud.ts';
import {Progress} from '../../../apps/windows/progress.ts';
import {PYTHON, whole} from './whole.ts';
import {Fake} from '../../integration/syncing/computer/fuzz.ts';

const [, , what = '', arg = '', where = ''] = process.argv;
const ME = import.meta.filename;
const T = 'T';
const OWN = 'study.pane/cloud.sync/progress/devices/pc/kite.101.json';
const PAGE = 'kite.101/product/maps/lec/ch.01/a.html';
const items = (n: number) =>
  Object.fromEntries(
    Array.from({length: 3000}, (_, i) => [
      `vid:${i}`,
      {done: '2027-01-01', at: n, length: 900, set: {done: n}},
    ]),
  );
const page = (n: number) => `<p>${n}</p>${'words '.repeat(400_000)}<end>\n`;

/** One program that keeps writing one file, until it's stopped. */
const writers: Record<string, (root: string) => void> = {
  // beside it, then moved: what progress.ts does
  'the pane, your progress': root => {
    const p = new Progress(
      path.join(root, 'study.pane/cloud.sync/progress'),
      'pc',
    );
    for (let n = 0; ; n++) {
      p.record('kite.101', {id: 'vid:1', start: String(n), seconds: 1});
      p.save();
    }
  },
  // in its place: what captions.ts and the typed notes' pages do
  'the pane, a file it writes in its place': root => {
    for (let n = 0; ; n++) fs.writeFileSync(path.join(root, PAGE), page(n));
  },
  'the pane, that file with whole() (a trial)': root => {
    for (let n = 0; ; n++) whole(path.join(root, PAGE), page(n));
  },
};
const python = `
import sys, itertools
from pathlib import Path
at, words = Path(sys.argv[1]), 'words ' * 400_000
for n in itertools.count():
    at.write_text(f'<p>{n}</p>{words}<end>\\n', encoding='utf-8', newline='\\n')
`;
const python2 = `${PYTHON}
import sys, itertools
words = 'words ' * 400_000
for n in itertools.count():
    whole(sys.argv[1], f'<p>{n}</p>{words}<end>\\n'.encode())
`;
const start = (who: string, root: string): ChildProcess =>
  who.startsWith('a builder')
    ? spawn(
        'python',
        [
          '-c',
          who.includes('whole()') ? python2 : python,
          path.join(root, PAGE),
        ],
        {stdio: 'ignore'},
      )
    : spawn(process.execPath, [ME, 'write', who, root], {stdio: 'ignore'});

/** Both sides with the same two files. */
async function same(at = os.tmpdir()) {
  const d = fs.mkdtempSync(path.join(at, 'pane.normal.use.'));
  const root = path.join(d, 'r');
  fs.mkdirSync(root);
  const drive = new Fake(() => 0.9);
  drive.put(
    `${T}/kite.101/agent/course/course.json`,
    Buffer.from('{}'),
    1.7e12,
  );
  drive.put(
    `${T}/${OWN}`,
    Buffer.from(JSON.stringify({course: 'kite.101', items: items(1), log: []})),
    1.7e12,
  );
  drive.put(`${T}/${PAGE}`, Buffer.from(page(0)), 1.7e12);
  const sync = async () => {
    const c = new Cloud({
      root,
      keep: path.join(d, 'k'),
      drive,
      where: T,
      its: p => p === OWN,
    });
    c.quick = true;
    // it asks for 2 GB of room before it fetches, which the small disk never has
    if (what === 'full') c.free = () => 1e12;
    return c.run();
  };
  await sync();
  const good = (p: string, b?: Buffer) => {
    if (!b) return 'gone';
    if (!b.length) return 'EMPTY';
    if (p === PAGE) {
      return b.toString().endsWith('<end>\n') ? 'whole' : 'CUT SHORT';
    }
    try {
      JSON.parse(b.toString());
      return 'whole';
    } catch {
      return 'CUT SHORT';
    }
  };
  return {
    d,
    root,
    sync,
    here: (p: string) => good(p, fs.readFileSync(path.join(root, p))),
    there: (p: string) => good(p, drive.look(`${T}/${p}`)?.data),
    over: () => {
      fs.rmSync(d, {recursive: true, force: true, maxRetries: 20});
    },
  };
}
const WHO = [
  ...Object.keys(writers),
  'a builder, in its place',
  'a builder, with whole() (a trial)',
];
const count = (all: Record<string, number>, k: string) => {
  all[k] = (all[k] ?? 0) + 1;
};

async function stopped(times: number, isHeld = false) {
  for (const who of WHO) {
    const p = who.includes('progress') ? OWN : PAGE;
    const all: Record<string, number> = {};
    for (let n = 0; n < times; n++) {
      const x = await same();
      let holder: ChildProcess | undefined;
      if (isHeld) {
        // it lets others read and write, and not move it: as many programs do
        holder = spawn(
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `$f=[IO.File]::Open('${path.join(x.root, p)}','Open','Read','ReadWrite'); 'has it'; Start-Sleep 60`,
          ],
          {stdio: ['ignore', 'pipe', 'ignore']},
        );
        await new Promise(resolve => {
          holder?.stdout?.once('data', resolve);
        });
      }
      const child = start(who, x.root);
      await wait(400 + Math.random() * 300);
      child.kill('SIGKILL');
      await new Promise(resolve => {
        child.once('close', resolve);
      });
      if (holder) {
        holder.kill();
        await new Promise(resolve => {
          holder.once('close', resolve);
        });
      }
      const here = x.here(p);
      await x.sync();
      count(all, `here ${here}, then OneDrive ${x.there(p)}`);
      x.over();
    }
    console.log(who, all);
  }
}

/** A program empties the file, writes half, and takes 5 seconds for the rest. */
async function slow() {
  const x = await same();
  const f = fs.openSync(path.join(x.root, PAGE), 'w');
  await x.sync();
  console.log('it has emptied the file, and a sync comes:', x.there(PAGE));
  const all = page(2);
  fs.writeSync(f, all.slice(0, all.length / 2));
  await x.sync();
  console.log('half is written, and a sync comes:', x.there(PAGE));
  fs.writeSync(f, all.slice(all.length / 2));
  fs.closeSync(f);
  await x.sync();
  console.log('all is written, and a sync comes:', x.there(PAGE));
  x.over();
}

/** at: a folder on a disk that's small, and only for this. */
async function full(at: string) {
  const fill = path.join(at, 'fill');
  for (const who of WHO) {
    const p = who.includes('progress') ? OWN : PAGE;
    const x = await same(at);
    const f = fs.openSync(fill, 'w');
    try {
      for (;;) fs.writeSync(f, Buffer.alloc(65_536, 1));
    } catch {
      /* it's full */
    }
    fs.closeSync(f);
    const child = start(who, x.root);
    await Promise.race([
      wait(3000),
      new Promise(resolve => {
        child.once('close', resolve);
      }),
    ]);
    child.kill('SIGKILL');
    const here = x.here(p);
    let said = 'nothing wrong';
    try {
      await x.sync();
    } catch (e) {
      said = String(e);
    }
    const then = x.there(p);
    fs.rmSync(fill); // there's room again
    await x.sync();
    console.log(
      `${who}: here ${here}. While it's full OneDrive ${then}, and it says: ${said}. With room again OneDrive ${x.there(p)}`,
    );
    x.over();
  }
}

if (what === 'write') writers[arg]?.(where);
else if (what === 'stopped') await stopped(Number(arg));
else if (what === 'held') await stopped(Number(arg), true);
else if (what === 'slow') await slow();
else if (what === 'full') await full(arg);
